const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const { GuideStore } = require('../src/main/store');

test('GuideStore manages guides, auto-blurs password fields, and upgrades double clicks', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meri-store-'));
  try {
    const store = new GuideStore(tmpDir);
    const created = store.createGuide('Login Setup', {
      settings: { autoBlurPasswords: true },
    });

    assert.ok(created.id.startsWith('guide_'));
    assert.equal(store.listGuides().length, 1);

    const pwdStep = store.appendCapturedStep(created.id, {
      stepId: 's_pwd',
      action: 'click',
      title: 'Enter password (auto-protected)',
      imageFile: 's1.png',
      sensitive: true,
      hasClick: true,
      clickXRatio: 0.4,
      clickYRatio: 0.4,
      targetBox: { x: 0.3, y: 0.35, w: 0.2, h: 0.05 },
    });

    assert.equal(pwdStep.step.annotations.length, 1);
    assert.equal(pwdStep.step.annotations[0].type, 'blur');

    const regularStep = store.appendCapturedStep(created.id, {
      stepId: 's_btn',
      action: 'click',
      title: 'Click "Reports"',
      imageFile: 's2.png',
      pageDomain: 'app.example.com/reports',
      sensitive: false,
      hasClick: true,
    });
    assert.equal(regularStep.step.annotations.length, 0);
    assert.equal(regularStep.step.pageDomain, 'app.example.com/reports');

    const upgraded = store.upgradeCapturedStep(created.id, {
      stepId: 's_btn',
      action: 'double_click',
      title: 'Double-click "Reports"',
    });
    assert.equal(upgraded.step.action, 'double_click');
    assert.equal(upgraded.step.title, 'Double-click "Reports"');

    // Verify undoLastStep removes the last step and deletes its orphaned PNG
    const imgPath = path.join(store.getImagesDir(created.id), 's2.png');
    fs.writeFileSync(imgPath, Buffer.from([1, 2, 3]));
    assert.equal(fs.existsSync(imgPath), true);

    const undoRes = store.undoLastStep(created.id);
    assert.equal(undoRes.removedStep.id, 's_btn');
    assert.equal(fs.existsSync(imgPath), false);
    assert.equal(store.getGuide(created.id).steps.length, 1);

    const prefs = store.savePreferences({
      minimizeToTray: true,
      captureTypedFields: true,
      captureBrowserUrl: true,
      hotkeyManualSnap: 'CommandOrControl+Shift+M',
    });
    assert.equal(prefs.minimizeToTray, true);
    assert.equal(prefs.hotkeyManualSnap, 'CommandOrControl+Shift+M');

    const copy = store.duplicateGuide(created.id);
    assert.notEqual(copy.id, created.id);
    assert.equal(store.listGuides().length, 2);

    store.deleteGuide(copy.id);
    assert.equal(store.listGuides().length, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Native MeriCapture.exe boots, installs Windows hooks, handles lifecycle IPC, and quits cleanly', async () => {
  const exePath = path.join(__dirname, '..', 'src', 'native', 'MeriCapture.exe');
  assert.equal(fs.existsSync(exePath), true, 'MeriCapture.exe must be compiled before running tests');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meri-native-'));
  try {
    const events = [];
    await new Promise((resolve, reject) => {
      const child = spawn(exePath, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      let buf = '';
      const timer = setTimeout(() => {
        try { child.kill(); } catch {}
        reject(new Error(`Native helper timed out; received events: ${JSON.stringify(events)}`));
      }, 6000);

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        buf += chunk;
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line) continue;
          const evt = JSON.parse(line);
          events.push(evt);
          if (evt.event === 'ready') {
            child.stdin.write(`${JSON.stringify({ cmd: 'ping' })}\n`);
            child.stdin.write(`${JSON.stringify({ cmd: 'list_windows' })}\n`);
            child.stdin.write(`${JSON.stringify({ cmd: 'window_at', x: 50, y: 50 })}\n`);
            child.stdin.write(
              `${JSON.stringify({
                cmd: 'configure',
                outputDir: tmpDir,
                captureMode: 'region',
                captureRegion: { x: 100, y: 100, w: 640, h: 480 },
                captureTypedFields: true,
                captureBrowserUrl: true,
                ignoreShortcuts: ['CTRL+SHIFT+M'],
              })}\n`
            );
            child.stdin.write(`${JSON.stringify({ cmd: 'start' })}\n`);
            child.stdin.write(`${JSON.stringify({ cmd: 'pause' })}\n`);
            child.stdin.write(`${JSON.stringify({ cmd: 'resume' })}\n`);
            child.stdin.write(`${JSON.stringify({ cmd: 'stop' })}\n`);
            child.stdin.write(`${JSON.stringify({ cmd: 'quit' })}\n`);
          }
        }
      });

      child.on('exit', (code) => {
        clearTimeout(timer);
        try {
          assert.equal(code, 0);
          resolve();
        } catch (err) {
          reject(err);
        }
      });
    });

    const eventNames = events.map((e) => e.event);
    assert.deepEqual(eventNames, [
      'ready',
      'pong',
      'windows_list',
      'window_at_result',
      'configured',
      'started',
      'paused',
      'resumed',
      'stopped',
    ]);
    assert.equal(events[0].mouseHook, true);
    assert.equal(events[0].keyboardHook, true);
    assert.equal(Array.isArray(events[2].windows), true);
    assert.ok('hwnd' in events[3]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
