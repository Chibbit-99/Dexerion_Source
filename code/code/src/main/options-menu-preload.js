'use strict';
// The options surface can't invoke any browser/AI IPC directly.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('dexOptions', {
  choose: action => ipcRenderer.send('dex:options-menu-choice', action),
});
