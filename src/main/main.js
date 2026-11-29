const { app, BrowserWindow, ipcMain, dialog, globalShortcut, shell, screen, Tray, Menu, nativeImage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { GuideStore, createId } = require('./store');
const { CaptureService, readWindowHwndNumber } = require('./captureService');
const { detectPiiInOcrLines, filterOutAlreadyRedacted, applyPiiRedactionsToGuide } = require('./piiScanner');
const { buildInteractiveHtml } = require('./exports/htmlExporter');
const { exportMarkdownBundle } = require('./exports/markdownExporter');
const { buildPrintHtmlForPdf } = require('./exports/pdfExporter');
const { buildDocxBuffer } = require('./exports/docxExporter');

let mainWindow = null;
let pillWindow = null;
let pickerWindow = null;
let tray = null;
let isQuitting = false;
let store = null;
let captureService = null;

const recordingState = {
  status: 'idle', // 'idle' | 'recording' | 'paused'
  guideId: null,
  captureMode: 'monitor',
  stepCount: 0,
  lastStepTitle: '',
  startedAt: null,
};

function isDevRenderer() {
  return Boolean(process.env.MERI_DEV_URL);
}

function getMainRendererUrl() {
  if (process.env.MERI_DEV_URL) {
    return process.env.MERI_DEV_URL;
  }
  return path.join(__dirname, '..', '..', 'dist-renderer', 'index.html');
}

function getPillRendererUrl() {
  if (process.env.MERI_DEV_URL) {
    return `${process.env.MERI_DEV_URL.replace(/\/$/, '')}/pill.html`;
  }
  return path.join(__dirname, '..', '..', 'dist-renderer', 'pill.html');
}

function getPickerRendererUrl() {
  if (process.env.MERI_DEV_URL) {
    return `${process.env.MERI_DEV_URL.replace(/\/$/, '')}/picker.html`;
  }
  return path.join(__dirname, '..', '..', 'dist-renderer', 'picker.html');
}

function getIconPath() {
  return path.join(__dirname, '..', '..', 'assets', 'meriapp.ico');
}

function getTrayIconPath() {
  const pngPath = path.join(__dirname, '..', '..', 'assets', 'meriapp.png');
  return fs.existsSync(pngPath) ? pngPath : getIconPath();
}

function broadcastState() {
  const snapshot = { ...recordingState };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('record:state-changed', snapshot);
  }
  if (pillWindow && !pillWindow.isDestroyed()) {
    pillWindow.webContents.send('record:state-changed', snapshot);
  }
  updateTrayMenu();
}

async function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    title: 'MeriApp',
    icon: getIconPath(),
    backgroundColor: '#0b1020',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  if (isDevRenderer()) {
    await mainWindow.loadURL(getMainRendererUrl());
  } else {
    await mainWindow.loadFile(getMainRendererUrl());
  }

  mainWindow.on('close', (e) => {
    if (!isQuitting && store && store.loadPreferences().minimizeToTray && recordingState.status === 'idle') {
      e.preventDefault();
      mainWindow.hide();
      return;
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    if (pillWindow && !pillWindow.isDestroyed()) {
      pillWindow.close();
    }
    if (pickerWindow && !pickerWindow.isDestroyed()) {
      pickerWindow.close();
    }
  });
}

function focusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return createMainWindow();
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  return Promise.resolve();
}

