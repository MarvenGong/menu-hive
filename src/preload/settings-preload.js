'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('SRC', {
  // 配置
  readConfig: () => ipcRenderer.invoke('config:read'),
  writeConfig: (c) => ipcRenderer.invoke('config:write', c),

  // 模板
  listTemplates: () => ipcRenderer.invoke('templates:list'),
  openTemplateDir: () => ipcRenderer.invoke('templates:openDir'),
  importTemplates: () => ipcRenderer.invoke('templates:import'),
  removeTemplate: (f) => ipcRenderer.invoke('templates:remove', f),
  templateIcons: () => ipcRenderer.invoke('templates:icons'),
  iconFor: (p) => ipcRenderer.invoke('file:iconFor', p),

  // 扩展状态
  extState: () => ipcRenderer.invoke('ext:state'),
  extEnable: () => ipcRenderer.invoke('ext:enable'),
  extInstall: () => ipcRenderer.invoke('ext:install'),
  extOpenSettings: () => ipcRenderer.invoke('ext:openSettings'),
  extRestartFinder: () => ipcRenderer.invoke('ext:restartFinder'),
  extLaunchHost: () => ipcRenderer.invoke('ext:launchHost'),

  // 应用发现
  detectApps: () => ipcRenderer.invoke('apps:detect'),
  pickApp: () => ipcRenderer.invoke('apps:pick'),

  // 杂项
  paths: () => ipcRenderer.invoke('app:paths'),
  openSupport: () => ipcRenderer.invoke('app:openSupport'),
  onNavigate: (cb) => ipcRenderer.on('navigate', (_e, s) => cb(s)),
});