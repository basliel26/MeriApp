const {
  Document,
  Packer,
  Paragraph,
  TextRun,
  ImageRun,
  HeadingLevel,
  AlignmentType,
  BorderStyle,
  ShadingType,
} = require('docx');
const { getVisibleItems } = require('./cropHelper');
const { dataUrlToBuffer } = require('./markdownExporter');

function readPngDimensions(buf) {
  // PNG IHDR starts at byte 8; width at 16, height at 20 (big-endian uint32)
  if (Buffer.isBuffer(buf) && buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50) {
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    if (w > 0 && h > 0) return { width: w, height: h };
  }
  return { width: 1280, height: 720 };
}

function fitDimensions(width, height, maxWidth = 590, maxHeight = 390) {
  const ratio = Math.min(maxWidth / Math.max(1, width), maxHeight / Math.max(1, height), 1);
  return {
    width: Math.max(80, Math.round(width * ratio)),
    height: Math.max(60, Math.round(height * ratio)),
  };
}

async function buildDocxBuffer(guide, imageDataMap) {
  const accentHex = /^#[0-9a-fA-F]{6}$/.test(guide.themeColor || '')
    ? guide.themeColor.slice(1).toUpperCase()
    : '4F46E5';

  const items = getVisibleItems(guide);
  const stepCount = items.filter((i) => i.kind !== 'section').length;
  const children = [];

  children.push(
    new Paragraph({
      text: guide.title || 'Untitled Guide',
      heading: HeadingLevel.TITLE,
      spacing: { after: 120 },
    })
  );

  if (guide.description) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: guide.description, color: '475569', size: 22 })],
        spacing: { after: 140 },
      })
    );
  }

  const metaPieces = [];
  if (guide.author) metaPieces.push(`Author: ${guide.author}`);
  metaPieces.push(`Total Steps: ${stepCount}`);
  metaPieces.push(`Date: ${new Date().toLocaleDateString()}`);

  children.push(
    new Paragraph({
      children: [new TextRun({ text: metaPieces.join('   •   '), color: '64748B', size: 19 })],
      border: {
        bottom: { color: 'CBD5E1', space: 8, style: BorderStyle.SINGLE, size: 6 },
      },
      spacing: { after: 280 },
    })
  );

  for (const item of items) {
    if (item.kind === 'section') {
      children.push(
        new Paragraph({
          text: item.title || 'Section',
          heading: HeadingLevel.HEADING_1,
          shading: { type: ShadingType.CLEAR, fill: 'F1F5F9' },
          spacing: { before: 280, after: 120 },
        })
      );
      if (item.note) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: item.note, color: '475569', size: 21 })],
            spacing: { after: 160 },
          })
        );
      }
      continue;
    }

    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 240, after: 100 },
        children: [
          new TextRun({ text: `${item.displayNumber}. `, bold: true, color: accentHex, size: 26 }),
          new TextRun({ text: item.title || `Step ${item.displayNumber}`, bold: true, color: '0F172A', size: 26 }),
        ],
      })
    );

    const metaTags = [];
    if (item.processName) metaTags.push(`App: ${item.processName}`);
    if (item.shortcut) metaTags.push(`Shortcut: ${item.shortcut}`);
    if (metaTags.length) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: metaTags.join('  |  '), italics: true, color: '64748B', size: 18 })],
          spacing: { after: 80 },
        })
      );
    }

    if (item.note) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: item.note, color: '334155', size: 21 })],
          indent: { left: 260 },
          border: {
            left: { color: accentHex, space: 10, style: BorderStyle.SINGLE, size: 12 },
          },
          spacing: { after: 120 },
        })
      );
    }

    const buf = dataUrlToBuffer(imageDataMap[item.id]);
    if (buf) {
      const dims = readPngDimensions(buf);
      const fitted = fitDimensions(dims.width, dims.height);
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 220 },
          children: [
            new ImageRun({
              data: buf,
              transformation: fitted,
              type: 'png',
            }),
          ],
        })
      );
    }
  }

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 240 },
      children: [new TextRun({ text: 'Created offline & free with MeriApp', color: '94A3B8', size: 18 })],
    })
  );

  const doc = new Document({
    creator: guide.author || 'MeriApp',
    title: guide.title || 'MeriApp Guide',
    description: guide.description || '',
    sections: [{ children }],
  });

  return Packer.toBuffer(doc);
}

module.exports = {
  buildDocxBuffer,
  readPngDimensions,
  fitDimensions,
};
