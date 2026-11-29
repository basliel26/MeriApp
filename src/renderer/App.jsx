import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, FolderOpen } from 'lucide-react';
import LibraryView from './components/LibraryView';
import EditorView from './components/EditorView';
import PreviewModal from './components/PreviewModal';

export default function App() {
  const [guides, setGuides] = useState([]);
  const [prefs, setPrefs] = useState({ theme: 'dark' });
  const [activeGuide, setActiveGuide] = useState(null);
  const [previewHtml, setPreviewHtml] = useState(null);
  const [previewTitle, setPreviewTitle] = useState('');
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState(null);

  const saveTimerRef = useRef(null);
  const latestGuideRef = useRef(null);

  const showToast = useCallback((text, filePath = null) => {
    setToast({ text, filePath });
    setTimeout(() => {
      setToast((prev) => (prev && prev.text === text ? null : prev));
    }, 6000);
  }, []);

  const refreshLibrary = useCallback(async () => {
    const list = await window.meriApi.listGuides();
    setGuides(list || []);
  }, []);

  useEffect(() => {
    window.meriApi.getPreferences().then((p) => {
      if (p) setPrefs(p);
    });
    refreshLibrary();
  }, [refreshLibrary]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', prefs.theme || 'dark');
  }, [prefs.theme]);

  useEffect(() => {
    const unsubStep = window.meriApi.onStepCaptured(({ guide, step }) => {
      if (!guide) return;
      latestGuideRef.current = guide;
      setActiveGuide((curr) => (curr && curr.id === guide.id ? guide : curr));
      refreshLibrary();
    });

    const unsubUpgraded = window.meriApi.onStepUpgraded(({ guide }) => {
      if (!guide) return;
      latestGuideRef.current = guide;
      setActiveGuide((curr) => (curr && curr.id === guide.id ? guide : curr));
    });

    const unsubRemoved = window.meriApi.onStepRemoved(({ guide }) => {
      if (!guide) return;
      latestGuideRef.current = guide;
      setActiveGuide((curr) => (curr && curr.id === guide.id ? guide : curr));
      refreshLibrary();
    });

    const unsubOpenGuide = window.meriApi.onOpenGuideRequest(async (guideId) => {
      if (!guideId) return;
      const g = await window.meriApi.getGuide(guideId);
      latestGuideRef.current = g;
      setActiveGuide(g);
    });

    const unsubSessionStarted = window.meriApi.onRecordingStarted((guide) => {
      if (!guide) return;
      latestGuideRef.current = guide;
      setActiveGuide(guide);
      refreshLibrary();
    });

    const unsubState = window.meriApi.onRecordingState((state) => {
      if (state && state.status === 'idle') {
        refreshLibrary();
      }
    });

    const unsubErr = window.meriApi.onCaptureError((msg) => {
      showToast(`Capture notice: ${msg}`);
    });

    return () => {
      unsubStep();
      unsubUpgraded();
      unsubRemoved();
      unsubOpenGuide();
      unsubSessionStarted();
      unsubState();
      unsubErr();
    };
  }, [refreshLibrary, showToast]);

  const handleSavePrefs = async (partial) => {
    const saved = await window.meriApi.savePreferences(partial);
    setPrefs(saved);
  };

  const flushPendingSave = async (guideOverride) => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const target = guideOverride || latestGuideRef.current;
    if (!target) return null;
    const saved = await window.meriApi.saveGuide(target);
    latestGuideRef.current = saved;
    await refreshLibrary();
    return saved;
  };

  const handleOpenGuide = async (guideId) => {
    const g = await window.meriApi.getGuide(guideId);
    latestGuideRef.current = g;
    setActiveGuide(g);
  };

  const handleCreateBlankGuide = async () => {
    const created = await window.meriApi.createGuide({
      title: 'Untitled Walkthrough',
      author: prefs.authorName || '',
    });
    await refreshLibrary();
    latestGuideRef.current = created;
    setActiveGuide(created);
  };

  const handleStartRecording = async (opts) => {
    const res = await window.meriApi.startRecording(opts || {});
    if (res && res.guide) {
      latestGuideRef.current = res.guide;
      setActiveGuide(res.guide);
      await refreshLibrary();
    }
  };

  const handleChangeGuide = (updated) => {
    latestGuideRef.current = updated;
    setActiveGuide(updated);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      await window.meriApi.saveGuide(updated);
      refreshLibrary();
    }, 350);
  };

  const handleBackToLibrary = async () => {
    await flushPendingSave();
    setActiveGuide(null);
    await refreshLibrary();
  };

  const handleImportImages = async () => {
    if (!activeGuide) return;
    await flushPendingSave();
    const updated = await window.meriApi.importImagesAsSteps(activeGuide.id);
    if (updated) {
      latestGuideRef.current = updated;
      setActiveGuide(updated);
      await refreshLibrary();
    }
  };

  const handlePreviewInteractive = async (guideIdOverride) => {
    const id = guideIdOverride || (activeGuide && activeGuide.id);
    if (!id) return;
    if (activeGuide && activeGuide.id === id) {
      await flushPendingSave();
    }
    const target = activeGuide && activeGuide.id === id ? activeGuide : await window.meriApi.getGuide(id);
    setExporting(true);
    try {
      const html = await window.meriApi.previewInteractiveHtml({ guideId: id });
      setPreviewTitle(target.title);
      setPreviewHtml(html);
    } finally {
      setExporting(false);
    }
  };

  const handleExportFormat = async (format) => {
    if (!activeGuide) return;
    await flushPendingSave();
    setExporting(true);
    try {
      const res = await window.meriApi.exportGuide({
        guideId: activeGuide.id,
        format,
      });
      if (res && !res.canceled && res.filePath) {
        showToast(`Saved ${format.toUpperCase()} export cleanly`, res.filePath);
      }
    } catch (err) {
      showToast(`Export error: ${err.message || err}`);
    } finally {
      setExporting(false);
    }
  };

  const handleDuplicateGuide = async (guideId) => {
    await window.meriApi.duplicateGuide(guideId);
    await refreshLibrary();
    showToast('Guide duplicated');
  };

  const handleDeleteGuide = async (guideId) => {
    await window.meriApi.deleteGuide(guideId);
    if (activeGuide && activeGuide.id === guideId) {
      setActiveGuide(null);
      latestGuideRef.current = null;
    }
    await refreshLibrary();
    showToast('Guide deleted');
  };

  return (
    <>
      {activeGuide ? (
        <EditorView
          guide={activeGuide}
          theme={prefs.theme || 'dark'}
          exporting={exporting}
          onToggleTheme={() => handleSavePrefs({ theme: prefs.theme === 'dark' ? 'light' : 'dark' })}
          onBack={handleBackToLibrary}
          onChangeGuide={handleChangeGuide}
          onFlushSave={flushPendingSave}
          onNotify={(msg) => showToast(msg)}
          onImportImages={handleImportImages}
          onAppendRecording={() =>
            handleStartRecording({
              guideId: activeGuide.id,
              captureMode: activeGuide.settings && activeGuide.settings.captureMode,
            })
          }
          onPreviewInteractive={() => handlePreviewInteractive(activeGuide.id)}
          onExportFormat={handleExportFormat}
        />
      ) : (
        <LibraryView
          guides={guides}
          prefs={prefs}
          onSavePrefs={handleSavePrefs}
          onOpenGuide={handleOpenGuide}
          onPreviewGuide={handlePreviewInteractive}
          onCreateBlankGuide={handleCreateBlankGuide}
          onDuplicateGuide={handleDuplicateGuide}
          onDeleteGuide={handleDeleteGuide}
          onStartRecording={handleStartRecording}
        />
      )}

      <PreviewModal
        htmlContent={previewHtml}
        title={previewTitle}
        onClose={() => setPreviewHtml(null)}
        onExportHtml={async () => {
          setPreviewHtml(null);
          await handleExportFormat('html');
        }}
      />

      {toast && (
        <div className="toast">
          <CheckCircle2 size={18} color="var(--success)" style={{ flexShrink: 0 }} />
          <span style={{ fontSize: 13 }}>{toast.text}</span>
          {toast.filePath && (
            <button
              className="btn"
              style={{ padding: '4px 8px', fontSize: 12 }}
              onClick={() => window.meriApi.openPathInExplorer(toast.filePath)}
            >
              <FolderOpen size={13} />
              Show File
            </button>
          )}
        </div>
      )}
    </>
  );
}
