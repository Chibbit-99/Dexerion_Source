'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// This preload is only attached to the private chrome, never a website.
contextBridge.exposeInMainWorld('dexPrivate', {
  command: (name, value) => ipcRenderer.invoke('dex-private:command', name, value),
  onState: listener => ipcRenderer.on('dex-private:state', (_event, data) => listener(data)),
  onFocus: listener => ipcRenderer.on('dex-private:focus', () => listener()),
});
