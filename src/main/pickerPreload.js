const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pickerApi', {
  onInit: (cb) => {
    const fn = (_e, payload) => cb(payload);
    ipcRenderer.on('picker:init', fn);
    return () => ipcRenderer.removeListener('picker:init', fn);
  },
  submitResult: (result) => ipcRenderer.send('picker:submit', result),
  cancel: () => ipcRenderer.send('picker:cancel'),
});
