import React from 'react';
import { Download, X } from 'lucide-react';

export default function PreviewModal({ htmlContent, title, onClose, onExportHtml }) {
  if (!htmlContent) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="preview-modal" onClick={(e) => e.stopPropagation()}>
        <div className="topbar" style={{ minHeight: 52 }}>
          <div className="brand-row">
            <span className="meta-pill">Interactive Demo Preview</span>
            <strong>{title || 'Untitled Guide'}</strong>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button className="btn btn-primary" onClick={onExportHtml}>
              <Download size={14} />
              Save Standalone .HTML
            </button>
            <button className="btn btn-icon" onClick={onClose} title="Close preview">
              <X size={16} />
            </button>
          </div>
        </div>
        <iframe
          title="Interactive Guide Preview"
          srcDoc={htmlContent}
          style={{ flex: 1, width: '100%', border: 'none', background: '#0b1020' }}
        />
      </div>
    </div>
  );
}
