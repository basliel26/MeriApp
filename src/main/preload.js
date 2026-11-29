const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('meriApi', {
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  getPreferences: () => ipcRenderer.invoke('prefs:get'),
  savePreferences: (partial) => ipcRenderer.invoke('prefs:save', partial),

  listGuides: () => ipcRenderer.invoke('guides:list'),
  createGuide: (payload) => ipcRenderer.invoke('guides:create', payload),
  getGuide: (guideId) => ipcRenderer.invoke('guides:get', guideId),
  saveGuide: (guide) => ipcRenderer.invoke('guides:save', guide),
  duplicateGuide: (guideId) => ipcRenderer.invoke('guides:duplicate', guideId),
  deleteGuide: (guideId) => ipcRenderer.invoke('guides:delete', guideId),

  getStepImageDataUrl: (guideId, imageFile) => ipcRenderer.invoke('guides:image-data-url', { guideId, imageFile }),
  importImagesAsSteps: (guideId) => ipcRenderer.invoke('guides:import-images', guideId),

  startRecording: (payload) => ipcRenderer.invoke('record:start', payload),
  pauseRecording: () => ipcRenderer.invoke('record:pause'),
  resumeRecording: () => ipcRenderer.invoke('record:resume'),
  stopRecording: () => ipcRenderer.invoke('record:stop'),
  undoLastStep: () => ipcRenderer.invoke('record:undo-last'),
  takeManualSnap: (title) => ipcRenderer.invoke('record:snap', title),
  getRecordingState: () => ipcRenderer.invoke('record:state'),
  listOpenWindows: () => ipcRenderer.invoke('capture:list-windows'),
  pickCaptureTarget: (mode) => ipcRenderer.invoke('capture:pick-target', mode),
  scanGuidePii: (payload) => ipcRenderer.invoke('pii:scan-guide', payload),
  applyGuideRedactions: (payload) => ipcRenderer.invoke('pii:apply-redactions', payload),

  previewInteractiveHtml: (payload) => ipcRenderer.invoke('export:preview-html', payload),
  exportGuide: (payload) => ipcRenderer.invoke('export:run', payload),
  openPathInExplorer: (filePath) => ipcRenderer.invoke('shell:reveal', filePath),
  openFileExternally: (filePath) => ipcRenderer.invoke('shell:open', filePath),

  onRecordingState: (cb) => subscribe('record:state-changed', cb),
  onRecordingStarted: (cb) => subscribe('record:session-started', cb),
  onStepCaptured: (cb) => subscribe('record:step-added', cb),
  onStepUpgraded: (cb) => subscribe('record:step-upgraded', cb),
  onStepRemoved: (cb) => subscribe('record:step-removed', cb),
  onOpenGuideRequest: (cb) => subscribe('app:open-guide', cb),
  onCaptureError: (cb) => subscribe('record:error', cb),

  // Used by hidden/renderer export worker to composite annotated screenshots cleanly via HTML5 canvas
  onBakeImageJob: (cb) => subscribe('worker:bake-image', cb),
  sendBakeImageResult: (jobId, result) => ipcRenderer.send(`worker:bake-result:${jobId}`, result),
});
