# Mac Deck Studio

[![CI](https://github.com/affinity-ops/mac-deck-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/affinity-ops/mac-deck-studio/actions/workflows/ci.yml)
[![Website](https://img.shields.io/badge/Website-affinity--ops.github.io-0A84FF?style=flat-square)](https://affinity-ops.github.io/mac-deck-studio/)
[![Platform](https://img.shields.io/badge/macOS-Intel%20%26%20Apple%20Silicon-0A84FF?style=flat-square&logo=apple&logoColor=white)](https://github.com/affinity-ops/mac-deck-studio/releases/latest)
[![Homebrew](https://img.shields.io/badge/Homebrew-affinity--ops%2Ftap-FBB040?style=flat-square&logo=homebrew&logoColor=white)](https://github.com/affinity-ops/homebrew-tap)
[![Version](https://img.shields.io/badge/Version-2.4.1-5E5CE6?style=flat-square)](CHANGELOG.md)
[![Android Client](https://img.shields.io/badge/Android%20Client-Native%20APK-1DB954?style=flat-square)](android-client/MacDeckClient.apk)
[![Online Packs](https://img.shields.io/badge/Addon%20Packs-24%20Built--In%20%2B%20Hosted-D97706?style=flat-square)](#1-addons-third-party-packs--hosted-online-catalog-v240)
[![Web PWA](https://img.shields.io/badge/iPad%20%2F%20Browser-Built--In%20PWA%20%2B%20QR-0284C7?style=flat-square)](#2-ipad-iphone--any-browser-web-pwa--qr-pairing)
[![Runtime Deps](https://img.shields.io/badge/Runtime%20npm%20Deps-Zero-30D158?style=flat-square)](#architecture--security)
[![License: MIT](https://img.shields.io/badge/License-MIT-7C3AED?style=flat-square)](LICENSE)

**Free, open-source macOS Stream Deck studio, zero-dependency bridge, third-party Addon Pack engine, built-in iPad/Browser Web PWA client, and native Android touch & AI voice console.**  
Turn a repurposed **Echo Show 5 (LineageOS)**, **iPad / iPhone**, **Android tablet**, or any browser into a zero-lag macOS control surface, live status board, ambient animated weather clock, and hands-free AI assistant—on **both Intel (`x64`) and Apple Silicon (`arm64`) Macs**.

Created by **Patrick Matthews** at **[Affinity Smart AI (ASAI)](https://affinitysmartai.co.uk)**.

---

## Install & Downloads

### One-Line Homebrew Install (macOS 11+ · Apple Silicon & Intel)

```bash
brew install --cask --no-quarantine affinity-ops/tap/mac-deck-studio
```

Or grab the ready-to-install macOS `.dmg` and Android APKs from **[GitHub Releases](https://github.com/affinity-ops/mac-deck-studio/releases/latest)** (or straight from this repo's `android-client/` and `android-voice/` folders):

| Platform / Download | File |
|---|---|
| **Homebrew Cask (`arm64` & `x64`)** | `brew install --cask --no-quarantine affinity-ops/tap/mac-deck-studio` ([`affinity-ops/homebrew-tap`](https://github.com/affinity-ops/homebrew-tap)) |
| **Intel Mac (`x64` · macOS 11+)** | [`Mac-Deck-Studio-2.4.1-x64.dmg`](https://github.com/affinity-ops/mac-deck-studio/releases/latest) |
| **Apple Silicon (`arm64` · M1–M4 · macOS 11+)** | [`Mac-Deck-Studio-2.4.1-arm64.dmg`](https://github.com/affinity-ops/mac-deck-studio/releases/latest) |
| **iPad / iPhone / Any Browser** | Built-in Web PWA served directly by Mac Deck Studio (scan **iPad / QR** in app!) |
| **Echo Show 5 / Android Native Touch Client (`1.2 MB` w/ Weather Engine)** | [`MacDeckClient.apk`](android-client/MacDeckClient.apk) |
| **Echo Show 5 / Android Voice Satellite (Optional)** | [`MacDeckVoice.apk`](android-voice/MacDeckVoice.apk) |
| **Hosted Online Pack Catalog** | [`packs/catalog.json`](packs/catalog.json) (1-click install inside **Addons → Online Pack Catalog**) |

See [CHANGELOG.md](CHANGELOG.md) for the full version history.

---

## What Makes Mac Deck Studio Different?

Mac Deck Studio pairs an **Electron desktop editor + native macOS AppKit / CoreLocation / Speech helpers** (with **zero third-party runtime npm dependencies**) with first-party **56 KB native Android APKs** and a **built-in Web/PWA client**:

### 1. Addons, Third-Party Packs & Hosted Online Catalog (`v2.4.0`)
Open **Addons** in the top bar to drop any of **24 built-in + hosted online packs** onto a new auto-switching deck page in one click—or import/export shareable declarative `.addon.json` community packs ([`packs/catalog.json`](packs/catalog.json)):
- **Creative, Video & 3D Packs:** **Adobe Photoshop**, **Premiere Pro & After Effects**, **Illustrator**, **Lightroom Classic**, **Final Cut Pro**, **DaVinci Resolve**, **Affinity Photo & Designer**, **Figma Design Pro**, and **Blender 3D** — backed by a **Universal macOS Menu Bar Clicker** (`menu_click`) that triggers any nested menu item even when no hotkey exists.
- **Direct Studio Lighting (Zero Home Assistant Needed):** Native LAN drivers + touch sliders for **Elgato Key Light** (brightness + `2900K–7000K` color temp), **WLED LED Strips** (brightness, presets, RGB colors), and **Philips Hue Local Bridges**.
- **Native CoreMIDI Virtual Controller & OSC Audio:** Universal macOS CoreMIDI virtual port (**"Mac Deck Studio"**) sending `<1 ms` MIDI CC faders, Notes, and Program Changes into **Logic Pro**, **Ableton Live**, **Lightroom (`MIDI2LR`)**, **DaVinci Resolve**, and **Premiere**, plus pure UDP **OSC** and **Podcast & Voiceover** packs.
- **OBS Studio (WebSocket v5) & Home Assistant:** Zero-dependency OBS v5 client (scenes, stream/record, audio sliders, replay buffer, live `OBS Status` tile) + Home Assistant REST control & live entity tiles.
- **Developer, Productivity & Focus Packs:** **AI Coding IDE (Antigravity / Cursor / VS Code / Xcode)**, **Browser Power Pack**, **Obsidian & Notion**, **Meetings & Comms (Zoom / Teams / Discord / Slack)**, **macOS Pro Tricks** (BetterTouchTool-style Window Snapping, Caffeine, Audio Output Switcher), and **Pomodoro & Desk Focus** (25m/50m live countdown tile + auto-Caffeine + Echo spoken chimes).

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
- **Via Homebrew (Recommended):**
  ```bash
  brew install --cask --no-quarantine affinity-ops/tap/mac-deck-studio
  ```
- **Via DMG Installer:**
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
- Click **Addons** in the top bar → pick any pack (e.g., **Adobe Photoshop Pro**, **OBS Studio**, **Home Assistant**, **macOS Pro Tricks**) or open **Online Pack Catalog** → click **`+ Add Page Pack`** to add a full auto-switching page to your deck immediately!

### 4. Optional: Connect Claude Desktop / Cursor / Google Antigravity via MCP

[![affinity-ops/mac-deck-studio MCP server](https://glama.ai/mcp/servers/affinity-ops/mac-deck-studio/badges/score.svg)](https://glama.ai/mcp/servers/affinity-ops/mac-deck-studio)

Add the bundled zero-dependency MCP server to your MCP client config so AI agents can push live build/approval status tiles and spoken alerts to your deck (you can also browse its tools, quality score, and test it online via [Glama MCP Server Listing](https://glama.ai/mcp/servers/affinity-ops/mac-deck-studio) and [MCP Inspector](https://glama.ai/mcp/inspector)):

```json
{
  "mcpServers": {
    "mac-deck-studio": {
      "command": "node",
      "args": ["/Applications/Mac Deck Studio.app/Contents/Resources/mac-deck-mcp.js"]
    }
  }
}
```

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
