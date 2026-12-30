'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('SRC', {
  listTemplates: () => ipcRenderer.invoke('templates:list'),
  readConfig: () => ipcRenderer.invoke('config:read'),
  create: (payload) => ipcRenderer.invoke('file:create', payload),
  reveal: (p) => ipcRenderer.invoke('file:reveal', p),
  open: (p) => ipcRenderer.invoke('file:open', p),
  pickDir: (cur) => ipcRenderer.invoke('file:pickDir', cur),
  onTargetDir: (cb) => ipcRenderer.on('target-dir', (_e, d) => cb(d)),
});
