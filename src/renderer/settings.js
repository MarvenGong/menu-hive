'use strict';
/* 设置界面逻辑。所有状态变化都立即写回 config.json，扩展下次右键即生效。 */

const S = window.SRC;
let config = null;
let currentSection = 'general';

// 已知格式的友好名称（模板文件的默认显示名）
const FRIENDLY = {
  docx: 'Word', xlsx: 'Excel', pptx: 'PPT', txt: 'TXT', rtf: 'RTF', xml: 'XML',
  md: 'Markdown', pages: 'Pages', numbers: 'Numbers', keynote: 'Keynote',
  ai: 'Ai', psd: 'PSD', sketch: 'Sketch', fig: 'Figma', csv: 'CSV',
};

const $ = (id) => document.getElementById(id);

function toast(msg, ms = 1800) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), ms);
}

async function save() {
  config = await S.writeConfig(config);
}

// ── 导航 ─────────────────────────────────────────────
async function show(section) {
  currentSection = section;
  document.querySelectorAll('.nav-item').forEach((b) => {
    b.classList.toggle('active', b.dataset.section === section);
  });
  document.querySelectorAll('.pane').forEach((p) => {
    p.classList.toggle('hidden', p.id !== 'pane-' + section);
  });
  document.querySelector('.content').scrollTop = 0;
  if (section === 'templates') await renderTemplates();
  if (section === 'editors') await renderEditors();
  if (section === 'terminals') await renderTerminals();
  if (section === 'folders') await renderFolders();
}

document.querySelectorAll('.nav-item').forEach((b) => {
  b.addEventListener('click', () => show(b.dataset.section));
});
S.onNavigate((s) => { if (s) show(s); });

// ── 通用 ─────────────────────────────────────────────
async function refreshStatus() {
  const dot = $('status-dot');
  const title = $('status-title');
  const desc = $('status-desc');
  const hint = $('status-hint');
  title.textContent = '正在检测…';
  desc.textContent = '';
  dot.className = 'status-dot';

  let st;
  try {
    st = await S.extState();
  } catch (e) {
    dot.className = 'status-dot err';
    title.textContent = '检测失败';
    desc.textContent = String(e && e.message ? e.message : e);
    return;
  }

  if (!st.installed) {
    dot.className = 'status-dot err';
    title.textContent = '扩展未安装';
    desc.textContent = st.reason || '尚未安装宿主程序';
  } else if (st.enabled === true) {
    dot.className = 'status-dot ok';
    title.textContent = '扩展已启用';
    desc.textContent = '在 Finder 任意目录右键即可看到菜单';
  } else if (st.enabled === false) {
    dot.className = 'status-dot warn';
    title.textContent = '扩展已安装，但未启用';
    desc.textContent = st.reason || '需要在系统设置中勾选';
  } else {
    dot.className = 'status-dot warn';
    title.textContent = '已安装，启用状态需人工确认';
    desc.textContent = st.reason || '系统限制了自动检测';
  }

  if (st.needsManual) {
    hint.classList.remove('hidden');
    hint.innerHTML =
      '系统限制了本程序读取扩展状态，请在系统设置里看一眼：<br><br>' +
      '系统设置 → 通用 → 登录项与扩展 → 向下滚到「扩展」→ <b>访达</b> → 打开 <code>MenuHive 右键扩展</code><br><br>' +
      '提示：macOS 26 起，部分机型在列表里不显示 FinderSync 扩展（本机实测 Adobe、百度网盘等同样不显示），这属正常现象，' +
      '只要右键能出菜单就说明已生效。扩展由系统后台托管，关掉本程序也不会失效。';
  } else {
    hint.classList.add('hidden');
  }
}

function bindSwitch(id, get, set) {
  const el = $(id);
  el.checked = !!get();
  el.addEventListener('change', async () => {
    set(el.checked);
    await save();
    toast('已保存');
  });
}

function bindText(id, get, set) {
  const el = $(id);
  el.value = get() ?? '';
  el.addEventListener('change', async () => {
    set(el.value);
    await save();
    toast('已保存');
  });
}

