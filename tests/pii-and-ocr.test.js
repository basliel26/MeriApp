const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');

const {
  detectPiiInOcrLines,
  filterOutAlreadyRedacted,
  applyPiiRedactionsToGuide,
  passesLuhn,
  maskPreview,
} = require('../src/main/piiScanner');

test('detectPiiInOcrLines finds emails, IPs, tokens, phones, valid cards, custom words, and skips non-Luhn numbers', () => {
  const sampleLines = [
    {
      words: [
        { text: 'Email:', x: 0.05, y: 0.1, w: 0.08, h: 0.04 },
        { text: 'alice@example.org', x: 0.14, y: 0.1, w: 0.22, h: 0.04 },
        { text: 'Server', x: 0.4, y: 0.1, w: 0.07, h: 0.04 },
        { text: '10.20.30.40', x: 0.48, y: 0.1, w: 0.14, h: 0.04 },
      ],
    },
    {
      words: [
        { text: 'Key', x: 0.05, y: 0.2, w: 0.05, h: 0.04 },
        { text: 'sk_live_abc123456789xyz', x: 0.12, y: 0.2, w: 0.25, h: 0.04 },
        { text: 'Phone', x: 0.4, y: 0.2, w: 0.07, h: 0.04 },
        { text: '+1', x: 0.48, y: 0.2, w: 0.03, h: 0.04 },
        { text: '555-234-5678', x: 0.52, y: 0.2, w: 0.15, h: 0.04 },
      ],
    },
    {
      words: [
        { text: 'BadOrder', x: 0.05, y: 0.3, w: 0.09, h: 0.04 },
        { text: '1111-1111-1111-1111', x: 0.16, y: 0.3, w: 0.22, h: 0.04 },
        { text: 'GoodCard', x: 0.4, y: 0.3, w: 0.09, h: 0.04 },
        { text: '4111-1111-1111-1111', x: 0.5, y: 0.3, w: 0.22, h: 0.04 },
      ],
    },
    {
      words: [
        { text: 'Client:', x: 0.05, y: 0.4, w: 0.08, h: 0.04 },
        { text: 'Acme', x: 0.14, y: 0.4, w: 0.06, h: 0.04 },
        { text: 'Corp', x: 0.21, y: 0.4, w: 0.06, h: 0.04 },
      ],
    },
  ];

  assert.equal(passesLuhn('4111111111111111'), true);
  assert.equal(passesLuhn('1111111111111111'), false);
  assert.equal(maskPreview('alice@example.org', 'email'), 'a***@example.org');

  const matches = detectPiiInOcrLines(sampleLines, { customKeywords: ['Acme Corp'] });
  const categories = matches.map((m) => m.category);

  assert.ok(categories.includes('email'));
  assert.ok(categories.includes('ip'));
  assert.ok(categories.includes('token'));
  assert.ok(categories.includes('phone'));
  assert.ok(categories.includes('card'));
  assert.ok(categories.includes('custom'));

  // Only the Luhn-valid 4111... card should match, not 1111...
  const cards = matches.filter((m) => m.category === 'card');
  assert.equal(cards.length, 1);
  assert.equal(cards[0].matchedText, '4111-1111-1111-1111');

  // Avoid duplicate redactions if box center already falls inside an existing blur/blackout
  const emailMatch = matches.find((m) => m.category === 'email');
  const filtered = filterOutAlreadyRedacted(matches, [
    { type: 'blackout', x: emailMatch.box.x, y: emailMatch.box.y, w: emailMatch.box.w, h: emailMatch.box.h },
  ]);
  assert.equal(filtered.some((m) => m.category === 'email'), false);

  const guide = {
    id: 'g1',
    steps: [{ id: 's1', kind: 'step', annotations: [] }],
  };
  const updated = applyPiiRedactionsToGuide(
    guide,
    [{ stepId: 's1', category: 'ip', box: { x: 0.2, y: 0.3, w: 0.1, h: 0.05 } }],
    'blackout'
  );
  assert.equal(updated.steps[0].annotations.length, 1);
  assert.equal(updated.steps[0].annotations[0].type, 'blackout');
  assert.equal(updated.steps[0].annotations[0].autoRedacted, true);
});

test('Real Windows.Media.Ocr via MeriCapture.exe detects PII inside a generated PNG screenshot', async () => {
  const exePath = path.join(__dirname, '..', 'src', 'native', 'MeriCapture.exe');
  assert.equal(fs.existsSync(exePath), true);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meri-ocr-int-'));
  try {
    const pngPath = path.join(tmpDir, 'pii-screen.png');
    const psScript = `
      Add-Type -AssemblyName System.Drawing
      $bmp = New-Object System.Drawing.Bitmap(960, 260)
      $g = [System.Drawing.Graphics]::FromImage($bmp)
      $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
      $g.Clear([System.Drawing.Color]::White)
      $font = New-Object System.Drawing.Font("Segoe UI", 22, [System.Drawing.FontStyle]::Regular)
      $brush = [System.Drawing.Brushes]::Black
      $g.DrawString("User: sarah.kim@globex.io", $font, $brush, 30, 30)
      $g.DrawString("Host IP: 172.16.40.12   Token: sk_live_test987654321", $font, $brush, 30, 95)
      $g.DrawString("Account: Globex Internal", $font, $brush, 30, 160)
      $bmp.Save("${pngPath.replace(/\\/g, '\\\\')}", [System.Drawing.Imaging.ImageFormat]::Png)
      $g.Dispose()
      $bmp.Dispose()
    `;
    execFileSync('powershell', ['-NoProfile', '-Command', psScript], { windowsHide: true });
    assert.equal(fs.existsSync(pngPath), true);

    const ocrRes = await new Promise((resolve, reject) => {
      const child = spawn(exePath, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      let buf = '';
      const timer = setTimeout(() => {
        try { child.kill(); } catch {}
        reject(new Error('OCR command timed out'));
      }, 10000);

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        buf += chunk;
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line) continue;
          const evt = JSON.parse(line);
          if (evt.event === 'ready') {
            child.stdin.write(`${JSON.stringify({ cmd: 'ocr', requestId: 'req_1', imagePath: pngPath })}\n`);
          } else if (evt.event === 'ocr_result' && evt.requestId === 'req_1') {
            child.stdin.write(`${JSON.stringify({ cmd: 'quit' })}\n`);
            clearTimeout(timer);
            resolve(evt);
          }
        }
      });
    });

    assert.equal(ocrRes.error || '', '');
    assert.equal(ocrRes.width, 960);
    assert.equal(ocrRes.height, 260);
    assert.ok(Array.isArray(ocrRes.lines) && ocrRes.lines.length >= 2);

    const piiMatches = detectPiiInOcrLines(ocrRes.lines, { customKeywords: ['Globex Internal'] });
    const cats = new Set(piiMatches.map((m) => m.category));
    assert.ok(cats.has('email'), `Expected email match in OCR output: ${JSON.stringify(ocrRes.lines)}`);
    assert.ok(cats.has('ip'), `Expected IP match in OCR output: ${JSON.stringify(ocrRes.lines)}`);
    assert.ok(cats.has('token'), `Expected token match in OCR output: ${JSON.stringify(ocrRes.lines)}`);
    assert.ok(cats.has('custom'), `Expected custom keyword match in OCR output: ${JSON.stringify(ocrRes.lines)}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
