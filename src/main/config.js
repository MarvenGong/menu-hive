'use strict';
/**
 * 配置读写层：Electron 主程序与原生 Finder 扩展的唯一契约。
 * 原生扩展每次右键都会实时读这个 JSON，所以这里写完立刻生效，无需重启 Finder。
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SUPPORT_DIR = path.join(os.homedir(), 'Library', 'Application Support', 'SuperRightClick');
const CONFIG_FILE = path.join(SUPPORT_DIR, 'config.json');
const TEMPLATE_DIR = path.join(SUPPORT_DIR, 'Templates');

const EXT_BUNDLE_ID = 'com.gongminghua.superrightclick.host.extension';
// 扩展内嵌在主程序自身的 PlugIns 里，因此「宿主」就是主程序
const HOST_APP = '/Applications/MenuHive.app';
const APPEX_PATH = HOST_APP + '/Contents/PlugIns/SuperRightClickExtension.appex';

function ensureDirs() {
  for (const d of [SUPPORT_DIR, TEMPLATE_DIR]) {
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  }
}

function defaultConfig() {
  const resDefault = path.join(__dirname, '..', '..', 'resources', 'default-config.json');
  return JSON.parse(fs.readFileSync(resDefault, 'utf8'));
}

function readConfig() {
  ensureDirs();
  if (!fs.existsSync(CONFIG_FILE)) {
    const cfg = defaultConfig();
    writeConfig(cfg);
    return cfg;
  }
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch (e) {
    // 配置损坏时不要静默吞掉，备份后回落到默认值
    const bak = CONFIG_FILE + '.broken-' + Date.now();
    try { fs.copyFileSync(CONFIG_FILE, bak); } catch {}
    const cfg = defaultConfig();
    writeConfig(cfg);
    return cfg;
  }
}

function writeConfig(cfg) {
  ensureDirs();
  const tmp = CONFIG_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), 'utf8');
  fs.renameSync(tmp, CONFIG_FILE); // 原子写入，避免扩展读到半个 JSON
  return cfg;
}

module.exports = {
  SUPPORT_DIR, CONFIG_FILE, TEMPLATE_DIR, EXT_BUNDLE_ID, HOST_APP, APPEX_PATH,
  ensureDirs, defaultConfig, readConfig, writeConfig,
};