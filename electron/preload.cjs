const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kromaDesktop', {
  isElectron: true,
  platform: process.platform,
  saveBinaryFile: (payload) => ipcRenderer.invoke('kroma:save-binary', payload),
  saveTextFile: (payload) => ipcRenderer.invoke('kroma:save-text', payload),
  openPatchFile: () => ipcRenderer.invoke('kroma:open-patch'),
});
