const { escapeHtml } = require('./htmlExporter');
const { getVisibleItems } = require('./cropHelper');

function buildPrintHtmlForPdf(guide, imageDataMap) {
  const themeColor = /^#[0-9a-fA-F]{6}$/.test(guide.themeColor || '') ? guide.themeColor : '#4f46e5';
  const items = getVisibleItems(guide);
  const stepCount = items.filter((i) => i.kind !== 'section').length;
  const generatedDate = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const blocks = items.map((item) => {
    if (item.kind === 'section') {
      return `
        <section class="section-divider">
          <div class="section-bar" style="background:${themeColor}"></div>
          <div>
            <h2>${escapeHtml(item.title || 'Section')}</h2>
            ${item.note ? `<p class="section-note">${escapeHtml(item.note)}</p>` : ''}
          </div>
        </section>`;
    }

    const imgSrc = imageDataMap[item.id];
    const badges = [];
    if (item.processName) badges.push(`<span class="chip">${escapeHtml(item.processName)}</span>`);
    if (item.shortcut) badges.push(`<span class="chip kbd">${escapeHtml(item.shortcut)}</span>`);

    return `
      <article class="step-card">
        <div class="step-head">
          <span class="step-num" style="background:${themeColor}">${item.displayNumber}</span>
          <div class="step-head-text">
            <h3>${escapeHtml(item.title || `Step ${item.displayNumber}`)}</h3>
            ${badges.length ? `<div class="chips">${badges.join('')}</div>` : ''}
          </div>
        </div>
        ${item.note ? `<div class="step-note">${escapeHtml(item.note)}</div>` : ''}
        ${imgSrc ? `<div class="shot-frame"><img src="${imgSrc}" alt="Step ${item.displayNumber}" /></div>` : ''}
      </article>`;
  }).join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(guide.title || 'MeriApp Guide')}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 14mm 14mm 16mm 14mm;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      color: #0f172a;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .cover {
      border-radius: 14px;
      padding: 22px 24px;
      color: #ffffff;
      background: linear-gradient(135deg, #0f172a 0%, ${themeColor} 100%);
      margin-bottom: 18px;
    }
    .cover-kicker {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      opacity: 0.85;
      margin-bottom: 6px;
    }
    .cover h1 {
      margin: 0 0 8px;
      font-size: 24px;
      line-height: 1.25;
    }
    .cover p {
      margin: 0 0 12px;
      font-size: 13px;
      line-height: 1.5;
      opacity: 0.92;
    }
    .cover-meta {
      display: flex;
      gap: 14px;
      flex-wrap: wrap;
      font-size: 11.5px;
      opacity: 0.88;
    }
    .section-divider {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      margin: 20px 0 12px;
      padding: 12px 14px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .section-bar {
      width: 5px;
      align-self: stretch;
      border-radius: 99px;
      flex-shrink: 0;
    }
    .section-divider h2 {
      margin: 0;
      font-size: 16px;
      color: #0f172a;
    }
    .section-note {
      margin: 4px 0 0;
      font-size: 12.5px;
      color: #475569;
    }
    .step-card {
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 14px 16px;
      margin-bottom: 14px;
      background: #ffffff;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .step-head {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      margin-bottom: 8px;
    }
    .step-num {
      width: 26px;
      height: 26px;
      border-radius: 999px;
      color: #ffffff;
      font-weight: 700;
      font-size: 13px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      margin-top: 1px;
    }
    .step-head-text {
      flex: 1;
      min-width: 0;
    }
    .step-head-text h3 {
      margin: 0;
      font-size: 14.5px;
      line-height: 1.35;
      color: #0f172a;
    }
    .chips {
      display: flex;
      gap: 6px;
      margin-top: 4px;
      flex-wrap: wrap;
    }
    .chip {
      font-size: 10.5px;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 999px;
      background: #f1f5f9;
      color: #334155;
      border: 1px solid #e2e8f0;
    }
    .chip.kbd {
      font-family: ui-monospace, Consolas, monospace;
      background: #eef2ff;
      color: #3730a3;
      border-color: #c7d2fe;
    }
    .step-note {
      margin: 0 0 10px 36px;
      padding: 8px 10px;
      border-left: 3px solid ${themeColor};
      background: #f8fafc;
      font-size: 12px;
      line-height: 1.45;
      color: #334155;
      white-space: pre-wrap;
      border-radius: 0 6px 6px 0;
    }
    .shot-frame {
      margin-top: 6px;
      border-radius: 8px;
      overflow: hidden;
      border: 1px solid #cbd5e1;
      background: #0f172a;
      text-align: center;
    }
    .shot-frame img {
      display: block;
      width: 100%;
      max-height: 410px;
      object-fit: contain;
      margin: 0 auto;
    }
    .footer-sign {
      margin-top: 16px;
      text-align: center;
      font-size: 11px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <header class="cover">
    <div class="cover-kicker">Step-by-Step Guide</div>
    <h1>${escapeHtml(guide.title || 'Untitled Guide')}</h1>
    ${guide.description ? `<p>${escapeHtml(guide.description)}</p>` : ''}
    <div class="cover-meta">
      ${guide.author ? `<span><strong>Author:</strong> ${escapeHtml(guide.author)}</span>` : ''}
      <span><strong>Steps:</strong> ${stepCount}</span>
      <span><strong>Date:</strong> ${escapeHtml(generatedDate)}</span>
    </div>
  </header>
  ${blocks}
  <div class="footer-sign">Created offline with MeriApp</div>
</body>
</html>`;
}

module.exports = {
  buildPrintHtmlForPdf,
};