function updateTrayMenu() {
  if (!tray || tray.isDestroyed() || !store) return;

  const recentGuides = store.listGuides().slice(0, 6);
  const recentSubmenu = recentGuides.length
    ? recentGuides.map((g) => ({
        label: `${g.title} (${g.stepCount})`,
        click: async () => {
          await focusMainWindow();
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('app:open-guide', g.id);
          }
        },
      }))
    : [{ label: 'No guides yet', enabled: false }];

  const isActive = recordingState.status !== 'idle';
  const template = isActive
    ? [
        { label: `Recording (${recordingState.stepCount} steps)`, enabled: false },
        {
          label: recordingState.status === 'paused' ? 'Resume Recording' : 'Pause Recording',
          click: () => {
            if (recordingState.status === 'paused') {
              recordingState.status = 'recording';
              captureService.resumeRecording();
            } else {
              recordingState.status = 'paused';
              captureService.pauseRecording();
            }
            broadcastState();
          },
        },
        {
          label: 'Take Manual Snapshot',
          click: () => captureService.takeManualSnap('Manual snapshot'),
        },
        {
          label: 'Stop & Edit Guide',
          click: () => stopRecordingSession(),
        },
        { type: 'separator' },
        { label: 'Quit MeriApp', click: () => { isQuitting = true; app.quit(); } },
      ]
    : [
        {
          label: 'Record Full Monitor',
          click: () => startRecordingSession({ captureMode: 'monitor' }),
        },
        {
          label: 'Record Active Window',
          click: () => startRecordingSession({ captureMode: 'window' }),
        },
        {
          label: 'Pick Specific Window...',
          click: async () => {
            const picked = await openInteractivePicker('window');
            if (!picked.canceled && picked.hwnd) {
              await startRecordingSession({
                captureMode: 'locked_window',
                targetHwnd: picked.hwnd,
                title: picked.title ? `${picked.friendlyApp || picked.processName}: ${picked.title}` : '',
              });
            }
          },
        },
        {
          label: 'Record Screen Region...',
          click: async () => {
            const picked = await openInteractivePicker('region');
            if (!picked.canceled && picked.region) {
              await startRecordingSession({
                captureMode: 'region',
                captureRegion: picked.region,
              });
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Open MeriApp Studio',
          click: () => focusMainWindow(),
        },
        {
          label: 'Recent Guides',
          submenu: recentSubmenu,
        },
        { type: 'separator' },
        {
          label: 'Quit MeriApp',
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ];

  tray.setContextMenu(Menu.buildFromTemplate(template));
  tray.setToolTip(
    isActive
      ? `MeriApp — ${recordingState.status === 'paused' ? 'Paused' : 'Recording'} (${recordingState.stepCount} steps)`
      : 'MeriApp — Offline Guide & Interactive Demo Studio'
  );
}

function createSystemTray() {
  if (tray) return tray;
  try {
    const icon = nativeImage.createFromPath(getTrayIconPath());
    tray = new Tray(icon.isEmpty() ? getIconPath() : icon.resize({ width: 16, height: 16 }));
    tray.on('double-click', () => focusMainWindow());
    updateTrayMenu();
  } catch {
    tray = null;
  }
  return tray;
}

async function ensurePillWindow() {
  if (pillWindow && !pillWindow.isDestroyed()) {
    pillWindow.showInactive();
    return pillWindow;
  }

  const display = screen.getPrimaryDisplay();
  const area = display.workArea;
  const pillW = 472;
  const pillH = 62;
  const x = Math.round(area.x + (area.width - pillW) / 2);
  const y = Math.round(area.y + area.height - pillH - 18);

  pillWindow = new BrowserWindow({
    width: pillW,
    height: pillH,
    x,
    y,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    focusable: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'pillPreload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  pillWindow.setAlwaysOnTop(true, 'screen-saver');

  if (isDevRenderer()) {
    await pillWindow.loadURL(getPillRendererUrl());
  } else {
    await pillWindow.loadFile(getPillRendererUrl());
  }

  // Exclude the floating pill from Windows screen capture so it never photobombs steps!
  await captureService.excludeWindow(pillWindow);
  pillWindow.webContents.send('record:state-changed', { ...recordingState });

  pillWindow.on('closed', () => {
    pillWindow = null;
  });

  return pillWindow;
}

function hidePillWindow() {
  if (pillWindow && !pillWindow.isDestroyed()) {
    pillWindow.hide();
  }
}

function getIgnoredHwndsAndPids() {
  const pids = [process.pid];
  if (mainWindow && !mainWindow.isDestroyed()) {
    const pid = mainWindow.webContents.getOSProcessId();
    if (pid) pids.push(pid);
  }
  if (pillWindow && !pillWindow.isDestroyed()) {
    const pid = pillWindow.webContents.getOSProcessId();
    if (pid) pids.push(pid);
  }

  const hwnds = [];
  const mainHwnd = readWindowHwndNumber(mainWindow);
  const pillHwnd = readWindowHwndNumber(pillWindow);
  if (mainHwnd) hwnds.push(mainHwnd);
  if (pillHwnd) hwnds.push(pillHwnd);

  return {
    ignorePids: [...new Set(pids)],
    ignoreHwnds: [...new Set(hwnds)],
  };
}

async function bakeStepImagesWithChromium(guide, includeClickMarker) {
  const steps = Array.isArray(guide.steps) ? guide.steps.filter((s) => s.kind !== 'section' && !s.hidden) : [];
  const resultMap = {};
  if (steps.length === 0) return resultMap;

  const jobs = steps
    .map((step) => {
      const dataUrl = store.readImageAsDataUrl(guide.id, step.imageFile);
      return dataUrl ? { step, dataUrl } : null;
    })
    .filter(Boolean);

  if (jobs.length === 0) return resultMap;

  const workerWin = new BrowserWindow({
    show: false,
    width: 800,
    height: 600,
    webPreferences: {
      contextIsolation: false,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  try {
    await workerWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent('<!doctype html><html><body></body></html>')}`);

    for (const { step, dataUrl } of jobs) {
      const baked = await workerWin.webContents.executeJavaScript(
        `(${bakeSingleStepInBrowser.toString()})(${JSON.stringify(dataUrl)}, ${JSON.stringify(step)}, ${JSON.stringify(Boolean(includeClickMarker))})`,
        true
      );
      if (baked) {
        resultMap[step.id] = baked;
      }
    }
  } finally {
    if (!workerWin.isDestroyed()) {
      workerWin.close();
    }
  }

  return resultMap;
}

function bakeSingleStepInBrowser(dataUrl, step, includeClickMarker) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const crop = step.crop && typeof step.crop === 'object'
          ? {
              x: Math.max(0, Math.min(0.95, Number(step.crop.x) || 0)),
              y: Math.max(0, Math.min(0.95, Number(step.crop.y) || 0)),
              w: Math.max(0.05, Math.min(1, Number(step.crop.w) || 1)),
              h: Math.max(0.05, Math.min(1, Number(step.crop.h) || 1)),
            }
          : { x: 0, y: 0, w: 1, h: 1 };

        const sx = Math.round(crop.x * img.width);
        const sy = Math.round(crop.y * img.height);
        const sw = Math.max(1, Math.round(Math.min(1 - crop.x, crop.w) * img.width));
        const sh = Math.max(1, Math.round(Math.min(1 - crop.y, crop.h) * img.height));

        const canvas = document.createElement('canvas');
        canvas.width = sw;
        canvas.height = sh;
        const ctx = canvas.getContext('2d');

        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

        const toCropX = (nx) => ((nx * img.width) - sx);
        const toCropY = (ny) => ((ny * img.height) - sy);
        const toCropW = (nw) => (nw * img.width);
        const toCropH = (nh) => (nh * img.height);

        const anns = Array.isArray(step.annotations) ? step.annotations : [];
        for (const ann of anns) {
          if (ann.type === 'blur' || ann.type === 'pixelate' || ann.type === 'blackout') {
            const rx = Math.round(toCropX(ann.x));
            const ry = Math.round(toCropY(ann.y));
            const rw = Math.max(6, Math.round(toCropW(ann.w)));
            const rh = Math.max(6, Math.round(toCropH(ann.h)));
            if (rx + rw <= 0 || ry + rh <= 0 || rx >= sw || ry >= sh) continue;

            if (ann.type === 'blackout') {
              ctx.save();
              ctx.fillStyle = '#090d16';
              ctx.beginPath();
              ctx.roundRect ? ctx.roundRect(rx, ry, rw, rh, 6) : ctx.rect(rx, ry, rw, rh);
              ctx.fill();
              ctx.restore();
            } else if (ann.type === 'pixelate') {
              const sampleW = Math.max(4, Math.round(rw / 16));
              const sampleH = Math.max(4, Math.round(rh / 16));
              const mini = document.createElement('canvas');
              mini.width = sampleW;
              mini.height = sampleH;
              const mctx = mini.getContext('2d');
              mctx.drawImage(canvas, rx, ry, rw, rh, 0, 0, sampleW, sampleH);
              ctx.save();
              ctx.imageSmoothingEnabled = false;
              ctx.drawImage(mini, 0, 0, sampleW, sampleH, rx, ry, rw, rh);
              ctx.restore();
            } else {
              const scratch = document.createElement('canvas');
              scratch.width = rw;
              scratch.height = rh;
              const sctx = scratch.getContext('2d');
              sctx.filter = 'blur(16px)';
              sctx.drawImage(canvas, rx, ry, rw, rh, 0, 0, rw, rh);
              ctx.save();
              ctx.beginPath();
              ctx.rect(rx, ry, rw, rh);
              ctx.clip();
              ctx.drawImage(scratch, rx, ry, rw, rh);
              ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
              ctx.fillRect(rx, ry, rw, rh);
              ctx.restore();
            }
          } else if (ann.type === 'box') {
            const rx = toCropX(ann.x);
            const ry = toCropY(ann.y);
            const rw = toCropW(ann.w);
            const rh = toCropH(ann.h);
            ctx.save();
            ctx.strokeStyle = ann.color || '#f43f5e';
            ctx.lineWidth = Math.max(3, (ann.strokeWidth || 4) * (sw / 1200));
            ctx.fillStyle = 'rgba(244, 63, 94, 0.08)';
            ctx.beginPath();
            ctx.roundRect ? ctx.roundRect(rx, ry, rw, rh, 8) : ctx.rect(rx, ry, rw, rh);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          } else if (ann.type === 'arrow') {
            const x1 = toCropX(ann.x1);
            const y1 = toCropY(ann.y1);
            const x2 = toCropX(ann.x2);
            const y2 = toCropY(ann.y2);
            const color = ann.color || '#f43f5e';
            const lw = Math.max(3, (ann.strokeWidth || 5) * (sw / 1200));
            const headLen = Math.max(14, lw * 3.6);
            const angle = Math.atan2(y2 - y1, x2 - x1);

            ctx.save();
            ctx.strokeStyle = color;
            ctx.fillStyle = color;
            ctx.lineWidth = lw;
            ctx.lineCap = 'round';
            ctx.shadowColor = 'rgba(0,0,0,0.45)';
            ctx.shadowBlur = 6;

            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2 - Math.cos(angle) * (headLen * 0.55), y2 - Math.sin(angle) * (headLen * 0.55));
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(x2, y2);
            ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
            ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          } else if (ann.type === 'text') {
            const tx = toCropX(ann.x);
            const ty = toCropY(ann.y);
            const fontSize = Math.max(15, Math.round((ann.fontSize || 18) * (sw / 1280)));
            ctx.save();
            ctx.font = `700 ${fontSize}px "Segoe UI", sans-serif`;
            const label = String(ann.text || 'Note');
            const metrics = ctx.measureText(label);
            const padX = 10;
            const padY = 6;
            const boxW = metrics.width + padX * 2;
            const boxH = fontSize + padY * 2;
            ctx.fillStyle = ann.bgColor || '#0f172a';
            ctx.strokeStyle = ann.color || '#38bdf8';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect ? ctx.roundRect(tx, ty, boxW, boxH, 8) : ctx.rect(tx, ty, boxW, boxH);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#ffffff';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, tx + padX, ty + boxH / 2 + 1);
            ctx.restore();
          }
        }

        if (includeClickMarker && step.hasClick && step.hotspotMode !== 'none') {
          if (step.hotspotMode === 'box' && step.targetBox) {
            const bx = toCropX(step.targetBox.x);
            const by = toCropY(step.targetBox.y);
            const bw = toCropW(step.targetBox.w);
            const bh = toCropH(step.targetBox.h);
            ctx.save();
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = Math.max(3, sw / 380);
            ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
            ctx.beginPath();
            ctx.roundRect ? ctx.roundRect(bx, by, bw, bh, 8) : ctx.rect(bx, by, bw, bh);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          } else {
            const cx = toCropX(step.clickXRatio);
            const cy = toCropY(step.clickYRatio);
            const rOuter = Math.max(16, Math.round(sw * 0.015));
            const rInner = Math.max(6, Math.round(rOuter * 0.36));
            ctx.save();
            ctx.beginPath();
            ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
            ctx.fill();
            ctx.lineWidth = Math.max(3, Math.round(rOuter * 0.16));
            ctx.strokeStyle = '#38bdf8';
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(cx, cy, rInner, 0, Math.PI * 2);
            ctx.fillStyle = '#4f46e5';
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#ffffff';
            ctx.stroke();
            ctx.restore();
          }
        }

        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function acceleratorToNativeKey(accel) {
  if (!accel) return '';
  return String(accel)
    .replace(/CommandOrControl/gi, 'Ctrl')
    .replace(/CmdOrCtrl/gi, 'Ctrl')
    .replace(/Control/gi, 'Ctrl')
    .toUpperCase();
}

async function openInteractivePicker(mode = 'region') {
  if (pickerWindow && !pickerWindow.isDestroyed()) {
    pickerWindow.close();
  }

  const wasMainVisible = mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible();
  if (wasMainVisible && !mainWindow.isMinimized()) {
    mainWindow.minimize();
    await new Promise((r) => setTimeout(r, 180));
  }

  const targetDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const bounds = targetDisplay.bounds;

  let preWindows = [];
  if (mode === 'window') {
    const ignore = getIgnoredHwndsAndPids();
    try {
      preWindows = await captureService.listWindows(ignore);
    } catch {
      preWindows = [];
    }
  }

  return new Promise(async (resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      ipcMain.removeListener('picker:submit', onSubmit);
      ipcMain.removeListener('picker:cancel', onCancel);
      if (pickerWindow && !pickerWindow.isDestroyed()) {
        pickerWindow.close();
      }
      pickerWindow = null;
      resolve(val);
    };

    const onSubmit = async (_e, payload) => {
      if (!payload) return finish({ canceled: true });
      const winRef = pickerWindow;

      if (payload.kind === 'region') {
        const dipRect = {
          x: Math.round(bounds.x + payload.x),
          y: Math.round(bounds.y + payload.y),
          width: Math.round(payload.w),
          height: Math.round(payload.h),
        };
        const phys = winRef && !winRef.isDestroyed()
          ? screen.dipToScreenRect(winRef, dipRect)
          : dipRect;
        return finish({
          canceled: false,
          kind: 'region',
          region: { x: phys.x, y: phys.y, w: phys.width, h: phys.height },
        });
      }

      if (payload.kind === 'window') {
        const dipPt = {
          x: Math.round(bounds.x + (payload.clientX || 0)),
          y: Math.round(bounds.y + (payload.clientY || 0)),
        };
        const physPt = screen.dipToScreenPoint(dipPt);
        if (winRef && !winRef.isDestroyed()) {
          winRef.hide();
        }
        let hwnd = payload.hwnd || 0;
        let title = payload.title || '';
        let processName = payload.processName || '';
        let friendlyApp = '';
        try {
          const detected = await captureService.windowAt(physPt.x, physPt.y);
          if (detected && detected.hwnd) {
            hwnd = detected.hwnd;
            title = detected.title || title;
            processName = detected.processName || processName;
            friendlyApp = detected.friendlyApp || '';
          }
        } catch {
          // Use matched pre-fetched window info
        }
        return finish({
          canceled: !hwnd,
          kind: 'window',
          hwnd,
          title,
          processName,
          friendlyApp,
        });
      }

      finish({ canceled: true });
    };

    const onCancel = () => {
      if (wasMainVisible && mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
      }
      finish({ canceled: true });
    };

    ipcMain.once('picker:submit', onSubmit);
    ipcMain.once('picker:cancel', onCancel);

    pickerWindow = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      hasShadow: false,
      webPreferences: {
        preload: path.join(__dirname, 'pickerPreload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });

    pickerWindow.setAlwaysOnTop(true, 'screen-saver');

    if (isDevRenderer()) {
      await pickerWindow.loadURL(getPickerRendererUrl());
    } else {
      await pickerWindow.loadFile(getPickerRendererUrl());
    }

    await captureService.excludeWindow(pickerWindow);

    const mappedWindows = preWindows.map((w) => {
      const dip = screen.screenToDipRect(pickerWindow, {
        x: w.rect.x,
        y: w.rect.y,
        width: w.rect.w,
        height: w.rect.h,
      });
      return {
        ...w,
        localRect: {
          x: dip.x - bounds.x,
          y: dip.y - bounds.y,
          w: dip.width,
          h: dip.height,
        },
      };
    });

    pickerWindow.webContents.send('picker:init', { mode, windows: mappedWindows });
    pickerWindow.on('closed', () => finish({ canceled: true }));
  });
}

async function startRecordingSession({
  guideId,
  title,
  captureMode,
  targetHwnd,
  captureRegion,
  captureShortcuts,
  captureDoubleClicks,
  captureTypedFields,
  captureBrowserUrl,
  autoBlurPasswords,
}) {
  if (recordingState.status !== 'idle') {
    await stopRecordingSession();
  }

  const prefs = store.loadPreferences();
  const resolvedMode = captureMode || prefs.captureMode || 'monitor';

  let guide;
  if (guideId) {
    guide = store.getGuide(guideId);
  } else {
    guide = store.createGuide(title || `Recording ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, {
      author: prefs.authorName || '',
      settings: {
        captureMode: resolvedMode,
        captureShortcuts: captureShortcuts !== undefined ? captureShortcuts : prefs.captureShortcuts,
        captureDoubleClicks: captureDoubleClicks !== undefined ? captureDoubleClicks : prefs.captureDoubleClicks,
        autoBlurPasswords: autoBlurPasswords !== undefined ? autoBlurPasswords : prefs.autoBlurPasswords !== false,
      },
    });
  }

  recordingState.status = 'recording';
  recordingState.guideId = guide.id;
  recordingState.captureMode = resolvedMode;
  recordingState.stepCount = guide.steps.filter((s) => s.kind !== 'section').length;
  recordingState.lastStepTitle = '';
  recordingState.startedAt = new Date().toISOString();
  broadcastState();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('record:session-started', guide);
  }

  if (prefs.minimizeOnRecord && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.minimize();
  }

  await ensurePillWindow();
  const ignore = getIgnoredHwndsAndPids();
  const ignoreShortcuts = [
    acceleratorToNativeKey(prefs.hotkeyPauseResume),
    acceleratorToNativeKey(prefs.hotkeyManualSnap),
    acceleratorToNativeKey(prefs.hotkeyStop),
  ].filter(Boolean);

  await captureService.startRecording({
    outputDir: store.getImagesDir(guide.id),
    captureMode: resolvedMode,
    targetHwnd: targetHwnd || 0,
    captureRegion: captureRegion || null,
    captureShortcuts: captureShortcuts !== undefined ? captureShortcuts : guide.settings.captureShortcuts,
    captureDoubleClicks: captureDoubleClicks !== undefined ? captureDoubleClicks : guide.settings.captureDoubleClicks,
    captureTypedFields: captureTypedFields !== undefined ? captureTypedFields : prefs.captureTypedFields !== false,
    captureBrowserUrl: captureBrowserUrl !== undefined ? captureBrowserUrl : prefs.captureBrowserUrl !== false,
    ignoreShortcuts,
    ...ignore,
  });

  return { guide, state: { ...recordingState } };
}

async function stopRecordingSession() {
  if (recordingState.status === 'idle') return { guideId: null };
  await captureService.stopRecording();
  const finishedGuideId = recordingState.guideId;
  recordingState.status = 'idle';
  recordingState.guideId = null;
  recordingState.captureMode = 'monitor';
  recordingState.stepCount = 0;
  recordingState.lastStepTitle = '';
  recordingState.startedAt = null;
  broadcastState();
  hidePillWindow();

  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }

  return {
    guideId: finishedGuideId,
    guide: finishedGuideId ? store.getGuide(finishedGuideId) : null,
  };
}

function registerShortcuts(prefsOverride) {
  globalShortcut.unregisterAll();
  const prefs = prefsOverride || (store ? store.loadPreferences() : {});
  const pauseKey = prefs.hotkeyPauseResume || 'CommandOrControl+Shift+Space';
  const stopKey = prefs.hotkeyStop || 'CommandOrControl+Shift+S';
  const snapKey = prefs.hotkeyManualSnap || 'CommandOrControl+Shift+P';

  try {
    if (pauseKey) {
      globalShortcut.register(pauseKey, () => {
        if (recordingState.status === 'recording') {
          recordingState.status = 'paused';
          captureService.pauseRecording();
          broadcastState();
        } else if (recordingState.status === 'paused') {
          recordingState.status = 'recording';
          captureService.resumeRecording();
          broadcastState();
        }
      });
    }

    if (stopKey) {
      globalShortcut.register(stopKey, () => {
        if (recordingState.status !== 'idle') {
          stopRecordingSession();
        }
      });
    }

    if (snapKey) {
      globalShortcut.register(snapKey, () => {
        if (recordingState.status !== 'idle') {
          captureService.takeManualSnap('Manual snapshot');
        }
      });
    }
  } catch {
    // Non-fatal if OS rejects global shortcut binding
  }
}

function wireNativeEvents() {
  captureService.on('native-event', (evt) => {
    if (evt.event === 'step' && recordingState.guideId) {
      try {
        const result = store.appendCapturedStep(recordingState.guideId, evt);
        recordingState.stepCount = result.guide.steps.filter((s) => s.kind !== 'section').length;
        recordingState.lastStepTitle = result.step.title || '';
        broadcastState();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('record:step-added', result);
        }
      } catch (err) {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('record:error', err.message);
        }
      }
    } else if (evt.event === 'step_upgrade' && recordingState.guideId) {
      const upgraded = store.upgradeCapturedStep(recordingState.guideId, evt);
      if (upgraded) {
        recordingState.lastStepTitle = upgraded.step.title || recordingState.lastStepTitle;
        broadcastState();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('record:step-upgraded', upgraded);
        }
      }
    } else if (evt.event === 'error') {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('record:error', evt.message || 'Capture error');
      }
    }
  });
}

