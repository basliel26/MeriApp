const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function createId(prefix) {
  const rand = crypto.randomBytes(4).toString('hex');
  return `${prefix}_${Date.now()}_${rand}`;
}

function defaultGuideSettings() {
  return {
    captureMode: 'monitor',
    captureShortcuts: true,
    captureDoubleClicks: true,
    autoBlurPasswords: true,
    hotspotStyle: 'pulse',
    showClickBadges: true,
  };
}

function createEmptyGuide(title) {
  const now = new Date().toISOString();
  return {
    id: createId('guide'),
    version: 1,
    title: (title || '').trim() || 'Untitled Guide',
    description: 'Interactive step-by-step guide created with MeriApp.',
    author: '',
    themeColor: '#4f46e5',
    createdAt: now,
    updatedAt: now,
    settings: defaultGuideSettings(),
    steps: [],
  };
}

class GuideStore {
  constructor(baseDataDir) {
    this.baseDir = baseDataDir;
    this.guidesDir = path.join(baseDataDir, 'guides');
    this.prefsPath = path.join(baseDataDir, 'preferences.json');
    this.ensureDirs();
  }

  ensureDirs() {
    fs.mkdirSync(this.guidesDir, { recursive: true });
  }

  getGuideDir(guideId) {
    const safeId = path.basename(String(guideId || ''));
    return path.join(this.guidesDir, safeId);
  }

  getImagesDir(guideId) {
    const dir = path.join(this.getGuideDir(guideId), 'images');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  getGuideJsonPath(guideId) {
    return path.join(this.getGuideDir(guideId), 'guide.json');
  }

  getImagePath(guideId, imageFile) {
    if (!imageFile) return null;
    const safeFile = path.basename(String(imageFile));
    return path.join(this.getImagesDir(guideId), safeFile);
  }

  loadPreferences() {
    const defaults = {
      theme: 'dark',
      captureMode: 'monitor',
      captureShortcuts: true,
      captureDoubleClicks: true,
      captureTypedFields: true,
      captureBrowserUrl: true,
      autoBlurPasswords: true,
      minimizeOnRecord: true,
      minimizeToTray: false,
      hotkeyPauseResume: 'CommandOrControl+Shift+Space',
      hotkeyManualSnap: 'CommandOrControl+Shift+P',
      hotkeyStop: 'CommandOrControl+Shift+S',
      authorName: '',
    };
    try {
      if (fs.existsSync(this.prefsPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.prefsPath, 'utf8'));
        return { ...defaults, ...parsed };
      }
    } catch {
      // Fallback to defaults if preferences file was corrupted
    }
    return defaults;
  }

  savePreferences(partial) {
    const next = { ...this.loadPreferences(), ...partial };
    this._atomicWriteJson(this.prefsPath, next);
    return next;
  }

