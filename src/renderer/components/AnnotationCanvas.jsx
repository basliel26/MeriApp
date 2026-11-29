import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Crop,
  Crosshair,
  EyeOff,
  Grid,
  MousePointer,
  RotateCcw,
  Shield,
  Square,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react';

const COLORS = ['#f43f5e', '#38bdf8', '#22c55e', '#f59e0b', '#a855f7'];

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function makeId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export default function AnnotationCanvas({ step, imageDataUrl, onUpdateStep }) {
  const [tool, setTool] = useState('select');
  const [color, setColor] = useState('#f43f5e');
  const [selectedAnnId, setSelectedAnnId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [dragMove, setDragMove] = useState(null);
  const [pendingText, setPendingText] = useState(null);
  const [croppedViewUrl, setCroppedViewUrl] = useState(null);

  const overlayRef = useRef(null);

  const isCropTool = tool === 'crop';
  const activeCrop = !isCropTool && step && step.crop ? step.crop : null;

  // Render clean cropped preview image in browser memory when crop is set
  useEffect(() => {
    let cancelled = false;
    if (!imageDataUrl || !activeCrop) {
      setCroppedViewUrl(null);
      return;
    }
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const sx = Math.round(activeCrop.x * img.width);
      const sy = Math.round(activeCrop.y * img.height);
      const sw = Math.max(2, Math.round(activeCrop.w * img.width));
      const sh = Math.max(2, Math.round(activeCrop.h * img.height));
      const canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      setCroppedViewUrl(canvas.toDataURL('image/png'));
    };
    img.src = imageDataUrl;
    return () => {
      cancelled = true;
    };
  }, [imageDataUrl, activeCrop]);

  useEffect(() => {
    setSelectedAnnId(null);
    setDraft(null);
    setPendingText(null);
  }, [step && step.id]);

  // Delete selected annotation on Delete / Backspace when focus isn't inside an input
  useEffect(() => {
    const onKeyDown = (e) => {
      if (!selectedAnnId || !step) return;
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        const nextAnns = (step.annotations || []).filter((a) => a.id !== selectedAnnId);
        setSelectedAnnId(null);
        onUpdateStep({ ...step, annotations: nextAnns });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedAnnId, step, onUpdateStep]);

  const displayedSrc = isCropTool ? imageDataUrl : (croppedViewUrl || imageDataUrl);

  const viewToOriginal = (vx, vy) => {
    if (!activeCrop) return { x: clamp01(vx), y: clamp01(vy) };
    return {
      x: clamp01(activeCrop.x + vx * activeCrop.w),
      y: clamp01(activeCrop.y + vy * activeCrop.h),
    };
  };

  const originalToViewPoint = (ox, oy) => {
    if (!activeCrop) return { x: ox, y: oy };
    return {
      x: (ox - activeCrop.x) / activeCrop.w,
      y: (oy - activeCrop.y) / activeCrop.h,
    };
  };

  const originalToViewRect = (rect) => {
    if (!rect) return null;
    if (!activeCrop) return rect;
    return {
      x: (rect.x - activeCrop.x) / activeCrop.w,
      y: (rect.y - activeCrop.y) / activeCrop.h,
      w: rect.w / activeCrop.w,
      h: rect.h / activeCrop.h,
    };
  };

  const pointerToView = (e) => {
    const el = overlayRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return {
      x: clamp01((e.clientX - rect.left) / Math.max(1, rect.width)),
      y: clamp01((e.clientY - rect.top) / Math.max(1, rect.height)),
    };
  };

  const handlePointerDown = (e) => {
    if (!step || !displayedSrc || e.button !== 0) return;
    if (pendingText) return;

    const ptView = pointerToView(e);
    const ptOrig = viewToOriginal(ptView.x, ptView.y);

    if (tool === 'select') {
      setSelectedAnnId(null);
      return;
    }

    if (tool === 'hotspot') {
      onUpdateStep({
        ...step,
        hasClick: true,
        hotspotMode: 'point',
        clickXRatio: Number(ptOrig.x.toFixed(5)),
        clickYRatio: Number(ptOrig.y.toFixed(5)),
      });
      return;
    }

    if (tool === 'text') {
      setPendingText({
        vx: ptView.x,
        vy: ptView.y,
        ox: ptOrig.x,
        oy: ptOrig.y,
        value: '',
      });
      return;
    }

    setDraft({
      tool,
      startX: ptOrig.x,
      startY: ptOrig.y,
      curX: ptOrig.x,
      curY: ptOrig.y,
    });
  };

  const handlePointerMove = (e) => {
    if (!step) return;

    if (dragMove) {
      const ptOrig = (() => {
        const pv = pointerToView(e);
        return viewToOriginal(pv.x, pv.y);
      })();
      const dx = ptOrig.x - dragMove.startOrigX;
      const dy = ptOrig.y - dragMove.startOrigY;

      if (dragMove.kind === 'hotspot') {
        onUpdateStep({
          ...step,
          clickXRatio: clamp01(dragMove.origClickX + dx),
          clickYRatio: clamp01(dragMove.origClickY + dy),
        });
        return;
      }

      const nextAnns = (step.annotations || []).map((a) => {
        if (a.id !== dragMove.id) return a;
        const base = dragMove.snapshot;
        if (base.type === 'arrow') {
          return {
            ...base,
            x1: clamp01(base.x1 + dx),
            y1: clamp01(base.y1 + dy),
            x2: clamp01(base.x2 + dx),
            y2: clamp01(base.y2 + dy),
          };
        }
        if (base.type === 'text') {
          return {
            ...base,
            x: clamp01(base.x + dx),
            y: clamp01(base.y + dy),
          };
        }
        return {
          ...base,
          x: clamp01(Math.min(1 - base.w, Math.max(0, base.x + dx))),
          y: clamp01(Math.min(1 - base.h, Math.max(0, base.y + dy))),
        };
      });
      onUpdateStep({ ...step, annotations: nextAnns });
      return;
    }

    if (draft) {
      const pv = pointerToView(e);
      const po = viewToOriginal(pv.x, pv.y);
      setDraft((prev) => prev && { ...prev, curX: po.x, curY: po.y });
    }
  };

  const handlePointerUp = () => {
    if (dragMove) {
      setDragMove(null);
      return;
    }
    if (!draft || !step) return;

    const x = Math.min(draft.startX, draft.curX);
    const y = Math.min(draft.startY, draft.curY);
    const w = Math.abs(draft.curX - draft.startX);
    const h = Math.abs(draft.curY - draft.startY);

    if (draft.tool === 'crop') {
      if (w >= 0.05 && h >= 0.05) {
        onUpdateStep({
          ...step,
          crop: {
            x: Number(x.toFixed(5)),
            y: Number(y.toFixed(5)),
            w: Number(w.toFixed(5)),
            h: Number(h.toFixed(5)),
          },
        });
        setTool('select');
      }
      setDraft(null);
      return;
    }

    if (draft.tool === 'arrow') {
      const dist = Math.hypot(draft.curX - draft.startX, draft.curY - draft.startY);
      if (dist >= 0.02) {
        const ann = {
          id: makeId('ann'),
          type: 'arrow',
          x1: Number(draft.startX.toFixed(5)),
          y1: Number(draft.startY.toFixed(5)),
          x2: Number(draft.curX.toFixed(5)),
          y2: Number(draft.curY.toFixed(5)),
          color,
          strokeWidth: 5,
        };
        onUpdateStep({ ...step, annotations: [...(step.annotations || []), ann] });
        setSelectedAnnId(ann.id);
      }
      setDraft(null);
      return;
    }

    if (w >= 0.015 && h >= 0.015) {
      const ann = {
        id: makeId('ann'),
        type: draft.tool,
        x: Number(x.toFixed(5)),
        y: Number(y.toFixed(5)),
        w: Number(w.toFixed(5)),
        h: Number(h.toFixed(5)),
        color,
        strokeWidth: 4,
      };
      onUpdateStep({ ...step, annotations: [...(step.annotations || []), ann] });
      setSelectedAnnId(ann.id);
    }
    setDraft(null);
  };

  const commitPendingText = () => {
    if (!pendingText || !step) {
      setPendingText(null);
      return;
    }
    const text = pendingText.value.trim();
    if (text) {
      const ann = {
        id: makeId('ann'),
        type: 'text',
        x: Number(pendingText.ox.toFixed(5)),
        y: Number(pendingText.oy.toFixed(5)),
        text,
        color,
        bgColor: '#0f172a',
        fontSize: 18,
      };
      onUpdateStep({ ...step, annotations: [...(step.annotations || []), ann] });
      setSelectedAnnId(ann.id);
    }
    setPendingText(null);
  };

  const undoLastAnnotation = () => {
    if (!step || !step.annotations || !step.annotations.length) return;
    onUpdateStep({
      ...step,
      annotations: step.annotations.slice(0, -1),
    });
    setSelectedAnnId(null);
  };

  const deleteSelectedAnnotation = () => {
    if (!step || !selectedAnnId) return;
    onUpdateStep({
      ...step,
      annotations: (step.annotations || []).filter((a) => a.id !== selectedAnnId),
    });
    setSelectedAnnId(null);
  };

  const resetCrop = () => {
    if (!step || !step.crop) return;
    onUpdateStep({ ...step, crop: null });
    setTool('select');
  };

  const renderedAnns = useMemo(() => {
    if (!step) return [];
    return (step.annotations || []).map((a) => {
      if (a.type === 'arrow') {
        const p1 = originalToViewPoint(a.x1, a.y1);
        const p2 = originalToViewPoint(a.x2, a.y2);
        return { ...a, vx1: p1.x, vy1: p1.y, vx2: p2.x, vy2: p2.y };
      }
      if (a.type === 'text') {
        const p = originalToViewPoint(a.x, a.y);
        return { ...a, vx: p.x, vy: p.y };
      }
      const r = originalToViewRect(a);
      return { ...a, vx: r.x, vy: r.y, vw: r.w, vh: r.h };
    });
  }, [step, activeCrop]);

  const draftViewRect = useMemo(() => {
    if (!draft) return null;
    if (draft.tool === 'arrow') {
      const p1 = originalToViewPoint(draft.startX, draft.startY);
      const p2 = originalToViewPoint(draft.curX, draft.curY);
      return { kind: 'arrow', x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
    }
    const r = originalToViewRect({
      x: Math.min(draft.startX, draft.curX),
      y: Math.min(draft.startY, draft.curY),
      w: Math.abs(draft.curX - draft.startX),
      h: Math.abs(draft.curY - draft.startY),
    });
    return { kind: 'rect', ...r };
  }, [draft, activeCrop]);

  if (!step) {
    return (
      <div className="stage-panel">
        <div className="canvas-viewport" style={{ color: 'var(--text-soft)' }}>
          Select a step on the left or record new clicks to start editing.
        </div>
      </div>
    );
  }

  if (step.kind === 'section') {
    return (
      <div className="stage-panel">
        <div className="canvas-viewport">
          <div className="modal-card" style={{ textAlign: 'center', alignItems: 'center' }}>
            <span className="meta-pill">Section Divider</span>
            <h2 style={{ margin: '6px 0' }}>{step.title || 'Untitled Section'}</h2>
            <p style={{ margin: 0, color: 'var(--text-soft)', lineHeight: 1.55 }}>
              {step.note || 'Edit the section heading and intro note in the inspector on the right.'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const clickView = step.hasClick
    ? originalToViewPoint(step.clickXRatio ?? 0.5, step.clickYRatio ?? 0.5)
    : null;
  const targetBoxView = step.targetBox ? originalToViewRect(step.targetBox) : null;

  const tools = [
    { id: 'select', label: 'Select', icon: MousePointer },
    { id: 'hotspot', label: 'Hotspot', icon: Crosshair },
    { id: 'blur', label: 'Blur', icon: EyeOff },
    { id: 'pixelate', label: 'Mosaic', icon: Grid },
    { id: 'blackout', label: 'Blackout', icon: Shield },
    { id: 'box', label: 'Highlight', icon: Square },
    { id: 'arrow', label: 'Arrow', icon: ArrowUpRight },
    { id: 'text', label: 'Label', icon: Type },
    { id: 'crop', label: 'Crop', icon: Crop },
  ];

  return (
    <div className="stage-panel">
      <div className="tool-bar">
        <div className="tool-group">
          {tools.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                className={`btn ${tool === t.id ? 'btn-active' : ''}`}
                onClick={() => setTool(t.id)}
                title={t.label}
              >
                <Icon size={14} />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="tool-group">
          {COLORS.map((c) => (
            <button
              key={c}
              className={`color-swatch ${color === c ? 'active' : ''}`}
              style={{ background: c }}
              onClick={() => setColor(c)}
              title={`Color ${c}`}
            />
          ))}
          {step.crop && (
            <button className="btn" onClick={resetCrop} title="Reset crop to full capture">
              <RotateCcw size={13} />
              Reset Crop
            </button>
          )}
          <button
            className="btn"
            onClick={undoLastAnnotation}
            disabled={!step.annotations || step.annotations.length === 0}
            title="Undo last annotation"
          >
            <Undo2 size={14} />
          </button>
          <button
            className="btn btn-danger"
            onClick={deleteSelectedAnnotation}
            disabled={!selectedAnnId}
            title="Delete selected annotation"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      <div className="canvas-viewport">
        {!displayedSrc ? (
          <div style={{ color: 'var(--text-soft)' }}>No screenshot image attached to this step.</div>
        ) : (
          <div className="canvas-wrapper">
            <img src={displayedSrc} alt={step.title} />
            <div
              ref={overlayRef}
              className="canvas-overlay"
              style={{ cursor: tool === 'select' ? 'default' : 'crosshair' }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
            >
              {/* Crop preview frame when crop tool is active */}
              {isCropTool && step.crop && !draftViewRect && (
                <div
                  style={{
                    position: 'absolute',
                    left: `${step.crop.x * 100}%`,
                    top: `${step.crop.y * 100}%`,
                    width: `${step.crop.w * 100}%`,
                    height: `${step.crop.h * 100}%`,
                    border: '2px dashed #38bdf8',
                    boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.55)',
                    pointerEvents: 'none',
                  }}
                />
              )}

              {/* Blur, Pixelate, Box & Text annotations */}
              {renderedAnns.map((ann) => {
                const isSel = selectedAnnId === ann.id;
                const onSelectDown = (e) => {
                  if (tool !== 'select') return;
                  e.stopPropagation();
                  setSelectedAnnId(ann.id);
                  const pv = pointerToView(e);
                  const po = viewToOriginal(pv.x, pv.y);
                  setDragMove({
                    kind: 'ann',
                    id: ann.id,
                    startOrigX: po.x,
                    startOrigY: po.y,
                    snapshot: step.annotations.find((x) => x.id === ann.id),
                  });
                };

                if (ann.type === 'blur' || ann.type === 'pixelate' || ann.type === 'blackout') {
                  const previewClass = ann.type === 'blackout'
                    ? 'ann-blackout-preview'
                    : (ann.type === 'pixelate' ? 'ann-pixelate-preview' : 'ann-blur-preview');
                  return (
                    <div
                      key={ann.id}
                      onPointerDown={onSelectDown}
                      className={`${previewClass} ${isSel ? 'ann-selected-ring' : ''}`}
                      style={{
                        left: `${ann.vx * 100}%`,
                        top: `${ann.vy * 100}%`,
                        width: `${ann.vw * 100}%`,
                        height: `${ann.vh * 100}%`,
                        cursor: tool === 'select' ? 'move' : 'crosshair',
                      }}
                    />
                  );
                }

                if (ann.type === 'box') {
                  return (
                    <div
                      key={ann.id}
                      onPointerDown={onSelectDown}
                      className={isSel ? 'ann-selected-ring' : ''}
                      style={{
                        position: 'absolute',
                        left: `${ann.vx * 100}%`,
                        top: `${ann.vy * 100}%`,
                        width: `${ann.vw * 100}%`,
                        height: `${ann.vh * 100}%`,
                        border: `3px solid ${ann.color || '#f43f5e'}`,
                        borderRadius: 8,
                        background: 'rgba(244, 63, 94, 0.08)',
                        cursor: tool === 'select' ? 'move' : 'crosshair',
                      }}
                    />
                  );
                }

                if (ann.type === 'text') {
                  return (
                    <div
                      key={ann.id}
                      onPointerDown={onSelectDown}
                      className={isSel ? 'ann-selected-ring' : ''}
                      style={{
                        position: 'absolute',
                        left: `${ann.vx * 100}%`,
                        top: `${ann.vy * 100}%`,
                        background: ann.bgColor || '#0f172a',
                        color: '#ffffff',
                        border: `2px solid ${ann.color || '#38bdf8'}`,
                        borderRadius: 8,
                        padding: '4px 10px',
                        fontSize: 13,
                        fontWeight: 700,
                        whiteSpace: 'nowrap',
                        boxShadow: '0 6px 16px rgba(0,0,0,0.45)',
                        cursor: tool === 'select' ? 'move' : 'crosshair',
                      }}
                    >
                      {ann.text}
                    </div>
                  );
                }

                return null;
              })}

              {/* SVG Vector Arrows layer */}
              <svg
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
              >
                {renderedAnns
                  .filter((a) => a.type === 'arrow')
                  .map((ann) => {
                    const x1 = ann.vx1 * 1000;
                    const y1 = ann.vy1 * 1000;
                    const x2 = ann.vx2 * 1000;
                    const y2 = ann.vy2 * 1000;
                    const angle = Math.atan2(y2 - y1, x2 - x1);
                    const head = 28;
                    const pA = `${x2 - head * Math.cos(angle - Math.PI / 6)},${y2 - head * Math.sin(angle - Math.PI / 6)}`;
                    const pB = `${x2 - head * Math.cos(angle + Math.PI / 6)},${y2 - head * Math.sin(angle + Math.PI / 6)}`;
                    const isSel = selectedAnnId === ann.id;
                    return (
                      <g
                        key={ann.id}
                        style={{ pointerEvents: tool === 'select' ? 'stroke' : 'none', cursor: 'move' }}
                        onPointerDown={(e) => {
                          if (tool !== 'select') return;
                          e.stopPropagation();
                          setSelectedAnnId(ann.id);
                          const pv = pointerToView(e);
                          const po = viewToOriginal(pv.x, pv.y);
                          setDragMove({
                            kind: 'ann',
                            id: ann.id,
                            startOrigX: po.x,
                            startOrigY: po.y,
                            snapshot: step.annotations.find((x) => x.id === ann.id),
                          });
                        }}
                      >
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2 - Math.cos(angle) * 14}
                          y2={y2 - Math.sin(angle) * 14}
                          stroke={ann.color || '#f43f5e'}
                          strokeWidth={isSel ? 11 : 8}
                          strokeLinecap="round"
                        />
                        <polygon points={`${x2},${y2} ${pA} ${pB}`} fill={ann.color || '#f43f5e'} />
                      </g>
                    );
                  })}

                {draftViewRect && draftViewRect.kind === 'arrow' && (
                  <line
                    x1={draftViewRect.x1 * 1000}
                    y1={draftViewRect.y1 * 1000}
                    x2={draftViewRect.x2 * 1000}
                    y2={draftViewRect.y2 * 1000}
                    stroke={color}
                    strokeWidth={8}
                    strokeDasharray="12 8"
                    strokeLinecap="round"
                  />
                )}
              </svg>

              {/* Click Target Hotspot Overlay */}
              {!isCropTool && step.hasClick && step.hotspotMode !== 'none' && clickView && (
                step.hotspotMode === 'box' && targetBoxView ? (
                  <div
                    style={{
                      position: 'absolute',
                      left: `${targetBoxView.x * 100}%`,
                      top: `${targetBoxView.y * 100}%`,
                      width: `${targetBoxView.w * 100}%`,
                      height: `${targetBoxView.h * 100}%`,
                      border: '2.5px solid #38bdf8',
                      borderRadius: 7,
                      background: 'rgba(56, 189, 248, 0.16)',
                      boxShadow: '0 0 18px rgba(56, 189, 248, 0.5)',
                      pointerEvents: 'none',
                    }}
                  />
                ) : (
                  <div
                    onPointerDown={(e) => {
                      if (tool !== 'select') return;
                      e.stopPropagation();
                      const pv = pointerToView(e);
                      const po = viewToOriginal(pv.x, pv.y);
                      setDragMove({
                        kind: 'hotspot',
                        startOrigX: po.x,
                        startOrigY: po.y,
                        origClickX: step.clickXRatio,
                        origClickY: step.clickYRatio,
                      });
                    }}
                    title="Click hotspot (drag in Select mode or click with Hotspot tool)"
                    style={{
                      position: 'absolute',
                      left: `${clickView.x * 100}%`,
                      top: `${clickView.y * 100}%`,
                      transform: 'translate(-50%, -50%)',
                      width: 34,
                      height: 34,
                      borderRadius: '999px',
                      border: '3px solid #38bdf8',
                      background: 'rgba(56, 189, 248, 0.25)',
                      boxShadow: '0 0 0 5px rgba(56, 189, 248, 0.18)',
                      cursor: tool === 'select' ? 'move' : 'crosshair',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <div
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: '999px',
                        background: '#ffffff',
                        border: '2px solid #4f46e5',
                      }}
                    />
                  </div>
                )
              )}

              {/* Live rectangle drawing preview */}
              {draftViewRect && draftViewRect.kind === 'rect' && (
                <div
                  style={{
                    position: 'absolute',
                    left: `${draftViewRect.x * 100}%`,
                    top: `${draftViewRect.y * 100}%`,
                    width: `${draftViewRect.w * 100}%`,
                    height: `${draftViewRect.h * 100}%`,
                    border: `2px dashed ${draft.tool === 'crop' ? '#38bdf8' : color}`,
                    background: 'rgba(56, 189, 248, 0.14)',
                    pointerEvents: 'none',
                  }}
                />
              )}

              {/* Inline Text Callout Input Popover (zero native window.prompt dependency!) */}
              {pendingText && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  style={{
                    position: 'absolute',
                    left: `${Math.min(72, pendingText.vx * 100)}%`,
                    top: `${Math.min(82, pendingText.vy * 100)}%`,
                    zIndex: 25,
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-strong)',
                    borderRadius: 10,
                    padding: 8,
                    boxShadow: 'var(--shadow)',
                    display: 'flex',
                    gap: 6,
                    width: 240,
                  }}
                >
                  <input
                    autoFocus
                    className="input"
                    placeholder="Type callout label..."
                    value={pendingText.value}
                    onChange={(e) => setPendingText((p) => p && { ...p, value: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitPendingText();
                      if (e.key === 'Escape') setPendingText(null);
                    }}
                  />
                  <button className="btn btn-primary" onClick={commitPendingText}>Add</button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