function registerIpc() {
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    dataDir: store.baseDir,
  }));

  ipcMain.handle('prefs:get', () => store.loadPreferences());
  ipcMain.handle('prefs:save', (_e, partial) => {
    const saved = store.savePreferences(partial);
    registerShortcuts(saved);
    return saved;
  });

  ipcMain.handle('guides:list', () => store.listGuides());
  ipcMain.handle('guides:create', (_e, payload) => {
    const created = store.createGuide(payload && payload.title, payload);
    updateTrayMenu();
    return created;
  });
  ipcMain.handle('guides:get', (_e, guideId) => store.getGuide(guideId));
  ipcMain.handle('guides:save', (_e, guide) => {
    const saved = store.saveGuide(guide);
    updateTrayMenu();
    return saved;
  });
  ipcMain.handle('guides:duplicate', (_e, guideId) => {
    const dup = store.duplicateGuide(guideId);
    updateTrayMenu();
    return dup;
  });
  ipcMain.handle('guides:delete', (_e, guideId) => {
    const ok = store.deleteGuide(guideId);
    updateTrayMenu();
    return ok;
  });

  ipcMain.handle('guides:image-data-url', (_e, { guideId, imageFile }) => store.readImageAsDataUrl(guideId, imageFile));

  ipcMain.handle('guides:import-images', async (_e, guideId) => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Import Screenshots as Steps',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    if (res.canceled || !res.filePaths.length) return null;

    const guide = store.getGuide(guideId);
    const imagesDir = store.getImagesDir(guide.id);

    for (const srcPath of res.filePaths) {
      const ext = path.extname(srcPath).toLowerCase() || '.png';
      const targetName = `import-${Date.now()}-${Math.random().toString(36).slice(2, 6)}${ext}`;
      fs.copyFileSync(srcPath, path.join(imagesDir, targetName));
      guide.steps.push({
        id: createId('step'),
        kind: 'step',
        action: 'manual',
        shortcut: '',
        title: path.basename(srcPath, path.extname(srcPath)).replace(/[-_]+/g, ' '),
        note: '',
        imageFile: targetName,
        clickXRatio: 0.5,
        clickYRatio: 0.5,
        hasClick: true,
        hotspotMode: 'point',
        targetBox: null,
        windowTitle: '',
        processName: 'Imported',
        controlName: '',
        controlType: '',
        sensitive: false,
        hidden: false,
        crop: null,
        annotations: [],
        timestamp: new Date().toISOString(),
      });
    }
    return store.saveGuide(guide);
  });

  ipcMain.handle('record:start', (_e, payload) => startRecordingSession(payload || {}));
  ipcMain.handle('record:pause', () => {
    if (recordingState.status === 'recording') {
      recordingState.status = 'paused';
      captureService.pauseRecording();
      broadcastState();
    }
    return { ...recordingState };
  });
  ipcMain.handle('record:resume', () => {
    if (recordingState.status === 'paused') {
      recordingState.status = 'recording';
      captureService.resumeRecording();
      broadcastState();
    }
    return { ...recordingState };
  });
  ipcMain.handle('record:stop', () => stopRecordingSession());
  ipcMain.handle('record:snap', (_e, title) => {
    captureService.takeManualSnap(title || 'Manual snapshot');
    return true;
  });
  ipcMain.handle('record:undo-last', () => {
    if (!recordingState.guideId) return null;
    const res = store.undoLastStep(recordingState.guideId);
    const remaining = res.guide.steps.filter((s) => s.kind !== 'section');
    recordingState.stepCount = remaining.length;
    const tail = remaining[remaining.length - 1];
    recordingState.lastStepTitle = tail ? tail.title : '';
    broadcastState();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('record:step-removed', res);
    }
    return res;
  });
  ipcMain.handle('record:state', () => ({ ...recordingState }));

  ipcMain.handle('capture:list-windows', () => captureService.listWindows(getIgnoredHwndsAndPids()));
  ipcMain.handle('capture:pick-target', (_e, mode) => openInteractivePicker(mode === 'window' ? 'window' : 'region'));

  ipcMain.handle('window:focus-main', () => focusMainWindow());

  ipcMain.handle('pii:scan-guide', async (_e, { guideId, stepId, categories, customKeywords }) => {
    const guide = store.getGuide(guideId);
    let stepNum = 0;
    const stepDisplayMap = new Map();
    for (const s of guide.steps || []) {
      if (s.kind === 'section' || s.hidden) continue;
      stepNum += 1;
      stepDisplayMap.set(s.id, stepNum);
    }

    const targets = (guide.steps || []).filter((s) => {
      if (s.kind === 'section' || !s.imageFile) return false;
      if (stepId) return s.id === stepId;
      return true;
    });

    const matches = [];
    const ocrErrors = [];
    for (const step of targets) {
      const imgPath = store.getImagePath(guide.id, step.imageFile);
      if (!imgPath || !fs.existsSync(imgPath)) continue;
      const ocr = await captureService.scanImageOcr(imgPath);
      if (ocr.error) {
        ocrErrors.push({ stepId: step.id, error: ocr.error });
        continue;
      }
      const rawFindings = detectPiiInOcrLines(ocr.lines || [], { categories, customKeywords });
      const filtered = filterOutAlreadyRedacted(rawFindings, step.annotations || []);
      for (let i = 0; i < filtered.length; i++) {
        const f = filtered[i];
        matches.push({
          matchId: `${step.id}_${i}_${f.category}`,
          stepId: step.id,
          stepNumber: stepDisplayMap.get(step.id) || null,
          stepTitle: step.title || 'Step',
          ...f,
        });
      }
    }

    return {
      scannedSteps: targets.length,
      matches,
      ocrErrors,
    };
  });

  ipcMain.handle('pii:apply-redactions', (_e, { guideId, redactions, redactionStyle }) => {
    const guide = store.getGuide(guideId);
    const next = applyPiiRedactionsToGuide(guide, redactions, redactionStyle);
    return store.saveGuide(next);
  });

  ipcMain.handle('export:preview-html', async (_e, { guideId, options }) => {
    const guide = store.getGuide(guideId);
    const bakedMap = await bakeStepImagesWithChromium(guide, false);
    return buildInteractiveHtml(guide, bakedMap, options || {});
  });

  ipcMain.handle('export:run', async (_e, { guideId, format, options }) => {
    const guide = store.getGuide(guideId);
    const safeSlug = (guide.title || 'guide')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'meri-guide';

    const extMap = {
      html: { name: 'Interactive HTML Demo', ext: 'html' },
      pdf: { name: 'PDF Document', ext: 'pdf' },
      docx: { name: 'Word Document', ext: 'docx' },
      markdown: { name: 'Markdown Document', ext: 'md' },
    };
    const meta = extMap[format];
    if (!meta) throw new Error(`Unsupported export format: ${format}`);

    const picked = await dialog.showSaveDialog(mainWindow, {
      title: `Export ${meta.name}`,
      defaultPath: path.join(app.getPath('documents'), `${safeSlug}.${meta.ext}`),
      filters: [{ name: meta.name, extensions: [meta.ext] }],
    });

    if (picked.canceled || !picked.filePath) {
      return { canceled: true };
    }

    // For Interactive HTML, we bake blurs/boxes/arrows WITHOUT static click ring because the HTML player draws interactive hotspots!
    const includeStaticClickMarker = format !== 'html';
    const bakedMap = await bakeStepImagesWithChromium(guide, includeStaticClickMarker);

    if (format === 'html') {
      const html = buildInteractiveHtml(guide, bakedMap, options || {});
      fs.writeFileSync(picked.filePath, html, 'utf8');
      return { canceled: false, filePath: picked.filePath, format };
    }

    if (format === 'markdown') {
      const out = exportMarkdownBundle(guide, bakedMap, picked.filePath);
      return { canceled: false, filePath: out.mdPath, assetsDir: out.assetsDir, format };
    }

    if (format === 'docx') {
      const buf = await buildDocxBuffer(guide, bakedMap);
      fs.writeFileSync(picked.filePath, buf);
      return { canceled: false, filePath: picked.filePath, format };
    }

    if (format === 'pdf') {
      const printHtml = buildPrintHtmlForPdf(guide, bakedMap);
      const tmpHtmlPath = path.join(app.getPath('temp'), `meri-print-${Date.now()}.html`);
      fs.writeFileSync(tmpHtmlPath, printHtml, 'utf8');
      const pdfWin = new BrowserWindow({ show: false, width: 1024, height: 1400 });
      try {
        await pdfWin.loadFile(tmpHtmlPath);
        await pdfWin.webContents.executeJavaScript(
          'Promise.all(Array.from(document.images).map(i => i.complete ? Promise.resolve() : new Promise(r => { i.onload = r; i.onerror = r; })))'
        );
        const pdfBuf = await pdfWin.webContents.printToPDF({
          printBackground: true,
          pageSize: 'A4',
          margins: { marginType: 'default' },
        });
        fs.writeFileSync(picked.filePath, pdfBuf);
      } finally {
        if (!pdfWin.isDestroyed()) pdfWin.close();
        try { fs.unlinkSync(tmpHtmlPath); } catch {}
      }
      return { canceled: false, filePath: picked.filePath, format };
    }
  });

  ipcMain.handle('shell:reveal', (_e, filePath) => {
    if (filePath) shell.showItemInFolder(filePath);
  });

  ipcMain.handle('shell:open', (_e, filePath) => {
    if (filePath) return shell.openPath(filePath);
  });
}

