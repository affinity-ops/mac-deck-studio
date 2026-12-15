# Changelog

All notable changes to **Mac Deck Studio** are documented in this file.  
This project adheres to [Semantic Versioning](https://semver.org/).

---

## [2.4.1] — 2026-12-15

### Fixed
- **Echo Show 5 Multi-Day Ambient Weather Animation Freeze (`WeatherBackdropView.java`, `AmbientOverlayView.java`, `VoiceGlowBarView.java`, `MainActivity.java`, `MacDeckClient.apk` v2.2.2):**
  - Replaced the 32-bit `float simTime` accumulator (which exhausted IEEE-754 single-precision mantissa steps at `2^19 = 524,288s` / ~4.83 days of cumulative Ambient Clock runtime, freezing weather motion) with 64-bit `double` simulation time and pre-cast `double` periodic/trigonometric phase reduction across all 14 weather scenes and the Always-On Voice Glow Bar.
  - Added `onWindowVisibilityChanged` / `onAttachedToWindow` / `MainActivity.onResume` hooks plus a 1 Hz `ensureAnimating()` Choreographer self-healing check so display sleep/wake or window surface recreation on LineageOS resumes 60 Hz animation automatically.
  - Bumped bundled `MacDeckClient.apk` and bridge `clientApkVersion` to `2.2.2` so connected `v2.2.1` Echo Show devices display the one-tap OTA **Update v2.2.2** button.

---

## [2.4.0] — 2026-12-07

### Added
- **Hosted Online Pack Catalog (`packs/catalog.json` + 12 Hosted Packs + `src/pack-catalog.js`):**
  - Browse, search, and 1-click install **12 hosted declarative packs** straight from `affinity-ops/mac-deck-studio/packs` inside **Addons → Online Pack Catalog** (with automatic offline fallback to bundled packs and strict declarative validation — zero remote code execution):
    - **Video & Creative:** **Final Cut Pro**, **DaVinci Resolve**, **Affinity Photo & Designer**, **Figma Design Pro**, **Blender 3D Viewport**
    - **Music & Audio:** **Logic Pro Studio**, **Ableton Live (Hotkey + OSC)**, **Podcast & Voiceover Desk**
    - **Developer & Productivity:** **AI Coding IDE (Antigravity / Cursor / VS Code / Xcode)**, **Browser Power Pack (Arc / Safari / Chrome)**, **Obsidian & Notion Knowledge Desk**, and **Studio Lighting Presets**
- **Direct Studio Lighting Driver (`src/studio-lights-client.js`):**
  - Control **Elgato Key Light / Key Light Air / Ring Light** (`:9123/elgato/lights` — toggle, brightness `0–100%`, color temp `2900K–7000K`), **WLED LED Strips** (toggle, brightness, presets, RGB hex color), and **Philips Hue Local Bridges** directly over LAN — zero Home Assistant required!
  - Added live **`Key Light`** dynamic widget (`elgato_light`) plus interactive iPad/Web slider targets (`elgato_brightness`, `elgato_temp`, `wled_brightness`).
- **Native Universal macOS CoreMIDI Virtual Controller (`native/mac-deck-midi.mm`, `assets/mac-deck-midi.node`, `src/midi-sender.js`):**
  - Ships a universal (`x86_64` + `arm64`, macOS 11+) CoreMIDI N-API addon creating a persistent virtual MIDI source named **`Mac Deck Studio`** — send `<1 ms` **MIDI CC faders**, **MIDI Notes**, and **Program Changes** straight into **Logic Pro**, **Ableton Live**, **Lightroom (`MIDI2LR`)**, **DaVinci Resolve**, and **Premiere Pro**.
- **Pomodoro & Desk Focus Engine (`src/pomodoro-engine.js`):**
  - Built-in 25m Focus / 50m Deep Work / 5m Break countdown engine with a live **`Focus Timer`** dynamic tile (`pomodoro_status`), automatic **Caffeine** keep-awake during Focus sessions, and spoken Echo Show 5 chimes via Piper TTS.
- **Studio UI & Layout Polish:**
  - Upgraded **Addons Modal** with 5 tabs (`Installed Packs`, `Online Pack Catalog`, `OBS Studio (v5)`, `Home Asst & Audio`, `Lights, MIDI & Focus`), expanded default window (`1380×840`), dark native scrollbars, and zero-overflow Echo bezel scaling.

---

## [2.3.0] — 2026-12-07

### Added
- **Addons & Third-Party Packs Engine (`src/addon-manager.js`, `src/obs-client.js`, `src/home-assistant-client.js`, `src/osc-sender.js`, `src/mac-tricks.js`):**
  - **Adobe Creative Cloud Pro Packs** (one-click auto-switching deck pages for **Adobe Photoshop**, **Adobe Premiere Pro / After Effects**, **Adobe Illustrator**, and **Adobe Lightroom Classic**) powered by both macOS virtual hotkeys and a **Universal macOS Menu Bar Clicker** (`menu_click`) that triggers any nested menu command (e.g., `Edit > Content-Aware Fill...`, `Sequence > Render In to Out`, `Object > Expand Appearance`) even without a keyboard shortcut.
  - **OBS Studio WebSocket v5 Addon (`src/obs-client.js`):** Zero-dependency RFC 6455 client with SHA-256 challenge-response authentication for Scene Switching, Start/Stop Stream & Record, Audio Source Mute/Volume, Replay Buffer Save, Studio Mode, plus a live **`OBS Status`** dynamic widget (`obs_status`).
  - **Home Assistant Smart Home Addon (`src/home-assistant-client.js`):** Direct REST control for lights, switches, scenes, and scripts, live **`Home Asst`** entity widget (`ha_entity`), brightness slider target, and entity discovery with SSRF guards.
  - **macOS Pro Tricks (`src/mac-tricks.js`):** BetterTouchTool-style Window Snapping (`Left`, `Right`, `Maximize`, `Center`, `Top`, `Bottom`, `Next Display`), built-in **Caffeine** keep-awake toggle + live `caffeine_status` widget, CoreAudio device scanner + `SwitchAudioSource` output switching, and Universal App Menu Clicker.
  - **Meetings & Comms Pack** (Zoom, Microsoft Teams, Discord, Slack auto-switching page) and **OSC Audio & Stage UDP Sender (`src/osc-sender.js`)** for Ableton Live, Logic Pro, TouchDesigner, Resolume, QLab, and Behringer X32/XR18.
  - **Shareable Community `.addon.json` Packs:** Safely import/export declarative JSON addon packs (strictly zero arbitrary shell execution; example included in `examples/figma-pro.addon.json`).
- **Built-In Zero-Dependency Web / PWA Touch Client + QR Pairing (`src/web-client/`, `src/qr-svg.js`, `src/bridge-server.js`):**
  - Turn any **iPad, iPhone, Kindle, or browser** into a full-screen touch deck directly at `http://<Mac-IP>:8191/` with zero App Store friction, synced themes, swipe pages, Ambient Clock, Voice Glow Bar, and Add-to-Home-Screen PWA support.
  - Secured with a 6-digit Pairing PIN (`POST /auth/pair`), `HttpOnly; SameSite=Strict` session cookies, CSRF-protected logout, unauthenticated `/ws` fail-closed rejection, strict CSP, and an in-Studio pure-SVG **QR Code Pairing Modal**.
- **Next-Gen Tile Controls & Bidirectional Smart Webhooks:**
  - **Wide Tiles (`2×1` `colSpan`)**, **Placeable Interactive Sliders** (`Mac Volume`, `OBS Audio Input`, `Home Assistant Light Dimmer`), **Destructive Action Confirmation** (`confirm: true`), **Long-Press Secondary Actions** (`longPressAction`), **12-Step Multi-Action Routines**, and **Bidirectional Webhooks** (extract JSON response fields via `jsonPath` directly into a Live Tile slot!).
- **Automated Test Suite, GitHub Actions CI/Release & Homebrew Cask (`test/`, `.github/workflows/`, `packaging/homebrew/mac-deck-studio.rb`):**
  - Added zero-dependency `node:test` unit & security suites (`npm test`), macOS CI + signed/notarized DMG release workflows, and a Homebrew Cask formula.

---

## [2.2.2] — 2026-12-06

### Added & Fixed
- **Automatic Native macOS CoreLocation Weather Detection (`native/mac-deck-location.mm`, `native/mac-deck-voice.m`, `src/bridge-server.js`, `src/voice-engine.js`, `src/main.js`):**
  - Added an in-process universal (`x86_64` + `arm64`) macOS CoreLocation N-API addon (`assets/mac-deck-location.node`) plus `--locate` fallback in `mac-deck-voice`, using Apple Wi-Fi positioning (`CLLocationManager` + `CLGeocoder`) and full macOS Location Services usage descriptions in `Mac Deck Studio.app`.
  - Replaced premature ISP IP-exchange geolocation (which routed UK IPv6/IPv4 addresses to distant regional hubs like Manchester or Bradford) with a unified, zero-hardcoding resolution pipeline shared across the Echo Ambient Clock, Weather tile, and hands-free voice weather queries: optional manual override in Settings → native macOS CoreLocation → IPv4-preferred IP geolocation fallback.

---

## [2.2.0] — 2026-12-05

### Added & Improved
- **Redesigned Echo Ambient Desk Clock & Dynamic Animated Weather Backgrounds (`AmbientOverlayView.java`, `WeatherBackdropView.java`, `WeatherIconView.java`, `MacDeckClient.apk` v2.2.0):**
  - Replaced the flat black standby clock with an optically centered bold-hours / light-minutes hero clock (`tnum` tabular digits, pulsing weather-tinted colon, live ticking seconds, tracked uppercase date header) plus translucent frosted-glass **Weather**, **Timer**, **Now Playing**, and telemetry pills.
  - Added hardware-accelerated full-screen animated Canvas weather backgrounds that crossfade automatically with your local conditions and day/night cycle: **Clear Day** (glowing sun, fading sunbeams, bokeh), **Clear Night** (twinkling stars, shooting stars, crescent moon), **Partly Cloudy / Overcast**, **Fog / Mist**, **Drizzle / Rain / Heavy Rain**, **Thunderstorm** (double-flicker sheet flash + branching lightning bolts), and **Snow**.
  - Added a custom multicolor vector weather icon and **long-press weather pill preview** to cycle through all 9 animated weather scenes on demand.
- **Enriched Open-Meteo Bridge Weather Telemetry (`src/bridge-server.js`, `src/main.js`, `DeckModels.java`, `DeckWebSocketClient.java`):**
  - Sends live WMO `WeatherCode`, `WeatherIsDay`, `WeatherFeelsLike`, and daily `WeatherHigh` / `WeatherLow` inside `AMBIENT_STATE`, and automatically refreshes weather when entering Ambient Clock mode.

---

## [2.1.0] — 2026-12-05

### Added
- **Echo-First Live Status Monitors & Dynamic `__status__` Pages (`src/status-monitor.js`, `src/bridge-server.js`, `src/voice-engine.js`):**
  - Monitor real websites/APIs (HTTP status + latency ms), home-lab LAN services & TCP ports, read-only Git project folders (branch + uncommitted count), running Mac apps, and built-in **Mac Health** (CPU, `vm_stat` RAM, free disk GB, thermal state).
  - Hands-free Echo Show 5 voice commands (*"Hey Echo, check my apps"*, *"Hey Echo, what's the status of Mac Health?"*, *"Hey Echo, is Ollama online?"*) immediately flip your Echo Show 5 onto a colour-coded live Status Page and speak the real status aloud via Piper TTS.
- **Pages Home Hub Startup Screen (`src/bridge-server.js`):**
  - Connected Echo Show 5 devices now land directly on the **Pages Home Hub (`__pages__`)** displaying all deck pages alongside a built-in teal **Status Board** tile for instant one-tap status checks without touching Mac Deck Studio.
- **Bundled Antigravity & Claude MCP Bridge (`mcp/mac-deck-mcp.js`):**
  - Zero-dependency stdio MCP server exposing `deck_show_status_page`, `deck_notify`, `deck_check_monitors`, `deck_switch_page`, `deck_get_info`, and `deck_stop_speaking` so **Google Antigravity**, **Claude Desktop**, **Claude Code**, and **Cursor** can push live build/approval status pages and voice alerts to your Echo Show 5.
- **In-App `Status & AI` Panel (`src/renderer/index.html`, `studio.js`, `studio.css`, `src/main.js`, `src/preload.js`):**
  - Dedicated 3-tab panel in Mac Deck Studio's top toolbar for managing Status Monitors, copying ready-to-paste MCP config JSON + sending a test Echo status push, and monitoring local Ollama desk helpers (strictly read-only / zero code edits).
- **Loopback Plugin Push API & Frameless Floating macOS HUD (`src/bridge-server.js`, `src/hud/`):**
  - Strictly local (`127.0.0.1`/`::1`) Bearer `.bridge_token`-authenticated HTTP endpoints (`/api/v1/info`, `/api/v1/monitors`, `/api/v1/status-page`, `/api/v1/page`, `/api/v1/chime`, `/api/v1/tile-state`, `/api/v1/toast`, `/api/v1/speak`, `/api/v1/speak/stop`, `/api/v1/hud`) plus an always-on-top floating macOS HUD panel.
- **AI Mission Control Live Telemetry Widgets (`src/bridge-server.js`):**
  - Added **AI Speed (`runner_tps`)**, **AI Model (`runner_model`)**, **AI VRAM (`runner_vram`)**, **AI Control (`runner_status`)**, and **Custom Live (`external_slot`)** dynamic widgets.

---

## [2.0.0] — 2026-12-04

### Added
- **Full v2.0.0 Parity Across Mac Deck Studio & Native Android Client (`MacDeckClient.apk` · 56 KB):**
  - **Alexa-Style Live Voice Glow Bar & Captions (`VoiceGlowBarView.java`, `main.js`, `bridge-server.js`, `studio.css`):** Animated cyan/emerald glow bar along the bottom of both your Echo Show 5 and Mac Deck Studio's Echo bezel preview while listening/speaking, with live heard/reply captions, a one-tap red **Stop** interrupt button, and a full-screen **Ringing Timer Alert** with one-tap **Dismiss**.
  - **Swipe Left / Right Page Switching & Interactive Page Dots (`DeckGridView.java`, `bridge-server.js`):** Swipe horizontally anywhere on the Echo Show 5 to glide between pages (`PAGE_NEXT` / `PAGE_PREV` / `SET_PAGE`), with tappable bottom page dots and a brief page-name pill.
  - **Pull-Down Quick Control Bar (`MainActivity.java`, `bridge-server.js`):** Swipe down from the top edge (or tap the status pill) for a smooth **Mac Volume** slider + Mute, **Echo Screen Brightness** slider, **Push-to-Talk**, **Pause/Resume Mic**, **Ambient Clock**, **Switch Mac**, and **One-Tap OTA APK Update**.
  - **Ambient Desk Companion Dashboard (`AmbientOverlayView.java`, `bridge-server.js`, `index.html`, `studio.js`):** Configurable idle standby timeout (or instant trigger via the **Ambient** toolbar button, menu bar, or `Ambient Clock` tile) displaying a crisp desk clock, live local weather, live **Now Playing** track/artist with Prev/Play-Pause/Next controls, live ticking voice timers, and Mac CPU/RAM/Volume stats. Tap anywhere to snap back to your Deck.
  - **Live Stateful Toggle Widgets (`bridge-server.js`):** Added **Mac Mic Mute** (`mic_mute`), **Ollama AI Online/Models** (`ollama_status`), **Focus / Do Not Disturb** (`dnd_status`), and **Live Weather** (`weather`) dynamic tiles.
  - **Instant Soundboard & Hold-to-Repeat (`bridge-server.js`, `DeckGridView.java`):** Added **Echo Chime** (`sound_echo_chime`) plus 6 macOS Soundboard actions (`Glass`, `Hero`, `Ping`, `Pop`, `Funk`, `Submarine`), and smooth hold-to-repeat on `Vol +` / `Vol -` tiles.
  - **Deck Background Themes (`Obsidian`, `Midnight`, `Carbon`, `Aurora`):** Synced live between Mac Deck Studio's preview bezel and the Echo Show 5.
  - **Zero-Config Bonjour / mDNS Discovery (`_macdeck._tcp`), Multi-Mac Switcher, Auto-Launch on Boot (`BootReceiver.java`), and Wireless OTA APK Self-Updater (`/update/client.apk` + `ApkFileProvider.java`).**

---

## [1.8.0] — 2026-12-03

### Added
- **Native First-Party Android Touch Deck Client (`android-client/MacDeckClient.apk`):**
  - Built a standalone, zero-dependency **36 KB** native Android client (`uk.co.affinitysmartai.macdeckclient`) tailored for repurposed **Echo Show 5 (LineageOS)** devices and Android tablets — completely replacing the unmaintained 6.8 MB WebView-based third-party Macro Deck Client.
  - **Automatic USB Direct + Wi-Fi Failover:** Connects automatically to `127.0.0.1:8191` over USB (`adb reverse`) first and falls back seamlessly to your Mac's Wi-Fi IP with 8 s WebSocket Ping/Pong keepalives and instant auto-reconnect.
  - **One-Tap Wi-Fi Auto-Discovery (`Find Mac on Wi-Fi`):** Concurrently scans your local subnet's `/ping` endpoint to locate Mac Deck Studio automatically, with clear on-screen diagnostics for `403` IP allowlist or pairing token rejections.
  - **Echo Show 5 Kiosk Polish:** Full-screen immersive landscape mode, **Keep Screen Awake** toggle, hardware-clipped 1:1 rounded square tiles (`LruCache` off-main-thread JPEG decoding for zero-jank live Clock/Volume/Now Playing/Mac Stats updates), tactile press feedback, and long-press on any tile (or empty slot) for **All Pages**.
  - Keeps `MacDeckVoice.apk` cleanly separate so background voice control runs independently.

### Fixed
- **ADB Cold-Start Crash Loop on USB Direct Mode (`src/bridge-server.js`):**
  - Increased the `adb devices` poll timeout from `3000 ms` to `10000 ms` (and `adb reverse` from `3000 ms` to `6000 ms`) so `adb` 35.x's ~3.01 s USB daemon cold-start wait is never prematurely killed (`error writing ACK to fd 4: Broken pipe`), keeping `adb reverse` (`8191` / `8192`) rock-solid after reboots.

---

## [1.7.3] — 2026-12-02

### Improved
- **Real Webpage Reading & User-Turn Web Grounding for Local Ollama (`voice-engine.js`):**
  - Automatically fetches a clean, readable text excerpt from the top matching public webpage (strictly SSRF-protected against private/local IPs, DNS rebinding, redirects, and oversized bodies) so 100% free local Ollama models receive real article facts rather than bare headlines.
  - Injects live internet research directly into the **user turn** (while keeping clean conversation history) so small local models like `llama3.2` reliably use live web facts instead of reverting to their baked-in *"I don't have real-time internet access"* refusal.
  - Added direct spoken handling for *"do you have internet access?"* and updated cloud API provider labels in the Voice panel (`API Key` instead of `Free API Key`).

---

## [1.7.2] — 2026-12-02

### Added
- **Instant Interrupt / "Stop Speaking" Everywhere (`VoiceService.java`, `voice-engine.js`, `main.js`, `studio.js`, `bridge-server.js`):**
  - Added binary `MSG_STOP_AUDIO (0x12)` to `MacDeckVoice.apk` with non-blocking playback threading so Mac Deck Studio can cut off the Echo Show 5 speaker mid-sentence in `<50 ms` and immediately resume listening.
  - While speaking, the toolbar button automatically switches to a red **Stop Speaking** button, **Stop Speaking (Interrupt)** appears at the top of the macOS menu bar dropdown, pressing **`Escape`** interrupts immediately, and a **`Stop Speaking` (`voice_stop`)** Echo Show 5 deck tile is now available.

### Fixed
- **Voice Randomly Falling Back to Robotic macOS System Voice (`voice-engine.js`, `piper_worker.py`):**
  - Raised the Piper neural TTS worker timeout from `8 s` to `25 s` so larger HD models (`en_GB-cori-high`) never time out on longer replies and drop back to robotic macOS `say`.
  - Added genuine `280 ms` natural breath pauses between sentences in `piper_worker.py` with calmer conversational prosody (`noise_scale=0.667`, `noise_w_scale=0.8`, `length_scale=0.94`) instead of rushing sentences back-to-back.
- **Unrelated / Hallucinated Web Research Results (`voice-engine.js`):**
  - Added strict keyword-overlap relevance filtering (`_isSnippetRelevant`) across **Bing Web RSS**, **Wikipedia**, **Google News RSS**, and **DuckDuckGo** so unrelated articles (pop bands, musicals, hotels) are rejected instead of fed into the AI.
  - Added phonetic entity cleanup (*"one kinetic"* / *"land kind six"* → *LanKinetix*) and a strict anti-hallucination prompt rule instructing the AI to honestly say when it doesn't know rather than guessing.

---

## [1.7.1] — 2026-12-02

### Added
- **Live Internet Research Access for Local Ollama & All AI Brains (`voice-engine.js`, Voice Modal UI):**
  - Enabled by default whenever an AI Chat Brain is active (`Give AI Brain live internet research access`), fetching real-time context from **Google News RSS**, **Wikipedia Search & Summaries**, and **DuckDuckGo Instant Answers** (zero API keys required!) and injecting those live facts directly into your local Ollama (or Gemini/Groq/OpenAI) prompt.
  - Say *"research ..."*, *"look up ..."*, or ask any current-events/technical/general question — then say **"open the source"** / **"open that link"** anytime to launch the top research source directly in your browser.

### Fixed
- **Local Ollama Open-Domain Prompt & Custom Wake Name (`voice-engine.js`):** Stopped local models from claiming they can only control Mac Deck Studio, automatically adopts your custom wake name (e.g. *Alba* / *Echo*) in the AI persona, and added UK phonetic wake variants for *"Alba"*.

---

## [1.7.0] — 2026-12-02

### Added
- **Multi-Provider AI Chat Brain (`voice-engine.js`, Voice Modal UI):** Turn your Echo Show 5 into a real, multi-turn conversational AI assistant alongside instant Mac Deck control! Choose your preferred AI brain right inside the **Voice** panel:
  - **Google Gemini 2.5 Flash (`gemini`):** Fast (~400 ms, thinking disabled for snappy voice replies), free API key via Google AI Studio.
  - **Groq Llama 3.3 70B (`groq`):** Ultra-fast (~250 ms), free API key via Groq Console.
  - **OpenAI GPT-4o Mini (`openai`):** Automatically reuses your OpenAI API key.
  - **Local Ollama (`ollama`):** 100% private & offline via `127.0.0.1:11434` (auto-picks your fastest installed model with `30m` `keep_alive` prewarming, or specify any custom model).
- **Hybrid Instant Command + AI Memory Routing:** Mac commands (apps, websites, deck pages, volume, media), live Weather, BBC News, Timers, and Quick Math still fire instantaneously first — while any natural question, joke, brainstorm, or follow-up flows straight to your AI Chat Brain with up to 10 turns of conversational memory and clean, spoken-friendly replies (no markdown/bullets).

---

## [1.6.6] — 2026-12-02

### Fixed & Improved
- **Visible Retina macOS Menu Bar Icon & Quick Mic Dropdown (`main.js`, `assets/tray*.png`):**
  - Replaced the SVG data-URL tray icon (which Electron's `nativeImage` rendered empty on macOS) with crisp native Retina `@2x` PNG template icons (`trayTemplate.png` + `trayPausedTemplate.png`) so the **Mac Deck Studio** icon always appears clearly in the top-right macOS menu bar and automatically switches to a slashed microphone icon (`mic.slash.fill`) when paused.
  - Promoted **Pause Microphone / Resume Microphone**, **Listen Now (Push to Talk)**, and a **Conversation Style** submenu (`Natural Follow-Up`, `Always-On`, `Wake Word Only`) right to the top of the macOS menu bar dropdown for instant one-click control from any desktop Space or app.

---

## [1.6.5] — 2026-12-02

### Added
- **One-Click Pause / Resume Mic Button Everywhere (`index.html`, `studio.js`, `main.js`, `bridge-server.js`):**
  - Added a dedicated **Pause Mic / Resume Mic** button right in the top toolbar, inside the Voice Assistant modal, in the macOS Menu Bar Tray, and as a **`Pause Mic` (`voice_pause`)** deck tile you can tap directly on your Echo Show 5.
- **Built-In Live Weather, BBC News, Quick Facts, Timers & Math (`voice-engine.js` — Zero API Keys):**
  - **Live Weather:** Ask *"what's the weather like?"*, *"weather in London"*, or *"is it going to rain?"* (powered by Open-Meteo + automatic local city lookup).
  - **Live BBC News Headlines:** Ask *"get me the news"*, *"what's in the news?"*, *"tech news"*, *"world news"*, or *"sport news"* to hear the latest top 3 BBC headlines aloud.
  - **Instant Quick Facts:** Ask *"who is..."*, *"what is..."*, or *"tell me about..."* for concise spoken Wikipedia summaries.
  - **Voice Timers & Reminders:** Say *"set a timer for 5 minutes"*, *"remind me in 10 minutes to..."*, *"how long left on my timer"*, or *"cancel timer"* (chimes and announces right on your Echo Show 5 speaker).
  - **Quick Math:** Ask *"what's 15 percent of 240?"* or *"what is 18 times 7?"* for instant spoken answers.

### Fixed
- **Dropped Words on Desk-Distance Speech (`vosk_recognizer.py`, `voice-engine.js`):**
  - Disabled the silence VAD gate on fast `small` Vosk models (which already run at ~4% CPU continuously) and added gentle smooth AGC (`1.0×–3.5×`) so soft/desk-distance syllables are never chopped or distorted.
  - Fixed a `_handledOffset` slicing bug where Vosk `final` results could trim the start of subsequent utterances, and allowed start-of-phrase `"echo ..."` wake matching when Vosk drops the breathy `"hey"` on far-field mics.
  - Tightened Follow-Up listening window to a crisp `15 s` that no longer extends indefinitely on background noise.

---

## [1.6.4] — 2026-12-02

### Added
- **Natural Follow-Up & Always-On Conversation Modes (`voice-engine.js`, Voice Modal UI):**
  - **Natural Follow-Up (Default):** Say *"Hey Echo"* once — after every command or reply, Echo stays awake listening for **25 seconds** (resetting on every turn) so you can have a flowing back-and-forth conversation without repeating the wake word before every sentence. Say *"that's all"*, *"go to sleep"*, or *"stop listening"* (or just pause for 25 s) to return quietly to standby.
  - **Always-On Mode (No Wake Word Needed):** Toggle **Always-On** inside the Voice panel — or say *"stay listening"* / *"conversation mode"* by voice — to keep Echo continuously listening with zero wake word, and say *"go to sleep"* anytime to pause.
  - **Smart Ambient Chatter Filtering:** In Follow-Up / Always-On conversation modes, accidental 1–2 word room mumbles that aren't commands are silently ignored instead of interrupting you with unrecognized-command replies.
  - **Optional Local Ollama AI Chat:** Toggle **Answer general chat questions with local Ollama AI (`127.0.0.1:11434`)** in the Voice panel to answer freeform conversational questions offline using your installed local Ollama model while keeping multi-turn context.

### Improved
- **Vosk N-Best Recognition (`SetMaxAlternatives(5)`) & UK/Northern English Phonetics (`vosk_recognizer.py`, `voice-engine.js`):**
  - Evaluates the top 5 Vosk speech hypotheses per utterance against wake words, deck tiles, website domains/URLs, installed apps, and natural commands — dramatically improving accuracy without adding latency.
  - Added UK/Northern-English phonetic aliases & wake variants (`"i echo"`, `"opened e bay"`, `"open so far"`, `"land kind six"` → LanKinetix, `"affinity"`, `"signz"`, etc.), domain/URL keyword matching on website tiles, and relaxed natural phrasing (*"turn the volume down a bit"*, *"too loud"*, *"back home"*, *"pull up Chrome as well"*).

---

## [1.6.3] — 2026-12-02

### Improved
- **6× Faster Real-Time Speech Recognition (`voice-engine.js`):** Switched default Vosk model preference to fast real-time `small` models (`RTF ~0.49×` instead of `0.22-lgraph`'s `2.90×` lag on Intel Macs), eliminating multi-second recognition delays and dropped speech.
- **13× Faster Spoken Replies via Persistent Piper TTS Worker (`piper_worker.py`):** Keeps the active Piper ONNX neural voice prewarmed in memory (`~120 ms` per reply instead of cold-spawning Python + ONNX for `~1.6 s` on every response).
- **Natural, Relaxed Conversational Turn-Taking (`voice-engine.js`, `vosk_recognizer.py`):**
  - Widened the one-shot wake grace window (`620 ms` → `1,050 ms`) so natural breath pauses after *"Hey Echo"* never trigger a wake-chime mic blackout mid-sentence.
  - Extended the relaxed awake listening window (`7.5 s` → `12 s`, auto-extending on polite fillers like *"please"* / *"can you"*).
  - Added smart completion-aware debouncing: complete recognized commands execute in `220 ms` on speech end, while incomplete prefixes wait patiently up to `3.0 s` and multi-word phrases wait up to `1.65 s` so you never feel rushed.
  - Lowered Vosk energy-VAD thresholds with an `800 ms` pre-roll buffer and `3.5 s` hangover to catch relaxed, natural desk-distance speech reliably, and expanded UK-accent wake-word variants.

---

## [1.6.2] — 2026-12-02

### Fixed
- **PCM Stdin Backpressure Memory Leak (`voice-engine.js`):** Bounded Echo Show 5 PCM audio writes to the speech recognizer pipe (`MAX_PCM_BACKLOG_BYTES = 64 KB`) and attached an `error` listener to `child.stdin`, preventing multi-gigabyte RAM growth during long uptime whenever Vosk briefly lags behind real time.
- **High Idle CPU Usage in Offline Vosk Recognizer (`vosk_recognizer.py`):** Replaced the per-sample Python gain loop with C-backed `audioop.mul` / `audioop.rms` / `audioop.max` (with Python fallback) and added a conservative adaptive noise-floor energy gate with a 600 ms pre-roll buffer and 3.0 s hangover, cutting idle CPU from ~85% to <1% while keeping wake-word sensitivity and Push-to-Talk instant.
- **Voice Satellite Wi-Fi IP Rebinding (`voice-engine.js`, `bridge-server.js`, `main.js`):** Automatically rebinds the port `8192` Voice Satellite LAN listener whenever your Mac's Wi-Fi IP changes, keeping Wi-Fi voice streaming in sync with the port `8191` bridge without interrupting active USB Direct connections.
- **App & URL Launch Error Reporting (`bridge-server.js`):** Surfaces `/usr/bin/open` launch failures in the live status bar instead of silently swallowing errors, and avoids unnecessary `Buffer.concat` allocations on empty WebSocket/PCM buffers.

---

## [1.6.1] — 2026-11-30

### Added
- **Interactive Reply Voice Speed Slider:** Drag the new **Reply Voice Speed** slider (`0.91×` Slower → `1.22×` Brisk default → `1.54×` Faster) right inside the Voice Assistant modal with a live speed multiplier readout, wired directly to Piper Neural TTS (`--length-scale`) and macOS TTS.
- **Natural & Polite Command Understanding + Fuzzy Matching:** Strips polite conversational fillers (`please`, `can you`, `could you`, `would you`, `for me`, `the`, `app`), waits calmly for incomplete prefixes (`"Hey Echo, please open..."`) instead of cutting off mid-sentence, and adds Levenshtein fuzzy matching across all deck tiles, installed Mac apps, and pages for stronger UK/regional accent accuracy.
- **Test Speaker Button in `MacDeckVoice.apk`:** Built-in speaker diagnostic right inside the Echo Show 5 companion app.

### Improved
- **Scrollable Modals with Pinned Save Footer:** Capped all modals to viewport height (`calc(100vh - 40px)`) with a smoothly scrolling body and permanently pinned header & **Cancel / Save** footer so you never have to resize the window to save settings.
- **Clean Single-Line Top Bar:** Compacted the connection pill (`Echo · USB (home)`, mapping `__pages__` cleanly to `Pages`), tightened button spacing, and gave the live status readout generous horizontal breathing room without wrapping.
- **Larger Offline Speech Model Support:** Automatically prefers larger Vosk dynamic-graph models (`vosk-model-en-us-0.22-lgraph`) over `small` models when installed.
- **Transparent Unrecognized Feedback:** When a spoken phrase isn't matched, the assistant tells you what it heard so you can immediately spot mishearings.

### Fixed
- **Offline Vosk Streaming Recognizer (`vosk_recognizer.py`):** Replaced macOS TCC-sensitive Apple Speech subprocess for Echo Show 5 PCM streams with 100% local offline **Vosk** (`<100 ms` partials, zero `SIGABRT` privacy crashes, zero 60-second session timeouts) plus a soft-clipped `1.5×` mic boost tuned for Echo Show 5's `TLV320AIC3101` microphone array.
- **Embedded `Info.plist` in Universal `mac-deck-voice` Helper:** Prevents macOS 13+ TCC `SIGABRT` when using the Mac-microphone Apple Speech fallback without Vosk.
- **Echo Show 5 Speaker Playback (`MacDeckVoice.apk`):** Cleanly pauses & releases `AudioRecord` via thread-safe synchronization before playing wake chimes or Piper neural voice replies over `USAGE_MEDIA` (`STREAM_MUSIC`) with proper `.wav`/`.mp3` extensions, then automatically resumes listening afterward — fixing MediaTek HAL capture/playback contention on LineageOS 18.1 (`checkers`).
- **One-Shot Command Cutoff:** Stopped bare partial `"Hey Echo"` frames from resetting Vosk or triggering the wake chime mid-sentence when speaking a full command in one breath (e.g., `"Hey Echo, please open Safari"`).

---

## [1.6.0] — 2026-11-30

### Added
- **Echo Show 5 Native Voice Satellite (`MacDeckVoice.apk` — 16 KB):**
  - Lightweight native Android Foreground Service that runs silently behind Macro Deck Client (auto-starts on boot, never covers your buttons).
  - Streams live 16 kHz audio from the **Echo Show 5's built-in far-field microphone array** over USB Direct (`127.0.0.1:8192`, auto-reversed via ADB) or Wi-Fi (`<Mac IP>:8192`) straight into Mac Deck Studio's on-device wake-word recognizer.
  - Plays warm two-tone wake chimes and spoken voice replies **directly out of the Echo Show 5's built-in speaker** (automatically muting mic capture during playback to eliminate echo loops).
- **Modern Neural Voice Engines (Ditching Robotic System TTS):**
  - **Local Offline Neural Voices (`Piper` ONNX):** Supports HD British neural voices (`Cori HD`, `Alba`, `Northern English Male`) — 100% free, 100% offline, warm modern assistant quality.
  - **OpenAI Neural TTS (`gpt-4o-mini-tts`):** Optional API key for `Nova`, `Coral`, `Shimmer`, `Ash`, `Onyx`, `Sage`, and `Alloy`.
  - **ElevenLabs Studio Voices (`eleven_flash_v2_5`):** Optional API key for `Charlotte (UK)`, `Lily (UK)`, `George (UK)`, and `Rachel`.
- **Mic & Speaker Hardware Switcher:** Choose `Auto (Prefer Echo Show 5)`, `Echo Show 5 Mic & Speaker`, or `Mac Mic & Speaker Only` inside the **Voice** panel.

### Improved
- Upgraded universal `mac-deck-voice` helper (`x86_64` + `arm64`) with a framed binary `pcm` mode to feed Echo Show 5 microphone audio straight into Apple's on-device `SFSpeechRecognizer`.
- USB Direct Mode now automatically establishes `adb reverse` for both Macro Deck (`8191`) and Voice Satellite (`8192`).

---

## [1.5.0] — 2026-11-30

### Added
- **Built-in Voice Assistant & Customizable Wake Word (`Hey Echo`):**
  - Ships a 140 KB universal (`x86_64` + `arm64`) native macOS speech helper (`mac-deck-voice`) powered by Apple's on-device `SFSpeechRecognizer` + `AVAudioEngine` — zero API keys, zero cloud latency, and zero model downloads.
  - **Custom Wake Name:** Defaults to **`Hey Echo`** and can be renamed to anything right inside the **Voice** panel in Mac Deck Studio (supports comma-separated aliases like `Hey Echo, Hey ASAI`).
  - **One-Shot & Two-Step Listening:** Say *"Hey Echo, open Photoshop"* in one breath, or say *"Hey Echo"* → wake chime → speak your command.
  - **Spoken Replies & Echo Suppression:** Speaks confirmations aloud using native macOS voices (defaulting to British English `Daniel`, selectable in Studio) and automatically pauses recognition while speaking to prevent self-triggering.
  - **Full Voice Command Router:** Open any installed Mac app, trigger any tile/routine/shortcut/webhook on your deck, switch Echo Show 5 pages, control playback & exact volume (`"set volume to 50"`), dictate text (`"type ..."`), search Google, and ask for the time, date, or Mac CPU/RAM stats.
  - **Push-to-Talk Tile (`voice_listen`) & Tray Toggle:** Drop a **Push to Talk** tile onto your Echo Show 5 or trigger **Listen Now** from the Menu Bar Tray or Voice panel.

---

## [1.4.1] — 2026-11-30

### Added
- **Effortless Tile Removal & Undo:**
  - Hover **`×`** remove badge in the top-right corner of every tile on the deck.
  - **Drag-to-Trash dropzone** that appears automatically whenever you drag a tile.
  - **`Delete` / `Backspace`** keyboard shortcut to remove the selected tile.
  - **Right-click context menu** on any tile with **Duplicate Tile** and **Remove Tile**.
  - **Undo (`Cmd+Z` & Toast Undo button):** Instantly restores accidentally removed tiles (up to 20 steps).

### Improved
- Renamed the Inspector `Clear` button to **Remove** for clarity.

---

## [1.4.0] — 2026-11-30

### Added
- **USB Direct Mode (`127.0.0.1` + Automatic `adb reverse`):** Mac Deck Studio now runs a dedicated local-only loopback listener (`127.0.0.1:<port>`) alongside your LAN Wi-Fi listener and automatically configures `adb reverse tcp:<port> tcp:<port>` whenever an Android / LineageOS Echo Show 5 device is connected over USB. Pointing Macro Deck Client to `127.0.0.1` port `8191` keeps your deck connected with `<1 ms` latency even when your Mac switches Wi-Fi networks, joins an isolated Guest Wi-Fi, connects to a VPN, or goes completely offline.
- **Automatic Wi-Fi Network Rebinding:** Watches for macOS LAN IP changes every 5 seconds and seamlessly rebinds the Wi-Fi bridge listener without requiring an app restart.
- **USB Status Indicators & Toggle:** Shows `USB Ready (127.0.0.1:8191)` in the stage footer, `Echo Connected · USB Direct` in the status pill and Menu Bar Tray, and adds an **Enable USB Direct Mode** toggle in **Settings**.

---

## [1.3.0] — 2026-11-29

### Added
- **Auto-Switching App Profiles ("Smart Deck"):** Link any macOS application to a deck page directly below the page tabs (`Auto-switch on app`). When that app becomes active in the foreground on your Mac, connected Echo Show 5 / tablet screens automatically switch to the linked page (while respecting the `All Pages` menu).
- **Live Dynamic Tiles (`Live`):** Real-time updating widgets rendered via macOS AppKit with monospaced digits and dynamic status colors:
  - **Clock:** Live time and date.
  - **Volume:** Live macOS output volume `%` and mute state (switches red when muted; tap to toggle mute).
  - **Now Playing:** Live Spotify / Apple Music playback state and track title (tap to play/pause).
  - **Mac Stats:** Live CPU `%` and RAM `%` usage (switches red under high CPU load; tap to open Activity Monitor).
- **Webhooks / Automation Triggers (`Webhook`):** Send one-tap `POST` or `GET` HTTP requests (with optional JSON or text payloads) to trigger **n8n**, **Make**, **Zapier**, **Home Assistant**, local APIs, or **Affinity Smart AI** automations — with built-in cloud-metadata SSRF blocking and no redirect following.
- **Deck Backup & Shareable Packs (Export / Import):** Export your entire deck (all pages, routines, app auto-switch triggers, and embedded custom tile icons) to a single `.macdeck.json` file from **Settings**, and import packs cleanly on any Mac (automatically skipping apps not installed on the target Mac).
- **Built-in GitHub Update Notifier:** Checks GitHub Releases on launch and displays a subtle `Update vX.Y.Z` pill in the top bar whenever a newer version is available.

### Improved
- Upgraded the Action Type picker to a clean 2×5 grid covering all 10 action types.
- Pages with linked auto-switch apps now display a blue indicator dot on their page tab.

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
