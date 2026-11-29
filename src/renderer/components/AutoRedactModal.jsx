import React, { useState } from 'react';
import { CheckSquare, Loader2, ShieldAlert, ShieldCheck, Square, X } from 'lucide-react';

const PATTERN_OPTIONS = [
  { id: 'email', label: 'Emails (name@domain.com)' },
  { id: 'phone', label: 'Phone Numbers' },
  { id: 'ip', label: 'IPv4 Addresses' },
  { id: 'token', label: 'API Keys, Secrets & JWTs' },
  { id: 'card', label: 'Payment Card Numbers' },
];

export default function AutoRedactModal({ guideId, currentStepId, hasCurrentStepImage, onClose, onApplied }) {
  const [scope, setScope] = useState('guide');
  const [categories, setCategories] = useState(['email', 'phone', 'ip', 'token', 'card', 'custom']);
  const [customText, setCustomText] = useState('');
  const [redactionStyle, setRedactionStyle] = useState('blur');
  const [scanning, setScanning] = useState(false);
  const [applying, setApplying] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [errorMsg, setErrorMsg] = useState('');

  const toggleCategory = (id) => {
    setCategories((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
    );
  };

  const handleScan = async () => {
    setScanning(true);
    setErrorMsg('');
    setScanResult(null);
    try {
      const customKeywords = customText
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);

      const res = await window.meriApi.scanGuidePii({
        guideId,
        stepId: scope === 'step' ? currentStepId : null,
        categories,
        customKeywords,
      });

      setScanResult(res);
      const nextSet = new Set((res.matches || []).map((m) => m.matchId));
      setSelectedIds(nextSet);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to scan images');
    } finally {
      setScanning(false);
    }
  };

  const toggleMatch = (matchId) => {
    setSelectedIds((prev) => {
      const copy = new Set(prev);
      if (copy.has(matchId)) copy.delete(matchId);
      else copy.add(matchId);
      return copy;
    });
  };

  const handleApply = async () => {
    if (!scanResult || !selectedIds.size) return;
    setApplying(true);
    try {
      const chosen = (scanResult.matches || []).filter((m) => selectedIds.has(m.matchId));
      const updatedGuide = await window.meriApi.applyGuideRedactions({
        guideId,
        redactions: chosen,
        redactionStyle,
      });
      onApplied(updatedGuide, chosen.length);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to apply redactions');
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 'min(640px, 95vw)', maxHeight: '88vh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <ShieldAlert size={20} color="#38bdf8" />
            <h3 style={{ margin: 0 }}>Auto-Redact Sensitive Info (Offline OCR)</h3>
          </div>
          <button className="btn btn-icon" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-soft)', lineHeight: 1.5 }}>
          Uses built-in Windows OCR directly on your PC—nothing is uploaded to the cloud.
          Detected areas become editable Blur, Mosaic, or Blackout boxes.
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label className="field-label">Scan Scope</label>
            <select
              className="select"
              value={scope}
              onChange={(e) => setScope(e.target.value)}
            >
              <option value="guide">Entire Guide (All Screenshots)</option>
              {hasCurrentStepImage && <option value="step">Current Step Only</option>}
            </select>
          </div>
          <div>
            <label className="field-label">Redaction Style</label>
            <select
              className="select"
              value={redactionStyle}
              onChange={(e) => setRedactionStyle(e.target.value)}
            >
              <option value="blur">Soft Blur</option>
              <option value="pixelate">Mosaic Pixelate</option>
              <option value="blackout">Solid Blackout Bar</option>
            </select>
          </div>
        </div>

        <div>
          <label className="field-label">Detect Patterns</label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 7 }}>
            {PATTERN_OPTIONS.map((opt) => (
              <label
                key={opt.id}
                style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}
              >
                <input
                  type="checkbox"
                  checked={categories.includes(opt.id)}
                  onChange={() => toggleCategory(opt.id)}
                />
                {opt.label}
              </label>
            ))}
          </div>
        </div>

        <div>
          <label className="field-label">Custom Words / Client Names to Redact (comma-separated)</label>
          <input
            className="input"
            placeholder="e.g., Acme Corp, John Doe, internal-staging"
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <button
            className="btn btn-primary"
            disabled={scanning}
            onClick={handleScan}
          >
            {scanning ? <Loader2 size={14} className="spin" /> : <ShieldCheck size={15} />}
            {scanning ? 'Scanning Locally...' : 'Scan Screenshots Offline'}
          </button>

          {scanResult && (
            <span style={{ fontSize: 12.5, color: 'var(--text-soft)' }}>
              Scanned {scanResult.scannedSteps} {scanResult.scannedSteps === 1 ? 'step' : 'steps'} ·{' '}
              <strong>{(scanResult.matches || []).length}</strong> match(es) found
            </span>
          )}
        </div>

        {errorMsg && (
          <div className="meta-pill" style={{ color: '#fb7185', borderColor: 'rgba(244,63,94,0.4)' }}>
            {errorMsg}
          </div>
        )}

        {scanResult && (
          <div
            style={{
              border: '1px solid var(--border)',
              borderRadius: 10,
              padding: 10,
              background: 'var(--bg)',
              maxHeight: 230,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            {(scanResult.matches || []).length === 0 ? (
              <div style={{ padding: 12, textAlign: 'center', color: 'var(--text-soft)', fontSize: 13 }}>
                No unredacted sensitive patterns matched in these screenshots.
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <button
                    className="btn"
                    style={{ padding: '3px 8px', fontSize: 11.5 }}
                    onClick={() => setSelectedIds(new Set(scanResult.matches.map((m) => m.matchId)))}
                  >
                    <CheckSquare size={12} /> Select All
                  </button>
                  <button
                    className="btn"
                    style={{ padding: '3px 8px', fontSize: 11.5 }}
                    onClick={() => setSelectedIds(new Set())}
                  >
                    <Square size={12} /> Clear
                  </button>
                </div>

                {scanResult.matches.map((m) => (
                  <label
                    key={m.matchId}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '6px 8px',
                      borderRadius: 8,
                      background: 'var(--bg-panel)',
                      border: '1px solid var(--border)',
                      cursor: 'pointer',
                      fontSize: 12.5,
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(m.matchId)}
                        onChange={() => toggleMatch(m.matchId)}
                      />
                      <span className="meta-pill" style={{ fontSize: 11 }}>{m.label}</span>
                      <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {m.previewText}
                      </strong>
                    </span>
                    <span style={{ color: 'var(--text-soft)', fontSize: 11.5, whiteSpace: 'nowrap' }}>
                      {m.stepNumber ? `Step ${m.stepNumber}` : m.stepTitle}
                    </span>
                  </label>
                ))}
              </>
            )}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn" onClick={onClose}>Close</button>
          <button
            className="btn btn-primary"
            disabled={!scanResult || !selectedIds.size || applying}
            onClick={handleApply}
          >
            {applying ? 'Applying...' : `Apply ${selectedIds.size} Redaction${selectedIds.size === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
}