function bindGeneral() {
  bindText('menu-title', () => config.newFileMenuTitle, (v) => { config.newFileMenuTitle = v || '新建文件'; });
  bindSwitch('show-in-menu', () => config.showInContextMenu, (v) => { config.showInContextMenu = v; });
  bindSwitch('ex-copy', () => config.extras.copyPath, (v) => { config.extras.copyPath = v; });
  bindSwitch('ex-hide', () => config.extras.hideAllFiles, (v) => { config.extras.hideAllFiles = v; });
  bindSwitch('ex-terminal', () => config.extras.openInTerminalHere, (v) => { config.extras.openInTerminalHere = v; });

  $('btn-refresh').onclick = refreshStatus;
  $('btn-open-settings').onclick = () => S.extOpenSettings();
  $('btn-restart-finder').onclick = async () => {
    await S.extRestartFinder();
    toast('Finder 已重启');
    setTimeout(refreshStatus, 2500);
  };
  $('btn-install').onclick = async () => {
    $('btn-install').disabled = true;
    try {
      const r = await S.extInstall();
      toast('已注册扩展，请检查系统设置中的开关');
      await refreshStatus();
    } catch (e) {
      toast('安装失败：' + (e.message || e), 4000);
    } finally {
      $('btn-install').disabled = false;
    }
  };
}

// ── 模板 ─────────────────────────────────────────────
async function renderTemplates() {
  const box = $('tpl-list');
  const info = await S.listTemplates();
  const files = info.user;
  const icons = await S.templateIcons().catch(() => ({}));

  // 配置里的模板项 + 模板目录里尚未被引用的新文件
  const items = config.templates.slice();
  for (const f of files) {
    if (f.ext === 'docx' && items.some((t) => t.ext === 'docx')) continue;
    if (!items.some((t) => t.ext === f.ext && (t.templatePath || t.builtin))) {
      items.push({ id: 'auto-' + f.file, label: FRIENDLY[f.ext] || f.ext.toUpperCase(), ext: f.ext, templatePath: f.path, enabled: true, _auto: true });
    }
  }

  if (!items.length) {
    box.innerHTML = '<div class="empty">模板目录为空，点上方「打开模板目录」放入模板文件</div>';
    return;
  }

  box.innerHTML = '';
  for (const t of items) {
    const label = t.label || FRIENDLY[t.ext] || t.ext.toUpperCase();
    const el = document.createElement('div');
    el.className = 'list-item';
    const extFile = t.templatePath ? t.templatePath.split('/').pop() : (t.builtin || '');
    const iconUrl = extFile ? icons[extFile] : null;
    const fallback = (t.ext || '?').slice(0, 3).toUpperCase();
    el.innerHTML = `
      <div class="ico">${iconUrl
        ? `<img src="${escapeAttr(iconUrl)}" alt="" />`
        : escapeHtml(fallback)}</div>
      <div class="meta">
        <div class="name">${escapeHtml(label)}</div>
        <div class="sub">${subtitleFor(t, extFile)}</div>
      </div>
      <div class="ops">
        <button class="btn small" data-act="rename">改名</button>
        <button class="btn small danger" data-act="del">移除</button>
        <label class="switch"><input type="checkbox" data-act="toggle" ${t.enabled ? 'checked' : ''}/><span></span></label>
      </div>`;

    el.querySelector('[data-act="toggle"]').addEventListener('change', async (e) => {
      const idx = config.templates.findIndex((x) => x.id === t.id);
      if (idx >= 0) config.templates[idx].enabled = e.target.checked;
      else config.templates.push({ ...t, enabled: e.target.checked });
      await save();
      toast(e.target.checked ? '已启用' : '已关闭');
    });

    el.querySelector('[data-act="rename"]').addEventListener('click', async () => {
      const v = prompt('菜单里显示的名称：', label);
      if (v == null) return;
      const name = v.trim() || label;
      const existed = config.templates.find((x) => x.id === t.id);
      if (existed) existed.label = name;
      else config.templates.push({ ...t, label: name });
      await save();
      renderTemplates();
      toast('已更新');
    });

    el.querySelector('[data-act="del"]').addEventListener('click', async () => {
      config.templates = config.templates.filter((x) => x.id !== t.id);
      // 若是模板目录里的文件，一并删掉，避免下次自动重现
      if (t.templatePath) {
        try { await S.removeTemplate(t.templatePath.split('/').pop()); } catch {}
      }
      await save();
      renderTemplates();
      toast('已移除');
    });

    box.appendChild(el);
  }
}

