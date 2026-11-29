import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Camera, Pause, Play, Square, Undo2 } from 'lucide-react';
import './styles.css';

const MODE_LABELS = {
  monitor: 'MON',
  window: 'WIN',
  locked_window: 'LOCK',
  region: 'REG',
};

function PillApp() {
  const [state, setState] = useState({
    status: 'recording',
    stepCount: 0,
    startedAt: null,
    captureMode: 'monitor',
    lastStepTitle: '',
  });
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    window.pillApi.getState().then((s) => s && setState(s));
    const unsub = window.pillApi.onStateChanged((s) => s && setState(s));
    return unsub;
  }, []);

  useEffect(() => {
    const id = setInterval(() => {
      if (state.startedAt && state.status === 'recording') {
        setElapsedSec(Math.max(0, Math.floor((Date.now() - Date.parse(state.startedAt)) / 1000)));
      }
    }, 500);
    return () => clearInterval(id);
  }, [state.startedAt, state.status]);

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const secs = String(elapsedSec % 60).padStart(2, '0');
  const isPaused = state.status === 'paused';
  const modeTag = MODE_LABELS[state.captureMode] || 'MON';

  return (
    <div className="rec-pill" title={state.lastStepTitle ? `Last: ${state.lastStepTitle}` : 'MeriApp Recorder'}>
      <div className="rec-pill-status">
        <span className={`rec-dot ${isPaused ? 'paused' : ''}`} />
        <span className="pill-mode-chip">{modeTag}</span>
        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <span style={{ fontSize: 12.5, lineHeight: 1.1 }}>
            {state.stepCount} {state.stepCount === 1 ? 'step' : 'steps'} · {mins}:{secs}
          </span>
          {state.lastStepTitle && (
            <span
              style={{
                fontSize: 10.5,
                color: '#38bdf8',
                fontWeight: 500,
                maxWidth: 150,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {state.lastStepTitle}
            </span>
          )}
        </div>
      </div>

      <div className="rec-pill-actions">
        <button
          className="pill-btn"
          title="Undo last captured step"
          disabled={!state.stepCount}
          style={!state.stepCount ? { opacity: 0.4, cursor: 'not-allowed' } : undefined}
          onClick={() => window.pillApi.undoLast()}
        >
          <Undo2 size={13} />
        </button>
        <button
          className="pill-btn"
          title="Take manual snapshot"
          onClick={() => window.pillApi.snap()}
        >
          <Camera size={13} />
        </button>
        {isPaused ? (
          <button
            className="pill-btn"
            title="Resume recording"
            onClick={() => window.pillApi.resume()}
          >
            <Play size={13} />
          </button>
        ) : (
          <button
            className="pill-btn"
            title="Pause recording"
            onClick={() => window.pillApi.pause()}
          >
            <Pause size={13} />
          </button>
        )}
        <button
          className="pill-btn stop"
          title="Stop & Open Editor"
          onClick={() => window.pillApi.stop()}
        >
          <Square size={12} fill="currentColor" />
          Stop
        </button>
      </div>
    </div>
  );
}

createRoot(document.getElementById('pill-root')).render(<PillApp />);
