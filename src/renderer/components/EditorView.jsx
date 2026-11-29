import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  CircleDot,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Heading,
  ImagePlus,
  Moon,
  Play,
  ShieldAlert,
  Sliders,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import AnnotationCanvas from './AnnotationCanvas';
import AutoRedactModal from './AutoRedactModal';

const THEME_SWATCHES = ['#4f46e5', '#0284c7', '#059669', '#e11d48', '#d97706', '#7c3aed'];

function StepRailThumb({ guideId, imageFile }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let active = true;
    if (!imageFile) {
      setSrc(null);
      return;
    }
    window.meriApi.getStepImageDataUrl(guideId, imageFile).then((url) => {
      if (active) setSrc(url);
    });
    return () => {
      active = false;
    };
  }, [guideId, imageFile]);

  if (!src) return null;
  return (
    <div className="rail-thumb">
      <img src={src} alt="" />
    </div>
  );
}

export default function EditorView({
  guide,
  theme,
  exporting,
  onToggleTheme,
  onBack,
  onChangeGuide,
  onFlushSave,
  onNotify,
  onImportImages,
  onAppendRecording,
  onPreviewInteractive,
  onExportFormat,
}) {
  const [selectedId, setSelectedId] = useState(() => (guide.steps[0] && guide.steps[0].id) || null);
  const [activeImageUrl, setActiveImageUrl] = useState(null);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showMetaModal, setShowMetaModal] = useState(false);
  const [showAutoRedactModal, setShowAutoRedactModal] = useState(false);
  const [dragIndex, setDragIndex] = useState(null);

  useEffect(() => {
    if (!guide.steps.length) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !guide.steps.some((s) => s.id === selectedId)) {
      setSelectedId(guide.steps[0].id);
    }
  }, [guide.id, guide.steps, selectedId]);

  const selectedStep = useMemo(
    () => guide.steps.find((s) => s.id === selectedId) || null,
    [guide.steps, selectedId]
  );

  useEffect(() => {
    let active = true;
    if (!selectedStep || selectedStep.kind === 'section' || !selectedStep.imageFile) {
      setActiveImageUrl(null);
      return;
    }
    window.meriApi.getStepImageDataUrl(guide.id, selectedStep.imageFile).then((url) => {
      if (active) setActiveImageUrl(url);
    });
    return () => {
      active = false;
    };
  }, [guide.id, selectedStep && selectedStep.id, selectedStep && selectedStep.imageFile]);

  const displayNumbers = useMemo(() => {
    const map = {};
    let n = 0;
    for (const s of guide.steps) {
      if (s.kind === 'section' || s.hidden) {
        map[s.id] = null;
      } else {
        n += 1;
        map[s.id] = n;
      }
    }
    return map;
  }, [guide.steps]);

  const updateStep = (updatedStep) => {
    onChangeGuide({
      ...guide,
      steps: guide.steps.map((s) => (s.id === updatedStep.id ? updatedStep : s)),
    });
  };

  const moveStep = (index, delta) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= guide.steps.length) return;
    const copy = [...guide.steps];
    const [moved] = copy.splice(index, 1);
    copy.splice(nextIdx, 0, moved);
    onChangeGuide({ ...guide, steps: copy });
  };

  const addSection = () => {
    const sec = {
      id: `sec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind: 'section',
      title: 'New Section',
      note: '',
      hidden: false,
    };
    const nextSteps = [...guide.steps, sec];
    onChangeGuide({ ...guide, steps: nextSteps });
    setSelectedId(sec.id);
  };

  const duplicateStep = (step) => {
    const idx = guide.steps.findIndex((s) => s.id === step.id);
    if (idx < 0) return;
    const clone = {
      ...JSON.parse(JSON.stringify(step)),
      id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: `${step.title} (Copy)`,
    };
    const nextSteps = [...guide.steps];
    nextSteps.splice(idx + 1, 0, clone);
    onChangeGuide({ ...guide, steps: nextSteps });
    setSelectedId(clone.id);
  };

  const deleteStep = (stepId) => {
    const idx = guide.steps.findIndex((s) => s.id === stepId);
    const nextSteps = guide.steps.filter((s) => s.id !== stepId);
    onChangeGuide({ ...guide, steps: nextSteps });
    if (nextSteps.length > 0) {
      setSelectedId(nextSteps[Math.min(idx, nextSteps.length - 1)].id);
    } else {
      setSelectedId(null);
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-row">
          <button className="btn" onClick={onBack}>
            <ArrowLeft size={14} />
            Library
          </button>
          <input
            className="title-input"
            value={guide.title}
            onChange={(e) => onChangeGuide({ ...guide, title: e.target.value })}
            placeholder="Guide Title..."
          />
          <button className="btn" onClick={() => setShowMetaModal(true)} title="Guide details & branding">
            <Sliders size={14} />
            Details
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="btn" onClick={onAppendRecording} title="Record additional clicks into this guide">
            <CircleDot size={14} color="#f43f5e" />
            Record More
          </button>
          <button className="btn" onClick={onImportImages} title="Import screenshots from disk">
            <ImagePlus size={14} />
            Add Images
          </button>
          <button
            className="btn"
            onClick={async () => {
              if (onFlushSave) await onFlushSave();
              setShowAutoRedactModal(true);
            }}
            title="Scan screenshots offline with Windows OCR to auto-blur emails, IPs, tokens, and custom words"
          >
            <ShieldAlert size={14} color="#38bdf8" />
            Auto-Redact
          </button>
          <button className="btn" onClick={onPreviewInteractive}>
            <Play size={14} />
            Preview Tour
          </button>

          <div className="export-menu-wrap">
            <button
              className="btn btn-primary"
              disabled={exporting}
              onClick={() => setShowExportMenu((v) => !v)}
            >
              <Download size={14} />
              {exporting ? 'Exporting...' : 'Export'}
              <ChevronDown size={14} />
            </button>

            {showExportMenu && (
              <div className="export-dropdown" onMouseLeave={() => setShowExportMenu(false)}>
                <button
                  className="export-option"
                  onClick={() => {
                    setShowExportMenu(false);
                    onExportFormat('html');
                  }}
                >
                  <FileCode2 size={18} color="#38bdf8" style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <div className="export-option-title">Interactive HTML Demo (.html)</div>
                    <div className="export-option-sub">Single self-contained clickable product tour</div>
                  </div>
                </button>

                <button
                  className="export-option"
                  onClick={() => {
                    setShowExportMenu(false);
                    onExportFormat('pdf');
                  }}
                >
                  <FileText size={18} color="#f43f5e" style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <div className="export-option-title">Printable PDF Guide (.pdf)</div>
                    <div className="export-option-sub">Clean formatted manual with cover &amp; callouts</div>
                  </div>
                </button>

                <button
                  className="export-option"
                  onClick={() => {
                    setShowExportMenu(false);
                    onExportFormat('docx');
                  }}
                >
                  <FileSpreadsheet size={18} color="#818cf8" style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <div className="export-option-title">Word Document (.docx)</div>
                    <div className="export-option-sub">Editable SOP ready for Word / Google Docs</div>
                  </div>
                </button>

                <button
                  className="export-option"
                  onClick={() => {
                    setShowExportMenu(false);
                    onExportFormat('markdown');
                  }}
                >
                  <FileCode2 size={18} color="#10b981" style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <div className="export-option-title">Markdown + Assets (.md)</div>
                    <div className="export-option-sub">Great for GitHub, Notion &amp; Obsidian</div>
                  </div>
                </button>
              </div>
            )}
          </div>

          <button className="btn btn-icon" onClick={onToggleTheme} title="Toggle Light / Dark theme">
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </header>

      <div className="editor-layout">
        {/* Left Step Rail */}
        <aside className="rail-panel">
          <div className="rail-head">
            <span>Steps ({guide.steps.filter((s) => s.kind !== 'section' && !s.hidden).length})</span>
            <button className="btn" style={{ padding: '4px 8px', fontSize: 11.5 }} onClick={addSection}>
              <Heading size={12} />
              + Section
            </button>
          </div>

          <div className="rail-list">
            {guide.steps.length === 0 && (
              <div style={{ padding: 14, fontSize: 12.5, color: 'var(--text-soft)', lineHeight: 1.5 }}>
                No steps yet. Click <strong>Record More</strong> or <strong>Add Images</strong> at the top.
              </div>
            )}

            {guide.steps.map((step, idx) => {
              const isSelected = step.id === selectedId;
              const num = displayNumbers[step.id];
              return (
                <div
                  key={step.id}
                  draggable
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIndex === null || dragIndex === idx) return;
                    const copy = [...guide.steps];
                    const [moved] = copy.splice(dragIndex, 1);
                    copy.splice(idx, 0, moved);
                    setDragIndex(null);
                    onChangeGuide({ ...guide, steps: copy });
                  }}
                  onClick={() => setSelectedId(step.id)}
                  className={`rail-item ${isSelected ? 'selected' : ''} ${step.hidden ? 'is-hidden' : ''} ${step.kind === 'section' ? 'is-section' : ''}`}
                >
                  <div className="rail-item-top">
                    {step.kind === 'section' ? (
                      <span className="meta-pill" style={{ fontSize: 10.5 }}>SEC</span>
                    ) : (
                      <span className="step-num-dot" style={{ background: guide.themeColor || '#4f46e5' }}>
                        {step.hidden ? '–' : num}
                      </span>
                    )}
                    <span className="rail-item-title">{step.title || 'Untitled'}</span>
                  </div>

                  {step.kind !== 'section' && step.imageFile && (
                    <StepRailThumb guideId={guide.id} imageFile={step.imageFile} />
                  )}

                  <div className="rail-move-btns" onClick={(e) => e.stopPropagation()}>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        className="btn"
                        style={{ padding: '2px 6px' }}
                        disabled={idx === 0}
                        onClick={() => moveStep(idx, -1)}
                        title="Move up"
                      >
                        <ArrowUp size={12} />
                      </button>
                      <button
                        className="btn"
                        style={{ padding: '2px 6px' }}
                        disabled={idx === guide.steps.length - 1}
                        onClick={() => moveStep(idx, 1)}
                        title="Move down"
                      >
                        <ArrowDown size={12} />
                      </button>
                    </div>
                    <button
                      className="btn"
                      style={{ padding: '2px 6px' }}
                      onClick={() => updateStep({ ...step, hidden: !step.hidden })}
                      title={step.hidden ? 'Show step' : 'Hide step from exports'}
                    >
                      {step.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Center Annotation & Screenshot Stage */}
        <AnnotationCanvas
          step={selectedStep}
          imageDataUrl={activeImageUrl}
          onUpdateStep={updateStep}
        />

        {/* Right Inspector */}
        <aside className="inspector-panel">
          {!selectedStep ? (
            <div style={{ color: 'var(--text-soft)', fontSize: 13 }}>
              Select any step or section to inspect and edit details.
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span className="meta-pill">
                  {selectedStep.kind === 'section'
                    ? 'Section Divider'
                    : `Step ${displayNumbers[selectedStep.id] || '(Hidden)'} • ${selectedStep.action || 'click'}`}
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button className="btn btn-icon" onClick={() => duplicateStep(selectedStep)} title="Duplicate">
                    <Copy size={14} />
                  </button>
                  <button className="btn btn-icon btn-danger" onClick={() => deleteStep(selectedStep.id)} title="Delete">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              {selectedStep.kind !== 'section' && (selectedStep.processName || selectedStep.windowTitle || selectedStep.pageDomain) && (
                <div style={{ fontSize: 12, color: 'var(--text-soft)', lineHeight: 1.45 }}>
                  {selectedStep.processName && <div><strong>App:</strong> {selectedStep.processName}</div>}
                  {selectedStep.pageDomain && <div><strong>Site:</strong> {selectedStep.pageDomain}</div>}
                  {selectedStep.windowTitle && <div><strong>Window:</strong> {selectedStep.windowTitle}</div>}
                  {selectedStep.controlName && <div><strong>Element:</strong> {selectedStep.controlName} ({selectedStep.controlType || 'UI'})</div>}
                </div>
              )}

              <div>
                <label className="field-label">
                  {selectedStep.kind === 'section' ? 'Section Heading' : 'Step Instruction'}
                </label>
                <input
                  className="input"
                  value={selectedStep.title || ''}
                  onChange={(e) => updateStep({ ...selectedStep, title: e.target.value })}
                />
              </div>

              <div>
                <label className="field-label">Additional Note / Explanation</label>
                <textarea
                  className="textarea"
                  rows={4}
                  placeholder="Optional details, warnings, or context for the reader..."
                  value={selectedStep.note || ''}
                  onChange={(e) => updateStep({ ...selectedStep, note: e.target.value })}
                />
              </div>

              {selectedStep.kind !== 'section' && (
                <>
                  <div>
                    <label className="field-label">Interactive Click Hotspot Style</label>
                    <select
                      className="select"
                      value={selectedStep.hasClick ? (selectedStep.hotspotMode || 'point') : 'none'}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateStep({
                          ...selectedStep,
                          hasClick: val !== 'none',
                          hotspotMode: val,
                        });
                      }}
                    >
                      <option value="point">Pulsing Point Ring (Click location)</option>
                      {selectedStep.targetBox && (
                        <option value="box">Target Element Box ({selectedStep.controlName || 'Detected region'})</option>
                      )}
                      <option value="none">None (Informational screenshot only)</option>
                    </select>
                  </div>

                  <div>
                    <label className="field-label">Keyboard Shortcut Badge</label>
                    <input
                      className="input"
                      placeholder="e.g., Ctrl+S (optional)"
                      value={selectedStep.shortcut || ''}
                      onChange={(e) => updateStep({ ...selectedStep, shortcut: e.target.value })}
                    />
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(selectedStep.hidden)}
                      onChange={(e) => updateStep({ ...selectedStep, hidden: e.target.checked })}
                    />
                    Hide this step from exports
                  </label>
                </>
              )}
            </>
          )}
        </aside>
      </div>

      {/* Guide Details / Branding Modal */}
      {showMetaModal && (
        <div className="modal-backdrop" onClick={() => setShowMetaModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>Guide Details &amp; Branding</h3>
              <button className="btn btn-icon" onClick={() => setShowMetaModal(false)}>
                <X size={15} />
              </button>
            </div>

            <div>
              <label className="field-label">Title</label>
              <input
                className="input"
                value={guide.title || ''}
                onChange={(e) => onChangeGuide({ ...guide, title: e.target.value })}
              />
            </div>

            <div>
              <label className="field-label">Description</label>
              <textarea
                className="textarea"
                rows={3}
                value={guide.description || ''}
                onChange={(e) => onChangeGuide({ ...guide, description: e.target.value })}
              />
            </div>

            <div>
              <label className="field-label">Author</label>
              <input
                className="input"
                value={guide.author || ''}
                placeholder="Author or organization name"
                onChange={(e) => onChangeGuide({ ...guide, author: e.target.value })}
              />
            </div>

            <div>
              <label className="field-label">Accent Color (Used in PDF, Word &amp; Interactive HTML Player)</label>
              <div style={{ display: 'flex', gap: 10 }}>
                {THEME_SWATCHES.map((sw) => (
                  <button
                    key={sw}
                    className={`color-swatch ${guide.themeColor === sw ? 'active' : ''}`}
                    style={{ width: 26, height: 26, background: sw }}
                    onClick={() => onChangeGuide({ ...guide, themeColor: sw })}
                  />
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button className="btn btn-primary" onClick={() => setShowMetaModal(false)}>Done</button>
            </div>
          </div>
        </div>
      )}

      {showAutoRedactModal && (
        <AutoRedactModal
          guideId={guide.id}
          currentStepId={selectedStep && selectedStep.id}
          hasCurrentStepImage={Boolean(selectedStep && selectedStep.kind !== 'section' && selectedStep.imageFile)}
          onClose={() => setShowAutoRedactModal(false)}
          onApplied={(updatedGuide, count) => {
            setShowAutoRedactModal(false);
            if (updatedGuide) {
              onChangeGuide(updatedGuide);
            }
            if (onNotify) {
              onNotify(`Applied ${count} automatic redaction${count === 1 ? '' : 's'}`);
            }
          }}
        />
      )}
    </div>
  );
}