$('btn-open-tpl').onclick = async () => { await S.openTemplateDir(); renderTemplates(); };
$('btn-import-tpl').onclick = async () => {
  const copied = await S.importTemplates();
  if (!copied) return;
  toast('已导入 ' + copied.length + ' 个模板');
  await renderTemplates();
};
$('btn-add-custom').onclick = async () => {
  const ext = prompt('输入扩展名（不含点，例如 kt / sketch / conf）：');
  if (!ext) return;
  const clean = ext.replace(/^\./, '').trim().toLowerCase();
  if (!clean) return;
  const label = prompt('菜单显示名称：', FRIENDLY[clean] || clean.toUpperCase()) || clean.toUpperCase();
  config.templates.push({ id: 'custom-' + Date.now(), label, ext: clean, enabled: true, content: '' });
  await save();
  await renderTemplates();
  toast('已添加');
};

// ── 编辑器 / 终端 ─────────────────────────────────────
async function entryList(box, list, kind) {
  box.innerHTML = '';
  if (!list.length) {
    box.innerHTML = '<div class="empty">还没有配置项，点上方按钮添加</div>';
    return;
  }
  // 先批量取图标（避免在 forEach 里 await）
  const iconMap = {};
  for (const app of list) {
    if (app.bundlePath) {
      try { iconMap[app.bundlePath] = (await S.iconFor(app.bundlePath)) || ''; } catch { iconMap[app.bundlePath] = ''; }
    }
  }
  list.forEach((app, i) => {
    const el = document.createElement('div');
    el.className = 'list-item';
    const iconUrl = app.bundlePath ? (iconMap[app.bundlePath] || '') : '';
    el.innerHTML = `
      <div class="ico">${iconUrl ? `<img src="${escapeAttr(iconUrl)}" alt="" />` : '⌘'}</div>
      <div class="meta">
        <div class="name">${escapeHtml(app.label || app.appName)}</div>
        <div class="sub">${escapeHtml(app.appName)}${app.bundlePath ? ' · ' + escapeHtml(app.bundlePath) : ''}</div>
      </div>
      <div class="ops">
        <button class="btn small" data-act="rename">改名</button>
        <button class="btn small danger" data-act="del">移除</button>
        <label class="switch"><input type="checkbox" data-act="toggle" ${app.enabled ? 'checked' : ''}/><span></span></label>
      </div>`;
    el.querySelector('[data-act="toggle"]').addEventListener('change', async (e) => {
      app.enabled = e.target.checked;
      await save();
    });
    el.querySelector('[data-act="rename"]').addEventListener('click', async () => {
      const v = prompt('菜单里显示的名称：', app.label || app.appName);
      if (v == null) return;
      app.label = v.trim() || app.appName;
      await save();
      kind === 'editors' ? renderEditors() : renderTerminals();
    });
    el.querySelector('[data-act="del"]').addEventListener('click', async () => {
      if (kind === 'editors') config.editors.splice(i, 1);
      else config.terminals.splice(i, 1);
      await save();
      kind === 'editors' ? renderEditors() : renderTerminals();
      toast('已移除');
    });
    box.appendChild(el);
  });
}

async function renderEditors() { await entryList($('editor-list'), config.editors, 'editors'); }
async function renderTerminals() { await entryList($('terminal-list'), config.terminals, 'terminals'); }

async function addApp(kind) {
  const picked = await S.pickApp();
  if (!picked) return;
  const listKey = kind === 'editors' ? 'editors' : 'terminals';
  const exists = config[listKey].some((e) => e.bundlePath === picked.path);
  if (exists) { toast('该应用已在列表中'); return; }
  config[listKey].push({
    id: 'app-' + Date.now(),
    label: picked.name,
    appName: picked.name,
    bundlePath: picked.path,
    args: ['{path}'],
    enabled: true,
  });
  await save();
  kind === 'editors' ? renderEditors() : renderTerminals();
  toast('已添加 ' + picked.name);
}

