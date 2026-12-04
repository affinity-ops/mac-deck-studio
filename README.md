# Mac Deck Studio

[![Platform](https://img.shields.io/badge/macOS-Intel%20%26%20Apple%20Silicon-0A84FF?style=flat-square&logo=apple&logoColor=white)](https://github.com/affinity-ops/mac-deck-studio/releases/latest)
[![Protocol](https://img.shields.io/badge/Macro%20Deck-Protocol%202-1DB954?style=flat-square)](https://macro-deck.app/)
[![Dependencies](https://img.shields.io/badge/Runtime%20Deps-Zero-30D158?style=flat-square)](#architecture--security)
[![License: MIT](https://img.shields.io/badge/License-MIT-7C3AED?style=flat-square)](LICENSE)

**Free, open-source native macOS bridge, visual deck studio, and native Android touch client.**  
Turn a repurposed **Echo Show 5 (LineageOS)**, Android tablet, iPad, or phone into a fast, customizable macOS Stream Deck—on **both Intel (`x64`) and Apple Silicon (`arm64`) Macs**.

Created by **Patrick Matthews** at **[Affinity Smart AI (ASAI)](https://affinitysmartai.co.uk)**.

---

## Downloads

Grab the ready-to-install macOS `.dmg` and Android APKs from **[GitHub Releases](https://github.com/affinity-ops/mac-deck-studio/releases/latest)** (or straight from this repo's `android-client/` and `android-voice/` folders):

| Platform / Download | File |
|---|---|
| **Intel Mac (`x64` · macOS 11+)** | [`Mac-Deck-Studio-2.0.0-x64.dmg`](https://github.com/affinity-ops/mac-deck-studio/releases/download/v2.0.0/Mac-Deck-Studio-2.0.0-x64.dmg) |
| **Apple Silicon (`arm64` · M1–M4 · macOS 11+)** | [`Mac-Deck-Studio-2.0.0-arm64.dmg`](https://github.com/affinity-ops/mac-deck-studio/releases/download/v2.0.0/Mac-Deck-Studio-2.0.0-arm64.dmg) |
| **Echo Show 5 / Android Native Touch Deck Client (`v2.0.0` · 56 KB)** | [`MacDeckClient.apk`](android-client/MacDeckClient.apk) |
| **Echo Show 5 / Android Voice Satellite (Optional)** | [`MacDeckVoice.apk`](android-voice/MacDeckVoice.apk) |

See [CHANGELOG.md](CHANGELOG.md) for the full version history.

---

## Screenshots

### Visual 3×5 Deck Studio & Installed `/Applications` Picker
![Mac Deck Studio — Main Visual Deck Editor](screenshots/01-studio-main.png)

### Website Tiles, Colors & Apple SF Symbol Picker
![Mac Deck Studio — Website & SF Symbol Tile Editor](screenshots/02-website-symbol-editor.png)

### Native macOS About Dialog
![About Mac Deck Studio — Affinity Smart AI (ASAI)](screenshots/03-about-asai.png)

---

## Why Mac Deck Studio?

Macro Deck's official desktop builds ship for Apple Silicon (`aarch64`), leaving Intel Macs without a prebuilt macOS server. **Mac Deck Studio** implements the official **Macro Deck Client Protocol 2** directly in a lightweight, standalone macOS app with zero third-party runtime dependencies—so any **unmodified Macro Deck Client** on Android, iOS, or a LineageOS Echo Show 5 connects straight to your Mac over Wi-Fi.

### Key Features
- **First-party native Android Touch Client (`MacDeckClient.apk`, 56 KB)** — zero WebView bloat, full-screen immersive landscape mode, Keep Screen Awake, swipe left/right between pages, pull-down **Mac Volume & Echo Brightness** quick bar, **Alexa-style live voice glow bar + captions + one-tap Stop**, **Ambient Desk Clock / Weather / Now Playing / Timers** standby screen, **Bonjour zero-config discovery**, **Multi-Mac switcher**, **Auto-Launch on Boot**, and **wireless OTA APK self-updates**. *(Also remains 100% compatible with Macro Deck Protocol 2 clients.)*
- **Live Stateful Toggle Tiles & Soundboard** — real-time **Clock**, **Volume & Mute**, **Mac Mic Mute**, **Now Playing**, **Mac CPU/RAM**, **Ollama AI Online**, **Focus / DND**, and **Weather** widgets, plus **Echo Chime** and macOS Soundboard tiles and hold-to-repeat volume buttons.
- **Synced Deck Themes (`Obsidian`, `Midnight`, `Carbon`, `Aurora`)** — live preview in Mac Deck Studio's Echo Show 5 bezel synced straight to your display.
- **Automatic real macOS app icons & custom images** — scans `/Applications` and `/System/Applications` (including Adobe subfolders & Cryptex apps like Safari), renders crisp 240×240 tiles via macOS AppKit (`NSWorkspace` + SF Symbols), and lets you upload custom `PNG` / `JPG` / `WebP` logos for any tile.
- **Hands-Free Echo Show 5 Voice Assistant & Custom Wake Word ("Hey Echo")** — talk directly to your Echo Show 5's built-in far-field mic and hear warm neural British replies (offline **Piper ONNX** `Cori HD` / `Alba`, plus optional OpenAI or ElevenLabs TTS, with a live **Reply Voice Speed** slider!) straight out of the Echo Show 5 speaker via the lightweight `MacDeckVoice.apk` companion. Uses 100% offline **Vosk** (or Apple's on-device `SFSpeechRecognizer`) with customizable wake words, natural polite phrasing (`"Hey Echo, please open Safari"`), and fuzzy tile/app matching.
- **Wi-Fi + USB Direct Mode (`127.0.0.1` via automatic `adb reverse`)** — works 100% wirelessly over Wi-Fi (with automatic IP rebinding when your Mac changes networks), *or* plug in a USB cable and connect Macro Deck Client to `127.0.0.1:8191` for `<1 ms` wired reliability that survives Wi-Fi switches, Guest networks, VPNs, and offline use.
- **Auto-Switching App Profiles ("Smart Deck")** — link any page to one or more Mac apps so your Echo Show 5 / tablet automatically switches to `creative` when you open Photoshop/Figma, `dev` when you focus VS Code, or `emails` when you open Mail.
- **Live Dynamic Tiles** — real-time **Clock**, **Volume & Mute state**, **Now Playing (Spotify / Apple Music)**, and **Mac CPU & RAM** tiles right on your screen, each interactive on tap.
- **Webhooks & Automations** — one-tap `POST` / `GET` webhooks (with optional JSON payloads) for **n8n**, **Make**, **Zapier**, **Home Assistant**, and AI workflows.
- **Keyboard Shortcuts (Hotkeys) & Text Snippets** — click **Record Shortcut** to capture any Mac key combo (or choose presets like Mute Mic, Spotlight, Copy/Paste), and paste canned replies or email signatures while preserving your clipboard.
- **Apple Shortcuts.app & Multi-Action Routines** — trigger any macOS Shortcut (including Apple HomeKit controls and Focus Modes) or chain up to 8 sequential actions (apps, websites, media, shortcuts, delays, page switches) on one button.
- **One-Click Deck Backup & Update Notifier** — export/import full portable `.macdeck.json` packs (including custom logos and auto-switch triggers) and get notified quietly in-app when new GitHub releases drop.
- **Live Push, Cross-Page Drag-and-Drop & Adjustable Grid Sizes** — drag tiles to swap slots, drop onto any page tab to move across pages (or hover over a tab to spring-open that page and pick an exact slot), resize the grid (`2×4` up to `4×6` for phones, Echo Show 5, or iPads), and hit **`Cmd+S`** (`Save & Sync`) to push changes straight to your screen in under a second.
- **Automatic "All Pages" Menu** — tap the bottom-right **`Pages`** tile (or **long-press any tile**) on your Echo Show / tablet to see a live auto-generated directory of every page you've created.
- **Built-in macOS Media & System Controls** — smart Spotify / Apple Music Play/Pause, Next, Previous, Volume ±, Mute toggle, Mission Control, Screenshot tool, and Sleep Display.
- **Native macOS Menu Bar App** — closing the Studio window keeps the bridge running quietly in your top menu bar so your deck stays connected 24/7, with an optional **Start at Login** toggle.

---

## Quick Start

### 1. Install Mac Deck Studio on Your Mac
1. Open the `.dmg` for your Mac (**Intel `x64`** or **Apple Silicon `arm64`**) and drag **Mac Deck Studio.app** into **Applications**.
2. **First launch (unsigned open-source build):**  
   Right-click **Mac Deck Studio.app** in Applications → **Open** → click **Open** *(or run `xattr -cr "/Applications/Mac Deck Studio.app"` once in Terminal)*.
3. Note the **IP address and port** shown in the bottom-left corner of Mac Deck Studio (for example `192.168.1.50:8191`).

### 2. Connect Your Echo Show 5 / Android Device (Native Mac Deck Client — Recommended)
1. Install **`MacDeckClient.apk`** ([`android-client/MacDeckClient.apk`](android-client/MacDeckClient.apk)) on your Echo Show 5 or Android device:
   ```bash
   adb install -r android-client/MacDeckClient.apk
   adb shell am start -n uk.co.affinitysmartai.macdeckclient/.MainActivity
   ```
2. **USB Direct (automatic):** Leave USB plugged in and **Mac Deck** connects straight to `127.0.0.1:8191` automatically (`● USB` pill in the top-right corner).
3. **Wi-Fi:** Make sure your Mac and device are on the **same non-isolated Wi-Fi network**, then tap **Find Mac on Wi-Fi** (or tap the top-right status pill → **Settings**) to auto-discover your Mac's IP and connect (`● Wi-Fi`).
4. *(iOS / fallback)* Any Macro Deck Protocol 2 client can also connect manually to `<your-mac-ip>:8191` with **Use SSL: OFF**.

### 3. Customize Your Deck
- Click any tile (or empty **`+`** slot) to assign a **Mac App**, **Website URL**, **Media / System Control**, or **Page Switcher**.
- Drag any tile onto another slot to swap positions, drop it directly onto a page tab to move it to another page, or hold over a page tab to switch pages and drop onto a specific slot.
- Click **`+ Page`** to create unlimited custom pages (e.g., `creative`, `dev`, `websites`, `streaming`)—they appear automatically in your device's **`Pages`** menu.
- Press **`Cmd+S`** (or click **Save & Sync**) to render and push live to your device immediately.

---

## Architecture & Security

- **Zero runtime npm dependencies:** The Protocol 2 HTTP `/ping` + RFC 6455 WebSocket server (`src/bridge-server.js`) uses only Node.js built-ins (`http`, `crypto`, `child_process`, `fs`, `os`, `path`).
- **Hardened Electron sandbox:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP (`default-src 'self'`), and a minimal typed IPC preload (`src/preload.js`).
- **No arbitrary command execution:** All macOS actions are strictly validated against allow-listed application directories (`/Applications`, `/System/Applications`), `http`/`https` URL schemes, and hardcoded media/system commands using `execFile` (`shell: false`).
- **Network controls:** Binds to your Mac's specific LAN IP (never `0.0.0.0`), enforces per-IP rate limiting, and lets you restrict connections to specific device IPs or your private RFC 1918 Wi-Fi subnet inside **Settings**.

---

## Build From Source

Requires **Node.js 20+** on macOS (no Xcode required).

```bash
git clone https://github.com/affinity-ops/mac-deck-studio.git
cd mac-deck-studio
npm install

# Run in development
npm start

# Build both Intel (x64) and Apple Silicon (arm64) DMG installers into dist/
npm run build:dmg
```

---

## License & Credits

Released under the **[MIT License](LICENSE)**.  
Created by **Patrick Matthews** at **[Affinity Smart AI (ASAI)](https://affinitysmartai.co.uk)**.

Compatible with the open-source **[Macro Deck](https://macro-deck.app/)** client protocol.
