import React, { useEffect, useState } from 'react';
import {
  CircleDot,
  Copy,
  Crosshair,
  FilePlus2,
  FolderOpen,
  Monitor,
  MousePointerClick,
  Play,
  RefreshCw,
  Search,
  Settings,
  Sun,
  Moon,
  Trash2,
  X,
} from 'lucide-react';

function displayAccel(accel) {
  return String(accel || '').replace(/CommandOrControl/gi, 'Ctrl');
}

function normalizeAccelInput(raw) {
  return String(raw || '')
    .trim()
    .replace(/^ctrl\+/i, 'CommandOrControl+')
    .replace(/\+ctrl\+/gi, '+CommandOrControl+');
}

function GuideCardThumb({ guideId, coverImage }) {
  const [src, setSrc] = useState(null);

  useEffect(() => {
    let active = true;
    if (!coverImage) {
      setSrc(null);
      return;
    }
    window.meriApi.getStepImageDataUrl(guideId, coverImage).then((url) => {
      if (active) setSrc(url);
    });
    return () => {
      active = false;
    };
  }, [guideId, coverImage]);

  if (!src) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, color: '#94a3b8' }}>
        <MousePointerClick size={28} />
        <span style={{ fontSize: 12 }}>No screenshots yet</span>
      </div>
    );
  }
  return <img src={src} alt="Guide cover" />;
}

