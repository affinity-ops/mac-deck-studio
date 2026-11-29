# Changelog

All notable changes to **Mac Deck Studio** are documented in this file.  
This project adheres to [Semantic Versioning](https://semver.org/).

---

## [1.2.0] — 2026-11-29

### Added
- **Keyboard Shortcuts / Hotkeys:** Interactive **Record Shortcut** capture in the Tile Inspector plus one-click presets (`Mute Mic`, `Copy`, `Paste`, `Undo`, `Spotlight`, `Close Tab`, `New Tab`, `Area Shot`, `Lock Mac`) backed by hardcoded macOS virtual key codes (zero arbitrary AppleScript injection) and a one-click **Open Accessibility Settings** shortcut.
- **Text Snippets:** Paste canned replies, email signatures, URLs, or prompts into the active macOS app with optional automatic `Return` press — safely piped via `pbcopy` while preserving and restoring your prior clipboard.
- **Apple Shortcuts.app Integration:** Auto-discovers shortcuts from macOS `Shortcuts.app` (`/usr/bin/shortcuts list`) and runs allowlisted shortcuts with one tap (enabling Apple HomeKit controls, Focus Modes, window layouts, and custom automations).
- **Multi-Action Routines:** Chain up to 8 sequential actions (`Open Mac App`, `Open Website`, `Media / System`, `Apple Shortcut`, `Wait / Delay`, and `Switch Page`) onto a single workspace button.
- **Custom Tile Images / Logos:** Upload any `PNG`, `JPG`, `WebP`, or `GIF` image (up to 5 MB) for any tile; rendered cleanly into rounded icon frames via macOS AppKit (`render_tiles.js`).
- **Adjustable Deck Grid Sizes:** Switch between `2×4`, `3×4`, `3×5` (Echo Show 5 default), `3×6`, `4×5`, and `4×6` (iPad / large tablet) in **Settings**, with safe automatic tile reflow and live sync to connected screens.

### Improved
- New pages now place default `Home` and `Pages` navigation tiles dynamically based on the active grid dimensions.
- Expanded curated Apple SF Symbols palette with keyboard, clipboard, microphone, routine, and shortcut icons.
- `Test` button now surfaces clear macOS Accessibility permission guidance when sending keystrokes is blocked by macOS Privacy & Security.

---

## [1.1.0] — 2026-11-29

### Added
- **Cross-Page Drag-and-Drop:** Drag any tile directly onto a page tab to move it into that page's first empty slot, or hold over a page tab (~0.5 s) to auto-switch pages and drop onto a specific slot (or swap across pages).
- **Move Tile to Another Page:** One-click destination dropdown + **Move** button inside the Tile Inspector.

### Improved
- Dragged and moved tiles preserve their rendered macOS app and SF Symbol icon previews immediately without flickering back to text fallbacks prior to saving.

---

## [1.0.0] — 2026-11-28

### Added
- Initial public release of **Mac Deck Studio** — standalone native macOS Electron app (Intel `x64` & Apple Silicon `arm64` DMGs) implementing **Macro Deck Client Protocol 2** with zero third-party runtime dependencies.
- Visual 3×5 Echo Show 5 deck studio with automatic `/Applications` scanning, native macOS app icons & Apple SF Symbols rendered via JXA AppKit, website tiles, media/system controls, unlimited custom pages, dynamic `All Pages` menu (bottom-right tile + long-press any tile), live Wi-Fi sync, macOS Menu Bar background daemon, **Start at Login** toggle, and IP / private LAN access controls.
