const path = require('node:path');
const fs = require('node:fs');
const { getVisibleItems } = require('./cropHelper');

function dataUrlToBuffer(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const idx = dataUrl.indexOf('base64,');
  if (idx < 0) return null;
  return Buffer.from(dataUrl.slice(idx + 7), 'base64');
}

function buildMarkdownDocument(guide, imageRefMap) {
  const items = getVisibleItems(guide);
  const lines = [];

  lines.push(`# ${guide.title || 'Untitled Guide'}`);
  lines.push('');
  if (guide.description) {
    lines.push(guide.description);
    lines.push('');
  }
  if (guide.author) {
    lines.push(`**Author:** ${guide.author}  `);
  }
  lines.push(`**Steps:** ${items.filter((s) => s.kind !== 'section').length}  `);
  lines.push(`**Generated:** ${new Date().toLocaleDateString()} via MeriApp`);
  lines.push('');
  lines.push('---');
  lines.push('');

  for (const item of items) {
    if (item.kind === 'section') {
      lines.push(`## ${item.title || 'Section'}`);
      if (item.note) {
        lines.push('');
        lines.push(item.note);
      }
      lines.push('');
      continue;
    }

    lines.push(`### ${item.displayNumber}. ${item.title || 'Step'}`);
    lines.push('');
    const meta = [];
    if (item.processName) meta.push(`App: \`${item.processName}\``);
    if (item.shortcut) meta.push(`Shortcut: \`${item.shortcut}\``);
    if (meta.length) {
      lines.push(`_${meta.join(' · ')}_`);
      lines.push('');
    }
    if (item.note) {
      lines.push(`> ${item.note.replace(/\r?\n/g, '\n> ')}`);
      lines.push('');
    }
    const imgRef = imageRefMap[item.id];
    if (imgRef) {
      lines.push(`![Step ${item.displayNumber}: ${item.title || ''}](${imgRef})`);
      lines.push('');
    }
  }

  return lines.join('\n');
}

function exportMarkdownBundle(guide, imageDataMap, targetMdPath) {
  const outDir = path.dirname(targetMdPath);
  const baseName = path.basename(targetMdPath, path.extname(targetMdPath));
  const assetsFolderName = `${baseName}-assets`;
  const assetsDir = path.join(outDir, assetsFolderName);

  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(assetsDir, { recursive: true });

  const items = getVisibleItems(guide);
  const imageRefMap = {};

  for (const item of items) {
    if (item.kind === 'section') continue;
    const dataUrl = imageDataMap[item.id];
    const buf = dataUrlToBuffer(dataUrl);
    if (!buf) continue;
    const fileName = `step-${String(item.displayNumber).padStart(2, '0')}.png`;
    fs.writeFileSync(path.join(assetsDir, fileName), buf);
    imageRefMap[item.id] = `${assetsFolderName}/${fileName}`;
  }

  const md = buildMarkdownDocument(guide, imageRefMap);
  fs.writeFileSync(targetMdPath, md, 'utf8');
  return {
    mdPath: targetMdPath,
    assetsDir,
    markdown: md,
  };
}

module.exports = {
  buildMarkdownDocument,
  exportMarkdownBundle,
  dataUrlToBuffer,
};
