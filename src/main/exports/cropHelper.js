function normalizeCrop(crop) {
  if (!crop || typeof crop !== 'object') {
    return { x: 0, y: 0, w: 1, h: 1 };
  }
  const x = clamp01(Number(crop.x) || 0);
  const y = clamp01(Number(crop.y) || 0);
  const w = Math.max(0.05, Math.min(1 - x, Number(crop.w) || 1));
  const h = Math.max(0.05, Math.min(1 - y, Number(crop.h) || 1));
  return { x, y, w, h };
}

function clamp01(v) {
  if (!Number.isFinite(v)) return 0.5;
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

function mapPointToCrop(px, py, crop) {
  const c = normalizeCrop(crop);
  return {
    x: clamp01((px - c.x) / c.w),
    y: clamp01((py - c.y) / c.h),
  };
}

function mapRectToCrop(rect, crop) {
  if (!rect) return null;
  const c = normalizeCrop(crop);
  const x1 = clamp01((rect.x - c.x) / c.w);
  const y1 = clamp01((rect.y - c.y) / c.h);
  const x2 = clamp01((rect.x + rect.w - c.x) / c.w);
  const y2 = clamp01((rect.y + rect.h - c.y) / c.h);
  if (x2 <= x1 || y2 <= y1) return null;
  return {
    x: x1,
    y: y1,
    w: x2 - x1,
    h: y2 - y1,
  };
}

function getVisibleItems(guide) {
  const steps = Array.isArray(guide && guide.steps) ? guide.steps : [];
  let num = 0;
  return steps
    .filter((item) => !item.hidden)
    .map((item) => {
      if (item.kind === 'section') {
        return { ...item, displayNumber: null };
      }
      num += 1;
      return { ...item, displayNumber: num };
    });
}

module.exports = {
  normalizeCrop,
  clamp01,
  mapPointToCrop,
  mapRectToCrop,
  getVisibleItems,
};
