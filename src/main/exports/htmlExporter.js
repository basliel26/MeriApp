const { mapPointToCrop, mapRectToCrop, getVisibleItems } = require('./cropHelper');

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForHtml(obj) {
  return JSON.stringify(obj).replace(/<\//g, '<\\/');
}

function buildInteractiveHtml(guide, imageDataMap, options = {}) {
  const themeColor = /^#[0-9a-fA-F]{6}$/.test(guide.themeColor || '') ? guide.themeColor : '#4f46e5';
  const items = getVisibleItems(guide);
  const includeSections = options.includeSections !== false;
  const startWithSpotlight = options.spotlight !== false;

  const slides = items
    .filter((it) => includeSections || it.kind !== 'section')
    .map((item) => {
      if (item.kind === 'section') {
        return {
          id: item.id,
          kind: 'section',
          title: item.title || 'Section',
          note: item.note || '',
        };
      }
      const clickPos = mapPointToCrop(item.clickXRatio ?? 0.5, item.clickYRatio ?? 0.5, item.crop);
      const mappedBox = item.targetBox ? mapRectToCrop(item.targetBox, item.crop) : null;
      return {
        id: item.id,
        kind: 'step',
        stepNumber: item.displayNumber,
        action: item.action || 'click',
        shortcut: item.shortcut || '',
        title: item.title || `Step ${item.displayNumber}`,
        note: item.note || '',
        windowTitle: item.windowTitle || '',
        processName: item.processName || '',
        hasClick: Boolean(item.hasClick) && item.hotspotMode !== 'none',
        hotspotMode: item.hotspotMode || 'point',
        clickX: clickPos.x,
        clickY: clickPos.y,
        targetBox: mappedBox,
        imageSrc: imageDataMap[item.id] || '',
      };
    });

  const payload = {
    title: guide.title || 'Interactive Walkthrough',
    description: guide.description || '',
    author: guide.author || '',
    themeColor,
    startWithSpotlight,
    slides,
  };

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(payload.title)} — Interactive Guide</title>
  <style>
    :root {
      --accent: ${themeColor};
      --bg: #0b1020;
      --panel: #131a2e;
      --panel-2: #1a2340;
      --border: rgba(255,255,255,0.1);
      --text: #f8fafc;
      --muted: #94a3b8;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      background: radial-gradient(circle at top, #17203a 0%, var(--bg) 60%);
      color: var(--text);
      overflow: hidden;
    }
    .shell {
      display: flex;
      flex-direction: column;
      height: 100vh;
      width: 100vw;
    }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 18px;
      background: rgba(19, 26, 46, 0.9);
      border-bottom: 1px solid var(--border);
      backdrop-filter: blur(12px);
      z-index: 20;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .badge {
      padding: 4px 10px;
      border-radius: 999px;
      background: var(--accent);
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.02em;
      white-space: nowrap;
    }
    .doc-title {
      font-size: 15px;
      font-weight: 650;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .controls {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .btn {
      appearance: none;
      border: 1px solid var(--border);
      background: var(--panel-2);
      color: var(--text);
      padding: 7px 12px;
      border-radius: 8px;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: transform 0.12s ease, background 0.15s ease, border-color 0.15s ease;
    }
    .btn:hover:not(:disabled) {
      background: #233058;
      border-color: rgba(255,255,255,0.22);
    }
    .btn:active:not(:disabled) { transform: scale(0.97); }
    .btn:disabled { opacity: 0.4; cursor: not-allowed; }
    .btn.primary {
      background: var(--accent);
      border-color: transparent;
    }
    .btn.toggle-on {
      border-color: var(--accent);
      box-shadow: 0 0 0 1px var(--accent) inset;
    }
    .progress-track {
      height: 3px;
      width: 100%;
      background: rgba(255,255,255,0.08);
    }
    .progress-fill {
      height: 100%;
      background: linear-gradient(90deg, var(--accent), #38bdf8);
      width: 0%;
      transition: width 0.25s ease;
    }
    .stage-wrap {
      position: relative;
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 18px;
      overflow: hidden;
    }
    .canvas-box {
      position: relative;
      display: inline-flex;
      max-width: 100%;
      max-height: 100%;
      border-radius: 14px;
      overflow: hidden;
      border: 1px solid rgba(255,255,255,0.14);
      box-shadow: 0 24px 70px rgba(0,0,0,0.65);
      background: #0f172a;
      transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1);
      transform-origin: center center;
    }
    .slide-img {
      display: block;
      max-width: calc(100vw - 44px);
      max-height: calc(100vh - 150px);
      width: auto;
      height: auto;
      user-select: none;
      -webkit-user-drag: none;
    }
    .spotlight-svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      transition: opacity 0.2s ease;
    }
    .hotspot-hit {
      position: absolute;
      transform: translate(-50%, -50%);
      cursor: pointer;
      z-index: 6;
      background: transparent;
      border: none;
      padding: 0;
    }
    .hotspot-ring {
      width: 42px;
      height: 42px;
      border-radius: 999px;
      border: 3px solid #38bdf8;
      background: rgba(56, 189, 248, 0.22);
      box-shadow: 0 0 0 6px rgba(56, 189, 248, 0.18), 0 0 24px rgba(56, 189, 248, 0.6);
      animation: meriPulse 1.6s infinite;
    }
    .hotspot-dot {
      position: absolute;
      top: 50%;
      left: 50%;
      width: 12px;
      height: 12px;
      transform: translate(-50%, -50%);
      border-radius: 999px;
      background: #ffffff;
      border: 2px solid var(--accent);
    }
    .hotspot-box {
      position: absolute;
      border: 2.5px solid #38bdf8;
      border-radius: 8px;
      background: rgba(56, 189, 248, 0.16);
      box-shadow: 0 0 22px rgba(56, 189, 248, 0.45);
      cursor: pointer;
      z-index: 6;
      animation: meriBoxPulse 1.6s infinite;
    }
    @keyframes meriPulse {
      0% { transform: scale(0.92); opacity: 0.95; }
      70% { transform: scale(1.22); opacity: 0.55; }
      100% { transform: scale(0.92); opacity: 0.95; }
    }
    @keyframes meriBoxPulse {
      0%, 100% { box-shadow: 0 0 0 2px rgba(56,189,248,0.28), 0 0 18px rgba(56,189,248,0.45); }
      50% { box-shadow: 0 0 0 6px rgba(56,189,248,0.12), 0 0 26px rgba(56,189,248,0.65); }
    }
    .shake {
      animation: meriShake 0.35s ease;
    }
    @keyframes meriShake {
      0%, 100% { transform: translate(-50%, -50%) scale(1); }
      25% { transform: translate(-50%, -50%) scale(1.18); }
      60% { transform: translate(-50%, -50%) scale(0.94); }
    }
    .coachmark {
      position: absolute;
      z-index: 12;
      width: min(320px, 84vw);
      background: rgba(15, 23, 42, 0.95);
      border: 1px solid rgba(148, 163, 184, 0.28);
      border-radius: 12px;
      padding: 12px 14px;
      box-shadow: 0 18px 45px rgba(0, 0, 0, 0.55);
      backdrop-filter: blur(10px);
      color: var(--text);
    }
    .coachmark-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 6px;
      font-size: 11.5px;
      color: #38bdf8;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .coachmark-title {
      font-size: 14.5px;
      font-weight: 700;
      line-height: 1.35;
      margin: 0;
    }
    .coachmark-note {
      margin: 6px 0 0;
      font-size: 12.5px;
      line-height: 1.45;
      color: #cbd5e1;
      white-space: pre-wrap;
    }
    .coachmark-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-top: 10px;
    }
    .kbd {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 6px;
      background: rgba(255,255,255,0.1);
      border: 1px solid rgba(255,255,255,0.22);
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 11px;
    }
    .section-card, .done-card {
      width: min(620px, 92vw);
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 36px;
      text-align: center;
      box-shadow: 0 24px 64px rgba(0,0,0,0.5);
    }
    .section-card h2, .done-card h2 {
      margin: 12px 0 10px;
      font-size: 26px;
    }
    .section-card p, .done-card p {
      color: var(--muted);
      line-height: 1.6;
      margin: 0 0 24px;
    }
    .footer-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 18px;
      background: rgba(19, 26, 46, 0.92);
      border-top: 1px solid var(--border);
      font-size: 12px;
      color: var(--muted);
    }
    .step-select {
      background: var(--panel-2);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 5px 10px;
      font-size: 12.5px;
      max-width: 340px;
    }
  </style>
