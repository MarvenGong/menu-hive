'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, nativeImage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { spawn, execFile } = require('node:child_process');

const cfg = require('./config');
const tpl = require('./templates');
const apps = require('./apps');
const extState = require('./extension-state');
const icons = require('./icons');

const ICON_DIR = path.join(__dirname, '..', '..', 'resources', 'icons');
let settingsWin = null;
let createWin = null;
let pendingRequest = null;

// 单实例：Finder 通过 superrightclick:// 唤起时不要开第二个进程
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

app.setName('MenuHive');

// 把 Electron 的缓存/锁文件隔离到子目录，避免污染与扩展共享的配置目录。
// 必须在创建任何窗口、发起任何网络/存储请求之前设置。
const APP_DATA_DIR = path.join(cfg.SUPPORT_DIR, 'AppData');
fs.mkdirSync(APP_DATA_DIR, { recursive: true });
app.setPath('userData', APP_DATA_DIR);

function iconFile() {
  const p = path.join(ICON_DIR, 'AppIcon.png');
  return fs.existsSync(p) ? nativeImage.createFromPath(p) : undefined;
}

function createSettingsWindow(section) {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    if (section) settingsWin.webContents.send('navigate', section);
    return settingsWin;
  }
  settingsWin = new BrowserWindow({
    width: 1080,
    height: 720,
    minWidth: 860,
    minHeight: 600,
    title: 'MenuHive',
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#f5f5f7',
    icon: iconFile(),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'settings-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  settingsWin.loadFile(path.join(__dirname, '..', 'renderer', 'settings.html'));
  settingsWin.on('closed', () => { settingsWin = null; });
  if (section) {
    settingsWin.webContents.once('did-finish-load', () => settingsWin.webContents.send('navigate', section));
  }
  return settingsWin;
}

function createNewFileWindow(dir) {
  if (createWin && !createWin.isDestroyed()) {
    createWin.show();
    createWin.focus();
    if (dir) createWin.webContents.send('target-dir', dir);
    return createWin;
  }
  createWin = new BrowserWindow({
    width: 560,
    height: 420,
    resizable: false,
    title: '新建文件',
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#ffffff',
    alwaysOnTop: true,
    icon: iconFile(),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'create-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  createWin.loadFile(path.join(__dirname, '..', 'renderer', 'create.html'), {
    query: { dir: dir || app.getPath('desktop') },
  });
  createWin.on('closed', () => { createWin = null; });
  return createWin;
}

/** 解析 superrightclick:// 请求 */
function handleDeepLink(url) {
  try {
    const u = new URL(url);
    const host = u.hostname; // new-file / settings / toggle-hidden
    const q = u.searchParams;
    if (host === 'new-file') {
      pendingRequest = { type: 'new-file', dir: q.get('dir') };
    } else if (host === 'settings') {
      pendingRequest = { type: 'settings', section: q.get('section') };
    } else if (host === 'toggle-hidden') {
      applyHiddenFiles(q.get('show') === '1');
      return;
    }
  } catch {}
  flushPending();
}

// ── 显示/隐藏隐藏文件 ─────────────────────────────────
// Finder 扩展运行在沙箱内，不能执行 defaults/killall，
// 所以由它发 URL scheme 过来，这里落地执行，并把状态写回给扩展读。
const HIDDEN_STATE_FILE = path.join(cfg.SUPPORT_DIR, 'finder-hidden.json');

function writeHiddenState(showAll) {
  try {
    fs.mkdirSync(cfg.SUPPORT_DIR, { recursive: true });
    fs.writeFileSync(HIDDEN_STATE_FILE, JSON.stringify({ showAll, at: Date.now() }));
  } catch {}
}

function applyHiddenFiles(show) {
  execFile('/usr/bin/defaults', ['write', 'com.apple.finder', 'AppleShowAllFiles', show ? '1' : '0'], (err) => {
    if (err) return;
    writeHiddenState(!!show);
    execFile('/usr/bin/killall', ['Finder'], () => {});
  });
}

/** 启动时把真实值同步给扩展，避免扩展侧读到过期状态 */
function syncHiddenState() {
  execFile('/usr/bin/defaults', ['read', 'com.apple.finder', 'AppleShowAllFiles'], (err, stdout) => {
    if (err) return;
    const v = String(stdout).trim().toLowerCase();
    writeHiddenState(v === '1' || v === 'true' || v === 'yes');
  });
}

function flushPending() {
  if (!pendingRequest || !app.isReady()) return;
  const req = pendingRequest;
  pendingRequest = null;
  if (req.type === 'new-file') createNewFileWindow(req.dir);
  else createSettingsWindow(req.section);
}

app.on('open-url', (event, url) => {
  event.preventDefault();
  handleDeepLink(url);
});

app.on('second-instance', (_e, argv) => {
  const hit = argv.find((a) => a.startsWith('superrightclick://'));
  const fi = argv.indexOf('--new-file');
  const hi = argv.indexOf('--toggle-hidden');
  if (hit) handleDeepLink(hit);
  else if (fi >= 0) createNewFileWindow(argv[fi + 1]);
  else if (hi >= 0) applyHiddenFiles(argv[hi + 1] === '1');
  else createSettingsWindow();
});

// ── IPC：配置 ─────────────────────────────────────────
ipcMain.handle('config:read', () => cfg.readConfig());
ipcMain.handle('config:write', (_e, next) => cfg.writeConfig(next));

// ── IPC：模板 ─────────────────────────────────────────
ipcMain.handle('templates:list', () => ({
  user: tpl.listUserTemplates(),
  builtin: tpl.listBuiltin(),
  dir: cfg.TEMPLATE_DIR,
}));
ipcMain.handle('templates:sync', () => tpl.syncBuiltinTemplates());

// 取模板文件的系统图标（真实图标，而不是硬编码资源路径）
ipcMain.handle('templates:icons', async () => {
  const out = {};
  for (const t of tpl.listUserTemplates()) {
    try {
      const img = await app.getFileIcon(t.path, { size: 'small' });
      if (!img.isEmpty()) out[t.file] = img.toDataURL();
    } catch {}
  }
  return out;
});
ipcMain.handle('templates:openDir', async () => {
  cfg.ensureDirs();
  tpl.syncBuiltinTemplates();
  await shell.openPath(cfg.TEMPLATE_DIR);
  return cfg.TEMPLATE_DIR;
});
ipcMain.handle('templates:import', async () => {
  const r = await dialog.showOpenDialog({
    title: '选择作为模板的文件',
    properties: ['openFile'],
    message: '选中的文件会被复制到模板目录，之后可在右键菜单中直接创建',
  });
  if (r.canceled || !r.filePaths.length) return null;
  cfg.ensureDirs();
  const copied = [];
  for (const p of r.filePaths) {
    const target = path.join(cfg.TEMPLATE_DIR, path.basename(p));
    fs.copyFileSync(p, target);
    copied.push(path.basename(p));
  }
  return copied;
});
ipcMain.handle('templates:remove', (_e, file) => {
  const p = path.join(cfg.TEMPLATE_DIR, path.basename(file));
  if (fs.existsSync(p)) fs.unlinkSync(p);
  return true;
});

// ── IPC：新建文件 ──────────────────────────────────────
ipcMain.handle('file:create', (_e, payload) => {
  const res = tpl.createFile(payload);
  // 创建成功才回报，失败抛出由界面显示
  return res;
});
ipcMain.handle('file:reveal', (_e, p) => { shell.showItemInFolder(p); });
ipcMain.handle('file:open', (_e, p) => { shell.openPath(p); });
ipcMain.handle('file:pickDir', async (_e, current) => {
  const r = await dialog.showOpenDialog({ title: '选择目标目录', properties: ['openDirectory'], defaultPath: current });
  return r.canceled ? null : r.filePaths[0];
});

// ── IPC：扩展状态 ──────────────────────────────────────
ipcMain.handle('ext:state', () => extState.getState());
ipcMain.handle('ext:enable', async () => {
  const r = await extState.tryEnable();
  return { ...r, state: await extState.getState() };
});
ipcMain.handle('ext:openSettings', async () => {
  await shell.openExternal('x-apple.systempreferences:com.apple.ExtensionsPreferences?extensionPointIdentifier=com.apple.FinderSync');
});
ipcMain.handle('ext:restartFinder', async () => {
  await extState.restartFinder();
  return true;
});
ipcMain.handle('ext:launchHost', async () => {
  if (!fs.existsSync(cfg.HOST_APP)) throw new Error('宿主未安装，请先点「安装扩展」');
  spawn('/usr/bin/open', [cfg.HOST_APP], { detached: true }).unref();
  return true;
});
ipcMain.handle('ext:install', async () => {
  // 已安装则只重新注册；未安装则提示用安装脚本（避免主程序自我复制出错）
  if (!fs.existsSync(cfg.HOST_APP)) {
    throw new Error('主程序尚未安装到 /Applications，请在项目目录执行 npm run install:app');
  }
  const r = await extState.tryEnable();
  return { ...r, state: await extState.getState() };
});

// ── IPC：应用发现 ──────────────────────────────────────
ipcMain.handle('apps:detect', () => apps.detect());
ipcMain.handle('apps:pick', async () => {
  const r = await dialog.showOpenDialog({
    title: '选择应用程序',
    defaultPath: '/Applications',
    properties: ['openFile'],
    filters: [{ name: '应用', extensions: ['app'] }],
  });
  if (r.canceled || !r.filePaths.length) return null;
  const p = r.filePaths[0];
  const appPath = p.endsWith('.app') ? p : path.join(p);
  return apps.describeApp(appPath);
});

ipcMain.handle('file:iconFor', async (_e, p) => {
  // .app 走 icns 解析拿真实图标（getFileIcon 在部分环境下只返回通用图标）
  if (typeof p === 'string' && p.endsWith('.app')) {
    const real = icons.appIconDataUrl(p);
    if (real) return real;
  }
  try {
    const img = await app.getFileIcon(p, { size: 'normal' });
    return img.isEmpty() ? null : img.toDataURL();
  } catch { return null; }
});

ipcMain.handle('shell:openExternal', (_e, u) => shell.openExternal(u));
ipcMain.handle('app:paths', () => ({
  support: cfg.SUPPORT_DIR,
  config: cfg.CONFIG_FILE,
  templates: cfg.TEMPLATE_DIR,
  host: cfg.HOST_APP,
}));
ipcMain.handle('app:openSupport', async () => { await shell.openPath(cfg.SUPPORT_DIR); });

// ── 生命周期 ───────────────────────────────────────────
app.whenReady().then(() => {
  cfg.ensureDirs();
  tpl.syncBuiltinTemplates();
  syncHiddenState();
  // 以 GUI 进程身份登记扩展：命令行里 pluginkit -a 会被沙箱静默吞掉，插件永远进不了 pkd
  extState.ensureRegistered().catch(() => {});
  // 排查开关：支持环境变量或标记文件（GUI 进程拿不到终端环境变量时用标记文件）
  const diagMarker = path.join(cfg.SUPPORT_DIR, '.diagnose');
  if (process.env.SR_DIAGNOSE === '1' || fs.existsSync(diagMarker)) {
    try { fs.unlinkSync(diagMarker); } catch {}
    extState.diagnose().catch(() => {});
  }
  if (backgroundOnly) {
    // 只是替扩展执行一次开关动作，不留窗口、不打扰用户
    setTimeout(() => app.quit(), 1200);
    return;
  }
  if (!pendingRequest) createSettingsWindow();
  else flushPending();
});

// Finder 传参进来时（冷启动 argv）：URL scheme 或 --new-file <dir> / --toggle-hidden <0|1>
const argvUrl = process.argv.find((a) => a.startsWith('superrightclick://'));
const flagIdx = process.argv.indexOf('--new-file');
const toggleIdx = process.argv.indexOf('--toggle-hidden');
let backgroundOnly = false;
if (argvUrl) {
  handleDeepLink(argvUrl);
} else if (flagIdx >= 0) {
  const dir = process.argv[flagIdx + 1];
  pendingRequest = { type: 'new-file', dir: dir && dir.startsWith('/') ? dir : app.getPath('desktop') };
} else if (toggleIdx >= 0) {
  backgroundOnly = true;
  applyHiddenFiles(process.argv[toggleIdx + 1] === '1');
}

app.on('window-all-closed', () => {
  // 主程序关掉不影响右键扩展（扩展由系统托管），直接退出进程即可
  app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createSettingsWindow();
});