async function detectInto(kind) {
  const found = await S.detectApps();
  const src = kind === 'editors' ? found.editors : found.terminals;
  const listKey = kind === 'editors' ? 'editors' : 'terminals';
  let added = 0;
  for (const a of src) {
    if (config[listKey].some((e) => e.bundlePath === a.path)) continue;
    config[listKey].push({
      id: 'app-' + Date.now() + '-' + added,
      label: a.name,
      appName: a.name,
      bundlePath: a.path,
      args: ['{path}'],
      enabled: true,
    });
    added++;
  }
  if (added) { await save(); toast('新增 ' + added + ' 个'); }
  else toast('没有发现新的应用');
  kind === 'editors' ? renderEditors() : renderTerminals();
}

$('btn-add-editor').onclick = () => addApp('editors');
$('btn-detect-editors').onclick = () => detectInto('editors');
$('btn-add-terminal').onclick = () => addApp('terminals');
$('btn-detect-terminals').onclick = () => detectInto('terminals');

// ── 常用目录 ─────────────────────────────────────────
async function renderFolders() {
  const box = $('folder-list');
  box.innerHTML = '';
  if (!config.folders.length) {
    box.innerHTML = '<div class="empty">暂无常用目录</div>';
    return;
  }
  config.folders.forEach((f, i) => {
    const el = document.createElement('div');
    el.className = 'list-item';
    el.innerHTML = `
      <div class="ico">◈</div>
      <div class="meta">
        <div class="name">${escapeHtml(f.label)}</div>
        <div class="sub">${escapeHtml(f.id)}</div>
      </div>
      <div class="ops">
        <button class="btn small" data-act="edit">修改</button>
        <button class="btn small danger" data-act="del">移除</button>
        <label class="switch"><input type="checkbox" data-act="toggle" ${f.enabled ? 'checked' : ''}/><span></span></label>
      </div>`;
    el.querySelector('[data-act="toggle"]').addEventListener('change', async (e) => {
      f.enabled = e.target.checked; await save();
    });
    el.querySelector('[data-act="edit"]').addEventListener('click', async () => {
      const p = prompt('目录路径（可用 ~ 开头）：', f.id);
      if (p == null) return;
      f.id = p.trim() || f.id;
      const name = prompt('显示名称：', f.label);
      if (name != null) f.label = name.trim() || f.label;
      await save(); renderFolders(); toast('已更新');
    });
    el.querySelector('[data-act="del"]').addEventListener('click', async () => {
      config.folders.splice(i, 1); await save(); renderFolders(); toast('已移除');
    });
    box.appendChild(el);
  });
}

$('btn-add-folder').onclick = async () => {
  const p = prompt('目录路径（可用 ~ 开头，例如 ~/Projects）：', '~/');
  if (!p) return;
  const label = prompt('显示名称：', p.split('/').filter(Boolean).pop() || '目录');
  if (label == null) return;
  config.folders.push({ id: p.trim(), label: label.trim() || p.trim(), enabled: true });
  await save(); renderFolders(); toast('已添加');
};

// ── 关于 ─────────────────────────────────────────────
$('btn-open-support').onclick = () => S.openSupport();

// ── 工具 ─────────────────────────────────────────────
/** 副标题：扩展名 + 模板文件名（文件名与扩展名重复时不显示，避免 .txt · txt.txt） */
function subtitleFor(t, extFile) {
  const ext = '.' + (t.ext || '');
  if (!extFile) return ext + ' · 空文件（内置生成）';
  const stem = extFile.replace(/\.[^.]+$/, '');
  const redundant = extFile.toLowerCase() === (t.ext || '').toLowerCase() + '.' + (t.ext || '').toLowerCase();
  return ext + (redundant ? '' : ' · ' + extFile);
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function escapeAttr(s) { return escapeHtml(s); }

// ── 初始化 ───────────────────────────────────────────
(async function init() {
  config = await S.readConfig();
  // 兼容旧配置缺字段的情况
  config.extras = config.extras || {};
  config.templates = config.templates || [];
  config.editors = config.editors || [];
  config.terminals = config.terminals || [];
  config.folders = config.folders || [];

  bindGeneral();
  const paths = await S.paths();
  $('path-config').textContent = paths.config;
  $('path-templates').textContent = paths.templates;
  $('path-host').textContent = paths.host;

  await refreshStatus();
  show('general');
})();