  listGuides() {
    this.ensureDirs();
    const entries = fs.readdirSync(this.guidesDir, { withFileTypes: true });
    const items = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const jsonPath = path.join(this.guidesDir, entry.name, 'guide.json');
      if (!fs.existsSync(jsonPath)) continue;
      try {
        const guide = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
        const steps = Array.isArray(guide.steps) ? guide.steps : [];
        const visibleSteps = steps.filter((s) => s.kind !== 'section' && !s.hidden);
        const coverStep = visibleSteps.find((s) => Boolean(s.imageFile));
        items.push({
          id: guide.id || entry.name,
          title: guide.title || 'Untitled Guide',
          description: guide.description || '',
          themeColor: guide.themeColor || '#4f46e5',
          createdAt: guide.createdAt,
          updatedAt: guide.updatedAt,
          stepCount: visibleSteps.length,
          totalItems: steps.length,
          coverImage: coverStep ? coverStep.imageFile : null,
        });
      } catch {
        // Ignore broken subfolder
      }
    }
    items.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    return items;
  }

  createGuide(title, overrides) {
    const guide = createEmptyGuide(title);
    if (overrides && typeof overrides === 'object') {
      if (overrides.author) guide.author = overrides.author;
      if (overrides.description) guide.description = overrides.description;
      if (overrides.themeColor) guide.themeColor = overrides.themeColor;
      if (overrides.settings) {
        guide.settings = { ...guide.settings, ...overrides.settings };
      }
    }
    this.saveGuide(guide);
    return guide;
  }

  getGuide(guideId) {
    const jsonPath = this.getGuideJsonPath(guideId);
    if (!fs.existsSync(jsonPath)) {
      throw new Error(`Guide not found: ${guideId}`);
    }
    const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    parsed.settings = { ...defaultGuideSettings(), ...(parsed.settings || {}) };
    parsed.steps = Array.isArray(parsed.steps) ? parsed.steps : [];
    return parsed;
  }

  saveGuide(guide) {
    if (!guide || !guide.id) {
      throw new Error('Cannot save guide without id');
    }
    const guideDir = this.getGuideDir(guide.id);
    fs.mkdirSync(guideDir, { recursive: true });
    fs.mkdirSync(path.join(guideDir, 'images'), { recursive: true });
    const updated = {
      ...guide,
      updatedAt: new Date().toISOString(),
    };
    this._atomicWriteJson(this.getGuideJsonPath(guide.id), updated);
    return updated;
  }

  duplicateGuide(guideId) {
    const src = this.getGuide(guideId);
    const now = new Date().toISOString();
    const copy = {
      ...JSON.parse(JSON.stringify(src)),
      id: createId('guide'),
      title: `${src.title} (Copy)`,
      createdAt: now,
      updatedAt: now,
    };
    const srcImages = this.getImagesDir(guideId);
    const dstImages = this.getImagesDir(copy.id);
    if (fs.existsSync(srcImages)) {
      for (const file of fs.readdirSync(srcImages)) {
        const s = path.join(srcImages, file);
        const d = path.join(dstImages, file);
        if (fs.statSync(s).isFile()) {
          fs.copyFileSync(s, d);
        }
      }
    }
    return this.saveGuide(copy);
  }

  deleteGuide(guideId) {
    const guideDir = this.getGuideDir(guideId);
    if (fs.existsSync(guideDir)) {
      fs.rmSync(guideDir, { recursive: true, force: true });
    }
    return true;
  }

  appendCapturedStep(guideId, rawEvent) {
    const guide = this.getGuide(guideId);
    const annotations = [];

    // Automatically redact password fields when autoBlurPasswords is enabled
    if (rawEvent.sensitive && guide.settings.autoBlurPasswords && rawEvent.targetBox) {
      const b = rawEvent.targetBox;
      annotations.push({
        id: createId('ann'),
        type: 'blur',
        x: Math.max(0, b.x - 0.004),
        y: Math.max(0, b.y - 0.004),
        w: Math.min(1, b.w + 0.008),
        h: Math.min(1, b.h + 0.008),
      });
    }

    const step = {
      id: rawEvent.stepId || createId('step'),
      kind: 'step',
      action: rawEvent.action || 'click',
      shortcut: rawEvent.shortcut || '',
      title: rawEvent.title || 'Click here',
      note: '',
      imageFile: rawEvent.imageFile || null,
      imageWidth: rawEvent.imageWidth || 0,
      imageHeight: rawEvent.imageHeight || 0,
      clickXRatio: typeof rawEvent.clickXRatio === 'number' ? rawEvent.clickXRatio : 0.5,
      clickYRatio: typeof rawEvent.clickYRatio === 'number' ? rawEvent.clickYRatio : 0.5,
      hasClick: Boolean(rawEvent.hasClick),
      targetBox: rawEvent.targetBox || null,
      windowTitle: rawEvent.windowTitle || '',
      processName: rawEvent.processName || '',
      pageDomain: rawEvent.pageDomain || '',
      controlName: rawEvent.controlName || '',
      controlType: rawEvent.controlType || '',
      sensitive: Boolean(rawEvent.sensitive),
      hidden: false,
      hotspotMode: rawEvent.hasClick ? 'point' : 'none',
      crop: null,
      annotations,
      timestamp: rawEvent.timestamp || new Date().toISOString(),
    };

    guide.steps.push(step);
    const saved = this.saveGuide(guide);
    return { guide: saved, step };
  }

  undoLastStep(guideId) {
    const guide = this.getGuide(guideId);
    if (!guide.steps.length) {
      return { guide, removedStep: null };
    }
    const removedStep = guide.steps.pop();
    if (removedStep && removedStep.imageFile) {
      const stillReferenced = guide.steps.some((s) => s.imageFile === removedStep.imageFile);
      if (!stillReferenced) {
        const imgPath = this.getImagePath(guideId, removedStep.imageFile);
        if (imgPath && fs.existsSync(imgPath)) {
          try { fs.unlinkSync(imgPath); } catch {}
        }
      }
    }
    const saved = this.saveGuide(guide);
    return { guide: saved, removedStep };
  }

  upgradeCapturedStep(guideId, upgradeEvent) {
    const guide = this.getGuide(guideId);
    const target = guide.steps.find((s) => s.id === upgradeEvent.stepId);
    if (!target) return null;
    target.action = upgradeEvent.action || 'double_click';
    if (upgradeEvent.title) {
      target.title = upgradeEvent.title;
    }
    const saved = this.saveGuide(guide);
    return { guide: saved, step: target };
  }

  readImageAsDataUrl(guideId, imageFile) {
    const full = this.getImagePath(guideId, imageFile);
    if (!full || !fs.existsSync(full)) return null;
    const ext = path.extname(full).toLowerCase() === '.jpg' ? 'image/jpeg' : 'image/png';
    const b64 = fs.readFileSync(full).toString('base64');
    return `data:${ext};base64,${b64}`;
  }

  _atomicWriteJson(targetPath, data) {
    const tmpPath = `${targetPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpPath, targetPath);
  }
}

module.exports = {
  GuideStore,
  createEmptyGuide,
  defaultGuideSettings,
  createId,
};
