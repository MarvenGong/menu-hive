'use strict';
const fs = require('node:fs');
const path = require('node:path');

/** 常见编辑器/终端候选，用于「自动发现」已有安装 */
const CANDIDATES = {
  editors: [
    ['Visual Studio Code', '/Applications/Visual Studio Code.app'],
    ['Visual Studio Code - Insiders', '/Applications/Visual Studio Code - Insiders.app'],
    ['Cursor', '/Applications/Cursor.app'],
    ['IntelliJ IDEA', '/Applications/IntelliJ IDEA.app'],
    ['WebStorm', '/Applications/WebStorm.app'],
    ['GoLand', '/Applications/GoLand.app'],
    ['PyCharm', '/Applications/PyCharm.app'],
    ['PhpStorm', '/Applications/PhpStorm.app'],
    ['Android Studio', '/Applications/Android Studio.app'],
    ['HBuilderX', '/Applications/HBuilderX.app'],
    ['Sublime Text', '/Applications/Sublime Text.app'],
    ['Sublime Merge', '/Applications/Sublime Merge.app'],
    ['Nova', '/Applications/Nova.app'],
    ['Zed', '/Applications/Zed.app'],
    ['Warp', '/Applications/Warp.app'],
    ['iTerm', '/Applications/iTerm.app'],
    ['Obsidian', '/Applications/Obsidian.app'],
    ['Typora', '/Applications/Typora.app'],
    ['MarkText', '/Applications/MarkText.app'],
    ['Xcode', '/Applications/Xcode.app'],
  ],
  terminals: [
    ['Terminal', '/System/Applications/Utilities/Terminal.app'],
    ['iTerm', '/Applications/iTerm.app'],
    ['Warp', '/Applications/Warp.app'],
    ['WezTerm', '/Applications/WezTerm.app'],
    ['kitty', '/Applications/kitty.app'],
  ],
  office: [
    ['Microsoft Word', '/Applications/Microsoft Word.app'],
    ['Microsoft Excel', '/Applications/Microsoft Excel.app'],
    ['Microsoft PowerPoint', '/Applications/Microsoft PowerPoint.app'],
    ['WPS Office', '/Applications/wpsoffice.app'],
    ['Pages', '/Applications/Pages.app'],
    ['Numbers', '/Applications/Numbers.app'],
    ['Keynote', '/Applications/Keynote.app'],
    ['Adobe Illustrator', '/Applications/Adobe Illustrator 2023/Adobe Illustrator.app'],
    ['Adobe Photoshop', '/Applications/Adobe Photoshop 2023/Adobe Photoshop 2023.app'],
  ],
};

function detect() {
  const out = {};
  for (const [k, list] of Object.entries(CANDIDATES)) {
    out[k] = list
      .filter(([, p]) => fs.existsSync(p))
      .map(([name, p]) => ({ name, path: p }));
  }
  return out;
}

/** 从 app 路径反查 bundle id 与可读名称，供用户手工添加时使用 */
function describeApp(appPath) {
  const plist = path.join(appPath, 'Contents', 'Info.plist');
  if (!fs.existsSync(plist)) return null;
  const { execFileSync } = require('node:child_process');
  try {
    const raw = execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', plist], { encoding: 'utf8' });
    const j = JSON.parse(raw);
    return {
      path: appPath,
      name: j.CFBundleDisplayName || j.CFBundleName || path.basename(appPath, '.app'),
      bundleId: j.CFBundleIdentifier || '',
    };
  } catch {
    return { path: appPath, name: path.basename(appPath, '.app'), bundleId: '' };
  }
}

module.exports = { detect, describeApp };