async function runSmokeCheck() {
  const os = require('node:os');
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'meri-electron-smoke-'));
  const origStore = store;
  try {
    store = new GuideStore(tmpData);
    registerIpc();

    // Verify main renderer HTML loads and React mounts cleanly without uncaught errors
    const smokeWin = new BrowserWindow({
      show: false,
      width: 1024,
      height: 700,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });
    let pageErr = null;
    smokeWin.webContents.on('render-process-gone', () => { pageErr = 'Renderer crashed'; });
    await smokeWin.loadFile(getMainRendererUrl());
    await new Promise((r) => setTimeout(r, 400));
    const rootLen = await smokeWin.webContents.executeJavaScript('document.getElementById("root").innerHTML.length');
    smokeWin.close();
    if (pageErr || !rootLen || rootLen < 20) {
      throw new Error(`Renderer failed to mount cleanly (rootLen=${rootLen}, err=${pageErr})`);
    }

    // Create tiny valid PNG fixture and test real Chromium canvas baking + printToPDF
    const g = store.createGuide('Smoke Test');
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64'
    );
    const imgDir = store.getImagesDir(g.id);
    fs.writeFileSync(path.join(imgDir, 'sample.png'), tinyPng);
    store.saveGuide({
      ...g,
      steps: [
        {
          id: 's1',
          kind: 'step',
          action: 'click',
          title: 'Click "Test"',
          imageFile: 'sample.png',
          hasClick: true,
          hotspotMode: 'point',
          clickXRatio: 0.5,
          clickYRatio: 0.5,
          crop: { x: 0, y: 0, w: 1, h: 1 },
          annotations: [
            { id: 'a1', type: 'blur', x: 0.1, y: 0.1, w: 0.3, h: 0.2 },
            { id: 'a1b', type: 'pixelate', x: 0.1, y: 0.4, w: 0.25, h: 0.2 },
            { id: 'a1c', type: 'blackout', x: 0.5, y: 0.1, w: 0.25, h: 0.2 },
            { id: 'a2', type: 'box', x: 0.2, y: 0.2, w: 0.5, h: 0.5, color: '#f43f5e' },
            { id: 'a3', type: 'arrow', x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.5, color: '#38bdf8' },
          ],
          hidden: false,
        },
      ],
    });

    const loaded = store.getGuide(g.id);
    const baked = await bakeStepImagesWithChromium(loaded, true);
    if (!baked.s1 || !baked.s1.startsWith('data:image/png;base64,')) {
      throw new Error('Chromium canvas baker failed to produce PNG data URL');
    }

    const pdfHtml = buildPrintHtmlForPdf(loaded, baked);
    const tmpHtml = path.join(tmpData, 'print.html');
    fs.writeFileSync(tmpHtml, pdfHtml, 'utf8');
    const pdfWin = new BrowserWindow({ show: false, width: 800, height: 1000 });
    await pdfWin.loadFile(tmpHtml);
    const pdfBuf = await pdfWin.webContents.printToPDF({ printBackground: true, pageSize: 'A4' });
    pdfWin.close();
    if (!Buffer.isBuffer(pdfBuf) || pdfBuf.slice(0, 5).toString('utf8') !== '%PDF-') {
      throw new Error('Chromium printToPDF did not emit valid PDF bytes');
    }

    console.log(JSON.stringify({ smoke: 'ok', rootLen, bakedLen: baked.s1.length, pdfBytes: pdfBuf.length }));
    return 0;
  } finally {
    store = origStore;
    try { fs.rmSync(tmpData, { recursive: true, force: true }); } catch {}
  }
}

app.whenReady().then(async () => {
  if (process.argv.includes('--smoke')) {
    try {
      const code = await runSmokeCheck();
      app.exit(code);
    } catch (err) {
      console.error('SMOKE FAILED:', err);
      app.exit(1);
    }
    return;
  }

  store = new GuideStore(app.getPath('userData'));
  captureService = new CaptureService(app);
  wireNativeEvents();
  registerIpc();
  registerShortcuts();
  createSystemTray();
  await createMainWindow();
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (tray && !tray.isDestroyed()) {
    tray.destroy();
  }
  if (captureService) {
    captureService.shutdown();
  }
});

app.on('window-all-closed', () => {
  if (tray && !tray.isDestroyed() && store && store.loadPreferences().minimizeToTray) {
    return;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