</head>
<body>
  <div class="shell" id="app">
    <header class="topbar">
      <div class="brand">
        <span class="badge" id="step-pill">Step 1</span>
        <span class="doc-title" id="guide-title">${escapeHtml(payload.title)}</span>
      </div>
      <div class="controls">
        <select class="step-select" id="step-jump" aria-label="Jump to step"></select>
        <button class="btn" id="btn-spotlight" title="Toggle spotlight around click target">Spotlight</button>
        <button class="btn" id="btn-zoom" title="Focus zoom around hotspot">Focus Zoom</button>
        <button class="btn" id="btn-prev">Prev</button>
        <button class="btn primary" id="btn-next">Next</button>
        <button class="btn" id="btn-fullscreen" title="Toggle fullscreen">Fullscreen</button>
      </div>
    </header>
    <div class="progress-track"><div class="progress-fill" id="progress-fill"></div></div>
    <main class="stage-wrap" id="stage"></main>
    <footer class="footer-bar">
      <span id="meta-info">Click the highlighted target or press Right Arrow / Space</span>
      <span>Built offline &amp; free with MeriApp</span>
    </footer>
  </div>

  <script>
    (function () {
      const DATA = ${safeJsonForHtml(payload)};
      let index = 0;
      let spotlight = DATA.startWithSpotlight !== false;
      let focusZoom = false;

      const stage = document.getElementById('stage');
      const pill = document.getElementById('step-pill');
      const jump = document.getElementById('step-jump');
      const progressFill = document.getElementById('progress-fill');
      const btnPrev = document.getElementById('btn-prev');
      const btnNext = document.getElementById('btn-next');
      const btnSpotlight = document.getElementById('btn-spotlight');
      const btnZoom = document.getElementById('btn-zoom');
      const btnFullscreen = document.getElementById('btn-fullscreen');
      const metaInfo = document.getElementById('meta-info');

      function populateJump() {
        jump.innerHTML = '';
        DATA.slides.forEach((s, i) => {
          const opt = document.createElement('option');
          opt.value = String(i);
          opt.textContent = s.kind === 'section'
            ? 'Section: ' + s.title
            : ('Step ' + s.stepNumber + ': ' + s.title);
          jump.appendChild(opt);
        });
        const endOpt = document.createElement('option');
        endOpt.value = String(DATA.slides.length);
        endOpt.textContent = 'Finish';
        jump.appendChild(endOpt);
      }

      function computeCoachmarkStyle(cx, cy) {
        const rightHalf = cx > 0.52;
        const bottomHalf = cy > 0.58;
        const leftPct = rightHalf ? Math.max(4, (cx * 100) - 34) : Math.min(64, (cx * 100) + 4);
        const topPct = bottomHalf ? Math.max(5, (cy * 100) - 24) : Math.min(72, (cy * 100) + 5);
        return 'left:' + leftPct.toFixed(2) + '%;top:' + topPct.toFixed(2) + '%;';
      }

      function render() {
        btnSpotlight.classList.toggle('toggle-on', spotlight);
        btnZoom.classList.toggle('toggle-on', focusZoom);

        const total = DATA.slides.length;
        const isDone = index >= total;
        const pct = total === 0 ? 100 : Math.round((Math.min(index + 1, total) / Math.max(1, total)) * 100);
        progressFill.style.width = (isDone ? 100 : pct) + '%';
        jump.value = String(Math.min(index, total));
        btnPrev.disabled = index <= 0;
        btnNext.disabled = isDone;

        if (total === 0) {
          pill.textContent = 'Empty';
          stage.innerHTML = '<div class="section-card"><h2>No steps in this guide yet</h2><p>Add steps in MeriApp before exporting.</p></div>';
          return;
        }

        if (isDone) {
          pill.textContent = 'Done';
          metaInfo.textContent = 'Walkthrough complete';
          stage.innerHTML =
            '<div class="done-card">' +
              '<span class="badge">Complete</span>' +
              '<h2>' + escapeText(DATA.title) + '</h2>' +
              '<p>' + escapeText(DATA.description || 'You finished every step of this interactive walkthrough.') + '</p>' +
              '<button class="btn primary" id="btn-replay">Replay Demo</button>' +
            '</div>';
          document.getElementById('btn-replay').addEventListener('click', function () {
            index = 0;
            render();
          });
          return;
        }

        const slide = DATA.slides[index];
        if (slide.kind === 'section') {
          pill.textContent = 'Section';
          metaInfo.textContent = 'Press Next or Space to continue';
          stage.innerHTML =
            '<div class="section-card">' +
              '<span class="badge">Section</span>' +
              '<h2>' + escapeText(slide.title) + '</h2>' +
              (slide.note ? '<p>' + escapeText(slide.note) + '</p>' : '<p>Continue to the next step below.</p>') +
              '<button class="btn primary" id="btn-sec-next">Continue</button>' +
            '</div>';
          document.getElementById('btn-sec-next').addEventListener('click', nextStep);
          return;
        }

        pill.textContent = 'Step ' + slide.stepNumber;
        metaInfo.textContent = [slide.processName, slide.windowTitle].filter(Boolean).join(' • ') || 'Click the highlighted target to continue';

        const box = document.createElement('div');
        box.className = 'canvas-box';

        const img = document.createElement('img');
        img.className = 'slide-img';
        img.alt = slide.title;
        img.src = slide.imageSrc;
        box.appendChild(img);

        if (focusZoom && slide.hasClick) {
          const originX = (slide.clickX * 100).toFixed(2) + '%';
          const originY = (slide.clickY * 100).toFixed(2) + '%';
          box.style.transformOrigin = originX + ' ' + originY;
          box.style.transform = 'scale(1.28)';
        }

        if (spotlight && slide.hasClick) {
          const svgNS = 'http://www.w3.org/2000/svg';
          const maskId = 'spot_' + index;
          const svg = document.createElementNS(svgNS, 'svg');
          svg.setAttribute('class', 'spotlight-svg');
          svg.setAttribute('viewBox', '0 0 1000 1000');
          svg.setAttribute('preserveAspectRatio', 'none');
          const defs = document.createElementNS(svgNS, 'defs');
          const mask = document.createElementNS(svgNS, 'mask');
          mask.setAttribute('id', maskId);

          const fullWhite = document.createElementNS(svgNS, 'rect');
          fullWhite.setAttribute('x', '0');
          fullWhite.setAttribute('y', '0');
          fullWhite.setAttribute('width', '1000');
          fullWhite.setAttribute('height', '1000');
          fullWhite.setAttribute('fill', 'white');
          mask.appendChild(fullWhite);

          if (slide.hotspotMode === 'box' && slide.targetBox) {
            const cut = document.createElementNS(svgNS, 'rect');
            cut.setAttribute('x', String(Math.max(0, (slide.targetBox.x - 0.01) * 1000)));
            cut.setAttribute('y', String(Math.max(0, (slide.targetBox.y - 0.01) * 1000)));
            cut.setAttribute('width', String(Math.min(1000, (slide.targetBox.w + 0.02) * 1000)));
            cut.setAttribute('height', String(Math.min(1000, (slide.targetBox.h + 0.02) * 1000)));
            cut.setAttribute('rx', '16');
            cut.setAttribute('fill', 'black');
            mask.appendChild(cut);
          } else {
            const hole = document.createElementNS(svgNS, 'circle');
            hole.setAttribute('cx', String(slide.clickX * 1000));
            hole.setAttribute('cy', String(slide.clickY * 1000));
            hole.setAttribute('r', '65');
            hole.setAttribute('fill', 'black');
            mask.appendChild(hole);
          }

          defs.appendChild(mask);
          svg.appendChild(defs);

          const dimmer = document.createElementNS(svgNS, 'rect');
          dimmer.setAttribute('x', '0');
          dimmer.setAttribute('y', '0');
          dimmer.setAttribute('width', '1000');
          dimmer.setAttribute('height', '1000');
          dimmer.setAttribute('fill', 'rgba(4, 8, 20, 0.56)');
          dimmer.setAttribute('mask', 'url(#' + maskId + ')');
          svg.appendChild(dimmer);
          box.appendChild(svg);
        }

        let hotspotEl = null;
        if (slide.hasClick) {
          if (slide.hotspotMode === 'box' && slide.targetBox) {
            hotspotEl = document.createElement('div');
            hotspotEl.className = 'hotspot-box';
            hotspotEl.style.left = (slide.targetBox.x * 100) + '%';
            hotspotEl.style.top = (slide.targetBox.y * 100) + '%';
            hotspotEl.style.width = (slide.targetBox.w * 100) + '%';
            hotspotEl.style.height = (slide.targetBox.h * 100) + '%';
            hotspotEl.addEventListener('click', function (e) {
              e.stopPropagation();
              nextStep();
            });
            box.appendChild(hotspotEl);
          } else {
            hotspotEl = document.createElement('button');
            hotspotEl.type = 'button';
            hotspotEl.className = 'hotspot-hit';
            hotspotEl.setAttribute('aria-label', slide.title);
            hotspotEl.style.left = (slide.clickX * 100) + '%';
            hotspotEl.style.top = (slide.clickY * 100) + '%';
            hotspotEl.innerHTML = '<div class="hotspot-ring"><div class="hotspot-dot"></div></div>';
            hotspotEl.addEventListener('click', function (e) {
              e.stopPropagation();
              nextStep();
            });
            box.appendChild(hotspotEl);
          }

          box.addEventListener('click', function () {
            if (hotspotEl) {
              hotspotEl.classList.remove('shake');
              void hotspotEl.offsetWidth;
              hotspotEl.classList.add('shake');
            }
          });
        }

        const coach = document.createElement('div');
        coach.className = 'coachmark';
        coach.setAttribute('style', slide.hasClick ? computeCoachmarkStyle(slide.clickX, slide.clickY) : 'left:24px;bottom:24px;');
        coach.addEventListener('click', function (e) { e.stopPropagation(); });
        coach.innerHTML =
          '<div class="coachmark-head">' +
            '<span>Step ' + slide.stepNumber + '</span>' +
            (slide.shortcut ? '<span class="kbd">' + escapeText(slide.shortcut) + '</span>' : '') +
          '</div>' +
          '<p class="coachmark-title">' + escapeText(slide.title) + '</p>' +
          (slide.note ? '<p class="coachmark-note">' + escapeText(slide.note) + '</p>' : '') +
          '<div class="coachmark-foot">' +
            '<button class="btn" id="c-prev" ' + (index === 0 ? 'disabled' : '') + '>Back</button>' +
            '<button class="btn primary" id="c-next">' + (index === DATA.slides.length - 1 ? 'Finish' : 'Next Step') + '</button>' +
          '</div>';

        box.appendChild(coach);
        stage.innerHTML = '';
        stage.appendChild(box);

        document.getElementById('c-prev').addEventListener('click', prevStep);
        document.getElementById('c-next').addEventListener('click', nextStep);
      }

      function escapeText(str) {
        return String(str || '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
      }

      function nextStep() {
        if (index < DATA.slides.length) {
          index += 1;
          render();
        }
      }

      function prevStep() {
        if (index > 0) {
          index -= 1;
          render();
        }
      }

      btnPrev.addEventListener('click', prevStep);
      btnNext.addEventListener('click', nextStep);
      jump.addEventListener('change', function () {
        index = Number(jump.value) || 0;
        render();
      });
      btnSpotlight.addEventListener('click', function () {
        spotlight = !spotlight;
        render();
      });
      btnZoom.addEventListener('click', function () {
        focusZoom = !focusZoom;
        render();
      });
      btnFullscreen.addEventListener('click', function () {
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
        } else {
          document.exitFullscreen && document.exitFullscreen();
        }
      });

      document.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowRight' || e.key === ' ') {
          e.preventDefault();
          nextStep();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          prevStep();
        }
      });

      populateJump();
      render();
    })();
  </script>
</body>
</html>`;
}

module.exports = {
  buildInteractiveHtml,
  escapeHtml,
};
