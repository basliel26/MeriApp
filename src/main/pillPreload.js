const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('pillApi', {
  getState: () => ipcRenderer.invoke('record:state'),
  pause: () => ipcRenderer.invoke('record:pause'),
  resume: () => ipcRenderer.invoke('record:resume'),
  stop: () => ipcRenderer.invoke('record:stop'),
  snap: () => ipcRenderer.invoke('record:snap', 'Manual snapshot'),
  undoLast: () => ipcRenderer.invoke('record:undo-last'),
  focusStudio: () => ipcRenderer.invoke('window:focus-main'),
  onStateChanged: (cb) => subscribe('record:state-changed', cb),
});
