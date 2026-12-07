# Mac Deck Studio

[![Platform](https://img.shields.io/badge/macOS-Intel%20%26%20Apple%20Silicon-0A84FF?style=flat-square&logo=apple&logoColor=white)](https://github.com/affinity-ops/mac-deck-studio/releases/latest)
[![Version](https://img.shields.io/badge/Version-2.3.0-5E5CE6?style=flat-square)](CHANGELOG.md)
[![Android Client](https://img.shields.io/badge/Android%20Client-56%20KB%20Native-1DB954?style=flat-square)](android-client/MacDeckClient.apk)
[![Web PWA](https://img.shields.io/badge/iPad%20%2F%20Browser-Built--In%20PWA%20%2B%20QR-0284C7?style=flat-square)](#ipad-iphone--any-browser-web-pwa--qr-pairing)
[![Runtime Deps](https://img.shields.io/badge/Runtime%20npm%20Deps-Zero-30D158?style=flat-square)](#architecture--security)
[![License: MIT](https://img.shields.io/badge/License-MIT-7C3AED?style=flat-square)](LICENSE)

**Free, open-source macOS Stream Deck studio, zero-dependency bridge, third-party Addon Pack engine, built-in iPad/Browser Web PWA client, and native Android touch & AI voice console.**  
Turn a repurposed **Echo Show 5 (LineageOS)**, **iPad / iPhone**, **Android tablet**, or any browser into a zero-lag macOS control surface, live status board, ambient animated weather clock, and hands-free AI assistant—on **both Intel (`x64`) and Apple Silicon (`arm64`) Macs**.

Created by **Patrick Matthews** at **[Affinity Smart AI (ASAI)](https://affinitysmartai.co.uk)**.

---

## Downloads

Grab the ready-to-install macOS `.dmg` and Android APKs from **[GitHub Releases](https://github.com/affinity-ops/mac-deck-studio/releases/latest)** (or straight from this repo's `android-client/` and `android-voice/` folders):

| Platform / Download | File |
|---|---|
| **Intel Mac (`x64` · macOS 11+)** | [`Mac-Deck-Studio-2.3.0-x64.dmg`](https://github.com/affinity-ops/mac-deck-studio/releases/latest) |
| **Apple Silicon (`arm64` · M1–M4 · macOS 11+)** | [`Mac-Deck-Studio-2.3.0-arm64.dmg`](https://github.com/affinity-ops/mac-deck-studio/releases/latest) |
| **iPad / iPhone / Any Browser** | Built-in Web PWA served directly by Mac Deck Studio (scan **iPad / QR** in app!) |
| **Echo Show 5 / Android Native Touch Client (`56 KB`)** | [`MacDeckClient.apk`](android-client/MacDeckClient.apk) |
| **Echo Show 5 / Android Voice Satellite (Optional)** | [`MacDeckVoice.apk`](android-voice/MacDeckVoice.apk) |
| **Homebrew Cask Template** | [`packaging/homebrew/mac-deck-studio.rb`](packaging/homebrew/mac-deck-studio.rb) |

See [CHANGELOG.md](CHANGELOG.md) for the full version history.

---

## What Makes Mac Deck Studio Different?

Mac Deck Studio pairs an **Electron desktop editor + native macOS AppKit / CoreLocation / Speech helpers** (with **zero third-party runtime npm dependencies**) with first-party **56 KB native Android APKs** and a **built-in Web/PWA client**:

### 1. Addons & Third-Party Packs (`v2.3.0`)
Open **Addons** in the top bar to drop entire auto-switching pages onto your deck in one click—or import/export shareable `.addon.json` community packs (see [`examples/figma-pro.addon.json`](examples/figma-pro.addon.json)):
- **Adobe Creative Cloud Pro Packs:** Ready-made pages for **Adobe Photoshop**, **Adobe Premiere Pro & After Effects**, **Adobe Illustrator**, and **Adobe Lightroom Classic** with Smart Deck auto-switching and a **Universal macOS Menu Bar Clicker** (`menu_click`) that clicks any nested menu item (`Edit > Content-Aware Fill...`, `Sequence > Render In to Out`, `Object > Expand Appearance`) even when no hotkey exists.
- **OBS Studio (Native WebSocket v5):** Zero-dependency RFC 6455 client with SHA-256 auth for Scene Switching, Start/Stop Stream & Record, Audio Source Mute & Volume Sliders, Replay Buffer Save, Studio Mode, and a live **`OBS Status`** tile.
- **Home Assistant:** Direct REST integration for lights, switches, scenes, dimmers, and live **`Home Asst`** entity status tiles.
- **macOS Pro Tricks:** BetterTouchTool-style Window Snapping (`Left`, `Right`, `Maximize`, `Center`, `Top`, `Bottom`, `Next Display`), built-in **Caffeine** keep-awake toggle + live widget, CoreAudio device scanner + `SwitchAudioSource` output switcher, and Universal App Menu Clicker.
- **Meetings & Comms Pack:** One-tap Zoom, Microsoft Teams, Discord, and Slack controls with call auto-switching.
- **OSC Audio & Stage UDP Sender:** Control Ableton Live, Logic Pro, TouchDesigner, Resolume, QLab, and Behringer X32/XR18 mixers over LAN UDP.

### 2. iPad, iPhone & Any-Browser Web PWA + QR Pairing (`v2.3.0`)
- Click **iPad / QR** in Mac Deck Studio and point your iPad or phone camera at the generated SVG QR code to open the built-in touch deck at `http://<Mac-IP>:8191/`.
- Secured with a **6-digit Pairing PIN**, `HttpOnly; SameSite=Strict` session cookies, CSRF protection, and strict CSP.
- Supports **Wide Tiles (`2×1` spanning)**, **Placeable Touch Sliders** (Mac Volume, OBS Audio, Home Assistant Dimmer), **Confirmation Prompts** for destructive actions, swipe page navigation, synced themes, Voice Glow Bar, Ambient Desk Clock, and Safari **Add to Home Screen** fullscreen kiosk mode.

### 3. Echo Show 5 Native Suite, Animated Weather Clock & Offline Voice AI
- **56 KB Native Android Touch Client (`MacDeckClient.apk`):** Zero WebView bloat, `<1 ms` automatic `adb reverse` USB Direct with seamless Wi-Fi failover, Bonjour auto-discovery, swipe pages, pull-down Volume & Brightness bar, Alexa-style live Voice Glow Bar, and wireless OTA APK self-updates.
- **Dynamic Animated Weather Ambient Clock (`v2.2.0` + native macOS CoreLocation `v2.2.2`):** Full-screen hardware-accelerated Canvas weather scenes (sunbeams, shooting stars, rain, branching lightning, snow) with accurate Apple Wi-Fi CoreLocation detection.
- **Hands-Free Voice Assistant & Multi-Provider AI Brain (`MacDeckVoice.apk`):** Offline **Vosk** wake word + **Piper ONNX** British neural TTS (`Cori HD` / `Alba`) + **Ollama / Gemini / Groq / OpenAI** with live web research and `<50 ms` interrupt.

### 4. Live Status Monitors, Antigravity / Claude MCP Bridge & Local Ollama Mission Control
- **Live Status Monitors & `__status__` Board (`v2.1.0`):** Monitor websites/APIs, LAN TCP ports, read-only Git repos, Mac apps, and Mac Health (CPU, RAM, disk, thermal) via tap or voice (*"Hey Echo, check my apps"*).
- **Bundled Zero-Dep MCP Server (`mcp/mac-deck-mcp.js`):** Let **Google Antigravity**, **Claude Desktop**, **Claude Code**, and **Cursor** push live build/approval status pages, chimes, and spoken alerts straight to your Echo Show 5.
- **Companion `ollama-mcp-deck-runner`:** Pairs with Mac Deck Studio's loopback Push API (`/api/v1/*`) and floating macOS HUD for live local Ollama Tokens/Sec, VRAM, model switching, and one-tap hardware Abort.

### 5. Bidirectional Smart Webhooks, Hotkeys, Snippets, Apple Shortcuts & 12-Step Routines
- **Bidirectional Webhooks:** Send `POST`/`GET` webhooks to n8n, Make, Zapier, or Home Assistant and extract a JSON response field (`jsonPath`) directly into a Live Tile!
- **Mac Apps, Hotkeys, Text Snippets, Apple Shortcuts, Custom Icons, Undo & Portable `.macdeck.json` Backups.**

---

## Screenshots

### Visual Deck Studio & Installed `/Applications` Picker
![Mac Deck Studio — Main Visual Deck Editor](screenshots/01-studio-main.png)

### Website Tiles, Colors & Apple SF Symbol Picker
![Mac Deck Studio — Website & SF Symbol Tile Editor](screenshots/02-website-symbol-editor.png)

### Native macOS About Dialog
![About Mac Deck Studio — Affinity Smart AI (ASAI)](screenshots/03-about-asai.png)

---

## Quick Start

### 1. Install Mac Deck Studio on Your Mac
1. Open the `.dmg` for your Mac (**Intel `x64`** or **Apple Silicon `arm64`**) and drag **Mac Deck Studio.app** into **Applications**.
2. **Unsigned open-source builds:** Right-click **Mac Deck Studio.app** → **Open** *(or run `xattr -cr "/Applications/Mac Deck Studio.app"` once in Terminal)*.

### 2. Connect Your Screen
- **iPad / iPhone / Any Browser:** Click **iPad / QR** in Mac Deck Studio, scan the QR code, and enter the 6-digit PIN.
- **Echo Show 5 / Android (`MacDeckClient.apk`):**
  ```bash
  adb install -r android-client/MacDeckClient.apk
  adb shell am start -n uk.co.affinitysmartai.macdeckclient/.MainActivity
  ```
  Leave USB plugged in for automatic `<1 ms` USB Direct (`127.0.0.1:8191`), or tap **Find Mac on Wi-Fi** for Bonjour auto-discovery.

### 3. Install Adobe, OBS, Home Assistant, or Custom Addon Packs
- Click **Addons** in the top bar → pick any pack (e.g., **Adobe Photoshop Pro**, **OBS Studio**, **Home Assistant**, **macOS Pro Tricks**) → click **`+ Add Page Pack`** to add a full auto-switching page to your deck immediately!

---

## Architecture & Security

- **Desktop stack:** Electron 33 UI + zero-dependency Node.js HTTP/WebSocket bridge (`src/bridge-server.js`) + native macOS AppKit / CoreLocation (`native/mac-deck-location.mm`) / Speech (`native/mac-deck-voice.m`) helpers. **Zero runtime npm dependencies.**
- **Hardened Electron sandbox:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP, and a minimal typed IPC preload (`src/preload.js`).
- **Hardened Web/PWA Client:** Strict CSP (`frame-ancestors 'none'`, `object-src 'none'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, zero `innerHTML`, 6-digit PIN pairing with `HttpOnly; SameSite=Strict` session cookies, CSRF-verified logout, and fail-closed `/ws` upgrade auth.
- **Safe Addons & Commands:** Community `.addon.json` manifests are strictly declarative (zero arbitrary shell execution); macOS Menu Clicker & Window Snapping pass parameters via `argv` (zero script interpolation); Webhook & Home Assistant clients block cloud metadata SSRF IPs; OSC & OBS clients restrict targets to localhost/private LAN.

---

## Build & Test From Source

Requires **Node.js 20+** on macOS (no Xcode required for JS/Electron builds).

```bash
git clone https://github.com/affinity-ops/mac-deck-studio.git
cd mac-deck-studio
npm install

# Run automated unit & security tests
npm test

# Run in development
npm start

# Build both Intel (x64) and Apple Silicon (arm64) DMG installers into dist/
npm run build:dmg
```

---

## License & Credits

Released under the **[MIT License](LICENSE)**.  
Created by **Patrick Matthews** at **[Affinity Smart AI (ASAI)](https://affinitysmartai.co.uk)**.
