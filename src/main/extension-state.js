'use strict';
/**
 * Finder 扩展状态探测。
 * 结论只能来自本次实时执行，不能用缓存或猜测代替。
 */
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { EXT_BUNDLE_ID, HOST_APP, APPEX_PATH, SUPPORT_DIR } = require('./config');

function run(cmd, args, timeout = 5000) {
  return new Promise((resolve) => {
    // killSignal 必须是 SIGKILL：log show 这类工具会忽略 SIGTERM，导致回调永远不触发
    execFile(cmd, args, { timeout, killSignal: 'SIGKILL' }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err ? (err.code ?? -1) : 0, stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

/**
 * 返回 { installed, enabled, needsManual, reason }
 * - installed: 宿主 app 是否在 /Applications
 * - enabled:   系统是否报告扩展已启用（拿不到就为 null，绝不猜成 true）
 * - needsManual: 是否为权限受限导致无法自动判定，需要用户手工确认
 */
async function getState() {
  const installed = fs.existsSync(HOST_APP);
  const appex = APPEX_PATH;
  if (!installed) {
    return { installed: false, enabled: false, needsManual: false, reason: '主程序未安装到 /Applications，请先运行 npm run install:app' };
  }
  if (!fs.existsSync(appex)) {
    return { installed: true, enabled: false, needsManual: false, reason: '扩展文件缺失，请重新安装' };
  }

  const r = await run('/usr/bin/pluginkit', ['-m', '-i', EXT_BUNDLE_ID]);
  const out = (r.stdout + r.stderr).trim();

  // 权限受限：系统拒绝本进程查询扩展登记表
  if (/unauthorized|PKDiscoverAll|not ?permitted/i.test(out)) {
    return { installed: true, enabled: null, needsManual: true, reason: '系统限制了自动检测，请在系统设置中确认已勾选' };
  }
  if (!r.ok) {
    return { installed: true, enabled: null, needsManual: true, reason: '无法读取扩展状态：' + (out || 'pluginkit 执行失败') };
  }
  if (!out) {
    return { installed: true, enabled: false, needsManual: false, reason: '系统尚未登记该扩展，请点「重新注册」' };
  }
  // pluginkit 输出：启用为 "+"，停用为 "-"
  const enabled = out.split('\n').some((l) => l.trim().startsWith('+'));
  return {
    installed: true,
    enabled,
    needsManual: false,
    reason: enabled ? '扩展已启用' : '扩展已安装但未勾选，请在系统设置中开启',
  };
}

/** 主动尝试启用（在无权限时静默失败，由界面引导用户手工操作） */
async function tryEnable() {
  const a = await run('/usr/bin/pluginkit', ['-a', APPEX_PATH]);
  const b = await run('/usr/bin/pluginkit', ['-e', 'use', '-i', EXT_BUNDLE_ID]);
  return { ok: b.ok, stdout: (a.stdout + b.stdout).trim(), stderr: (a.stderr + b.stderr).trim() };
}

/** 重启 Finder 让扩展重新装载（用户明确要求时才调用） */
async function restartFinder() {
  return await run('/usr/bin/killall', ['Finder']);
}

module.exports = { getState, tryEnable, register, ensureRegistered, diagnose, restartFinder };

/**
 * 登记扩展（必须在 GUI 进程里执行）。
 *
 * 踩过的坑：命令行里跑 `pluginkit -a` 会被沙箱拦掉——报 unauthorized discovery flag，
 * 退出码仍可能是 0，看起来"成功"但插件根本没进 pkd，表现为系统设置里永远没有这一条。
 * 主程序是普通 GUI 应用，不受此限制。
 *
 * 策略：
 * - 每次都 -a（幂等刷新记录，App 升级替换 appex 后需要）
 * - 只在"此前完全没登记过"时 -e use，避免覆盖用户手动关闭的选择
 */
async function ensureRegistered() {
  const before = await run('/usr/bin/pluginkit', ['-m', '-i', EXT_BUNDLE_ID]);
  const outBefore = (before.stdout + before.stderr).trim();
  const blind = /unauthorized|PKDiscoverAll|not ?permitted/i.test(outBefore);
  const wasRegistered = !blind && outBefore.length > 0;

  const add = await run('/usr/bin/pluginkit', ['-a', APPEX_PATH]);
  let elected = null;
  if (!wasRegistered) {
    elected = await run('/usr/bin/pluginkit', ['-e', 'use', '-i', EXT_BUNDLE_ID]);
  }

  const after = await run('/usr/bin/pluginkit', ['-m', '-i', EXT_BUNDLE_ID]);
  const outAfter = (after.stdout + after.stderr).trim();
  return {
    wasRegistered,
    elected: elected ? elected.ok : null,
    state: /^\+/m.test(outAfter) ? 'enabled' : outAfter ? 'disabled' : 'missing',
    raw: outAfter,
    addOk: add.ok,
  };
}

/** 登记（不做启用决策），保留给「重新注册」按钮 */
async function register() {
  const add = await run('/usr/bin/pluginkit', ['-a', APPEX_PATH]);
  const elect = await run('/usr/bin/pluginkit', ['-e', 'use', '-i', EXT_BUNDLE_ID]);
  return {
    add: { ok: add.ok, code: add.code, out: (add.stdout + add.stderr).trim() },
    elect: { ok: elect.ok, code: elect.code, out: (elect.stdout + elect.stderr).trim() },
  };
}

/**
 * 完整诊断，把 pluginkit 真实回执落盘（仅排查用，SR_DIAGNOSE=1 时启用）
 * 命令行侧拿不到这些输出，只能让 GUI 进程代跑。
 */
/** 分阶段落盘：每拿到一段就先写，避免后面某步卡住导致什么都没有 */
function saveReport(report) {
  try {
    fs.mkdirSync(SUPPORT_DIR, { recursive: true });
    fs.writeFileSync(path.join(SUPPORT_DIR, 'ext-status.json'), JSON.stringify(report, null, 2));
  } catch {}
}

async function diagnose() {
  const report = { at: new Date().toISOString(), appex: APPEX_PATH, phase: 'start' };
  saveReport(report);

  // 先把所有历史登记路径摘掉再重新登记：pkd 里若残留旧路径记录，
  // 会出现「pluginkit 说 +，但 Finder 永远拉不起来」的假启用。
  const devRoot = '/Users/gongminghua/Public/04my-open-project/super-right-click';
  const stale = [
    APPEX_PATH,
    `${devRoot}/dist/MenuHive.app/Contents/PlugIns/SuperRightClickExtension.appex`,
    `${devRoot}/build/SuperRightClickHost.app/Contents/PlugIns/SuperRightClickExtension.appex`,
  ];
  const removals = [];
  for (const p of stale) {
    if (!fs.existsSync(p) && p === APPEX_PATH) continue;
    const r = await run('/usr/bin/pluginkit', ['-r', p], 8000);
    removals.push({ path: p, ok: r.ok, out: (r.stdout + r.stderr).trim().slice(0, 300) });
  }
  report.removals = removals;
  report.phase = 'removed';
  saveReport(report);

  const add = await run('/usr/bin/pluginkit', ['-a', APPEX_PATH]);
  const elect = await run('/usr/bin/pluginkit', ['-e', 'use', '-i', EXT_BUNDLE_ID]);
  const match = await run('/usr/bin/pluginkit', ['-m', '-i', EXT_BUNDLE_ID]);
  const listAll = await run('/usr/bin/pluginkit', ['-m', '-p', 'com.apple.FinderSync']);
  const all = (listAll.stdout + listAll.stderr).split('\n');
  Object.assign(report, {
    phase: 'pluginkit-done',
    add: { ok: add.ok, code: add.code, out: (add.stdout + add.stderr).trim().slice(0, 2000) },
    elect: { ok: elect.ok, code: elect.code, out: (elect.stdout + elect.stderr).trim().slice(0, 2000) },
    match: { ok: match.ok, code: match.code, out: (match.stdout + match.stderr).trim().slice(0, 4000) },
    finderSyncLines: all.filter((l) => l.trim()).slice(0, 40),
    ourLines: all.filter((l) => /super|menuhive/i.test(l)).slice(0, 20),
  });
  saveReport(report);

  // 重启 Finder，让系统真去加载扩展（扩展被沙箱杀掉时不会留崩溃报告）
  await run('/usr/bin/killall', ['Finder'], 5000);
  await new Promise((r) => setTimeout(r, 6000));
  const ps = await run('/bin/ps', ['-Ao', 'pid,command'], 8000);
  report.extProcs = ps.stdout
    .split('\n')
    .filter((l) => /SuperRightClickExtension|ACCFinderSync|FinderExtension\.appex/.test(l));
  report.phase = 'finder-restarted';
  saveReport(report);

  const logs = await run(
    '/usr/bin/log',
    [
      'show', '--last', '2m',
      '--predicate',
      'process CONTAINS "MenuHive" OR process CONTAINS "SuperRightClick" OR eventMessage CONTAINS[c] "superrightclick"',
      '--style', 'compact',
    ],
    20000,
  );
  report.logTail = (logs.stdout + logs.stderr).split('\n').filter((l) => l.trim()).slice(-60);

  // 错误级日志：扩展「被静默跳过」时只有这些地方会留下痕迹
  const errs = await run(
    '/usr/bin/log',
    [
      'show', '--last', '2m',
      '--predicate',
      '(process == "extensionkitd" OR process == "Finder" OR process == "pkd") AND (messageType == error OR messageType == fault)',
      '--style', 'compact',
    ],
    20000,
  );
  report.errorTail = (errs.stdout + errs.stderr)
    .split('\n')
    .filter((l) => l.trim() && /superright|findersync|extension/i.test(l))
    .slice(-40);

  report.phase = 'done';
  saveReport(report);
  return report;
}