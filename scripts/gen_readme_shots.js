'use strict';
/**
 * 生成 README 用的功能截图（离线渲染 docs/screenshots/src/*.html → PNG）。
 *
 * 为什么不用系统截屏：Finder 右键菜单需要辅助功能权限才能自动触发，且窗口尺寸不稳定；
 * 这里用 Electron 离屏渲染复刻页面，尺寸固定、可重复生成、不依赖当前桌面状态。
 *
 * 用法：npx electron scripts/gen_readme_shots.js
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs', 'screenshots');
const SRC_DIR = path.join(OUT_DIR, 'src');

const SHOTS = [
  { html: 'context-menu.html', png: 'context-menu.png', width: 1100, height: 680 },
  { html: 'new-file.html', png: 'new-file-window.png', width: 560, height: 440 },
  { html: 'settings.html', png: 'settings.png', width: 1080, height: 720 },
];

// 尺寸按 CSS 像素 1:1 出图即可：README 渲染宽度约 800px，1100px 的图已足够清晰
// 默认「所有窗口关闭即退出」会打断逐张截图，这里关掉默认退出行为
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const s of SHOTS) {
    const win = new BrowserWindow({
      width: s.width,
      height: s.height,
      useContentSize: true,
      show: false,
      frame: false,
      backgroundColor: '#ffffff',
      webPreferences: { offscreen: true, contextIsolation: true, nodeIntegration: false },
    });
    const file = path.join(SRC_DIR, s.html);
    await win.loadFile(file);
    // 给字体与布局一点时间落定，避免截到半渲染帧
    await new Promise((r) => setTimeout(r, 700));
    const img = await win.webContents.capturePage();
    const size = img.getSize();
    const out = path.join(OUT_DIR, s.png);
    fs.writeFileSync(out, img.toPNG());
    console.log(`  ${s.png}  ${size.width}x${size.height}  ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
    win.destroy();
    // 连续销毁/新建离屏窗口时偶发 ERR_FAILED，留一点间隔让渲染进程回收
    await new Promise((r) => setTimeout(r, 400));
  }
  app.quit();
}).catch((e) => {
  console.error(e);
  app.quit();
  process.exitCode = 1;
});
