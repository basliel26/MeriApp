const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { mapPointToCrop, mapRectToCrop, getVisibleItems } = require('../src/main/exports/cropHelper');
const { buildInteractiveHtml } = require('../src/main/exports/htmlExporter');
const { exportMarkdownBundle, dataUrlToBuffer } = require('../src/main/exports/markdownExporter');
const { buildPrintHtmlForPdf } = require('../src/main/exports/pdfExporter');
const { buildDocxBuffer, readPngDimensions } = require('../src/main/exports/docxExporter');

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function sampleGuide() {
  return {
    id: 'guide_test_1',
    title: 'Billing <script>alert(1)</script> Guide',
    description: 'Walkthrough for exporting invoices.',
    author: 'Basliel',
    themeColor: '#4f46e5',
    steps: [
      {
        id: 'sec_1',
        kind: 'section',
        title: 'Part 1: Open Invoices',
        note: 'Start on the dashboard.',
        hidden: false,
      },
      {
        id: 'step_1',
        kind: 'step',
        action: 'click',
        title: 'Click "Invoices"',
        note: 'Found on the left navigation rail.',
        processName: 'chrome',
        windowTitle: 'Dashboard',
        hasClick: true,
        hotspotMode: 'point',
        clickXRatio: 0.5,
        clickYRatio: 0.5,
        crop: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 },
        hidden: false,
      },
      {
        id: 'step_hidden',
        kind: 'step',
        title: 'Should Be Omitted',
        hidden: true,
      },
      {
        id: 'step_2',
        kind: 'step',
        action: 'shortcut',
        shortcut: 'Ctrl+S',
        title: 'Save report',
        note: '',
        hasClick: true,
        hotspotMode: 'box',
        clickXRatio: 0.4,
        clickYRatio: 0.6,
        targetBox: { x: 0.35, y: 0.55, w: 0.1, h: 0.08 },
        hidden: false,
      },
    ],
  };
}

test('cropHelper maps points, boxes, and numbers only visible non-section steps', () => {
  const mapped = mapPointToCrop(0.5, 0.5, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
  assert.deepEqual(mapped, { x: 0.5, y: 0.5 });

  const shifted = mapPointToCrop(0.75, 0.5, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
  assert.deepEqual(shifted, { x: 1, y: 0.5 });

  const rect = mapRectToCrop({ x: 0.25, y: 0.25, w: 0.25, h: 0.25 }, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
  assert.equal(rect.x, 0);
  assert.equal(rect.y, 0);
  assert.equal(rect.w, 0.5);
  assert.equal(rect.h, 0.5);

  const visible = getVisibleItems(sampleGuide());
  assert.equal(visible.length, 3);
  assert.equal(visible[0].displayNumber, null);
  assert.equal(visible[1].displayNumber, 1);
  assert.equal(visible[2].displayNumber, 2);
});

test('htmlExporter creates standalone XSS-safe interactive tour HTML', () => {
  const guide = sampleGuide();
  const images = { step_1: TINY_PNG_DATA_URL, step_2: TINY_PNG_DATA_URL };
  const html = buildInteractiveHtml(guide, images);

  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /Built offline &amp; free with MeriApp/);
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.match(html, /Click \\"Invoices\\"/);
  assert.equal(html.includes('Should Be Omitted'), false);
});

test('pdfExporter generates valid print HTML excluding hidden steps', () => {
  const guide = sampleGuide();
  const images = { step_1: TINY_PNG_DATA_URL, step_2: TINY_PNG_DATA_URL };
  const html = buildPrintHtmlForPdf(guide, images);

  assert.match(html, /@page/);
  assert.match(html, /Part 1: Open Invoices/);
  assert.match(html, /<strong>Steps:<\/strong> 2/);
  assert.equal(html.includes('Should Be Omitted'), false);
  assert.equal(html.includes('<script>alert(1)</script>'), false);
});

test('markdownExporter writes clean markdown document and PNG asset files', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meri-md-'));
  try {
    const outMd = path.join(tmpDir, 'billing-guide.md');
    const images = { step_1: TINY_PNG_DATA_URL, step_2: TINY_PNG_DATA_URL };
    const result = exportMarkdownBundle(sampleGuide(), images, outMd);

    assert.equal(fs.existsSync(outMd), true);
    assert.equal(fs.existsSync(path.join(result.assetsDir, 'step-01.png')), true);
    assert.equal(fs.existsSync(path.join(result.assetsDir, 'step-02.png')), true);
    assert.match(result.markdown, /### 1\. Click "Invoices"/);
    assert.match(result.markdown, /billing-guide-assets\/step-01\.png/);
    assert.equal(result.markdown.includes('Should Be Omitted'), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('docxExporter parses PNG dimensions and builds valid OOXML ZIP buffer', async () => {
  const pngBuf = dataUrlToBuffer(TINY_PNG_DATA_URL);
  assert.deepEqual(readPngDimensions(pngBuf), { width: 1, height: 1 });

  const images = { step_1: TINY_PNG_DATA_URL, step_2: TINY_PNG_DATA_URL };
  const docxBuf = await buildDocxBuffer(sampleGuide(), images);

  assert.equal(Buffer.isBuffer(docxBuf), true);
  assert.ok(docxBuf.length > 2000);
  // DOCX files are ZIP archives starting with "PK"
  assert.equal(docxBuf[0], 0x50);
  assert.equal(docxBuf[1], 0x4b);
});
