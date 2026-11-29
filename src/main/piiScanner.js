function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function passesLuhn(digits) {
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function maskPreview(text, category) {
  const raw = String(text || '').trim();
  if (category === 'email') {
    const at = raw.indexOf('@');
    if (at > 1) return `${raw[0]}***${raw.slice(at)}`;
  }
  if (category === 'card') {
    const digits = raw.replace(/\D/g, '');
    if (digits.length >= 4) return `**** **** **** ${digits.slice(-4)}`;
  }
  if (raw.length > 10 && category === 'token') {
    return `${raw.slice(0, 6)}...${raw.slice(-3)}`;
  }
  return raw;
}

function buildMatchers(options = {}) {
  const categories = Array.isArray(options.categories) && options.categories.length
    ? new Set(options.categories)
    : new Set(['email', 'phone', 'ip', 'token', 'card', 'custom']);

  const matchers = [];

  if (categories.has('email')) {
    matchers.push({
      category: 'email',
      label: 'Email Address',
      regex: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
    });
  }

  if (categories.has('ip')) {
    matchers.push({
      category: 'ip',
      label: 'IP Address',
      regex: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|1?\d\d?)\b/g,
    });
  }

  if (categories.has('token')) {
    matchers.push({
      category: 'token',
      label: 'API Key / Token',
      regex: /(?:(?:sk|pk|rk)[_\s]+(?:live|test)[_\s]+[A-Za-z0-9_-]{8,}|(?:ghp|gho|xoxb|xoxp)[_\s-]+[A-Za-z0-9_-]{8,}|github[_\s]+pat[_\s]+[A-Za-z0-9_-]{8,}|(?:AKIA|AIza)[A-Za-z0-9_-]{10,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]+)?)/g,
    });
  }

  if (categories.has('card')) {
    matchers.push({
      category: 'card',
      label: 'Payment Card',
      regex: /\b(?:\d{4}[-\s]?){3}\d{4}\b/g,
      validate: (str) => passesLuhn(str.replace(/\D/g, '')),
    });
  }

  if (categories.has('phone')) {
    matchers.push({
      category: 'phone',
      label: 'Phone Number',
      regex: /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g,
      validate: (str) => {
        const digits = str.replace(/\D/g, '');
        return digits.length >= 10 && digits.length <= 15;
      },
    });
  }

  if (categories.has('custom') && Array.isArray(options.customKeywords)) {
    const cleanKeywords = options.customKeywords
      .map((k) => String(k || '').trim())
      .filter((k) => k.length >= 2);
    if (cleanKeywords.length) {
      const pattern = cleanKeywords.map(escapeRegExp).join('|');
      matchers.push({
        category: 'custom',
        label: 'Custom Keyword',
        regex: new RegExp(pattern, 'gi'),
      });
    }
  }

  return matchers;
}

function projectMatchToBox(wordSpans, mStart, mEnd) {
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  let matchedAny = false;

  for (const w of wordSpans) {
    if (w.end <= mStart || w.start >= mEnd) continue;
    const textLen = Math.max(1, w.text.length);
    const localStart = Math.max(0, mStart - w.start);
    const localEnd = Math.min(textLen, mEnd - w.start);
    const leftFrac = localStart / textLen;
    const rightFrac = localEnd / textLen;

    const wx1 = clamp01(w.x + leftFrac * w.w);
    const wx2 = clamp01(w.x + rightFrac * w.w);
    const wy1 = clamp01(w.y);
    const wy2 = clamp01(w.y + w.h);

    if (wx2 > wx1 && wy2 > wy1) {
      minX = Math.min(minX, wx1);
      minY = Math.min(minY, wy1);
      maxX = Math.max(maxX, wx2);
      maxY = Math.max(maxY, wy2);
      matchedAny = true;
    }
  }

  if (!matchedAny) return null;

  const padX = 0.004;
  const padY = 0.004;
  const bx = clamp01(minX - padX);
  const by = clamp01(minY - padY);
  const br = clamp01(maxX + padX);
  const bb = clamp01(maxY + padY);
  return {
    x: Number(bx.toFixed(5)),
    y: Number(by.toFixed(5)),
    w: Number(Math.max(0.01, br - bx).toFixed(5)),
    h: Number(Math.max(0.01, bb - by).toFixed(5)),
  };
}

function detectPiiInOcrLines(lines, options = {}) {
  const matchers = buildMatchers(options);
  const findings = [];
  const seenKeys = new Set();

  for (const line of lines || []) {
    const words = Array.isArray(line.words) ? line.words : [];
    if (!words.length) continue;

    let joined = '';
    const wordSpans = [];
    for (const word of words) {
      const text = String(word.text || '');
      if (!text) continue;
      if (joined.length > 0) joined += ' ';
      const start = joined.length;
      joined += text;
      const end = joined.length;
      wordSpans.push({
        text,
        start,
        end,
        x: Number(word.x) || 0,
        y: Number(word.y) || 0,
        w: Number(word.w) || 0,
        h: Number(word.h) || 0,
      });
    }

    if (!joined) continue;

    for (const matcher of matchers) {
      matcher.regex.lastIndex = 0;
      let match;
      while ((match = matcher.regex.exec(joined)) !== null) {
        const value = match[0];
        if (!value) break;
        if (matcher.validate && !matcher.validate(value)) continue;

        const mStart = match.index;
        const mEnd = mStart + value.length;
        const box = projectMatchToBox(wordSpans, mStart, mEnd);
        if (!box) continue;

        const dedupKey = `${Math.round(box.x * 200)}_${Math.round(box.y * 200)}_${value.toLowerCase()}`;
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);

        findings.push({
          category: matcher.category,
          label: matcher.label,
          matchedText: value,
          previewText: maskPreview(value, matcher.category),
          box,
        });
      }
    }
  }

  return findings;
}

function filterOutAlreadyRedacted(findings, existingAnnotations = []) {
  const redactions = (existingAnnotations || []).filter(
    (a) => a.type === 'blur' || a.type === 'pixelate' || a.type === 'blackout'
  );
  if (!redactions.length) return findings;

  return findings.filter((f) => {
    const cx = f.box.x + f.box.w / 2;
    const cy = f.box.y + f.box.h / 2;
    return !redactions.some(
      (r) => cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h
    );
  });
}

function applyPiiRedactionsToGuide(guide, redactions, redactionStyle = 'blur') {
  const allowedStyle = ['blur', 'pixelate', 'blackout'].includes(redactionStyle)
    ? redactionStyle
    : 'blur';

  const byStep = new Map();
  for (const item of redactions || []) {
    if (!item || !item.stepId || !item.box) continue;
    if (!byStep.has(item.stepId)) byStep.set(item.stepId, []);
    byStep.get(item.stepId).push(item);
  }

  const nextSteps = (guide.steps || []).map((step) => {
    const items = byStep.get(step.id);
    if (!items || !items.length) return step;
    const added = items.map((m, idx) => ({
      id: `ann_pii_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      type: allowedStyle,
      x: clamp01(Number(m.box.x)),
      y: clamp01(Number(m.box.y)),
      w: Math.max(0.01, Math.min(1, Number(m.box.w))),
      h: Math.max(0.01, Math.min(1, Number(m.box.h))),
      autoRedacted: true,
      category: m.category || 'pii',
    }));
    return {
      ...step,
      annotations: [...(step.annotations || []), ...added],
    };
  });

  return {
    ...guide,
    steps: nextSteps,
  };
}

module.exports = {
  detectPiiInOcrLines,
  filterOutAlreadyRedacted,
  applyPiiRedactionsToGuide,
  passesLuhn,
  maskPreview,
};
