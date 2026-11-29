const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const EventEmitter = require('node:events');

function resolveNativeHelperPath(app) {
  if (app && app.isPackaged) {
    return path.join(process.resourcesPath, 'native', 'MeriCapture.exe');
  }
  return path.join(__dirname, '..', 'native', 'MeriCapture.exe');
}

function readWindowHwndNumber(browserWindow) {
  if (!browserWindow || browserWindow.isDestroyed()) return null;
  try {
    const buf = browserWindow.getNativeWindowHandle();
    if (!buf || buf.length < 4) return null;
    if (buf.length >= 8 && typeof buf.readBigInt64LE === 'function') {
      return Number(buf.readBigInt64LE(0));
    }
    return buf.readInt32LE(0);
  } catch {
    return null;
  }
}

class CaptureService extends EventEmitter {
  constructor(app) {
    super();
    this.app = app;
    this.proc = null;
    this.buffer = '';
    this.ready = false;
    this.readyWaiters = [];
  }

  getHelperPath() {
    return resolveNativeHelperPath(this.app);
  }

  async ensureStarted() {
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) {
      if (this.ready) return;
      return new Promise((resolve) => this.readyWaiters.push(resolve));
    }

    const exePath = this.getHelperPath();
    if (!fs.existsSync(exePath)) {
      throw new Error(`Native capture engine missing at ${exePath}. Run npm run build:native first.`);
    }

    this.ready = false;
    this.buffer = '';
    this.proc = spawn(exePath, [], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk) => {
      this.buffer += chunk;
      let idx;
      while ((idx = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (!line) continue;
        try {
          const evt = JSON.parse(line);
          if (evt.event === 'ready') {
            this.ready = true;
            while (this.readyWaiters.length) {
              const r = this.readyWaiters.shift();
              r();
            }
          }
          this.emit('native-event', evt);
        } catch {
          // Ignore non-JSON diagnostic lines
        }
      }
    });

    this.proc.stderr.on('data', (chunk) => {
      this.emit('native-event', { event: 'stderr', message: String(chunk) });
    });

    this.proc.on('exit', (code) => {
      this.ready = false;
      this.proc = null;
      while (this.readyWaiters.length) {
        const r = this.readyWaiters.shift();
        r();
      }
      this.emit('native-event', { event: 'exit', code });
    });

    return new Promise((resolve) => {
      const timer = setTimeout(resolve, 2500);
      this.readyWaiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  sendCommand(payload) {
    if (!this.proc || !this.proc.stdin || !this.proc.stdin.writable) {
      return false;
    }
    this.proc.stdin.write(`${JSON.stringify(payload)}\n`);
    return true;
  }

  async requestOnce(payload, expectedEvent, timeoutMs = 2500) {
    await this.ensureStarted();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.removeListener('native-event', onEvt);
        reject(new Error(`Timed out waiting for ${expectedEvent}`));
      }, timeoutMs);

      const onEvt = (evt) => {
        if (evt.event === expectedEvent) {
          clearTimeout(timer);
          this.removeListener('native-event', onEvt);
          resolve(evt);
        }
      };

      this.on('native-event', onEvt);
      if (!this.sendCommand(payload)) {
        clearTimeout(timer);
        this.removeListener('native-event', onEvt);
        reject(new Error('Capture helper stdin is not writable'));
      }
    });
  }

  async listWindows(ignoreOpts = {}) {
    if (ignoreOpts.ignorePids || ignoreOpts.ignoreHwnds) {
      await this.configure(ignoreOpts);
    }
    const res = await this.requestOnce({ cmd: 'list_windows' }, 'windows_list', 3000);
    return Array.isArray(res.windows) ? res.windows : [];
  }

  async windowAt(x, y) {
    return this.requestOnce({ cmd: 'window_at', x: Math.round(x), y: Math.round(y) }, 'window_at_result', 2500);
  }

  async scanImageOcr(imagePath) {
    await this.ensureStarted();
    const requestId = `ocr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.removeListener('native-event', onEvt);
        reject(new Error('OCR scan timed out'));
      }, 15000);

      const onEvt = (evt) => {
        if (evt.event === 'ocr_result' && evt.requestId === requestId) {
          clearTimeout(timer);
          this.removeListener('native-event', onEvt);
          resolve(evt);
        }
      };

      this.on('native-event', onEvt);
      if (!this.sendCommand({ cmd: 'ocr', requestId, imagePath })) {
        clearTimeout(timer);
        this.removeListener('native-event', onEvt);
        reject(new Error('Capture helper stdin is not writable'));
      }
    });
  }

  async configure(opts) {
    await this.ensureStarted();
    this.sendCommand({ cmd: 'configure', ...opts });
  }

  async excludeWindow(browserWindow) {
    const hwnd = readWindowHwndNumber(browserWindow);
    if (!hwnd) return;
    await this.ensureStarted();
    this.sendCommand({ cmd: 'exclude_hwnd', hwnd });
  }

  async startRecording(opts) {
    await this.configure(opts);
    this.sendCommand({ cmd: 'start' });
  }

  pauseRecording() {
    return this.sendCommand({ cmd: 'pause' });
  }

  resumeRecording() {
    return this.sendCommand({ cmd: 'resume' });
  }

  async stopRecording() {
    if (!this.proc) return;
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, 1800);
      const onEvt = (evt) => {
        if (evt.event === 'stopped' || evt.event === 'exit') {
          clearTimeout(timer);
          this.removeListener('native-event', onEvt);
          resolve();
        }
      };
      this.on('native-event', onEvt);
      this.sendCommand({ cmd: 'stop' });
    });
  }

  async takeManualSnap(title) {
    await this.ensureStarted();
    return this.sendCommand({ cmd: 'snap', title: title || 'Screenshot captured' });
  }

  shutdown() {
    if (!this.proc) return;
    try {
      this.sendCommand({ cmd: 'quit' });
      setTimeout(() => {
        if (this.proc) {
          try { this.proc.kill(); } catch {}
        }
      }, 600);
    } catch {
      // Ignore shutdown error
    }
  }
}

module.exports = {
  CaptureService,
  resolveNativeHelperPath,
  readWindowHwndNumber,
};
