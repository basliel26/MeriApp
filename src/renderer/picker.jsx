import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

function PickerApp() {
  const [config, setConfig] = useState({ mode: 'region', windows: [] });
  const [dragStart, setDragStart] = useState(null);
  const [dragCur, setDragCur] = useState(null);
  const [hoverWin, setHoverWin] = useState(null);

  useEffect(() => {
    const unsub = window.pickerApi.onInit((payload) => {
      if (payload) {
        setConfig(payload);
        setHoverWin(null);
        setDragStart(null);
        setDragCur(null);
      }
    });
    const onKey = (e) => {
      if (e.key === 'Escape') {
        window.pickerApi.cancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unsub();
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const isWindowMode = config.mode === 'window';

  const findWindowAt = (x, y) => {
    const list = Array.isArray(config.windows) ? config.windows : [];
    for (const win of list) {
      const r = win.localRect;
      if (!r) continue;
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
        return win;
      }
    }
    return null;
  };

  const handlePointerDown = (e) => {
    if (e.button === 2) {
      window.pickerApi.cancel();
      return;
    }
    if (e.button !== 0) return;

    if (isWindowMode) {
      const matched = findWindowAt(e.clientX, e.clientY);
      window.pickerApi.submitResult({
        kind: 'window',
        hwnd: matched ? matched.hwnd : 0,
        title: matched ? matched.title : '',
        processName: matched ? matched.processName : '',
        clientX: e.clientX,
        clientY: e.clientY,
      });
      return;
    }

    setDragStart({ x: e.clientX, y: e.clientY });
    setDragCur({ x: e.clientX, y: e.clientY });
  };

  const handlePointerMove = (e) => {
    if (isWindowMode) {
      setHoverWin(findWindowAt(e.clientX, e.clientY));
      return;
    }
    if (dragStart) {
      setDragCur({ x: e.clientX, y: e.clientY });
    }
  };

  const handlePointerUp = () => {
    if (isWindowMode || !dragStart || !dragCur) return;
    const x = Math.min(dragStart.x, dragCur.x);
    const y = Math.min(dragStart.y, dragCur.y);
    const w = Math.abs(dragCur.x - dragStart.x);
    const h = Math.abs(dragCur.y - dragStart.y);
    setDragStart(null);
    setDragCur(null);

    if (w >= 60 && h >= 60) {
      window.pickerApi.submitResult({ kind: 'region', x, y, w, h });
    }
  };

  const regionBox = dragStart && dragCur
    ? {
        x: Math.min(dragStart.x, dragCur.x),
        y: Math.min(dragStart.y, dragCur.y),
        w: Math.abs(dragCur.x - dragStart.x),
        h: Math.abs(dragCur.y - dragStart.y),
      }
    : null;

  const activeBox = isWindowMode ? (hoverWin && hoverWin.localRect) : regionBox;

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onContextMenu={(e) => {
        e.preventDefault();
        window.pickerApi.cancel();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        cursor: isWindowMode ? 'pointer' : 'crosshair',
        userSelect: 'none',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
    >
      {/* Dimmed backdrop when no cutout OR box-shadow cutout around active area */}
      {!activeBox ? (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(2, 6, 23, 0.44)',
          }}
        />
      ) : (
        <div
          style={{
            position: 'fixed',
            left: activeBox.x,
            top: activeBox.y,
            width: activeBox.w,
            height: activeBox.h,
            border: '2.5px solid #38bdf8',
            borderRadius: isWindowMode ? 8 : 4,
            boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.5)',
            background: 'rgba(56, 189, 248, 0.05)',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              position: 'absolute',
              top: Math.max(8, activeBox.y < 38 ? 8 : -34),
              left: 0,
              padding: '5px 11px',
              borderRadius: 999,
              background: '#0f172a',
              color: '#f8fafc',
              border: '1px solid rgba(56, 189, 248, 0.65)',
              fontSize: 12.5,
              fontWeight: 700,
              whiteSpace: 'nowrap',
              boxShadow: '0 8px 20px rgba(0,0,0,0.45)',
            }}
          >
            {isWindowMode && hoverWin
              ? `${hoverWin.friendlyApp || hoverWin.processName} — ${hoverWin.title}`
              : `${Math.round(activeBox.w)} × ${Math.round(activeBox.h)} px`}
          </div>
        </div>
      )}

      {/* Top Instruction Banner */}
      <div
        style={{
          position: 'fixed',
          top: 20,
          left: '50%',
          transform: 'translateX(-50%)',
          background: 'rgba(15, 23, 42, 0.94)',
          color: '#f8fafc',
          border: '1px solid rgba(148, 163, 184, 0.35)',
          borderRadius: 999,
          padding: '9px 18px',
          fontSize: 13.5,
          fontWeight: 600,
          boxShadow: '0 14px 36px rgba(0, 0, 0, 0.5)',
          pointerEvents: 'none',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <span style={{ color: '#38bdf8', fontWeight: 800 }}>
          {isWindowMode ? 'Pick Window:' : 'Select Region:'}
        </span>
        <span>
          {isWindowMode
            ? 'Click any highlighted application window to lock recording'
            : 'Drag a rectangle on screen to record inside it'}
        </span>
        <span style={{ opacity: 0.65, fontSize: 12 }}>· Esc / Right-click to cancel</span>
      </div>
    </div>
  );
}

createRoot(document.getElementById('picker-root')).render(<PickerApp />);
