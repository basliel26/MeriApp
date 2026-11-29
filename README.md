# MeriApp

**Free, offline Windows click-to-guide & interactive demo builder** — record real desktop and browser workflows once, redact sensitive information, and export polished step-by-step documentation or self-contained clickable product tours with zero cloud servers and zero subscriptions.

## Features

- **Automatic Click, Region, Window Lock & Smart UI Capture (`MeriCapture.exe`):**
  - Per-Monitor DPI-aware capture across **Full Monitor**, **Active Window**, **Lock Specific Window**, and interactive **Custom Screen Region** overlays.
  - Reads Windows UI Automation labels automatically (e.g., `Click "Export"`, `Toggle "Auto-save"`, `Click "Email" field`) and extracts browser page domains (`pageDomain`) via UIA.
  - Merges rapid double-clicks cleanly into one `Double-click` step and detects non-password text typing (`Type into "<Field>"`) without ever storing keystrokes.
  - Captures optional keyboard shortcuts (`Ctrl+S`, `Enter`, `Esc`, `F1–F12`) while **never recording password fields or plain keystrokes**.
  - Floating always-on-top control pill with live step Undo (`↶`), excluded from screenshots via `WDA_EXCLUDEFROMCAPTURE`, plus Windows System Tray launcher and customizable hotkeys.
- **Offline Auto-PII Redaction (`Windows.Media.Ocr`):**
  - Scans screenshots completely locally using Windows OCR (`Windows.Media.Ocr`) to detect emails, phone numbers, IPv4 addresses, API keys/tokens, Luhn-valid payment cards, and custom keywords with zero cloud uploads.
- **Non-Destructive Studio Editor (Dark & Light Themes):**
  - Drag-and-drop step reordering, section dividers, hide/duplicate/crop, and hotspot repositioning.
  - Real pixel redaction (`Blur`, `Mosaic Pixelate`, and `Solid Blackout`), `Highlight` boxes, vector `Arrows`, `Callout Labels`, and automatic password-field blur on capture.
- **100% Offline Multi-Format Exports:**
  - **Interactive HTML Demo (`.html`):** Single standalone file with pulsing interactive click hotspots, spotlight dimmer cutout, optional focus zoom, step dropdown, and keyboard navigation — no internet or server required.
  - **Printable PDF Guide (`.pdf`):** Clean A4 formatted documentation rendered via Chromium.
  - **Word Document (`.docx`):** Native editable SOP with cover header, section headings, notes, and crisp embedded screenshots.
  - **Markdown + Assets (`.md`):** Clean `guide.md` + `*-assets/*.png` ready for GitHub, Notion, or Obsidian.

## Global Recording Hotkeys

- `Ctrl + Shift + Space` — Pause / Resume recording
- `Ctrl + Shift + P` — Take manual snapshot
- `Ctrl + Shift + S` — Stop recording and open Studio Editor

## Development & Build

```bash
npm install
npm run build:native   # Compiles src/native/MeriCapture.cs with built-in Windows csc.exe
npm run build:icons    # Generates assets/meriapp.png and assets/meriapp.ico
npm run build          # Builds native helper + Vite React UI
npm test               # Runs unit + native capture IPC tests
npm start              # Builds and launches MeriApp in Electron
npm run dist           # Packages Windows Setup (.exe) and Portable (.exe) into dist/
```

## License

MIT © 2026 Basliel Getu