export default function LibraryView({
  guides,
  prefs,
  onSavePrefs,
  onOpenGuide,
  onPreviewGuide,
  onCreateBlankGuide,
  onDuplicateGuide,
  onDeleteGuide,
  onStartRecording,
}) {
  const [query, setQuery] = useState('');
  const [showRecordModal, setShowRecordModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);

  const [recTitle, setRecTitle] = useState('');
  const [recMode, setRecMode] = useState(prefs.captureMode || 'monitor');
  const [recShortcuts, setRecShortcuts] = useState(prefs.captureShortcuts !== false);
  const [recTypedFields, setRecTypedFields] = useState(prefs.captureTypedFields !== false);
  const [recBrowserUrl, setRecBrowserUrl] = useState(prefs.captureBrowserUrl !== false);
  const [recAutoBlur, setRecAutoBlur] = useState(prefs.autoBlurPasswords !== false);
  const [openWindows, setOpenWindows] = useState([]);
  const [selectedHwnd, setSelectedHwnd] = useState(0);

  const [authorDraft, setAuthorDraft] = useState(prefs.authorName || '');
  const [hkPauseDraft, setHkPauseDraft] = useState(displayAccel(prefs.hotkeyPauseResume || 'CommandOrControl+Shift+Space'));
  const [hkSnapDraft, setHkSnapDraft] = useState(displayAccel(prefs.hotkeyManualSnap || 'CommandOrControl+Shift+P'));
  const [hkStopDraft, setHkStopDraft] = useState(displayAccel(prefs.hotkeyStop || 'CommandOrControl+Shift+S'));

  useEffect(() => {
    setRecMode(prefs.captureMode || 'monitor');
    setRecShortcuts(prefs.captureShortcuts !== false);
    setRecTypedFields(prefs.captureTypedFields !== false);
    setRecBrowserUrl(prefs.captureBrowserUrl !== false);
    setRecAutoBlur(prefs.autoBlurPasswords !== false);
    setAuthorDraft(prefs.authorName || '');
    setHkPauseDraft(displayAccel(prefs.hotkeyPauseResume || 'CommandOrControl+Shift+Space'));
    setHkSnapDraft(displayAccel(prefs.hotkeyManualSnap || 'CommandOrControl+Shift+P'));
    setHkStopDraft(displayAccel(prefs.hotkeyStop || 'CommandOrControl+Shift+S'));
  }, [prefs]);

  const refreshOpenWindows = async () => {
    if (!window.meriApi || !window.meriApi.listOpenWindows) return;
    try {
      const list = await window.meriApi.listOpenWindows();
      setOpenWindows(list || []);
      if (list && list.length && !list.some((w) => w.hwnd === selectedHwnd)) {
        setSelectedHwnd(list[0].hwnd);
      }
    } catch {
      setOpenWindows([]);
    }
  };

  useEffect(() => {
    if (showRecordModal && recMode === 'locked_window') {
      refreshOpenWindows();
    }
  }, [showRecordModal, recMode]);

  const filtered = guides.filter((g) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (g.title || '').toLowerCase().includes(q) || (g.description || '').toLowerCase().includes(q);
  });

  const handleBeginRecording = async () => {
    const chosenTitle = recTitle.trim();
    const commonOpts = {
      title: chosenTitle,
      captureShortcuts: recShortcuts,
      captureDoubleClicks: prefs.captureDoubleClicks !== false,
      captureTypedFields: recTypedFields,
      captureBrowserUrl: recBrowserUrl,
      autoBlurPasswords: recAutoBlur,
    };

    if (recMode === 'region') {
      setShowRecordModal(false);
      const picked = await window.meriApi.pickCaptureTarget('region');
      if (!picked || picked.canceled || !picked.region) return;
      onStartRecording({
        ...commonOpts,
        captureMode: 'region',
        captureRegion: picked.region,
      });
      setRecTitle('');
      return;
    }

    if (recMode === 'locked_window') {
      let hwndToLock = Number(selectedHwnd) || 0;
      let winTitle = '';
      if (!hwndToLock) {
        setShowRecordModal(false);
        const picked = await window.meriApi.pickCaptureTarget('window');
        if (!picked || picked.canceled || !picked.hwnd) return;
        hwndToLock = picked.hwnd;
        winTitle = picked.title || '';
      } else {
        setShowRecordModal(false);
        const match = openWindows.find((w) => w.hwnd === hwndToLock);
        winTitle = match ? match.title : '';
      }
      onStartRecording({
        ...commonOpts,
        title: chosenTitle || (winTitle ? `Guide: ${winTitle}` : ''),
        captureMode: 'locked_window',
        targetHwnd: hwndToLock,
      });
      setRecTitle('');
      return;
    }

    setShowRecordModal(false);
    onStartRecording({
      ...commonOpts,
      captureMode: recMode,
    });
    setRecTitle('');
  };

  const handlePickWindowOnScreen = async () => {
    const chosenTitle = recTitle.trim();
    setShowRecordModal(false);
    const picked = await window.meriApi.pickCaptureTarget('window');
    if (!picked || picked.canceled || !picked.hwnd) {
      setShowRecordModal(true);
      return;
    }
    onStartRecording({
      title: chosenTitle || (picked.title ? `Guide: ${picked.title}` : ''),
      captureMode: 'locked_window',
      targetHwnd: picked.hwnd,
      captureShortcuts: recShortcuts,
      captureDoubleClicks: prefs.captureDoubleClicks !== false,
      captureTypedFields: recTypedFields,
      captureBrowserUrl: recBrowserUrl,
      autoBlurPasswords: recAutoBlur,
    });
    setRecTitle('');
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-row">
          <div className="brand-logo">
            <MousePointerClick size={17} />
          </div>
          <div>
            <strong style={{ fontSize: 15 }}>MeriApp</strong>
            <span style={{ marginLeft: 8, fontSize: 12, color: 'var(--text-soft)' }}>
              Offline Guide &amp; Interactive Demo Builder
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            className="btn"
            onClick={() => onSavePrefs({ theme: prefs.theme === 'dark' ? 'light' : 'dark' })}
            title="Toggle Dark / Light theme"
          >
            {prefs.theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            {prefs.theme === 'dark' ? 'Light' : 'Dark'}
          </button>
          <button className="btn" onClick={() => setShowSettingsModal(true)}>
            <Settings size={14} />
            Settings
          </button>
          <button className="btn" onClick={onCreateBlankGuide}>
            <FilePlus2 size={14} />
            Blank Guide
          </button>
          <button className="btn btn-record" onClick={() => setShowRecordModal(true)}>
            <CircleDot size={15} />
            Record New Guide
          </button>
        </div>
      </header>

      <div className="library-scroll">
        <section className="hero-card">
          <div>
            <h1>Turn real Windows clicks into guides &amp; interactive tours</h1>
            <p>
              Click through any desktop app or browser. MeriApp detects buttons automatically,
              lets you blur sensitive info, and exports 100% offline to Interactive HTML Demos,
              PDF, Word (.docx), and Markdown.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn btn-record" style={{ padding: '10px 18px', fontSize: 14 }} onClick={() => setShowRecordModal(true)}>
              <CircleDot size={16} />
              Start Recording
            </button>
            <button className="btn" style={{ padding: '10px 16px' }} onClick={onCreateBlankGuide}>
              <FilePlus2 size={15} />
              Build from Images
            </button>
          </div>
        </section>

        <div className="library-toolbar">
          <div className="search-box">
            <Search size={15} />
            <input
              className="input"
              placeholder="Search your guides..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <span style={{ fontSize: 12.5, color: 'var(--text-soft)' }}>
            {filtered.length} {filtered.length === 1 ? 'guide' : 'guides'} stored locally
          </span>
        </div>

        {filtered.length === 0 ? (
          <div className="modal-card" style={{ margin: '36px auto', textAlign: 'center', alignItems: 'center' }}>
            <Monitor size={36} color="var(--cyan)" />
            <h3 style={{ margin: '4px 0' }}>
              {guides.length === 0 ? 'Create your first step-by-step guide' : 'No matching guides found'}
            </h3>
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-soft)', lineHeight: 1.55 }}>
              Hit <strong>Record New Guide</strong> and walk through a task once on Windows — MeriApp handles every screenshot and label for you.
            </p>
            {guides.length === 0 && (
              <button className="btn btn-record" onClick={() => setShowRecordModal(true)}>
                <CircleDot size={15} />
                Record New Guide
              </button>
            )}
          </div>
        ) : (
          <div className="guides-grid">
            {filtered.map((g) => (
              <article key={g.id} className="guide-card">
                <div className="guide-thumb" onClick={() => onOpenGuide(g.id)}>
                  <GuideCardThumb guideId={g.id} coverImage={g.coverImage} />
                  <span className="step-badge-pill">
                    {g.stepCount} {g.stepCount === 1 ? 'step' : 'steps'}
                  </span>
                </div>
                <div className="guide-card-body">
                  <h3 className="guide-card-title" onClick={() => onOpenGuide(g.id)}>
                    {g.title}
                  </h3>
                  <div className="guide-card-meta">
                    Updated {g.updatedAt ? new Date(g.updatedAt).toLocaleString() : 'just now'}
                  </div>
                  <div className="guide-card-actions">
                    <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => onOpenGuide(g.id)}>
                      <FolderOpen size={14} />
                      Edit
                    </button>
                    <button
                      className="btn"
                      title="Preview interactive clickable HTML tour"
                      onClick={() => onPreviewGuide(g.id)}
                    >
                      <Play size={14} />
                    </button>
                    <button
                      className="btn"
                      title="Duplicate guide"
                      onClick={() => onDuplicateGuide(g.id)}
                    >
                      <Copy size={14} />
                    </button>
                    <button
                      className="btn btn-danger"
                      title="Delete guide"
                      onClick={() => setConfirmDelete(g)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Start Recording Modal */}
      {showRecordModal && (
        <div className="modal-backdrop" onClick={() => setShowRecordModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>Start New Recording</h3>
              <button className="btn btn-icon" onClick={() => setShowRecordModal(false)}>
                <X size={15} />
              </button>
            </div>

            <div>
              <label className="field-label">Guide Title</label>
              <input
                autoFocus
                className="input"
                placeholder="e.g., How to Export Monthly Invoices"
                value={recTitle}
                onChange={(e) => setRecTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleBeginRecording();
                }}
              />
            </div>

            <div>
              <label className="field-label">Capture Area</label>
              <select
                className="select"
                value={recMode}
                onChange={(e) => setRecMode(e.target.value)}
              >
                <option value="monitor">Full Monitor (best across multiple apps &amp; menus)</option>
                <option value="window">Active Window Only (follows whichever app you click)</option>
                <option value="locked_window">Lock Specific Window (ignores clicks outside one window)</option>
                <option value="region">Custom Screen Region (drag exact box on screen)</option>
              </select>
            </div>

            {recMode === 'locked_window' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label className="field-label" style={{ margin: 0 }}>Target Window</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button className="btn" style={{ padding: '4px 8px', fontSize: 11.5 }} onClick={refreshOpenWindows}>
                      <RefreshCw size={12} />
                      Refresh
                    </button>
                    <button className="btn btn-primary" style={{ padding: '4px 9px', fontSize: 11.5 }} onClick={handlePickWindowOnScreen}>
                      <Crosshair size={12} />
                      Pick on Screen
                    </button>
                  </div>
                </div>
                <select
                  className="select"
                  value={selectedHwnd}
                  onChange={(e) => setSelectedHwnd(Number(e.target.value))}
                >
                  {openWindows.length === 0 ? (
                    <option value={0}>Click "Pick on Screen" to select any window...</option>
                  ) : (
                    openWindows.map((w) => (
                      <option key={w.hwnd} value={w.hwnd}>
                        {w.friendlyApp || w.processName} — {w.title}
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={recShortcuts}
                onChange={(e) => setRecShortcuts(e.target.checked)}
              />
              Capture keyboard shortcuts (Ctrl+S, Enter, Esc — ignores passwords)
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={recTypedFields}
                onChange={(e) => setRecTypedFields(e.target.checked)}
              />
              Detect typed inputs as &ldquo;Type into field&rdquo; (never logs keystrokes)
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={recBrowserUrl}
                onChange={(e) => setRecBrowserUrl(e.target.checked)}
              />
              Capture website domain from Chrome/Edge/Firefox address bar
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={recAutoBlur}
                onChange={(e) => setRecAutoBlur(e.target.checked)}
              />
              Automatically blur password fields detected by Windows
            </label>

            <div className="meta-pill" style={{ borderRadius: 10, padding: '8px 11px', lineHeight: 1.4 }}>
              Hotkeys: <strong>{displayAccel(prefs.hotkeyPauseResume || 'Ctrl+Shift+Space')}</strong> Pause ·{' '}
              <strong>{displayAccel(prefs.hotkeyManualSnap || 'Ctrl+Shift+P')}</strong> Snap ·{' '}
              <strong>{displayAccel(prefs.hotkeyStop || 'Ctrl+Shift+S')}</strong> Stop
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button className="btn" onClick={() => setShowRecordModal(false)}>Cancel</button>
              <button className="btn btn-record" onClick={handleBeginRecording}>
                <CircleDot size={15} />
                {recMode === 'region' ? 'Select Region & Record' : 'Start Recording'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {showSettingsModal && (
        <div className="modal-backdrop" onClick={() => setShowSettingsModal(false)}>
          <div className="modal-card" style={{ maxHeight: '88vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>MeriApp Settings</h3>
              <button className="btn btn-icon" onClick={() => setShowSettingsModal(false)}>
                <X size={15} />
              </button>
            </div>

            <div>
              <label className="field-label">Default Author Name (shown in PDF / Word / Markdown exports)</label>
              <input
                className="input"
                placeholder="Your name or team name"
                value={authorDraft}
                onChange={(e) => setAuthorDraft(e.target.value)}
              />
            </div>

            <div>
              <label className="field-label">Default Capture Area</label>
              <select
                className="select"
                value={prefs.captureMode || 'monitor'}
                onChange={(e) => onSavePrefs({ captureMode: e.target.value })}
              >
                <option value="monitor">Full Monitor</option>
                <option value="window">Active Window Only</option>
                <option value="locked_window">Lock Specific Window</option>
                <option value="region">Custom Screen Region</option>
              </select>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={prefs.minimizeOnRecord !== false}
                onChange={(e) => onSavePrefs({ minimizeOnRecord: e.target.checked })}
              />
              Minimize Studio window automatically when recording starts
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={Boolean(prefs.minimizeToTray)}
                onChange={(e) => onSavePrefs({ minimizeToTray: e.target.checked })}
              />
              Keep MeriApp running in the Windows System Tray when closing the window
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={prefs.autoBlurPasswords !== false}
                onChange={(e) => onSavePrefs({ autoBlurPasswords: e.target.checked })}
              />
              Auto-blur Windows password fields on capture
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={prefs.captureDoubleClicks !== false}
                onChange={(e) => onSavePrefs({ captureDoubleClicks: e.target.checked })}
              />
              Merge rapid double-clicks on the same item into one step
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={prefs.captureTypedFields !== false}
                onChange={(e) => onSavePrefs({ captureTypedFields: e.target.checked })}
              />
              Group text typing as &ldquo;Type into field&rdquo; (never stores keystrokes)
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={prefs.captureBrowserUrl !== false}
                onChange={(e) => onSavePrefs({ captureBrowserUrl: e.target.checked })}
              />
              Capture browser page domain context via Windows UI Automation
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
              <div>
                <label className="field-label">Pause / Resume</label>
                <input
                  className="input"
                  value={hkPauseDraft}
                  onChange={(e) => setHkPauseDraft(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label">Manual Snap</label>
                <input
                  className="input"
                  value={hkSnapDraft}
                  onChange={(e) => setHkSnapDraft(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label">Stop Recording</label>
                <input
                  className="input"
                  value={hkStopDraft}
                  onChange={(e) => setHkStopDraft(e.target.value)}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                className="btn btn-primary"
                onClick={() => {
                  onSavePrefs({
                    authorName: authorDraft.trim(),
                    hotkeyPauseResume: normalizeAccelInput(hkPauseDraft) || 'CommandOrControl+Shift+Space',
                    hotkeyManualSnap: normalizeAccelInput(hkSnapDraft) || 'CommandOrControl+Shift+P',
                    hotkeyStop: normalizeAccelInput(hkStopDraft) || 'CommandOrControl+Shift+S',
                  });
                  setShowSettingsModal(false);
                }}
              >
                Save Settings
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div className="modal-backdrop" onClick={() => setConfirmDelete(null)}>
          <div className="modal-card" style={{ width: 420 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0 }}>Delete Guide?</h3>
            <p style={{ margin: 0, color: 'var(--text-soft)', fontSize: 13.5, lineHeight: 1.5 }}>
              Permanently remove <strong>{confirmDelete.title}</strong> and its screenshots from disk?
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn" onClick={() => setConfirmDelete(null)}>Cancel</button>
              <button
                className="btn btn-danger"
                onClick={() => {
                  const id = confirmDelete.id;
                  setConfirmDelete(null);
                  onDeleteGuide(id);
                }}
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
