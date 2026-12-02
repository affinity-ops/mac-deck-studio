"use strict";

const { execFile, spawn } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const { listInstalledApps, listMacShortcuts, resolveAppPath, PAGES_MENU_ID } = require("./bridge-server");

const MSG_PCM = 0x01;
const MSG_CTRL = 0x02;
const MSG_HELLO = 0x03;
const MSG_PLAY_AUDIO = 0x10;
const MSG_PLAY_CHIME = 0x11;
const MAX_PCM_BACKLOG_BYTES = 65536; // ~2 s of 16 kHz PCM; drop stale frames instead of leaking RAM

const PIPER_VOICE_LABELS = {
  "en_GB-cori-high": "Cori — British Neural HD (Female)",
  "en_GB-alba-medium": "Alba — British Neural Fast (Female)",
  "en_GB-northern_english_male-medium": "Northern Male — British Neural (Male)"
};

const OPENAI_VOICES = [
  { id: "nova", label: "Nova (Warm Natural Female)" },
  { id: "coral", label: "Coral (Expressive Female)" },
  { id: "shimmer", label: "Shimmer (Clear Female)" },
  { id: "ash", label: "Ash (Natural Male)" },
  { id: "onyx", label: "Onyx (Deep Male)" },
  { id: "sage", label: "Sage (Calm Assistant)" },
  { id: "alloy", label: "Alloy (Balanced)" }
];

const ELEVENLABS_VOICES = [
  { id: "XB0fDUnXU5powFXDhCwa", label: "Charlotte (British Female)" },
  { id: "pFZP5JQG7iQjIQuC4Bku", label: "Lily (British Warm Female)" },
  { id: "JBFqnCBsd6RMkjVDRZzb", label: "George (British Male)" },
  { id: "21m00Tcm4TlvDq8ikWAM", label: "Rachel (American Female)" }
];

const MACOS_VOICES = [
  { id: "Daniel", label: "Daniel (macOS British)" },
  { id: "Samantha", label: "Samantha (macOS US)" },
  { id: "Karen", label: "Karen (macOS Australian)" },
  { id: "Moira", label: "Moira (macOS Irish)" },
  { id: "Default", label: "macOS System Default" }
];

const ALLOWED_LOCALES = [
  { id: "en_GB", label: "English (UK)" },
  { id: "en_US", label: "English (US)" },
  { id: "en_AU", label: "English (Australia)" },
  { id: "en_IE", label: "English (Ireland)" }
];

const ALLOWED_TTS_PROVIDERS = new Set(["piper", "openai", "elevenlabs", "macos"]);
const ALLOWED_AUDIO_SOURCES = new Set(["echo", "auto", "mac"]);
const ALLOWED_LOCALE_IDS = new Set(ALLOWED_LOCALES.map((l) => l.id));
const ALLOWED_MACOS_VOICE_IDS = new Set(MACOS_VOICES.map((v) => v.id));
const ALLOWED_OPENAI_VOICE_IDS = new Set(OPENAI_VOICES.map((v) => v.id));
const ELEVEN_VOICE_ID_RE = /^[a-zA-Z0-9]{10,40}$/;

const QUICK_SITES = {
  youtube: { label: "YouTube", url: "https://www.youtube.com" },
  gmail: { label: "Gmail", url: "https://mail.google.com" },
  email: { label: "Gmail", url: "https://mail.google.com" },
  github: { label: "GitHub", url: "https://github.com" },
  chatgpt: { label: "ChatGPT", url: "https://chatgpt.com" },
  netflix: { label: "Netflix", url: "https://www.netflix.com" },
  calendar: { label: "Google Calendar", url: "https://calendar.google.com" },
  google: { label: "Google", url: "https://www.google.com" },
  "affinity smart ai": { label: "Affinity Smart AI", url: "https://affinitysmartai.co.uk" },
  asai: { label: "Affinity Smart AI", url: "https://affinitysmartai.co.uk" }
};

const APP_ALIASES = {
  "vs code": "Visual Studio Code",
  "vscode": "Visual Studio Code",
  "v s code": "Visual Studio Code",
  "visual studio code": "Visual Studio Code",
  "code": "Visual Studio Code",
  "chrome": "Google Chrome",
  "google chrome": "Google Chrome",
  "browser": "Google Chrome",
  "photoshop": "Adobe Photoshop",
  "illustrator": "Adobe Illustrator",
  "premiere": "Adobe Premiere Pro",
  "after effects": "Adobe After Effects",
  "lightroom": "Adobe Lightroom",
  "music": "Music",
  "spotify": "Spotify",
  "spot if i": "Spotify",
  "mail": "Mail",
  "safari": "Safari",
  "safaris": "Safari",
  "so far i": "Safari",
  "so far he": "Safari",
  "sephora": "Safari",
  "finder": "Finder",
  "terminal": "Terminal",
  "notes": "Notes",
  "messages": "Messages",
  "settings": "System Settings",
  "system settings": "System Settings",
  "activity monitor": "Activity Monitor",
  "calculator": "Calculator",
  "vlc": "VLC",
  "v l c": "VLC",
  "anti gravity": "Antigravity",
  "antigravity": "Antigravity",
  "claude": "Claude",
  "claud": "Claude",
  "cloud": "Claude",
  "cursor": "Cursor",
  "you tube": "YouTube",
  "youtube": "YouTube",
  "tor": "Tor Browser",
  "tor browser": "Tor Browser",
  "balena": "balenaEtcher",
  "balena etcher": "balenaEtcher",
  "etcher": "balenaEtcher",
  "malwarebytes": "Malwarebytes",
  "malware bytes": "Malwarebytes"
};

function normalizeSpeech(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripPoliteFillers(norm) {
  let s = String(norm || "").trim();
  const leadRe = /^(?:please|can you|could you|would you|will you|go ahead and|just|kindly|i want to|i would like to|id like to|hey|okay|ok|well|um|uh|er|erm|now)\s+/i;
  const trailRe = /\s+(?:please|for me|right now|now|thanks|thank you|cheers)$/i;
  for (let i = 0; i < 6; i++) {
    const next = s.replace(leadRe, "").replace(trailRe, "").trim();
    if (next === s) break;
    s = next;
  }
  return s;
}

function isOnlyFiller(norm) {
  const s = stripPoliteFillers(norm);
  if (!s) return true;
  return /^(?:please|can you|could you|would you|will you|just|um|uh|er|erm|ok|okay|well|now|hey|echo)$/i.test(s);
}

function isIncompleteCommand(norm) {
  const s = stripPoliteFillers(norm);
  if (!s) return true;
  return /^(?:open|open up|launch|start|run|trigger|press|tap|load|bring up|fire up|show|show me|switch|switch to|go|go to|visit|set|set the|set volume|set volume to|volume to|search|search for|google|look up|type|dictate|write|run shortcut|shortcut|what|whats|tell me|tell me the|turn|turn the|increase|decrease|lower)(?:\s+(?:the|my|a|to|for|up|down))?$/i.test(s);
}

function levenshtein(a, b) {
  const s = String(a || "");
  const t = String(b || "");
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  const prev = new Array(t.length + 1);
  const curr = new Array(t.length + 1);
  for (let j = 0; j <= t.length; j++) prev[j] = j;
  for (let i = 1; i <= s.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= t.length; j++) prev[j] = curr[j];
  }
  return prev[t.length];
}

function fuzzySimilarity(a, b) {
  const s = normalizeSpeech(a).replace(/\s+/g, "");
  const t = normalizeSpeech(b).replace(/\s+/g, "");
  if (!s || !t) return 0;
  if (s === t) return 1;
  const maxLen = Math.max(s.length, t.length);
  if (maxLen < 3) return 0;
  return 1 - levenshtein(s, t) / maxLen;
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildWakeVariants(wakePhraseRaw) {
  const parts = String(wakePhraseRaw || "Hey Echo")
    .split(",")
    .map((p) => normalizeSpeech(p))
    .filter((p) => p.length >= 2 && p.length <= 48);

  const variants = new Set(parts.length ? parts : ["hey echo"]);
  for (const v of Array.from(variants)) {
    if (v.startsWith("hey ")) {
      const rest = v.slice(4);
      variants.add("hay " + rest);
      variants.add("hi " + rest);
      variants.add("hello " + rest);
      variants.add("he " + rest);
      variants.add("ay " + rest);
      variants.add("eh " + rest);
      variants.add("a " + rest);
      variants.add("the " + rest);
      variants.add("they " + rest);
      variants.add("ok " + rest);
      variants.add("okay " + rest);
    }
  }
  for (const v of Array.from(variants)) {
    if (/\becho\b/.test(v)) {
      variants.add(v.replace(/\becho\b/g, "eco"));
      variants.add(v.replace(/\becho\b/g, "ekko"));
      variants.add(v.replace(/\becho\b/g, "ecko"));
      variants.add(v.replace(/\becho\b/g, "etco"));
      variants.add(v.replace(/\becho\b/g, "eggo"));
      variants.add(v.replace(/\becho\b/g, "a co"));
      variants.add(v.replace(/\becho\b/g, "heck oh"));
      variants.add(v.replace(/\becho\b/g, "gecko"));
      variants.add(v.replace(/\becho\b/g, "echoes"));
    }
    if (/\basai\b/.test(v)) {
      variants.add(v.replace(/\basai\b/g, "a s a i"));
      variants.add(v.replace(/\basai\b/g, "acai"));
    }
  }
  return Array.from(variants).sort((a, b) => b.length - a.length);
}

function buildFrame(msgType, payloadBuf) {
  const buf = payloadBuf ? Buffer.from(payloadBuf) : Buffer.alloc(0);
  const header = Buffer.alloc(5);
  header[0] = msgType & 0xff;
  header.writeUInt32BE(buf.length, 1);
  return Buffer.concat([header, buf]);
}

function estimateAudioDurationMs(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 44) return 1500;
  // WAV header check: RIFF....WAVE
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WAVE") {
    const byteRate = buf.readUInt32LE(28);
    if (byteRate > 0) {
      return Math.max(800, Math.min(18000, Math.round(((buf.length - 44) / byteRate) * 1000) + 450));
    }
  }
  // Rough MP3 fallback (~64 kbps = 8000 B/s)
  return Math.max(1000, Math.min(18000, Math.round((buf.length / 8000) * 1000) + 550));
}

class MacDeckVoiceEngine {
  constructor(options) {
    this.dataDir = options.dataDir;
    this.helperPath = options.helperPath;
    this.voskScriptPath = options.voskScriptPath || null;
    this.piperWorkerPath = options.piperWorkerPath || null;
    this.bridge = options.bridge;
    this.onChange = options.onChange || (() => {});

    this.settingsPath = path.join(this.dataDir, "voice_settings.json");
    this.piperPythonPath = path.join(this.dataDir, "piper-venv", "bin", "python");
    this.piperVoicesDir = path.join(this.dataDir, "piper-voices");
    this.voskModelsDir = path.join(this.dataDir, "vosk-models");

    this.settings = this._loadSettings();

    this.proc = null;
    this.procMode = null; // "pcm" | "mic"
    this._piperProc = null;
    this._piperPending = new Map();
    this._piperModelLoaded = null;
    this.state = "off"; // off | starting | listening | awake | speaking | waiting_echo | error
    this.localeActive = this.settings.locale;
    this.onDevice = false;
    this.lastHeard = "";
    this.lastReply = "";
    this.lastAction = "";
    this.lastError = "";

    this.satLoopbackServer = null;
    this.satLanServer = null;
    this.echoSatellite = null; // { socket, name, ip, via }

    this._awakeTimer = null;
    this._wakeHoldTimer = null;
    this._commandDebounce = null;
    this._pendingCommand = "";
    this._awakeFinalChunks = [];
    this._handledOffset = 0;
    this._lastRawTranscript = "";
    this._speaking = false;
    this._restartTimer = null;
    this._stopping = false;
  }

  listPiperVoices() {
    if (!fs.existsSync(this.piperPythonPath) || !fs.existsSync(this.piperVoicesDir)) {
      return [];
    }
    try {
      const files = fs.readdirSync(this.piperVoicesDir).filter((f) => f.endsWith(".onnx"));
      return files.map((f) => {
        const id = f.slice(0, -5);
        return {
          id,
          label: PIPER_VOICE_LABELS[id] || id,
          modelPath: path.join(this.piperVoicesDir, f)
        };
      }).sort((a, b) => {
        if (a.id === "en_GB-cori-high") return -1;
        if (b.id === "en_GB-cori-high") return 1;
        return a.label.localeCompare(b.label);
      });
    } catch (_e) {
      return [];
    }
  }

  _loadSettings() {
    const hasPiper = this.listPiperVoices().length > 0;
    if (fs.existsSync(this.settingsPath)) {
      try {
        const s = JSON.parse(fs.readFileSync(this.settingsPath, "utf8"));
        if (s && typeof s === "object") {
          return this._normalizeSettings(s, hasPiper);
        }
      } catch (_e) {
        // Fallback to defaults
      }
    }
    const defaults = this._normalizeSettings({}, hasPiper);
    try {
      fs.writeFileSync(this.settingsPath, JSON.stringify(defaults, null, 2) + "\n", { mode: 0o600 });
    } catch (_e) {
      // Ignore write error on init
    }
    return defaults;
  }

  _normalizeSettings(raw, hasPiper = this.listPiperVoices().length > 0) {
    const wakeRaw = typeof raw.wakePhrase === "string" ? raw.wakePhrase.trim() : "Hey Echo";
    const wakeClean = wakeRaw.replace(/[\x00-\x1f\x7f]/g, "").slice(0, 64) || "Hey Echo";
    const audioSource = ALLOWED_AUDIO_SOURCES.has(raw.audioSource) ? raw.audioSource : "auto";
    let ttsProvider = ALLOWED_TTS_PROVIDERS.has(raw.ttsProvider)
      ? raw.ttsProvider
      : (hasPiper ? "piper" : "macos");
    if (ttsProvider === "piper" && !hasPiper) ttsProvider = "macos";

    const piperVoices = this.listPiperVoices();
    const validPiperIds = new Set(piperVoices.map((v) => v.id));
    const piperVoice = validPiperIds.has(raw.piperVoice)
      ? raw.piperVoice
      : (piperVoices[0] ? piperVoices[0].id : "en_GB-cori-high");

    const voiceName = ALLOWED_MACOS_VOICE_IDS.has(raw.voiceName) ? raw.voiceName : "Daniel";
    const openaiVoice = ALLOWED_OPENAI_VOICE_IDS.has(raw.openaiVoice) ? raw.openaiVoice : "nova";
    const openaiApiKey = typeof raw.openaiApiKey === "string" ? raw.openaiApiKey.trim().slice(0, 256) : "";
    const elevenApiKey = typeof raw.elevenApiKey === "string" ? raw.elevenApiKey.trim().slice(0, 256) : "";
    const elevenVoiceId = typeof raw.elevenVoiceId === "string" && ELEVEN_VOICE_ID_RE.test(raw.elevenVoiceId.trim())
      ? raw.elevenVoiceId.trim()
      : ELEVENLABS_VOICES[0].id;
    const locale = ALLOWED_LOCALE_IDS.has(raw.locale) ? raw.locale : "en_GB";
    const rateNum = Number.parseInt(raw.speakRate, 10);
    const speakRate = Number.isFinite(rateNum) ? Math.max(140, Math.min(240, rateNum)) : 188;

    return {
      enabled: Boolean(raw.enabled),
      wakePhrase: wakeClean,
      audioSource,
      ttsProvider,
      piperVoice,
      openaiVoice,
      openaiApiKey,
      elevenApiKey,
      elevenVoiceId,
      replyEnabled: raw.replyEnabled !== false,
      chimeEnabled: raw.chimeEnabled !== false,
      voiceName,
      locale,
      speakRate
    };
  }

  getSettings() {
    const piperVoices = this.listPiperVoices();
    return {
      ...this.settings,
      piperInstalled: piperVoices.length > 0,
      piperVoices: piperVoices.map((v) => ({ id: v.id, label: v.label })),
      openaiVoices: OPENAI_VOICES,
      elevenVoices: ELEVENLABS_VOICES,
      availableVoices: MACOS_VOICES,
      availableLocales: ALLOWED_LOCALES
    };
  }

  getStatus() {
    return {
      enabled: this.settings.enabled,
      state: this.state,
      wakePhrase: this.settings.wakePhrase,
      audioSource: this.settings.audioSource,
      activeInput: this.procMode === "pcm" ? "Echo Show 5" : (this.procMode === "mic" ? "Mac Mic" : "None"),
      ttsProvider: this.settings.ttsProvider,
      echoConnected: Boolean(this.echoSatellite),
      echoName: this.echoSatellite ? this.echoSatellite.name : null,
      echoVia: this.echoSatellite ? this.echoSatellite.via : null,
      voicePort: this._getVoicePort(),
      locale: this.localeActive,
      onDevice: this.onDevice,
      lastHeard: this.lastHeard,
      lastReply: this.lastReply,
      lastAction: this.lastAction,
      lastError: this.lastError
    };
  }

  _getVoicePort() {
    const basePort = (this.bridge && this.bridge.settings && this.bridge.settings.port) || 8191;
    return basePort + 1;
  }

  _desiredHelperMode() {
    if (this.settings.audioSource === "mac") return "mic";
    if (this.settings.audioSource === "echo") return this.echoSatellite ? "pcm" : null;
    // "auto": prefer Echo Show 5 when connected, otherwise Mac mic
    return this.echoSatellite ? "pcm" : "mic";
  }

  async startSatelliteServer() {
    await this.stopSatelliteServer();
    const port = this._getVoicePort();

    const makeServer = () => net.createServer((socket) => this._handleSatelliteSocket(socket));

    const lo = makeServer();
    await new Promise((resolve) => {
      lo.once("error", () => resolve());
      lo.listen(port, "127.0.0.1", () => resolve());
    });
    this.satLoopbackServer = lo;

    const lanHost = this.bridge && this.bridge.boundHost;
    await this.rebindLanServer(lanHost);
  }

  async rebindLanServer(lanHost) {
    if (this.satLanServer) {
      await new Promise((resolve) => this.satLanServer.close(() => resolve()));
      this.satLanServer = null;
    }
    if (!lanHost || lanHost === "127.0.0.1" || lanHost === "0.0.0.0") {
      return;
    }
    const port = this._getVoicePort();
    const lan = net.createServer((socket) => this._handleSatelliteSocket(socket));
    await new Promise((resolve) => {
      lan.once("error", () => resolve());
      lan.listen(port, lanHost, () => resolve());
    });
    this.satLanServer = lan;
  }

  async stopSatelliteServer() {
    if (this.echoSatellite) {
      try { this.echoSatellite.socket.destroy(); } catch (_e) { /* ignore */ }
      this.echoSatellite = null;
    }
    if (this.satLoopbackServer) {
      await new Promise((resolve) => this.satLoopbackServer.close(() => resolve()));
      this.satLoopbackServer = null;
    }
    if (this.satLanServer) {
      await new Promise((resolve) => this.satLanServer.close(() => resolve()));
      this.satLanServer = null;
    }
  }

  _handleSatelliteSocket(socket) {
    const rawIp = socket.remoteAddress || "";
    const peerIp = rawIp.startsWith("::ffff:") ? rawIp.slice(7) : rawIp;
    if (this.bridge && !this.bridge._isIpAllowed(peerIp)) {
      socket.destroy();
      return;
    }
    socket.setNoDelay(true);

    // Replace previous satellite cleanly
    if (this.echoSatellite && this.echoSatellite.socket !== socket) {
      try { this.echoSatellite.socket.destroy(); } catch (_e) { /* ignore */ }
    }

    const sat = {
      socket,
      name: "Echo Show 5",
      ip: peerIp,
      via: peerIp === "127.0.0.1" || peerIp === "::1" ? "USB" : "Wi-Fi"
    };
    this.echoSatellite = sat;
    if (this.bridge) {
      this.bridge.lastEvent = `Echo Voice Satellite connected (${sat.via})`;
      this.bridge.onChange();
    }

    // Switch recognizer to Echo PCM mode immediately if voice is enabled!
    if (this.settings.enabled && this.settings.audioSource !== "mac") {
      this._restartRecognizer();
    } else {
      this.onChange();
    }

    let buf = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buf = buf.length === 0 ? chunk : Buffer.concat([buf, chunk]);
      while (buf.length >= 5) {
        const msgType = buf[0];
        const len = buf.readUInt32BE(1);
        if (len > 524288) {
          socket.destroy();
          return;
        }
        if (buf.length < 5 + len) return;
        const payload = buf.subarray(5, 5 + len);
        buf = buf.subarray(5 + len);

        if (msgType === MSG_HELLO) {
          sat.name = payload.toString("utf8").replace(/[\x00-\x1f\x7f]/g, "").slice(0, 64) || "Echo Show 5";
          this.onChange();
        } else if (msgType === MSG_PCM) {
          if (
            this.proc &&
            this.procMode === "pcm" &&
            !this._speaking &&
            this.proc.stdin &&
            !this.proc.stdin.destroyed &&
            !this.proc.stdin.writableEnded &&
            this.proc.stdin.writableLength < MAX_PCM_BACKLOG_BYTES
          ) {
            try {
              this.proc.stdin.write(buildFrame(MSG_PCM, payload));
            } catch (_e) {
              // Ignore broken pipe
            }
          }
        }
      }
    });

    const onDisconnect = () => {
      if (this.echoSatellite === sat) {
        this.echoSatellite = null;
        if (this.settings.enabled) {
          this._restartRecognizer();
        } else {
          this.onChange();
        }
      }
    };
    socket.on("close", onDisconnect);
    socket.on("error", onDisconnect);
  }

  _sendToEchoSatellite(msgType, payloadBuf) {
    if (!this.echoSatellite || !this.echoSatellite.socket || this.echoSatellite.socket.destroyed) {
      return false;
    }
    try {
      this.echoSatellite.socket.write(buildFrame(msgType, payloadBuf));
      return true;
    } catch (_e) {
      return false;
    }
  }

  async saveSettings(next) {
    const prev = { ...this.settings };
    this.settings = this._normalizeSettings({ ...this.settings, ...(next || {}) });
    fs.writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2) + "\n", { mode: 0o600 });

    if (!this.settings.enabled) {
      this.stopRecognizer();
      this._stopPiperWorker();
    } else if (
      !prev.enabled ||
      prev.locale !== this.settings.locale ||
      prev.audioSource !== this.settings.audioSource ||
      !this.proc
    ) {
      this._restartRecognizer();
    } else {
      if (this.settings.ttsProvider === "piper" && prev.piperVoice !== this.settings.piperVoice) {
        this._stopPiperWorker();
        this._prewarmPiperWorker();
      } else if (this.settings.ttsProvider !== "piper" && prev.ttsProvider === "piper") {
        this._stopPiperWorker();
      }
      this.onChange();
    }
    return this.getSettings();
  }

  _restartRecognizer() {
    this.stopRecognizer();
    this.start();
  }

  findVoskModelDir() {
    if (!this.voskScriptPath || !fs.existsSync(this.voskScriptPath)) return null;
    if (!fs.existsSync(this.piperPythonPath) || !fs.existsSync(this.voskModelsDir)) return null;
    try {
      const dirs = [];
      for (const entry of fs.readdirSync(this.voskModelsDir)) {
        const full = path.join(this.voskModelsDir, entry);
        if (fs.statSync(full).isDirectory() && fs.existsSync(path.join(full, "am"))) {
          dirs.push({ name: entry, full });
        }
      }
      if (!dirs.length) return null;
      // Prefer fast real-time "small" Vosk models (RTF ~0.5x on Intel/Apple Silicon) over
      // heavy 0.22-lgraph models (which can lag at >2.5x real-time on Intel Macs and feel sluggish).
      dirs.sort((a, b) => {
        const score = (n) => (n.includes("small") ? 3 : (!n.includes("lgraph") ? 2 : 1));
        return score(b.name) - score(a.name);
      });
      return dirs[0].full;
    } catch (_e) {
      // Ignore
    }
    return null;
  }

  start() {
    if (!this.settings.enabled) return;
    if (this.proc) return;

    const mode = this._desiredHelperMode();
    if (!mode) {
      this.state = "waiting_echo";
      this.lastError = "";
      this.onChange();
      return;
    }

    const voskModel = mode === "pcm" ? this.findVoskModelDir() : null;
    if (!voskModel && (!this.helperPath || !fs.existsSync(this.helperPath))) {
      this.state = "error";
      this.lastError = "Voice recognizer not found in app bundle.";
      this.onChange();
      return;
    }

    this._stopping = false;
    this.lastError = "";
    this.state = "starting";
    this.procMode = mode;
    this._handledOffset = 0;
    this._lastRawTranscript = "";
    this.onChange();

    const child = voskModel
      ? spawn(this.piperPythonPath, [this.voskScriptPath, voskModel], { stdio: ["pipe", "pipe", "pipe"] })
      : spawn(this.helperPath, [this.settings.locale, mode], { stdio: ["pipe", "pipe", "pipe"] });
    this.proc = child;
    if (child.stdin) {
      child.stdin.on("error", () => {});
    }

    let stdoutBuf = "";
    child.stdout.on("data", (chunk) => {
      stdoutBuf += chunk.toString("utf8");
      let nl;
      while ((nl = stdoutBuf.indexOf("\n")) !== -1) {
        const line = stdoutBuf.slice(0, nl).trim();
        stdoutBuf = stdoutBuf.slice(nl + 1);
        if (line) this._handleHelperLine(line);
      }
    });

    child.stderr.on("data", () => {
      // Ignore macOS framework stderr noise
    });

    child.on("close", (code) => {
      if (this.proc === child) {
        this.proc = null;
        this.procMode = null;
      }
      if (this._stopping || !this.settings.enabled) {
        this.state = "off";
        this.onChange();
        return;
      }
      if (code === 1 || code === 2 || code === 3) {
        this.state = "error";
        this.onChange();
        return;
      }
      this.state = "starting";
      this.onChange();
      this._restartTimer = setTimeout(() => {
        if (this.settings.enabled && !this._stopping) this.start();
      }, 2000);
    });
    if (this.settings.ttsProvider === "piper") {
      this._prewarmPiperWorker();
    }
  }

  _prewarmPiperWorker() {
    if (!this.piperWorkerPath || !fs.existsSync(this.piperWorkerPath) || !fs.existsSync(this.piperPythonPath)) return;
    const voices = this.listPiperVoices();
    const chosen = voices.find((v) => v.id === this.settings.piperVoice) || voices[0];
    if (chosen) {
      this._ensurePiperWorker(chosen.modelPath);
    }
  }

  _ensurePiperWorker(initialModelPath) {
    if (this._piperProc && !this._piperProc.killed && this._piperProc.stdin && !this._piperProc.stdin.destroyed) {
      return this._piperProc;
    }
    if (!this.piperWorkerPath || !fs.existsSync(this.piperWorkerPath) || !fs.existsSync(this.piperPythonPath)) {
      return null;
    }
    const args = initialModelPath ? [this.piperWorkerPath, initialModelPath] : [this.piperWorkerPath];
    const child = spawn(this.piperPythonPath, args, { stdio: ["pipe", "pipe", "ignore"] });
    this._piperProc = child;
    this._piperModelLoaded = initialModelPath || null;
    if (child.stdin) {
      child.stdin.on("error", () => {});
    }

    let outBuf = "";
    child.stdout.on("data", (chunk) => {
      outBuf += chunk.toString("utf8");
      let nl;
      while ((nl = outBuf.indexOf("\n")) !== -1) {
        const line = outBuf.slice(0, nl).trim();
        outBuf = outBuf.slice(nl + 1);
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch (_e) {
          continue;
        }
        if (msg && msg.id && this._piperPending.has(msg.id)) {
          const entry = this._piperPending.get(msg.id);
          this._piperPending.delete(msg.id);
          clearTimeout(entry.timer);
          if (msg.ok && typeof msg.wavBase64 === "string" && msg.wavBase64.length > 0) {
            entry.resolve({ buf: Buffer.from(msg.wavBase64, "base64"), ext: ".wav" });
          } else {
            entry.resolve(null);
          }
        }
      }
    });

    const onExit = () => {
      if (this._piperProc === child) {
        this._piperProc = null;
        this._piperModelLoaded = null;
      }
      for (const [id, entry] of this._piperPending.entries()) {
        clearTimeout(entry.timer);
        entry.resolve(null);
        this._piperPending.delete(id);
      }
    };
    child.on("close", onExit);
    child.on("error", onExit);
    return child;
  }

  _stopPiperWorker() {
    if (!this._piperProc) return;
    const p = this._piperProc;
    this._piperProc = null;
    this._piperModelLoaded = null;
    for (const [id, entry] of this._piperPending.entries()) {
      clearTimeout(entry.timer);
      entry.resolve(null);
      this._piperPending.delete(id);
    }
    try {
      if (p.stdin && !p.stdin.destroyed) {
        p.stdin.write('{"cmd":"QUIT"}\n');
      }
    } catch (_e) {
      // Ignore
    }
    setTimeout(() => {
      try { p.kill("SIGTERM"); } catch (_e) { /* ignore */ }
    }, 200);
  }

  stopRecognizer() {
    this._stopping = true;
    this._clearTimers();
    if (this._restartTimer) {
      clearTimeout(this._restartTimer);
      this._restartTimer = null;
    }
    if (this.proc) {
      this._sendHelperCmd("QUIT");
      const p = this.proc;
      this.proc = null;
      this.procMode = null;
      setTimeout(() => {
        try { p.kill("SIGTERM"); } catch (_e) { /* ignore */ }
      }, 250);
    }
    this.state = "off";
    this.onChange();
  }

  async stop() {
    this.stopRecognizer();
    this._stopPiperWorker();
    await this.stopSatelliteServer();
  }

  _clearTimers() {
    if (this._awakeTimer) {
      clearTimeout(this._awakeTimer);
      this._awakeTimer = null;
    }
    if (this._wakeHoldTimer) {
      clearTimeout(this._wakeHoldTimer);
      this._wakeHoldTimer = null;
    }
    if (this._commandDebounce) {
      clearTimeout(this._commandDebounce);
      this._commandDebounce = null;
    }
  }

  _sendHelperCmd(cmd) {
    if (!this.proc || !this.proc.stdin || this.proc.stdin.destroyed) return;
    try {
      if (this.procMode === "pcm") {
        this.proc.stdin.write(buildFrame(MSG_CTRL, Buffer.from(cmd, "utf8")));
      } else {
        this.proc.stdin.write(cmd + "\n");
      }
    } catch (_e) {
      // Ignore broken pipe
    }
  }

  triggerPushToTalk() {
    if (!this.settings.enabled) {
      this.settings.enabled = true;
      fs.writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2) + "\n", { mode: 0o600 });
      this.start();
    }
    this._enterAwake("");
    return { ok: true };
  }

  _playWakeChime() {
    if (!this.settings.chimeEnabled) return;
    if (this.settings.audioSource !== "mac" && this._sendToEchoSatellite(MSG_PLAY_CHIME, Buffer.alloc(0))) {
      return;
    }
    const soundPath = "/System/Library/Sounds/Tink.aiff";
    if (fs.existsSync(soundPath)) {
      execFile("/usr/bin/afplay", [soundPath], () => {});
    }
  }

  async _synthesizePiperWav(text) {
    const voices = this.listPiperVoices();
    const chosen = voices.find((v) => v.id === this.settings.piperVoice) || voices[0];
    if (!chosen) return null;
    const rate = Number(this.settings.speakRate) || 188;
    // Map speakRate (default 188 -> 0.82 brisk natural pace; lower = slower, higher = faster)
    const lengthScale = Math.max(0.65, Math.min(1.25, Number((0.82 * (188 / rate)).toFixed(2))));

    // Fast path: persistent warm Piper ONNX worker (~120 ms instead of ~1.6 s cold Python spawn)
    const worker = this._ensurePiperWorker(chosen.modelPath);
    if (worker && worker.stdin && !worker.stdin.destroyed) {
      const id = crypto.randomBytes(6).toString("hex");
      const warmRes = await new Promise((resolve) => {
        const timer = setTimeout(() => {
          this._piperPending.delete(id);
          resolve(null);
        }, 8000);
        this._piperPending.set(id, { resolve, timer });
        try {
          worker.stdin.write(JSON.stringify({ id, model: chosen.modelPath, text, lengthScale }) + "\n", "utf8");
        } catch (_e) {
          clearTimeout(timer);
          this._piperPending.delete(id);
          resolve(null);
        }
      });
      if (warmRes) return warmRes;
    }

    // Fallback: one-shot piper CLI invocation
    const tmpWav = path.join(os.tmpdir(), "mds_piper_" + crypto.randomBytes(6).toString("hex") + ".wav");
    try {
      const ok = await new Promise((resolve) => {
        const child = spawn(
          this.piperPythonPath,
          [
            "-m", "piper",
            "-m", chosen.modelPath,
            "--length-scale", String(lengthScale),
            "--sentence-silence", "0.14",
            "--output_file", tmpWav
          ],
          { stdio: ["pipe", "ignore", "ignore"] }
        );
        const timer = setTimeout(() => {
          try { child.kill("SIGKILL"); } catch (_e) { /* ignore */ }
          resolve(false);
        }, 12000);
        child.on("error", () => { clearTimeout(timer); resolve(false); });
        child.on("close", (code) => { clearTimeout(timer); resolve(code === 0); });
        child.stdin.end(text + "\n", "utf8");
      });
      if (!ok || !fs.existsSync(tmpWav)) return null;
      return { buf: fs.readFileSync(tmpWav), ext: ".wav" };
    } finally {
      try { if (fs.existsSync(tmpWav)) fs.unlinkSync(tmpWav); } catch (_e) { /* ignore */ }
    }
  }

  async _synthesizeOpenAiMp3(text) {
    const key = this.settings.openaiApiKey;
    if (!key) return null;
    const resp = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "gpt-4o-mini-tts",
        voice: this.settings.openaiVoice || "nova",
        input: text,
        response_format: "mp3"
      }),
      signal: AbortSignal.timeout(10000)
    });
    if (!resp.ok) return null;
    return { buf: Buffer.from(await resp.arrayBuffer()), ext: ".mp3" };
  }

  async _synthesizeElevenLabsMp3(text) {
    const key = this.settings.elevenApiKey;
    const voiceId = this.settings.elevenVoiceId;
    if (!key || !ELEVEN_VOICE_ID_RE.test(voiceId)) return null;
    const resp = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: "POST",
      headers: {
        "xi-api-key": key,
        "Content-Type": "application/json",
        Accept: "audio/mpeg"
      },
      body: JSON.stringify({
        text,
        model_id: "eleven_flash_v2_5"
      }),
      signal: AbortSignal.timeout(10000)
    });
    if (!resp.ok) return null;
    return { buf: Buffer.from(await resp.arrayBuffer()), ext: ".mp3" };
  }

  async _synthesizeMacOsWav(text) {
    const id = crypto.randomBytes(6).toString("hex");
    const tmpAiff = path.join(os.tmpdir(), "mds_say_" + id + ".aiff");
    const tmpWav = path.join(os.tmpdir(), "mds_say_" + id + ".wav");
    const args = ["-r", String(this.settings.speakRate), "-o", tmpAiff];
    if (this.settings.voiceName && this.settings.voiceName !== "Default" && ALLOWED_MACOS_VOICE_IDS.has(this.settings.voiceName)) {
      args.push("-v", this.settings.voiceName);
    }
    args.push("--", text);
    try {
      const okSay = await new Promise((resolve) => {
        execFile("/usr/bin/say", args, { timeout: 10000 }, (err) => resolve(!err));
      });
      if (!okSay || !fs.existsSync(tmpAiff)) return null;
      const okConv = await new Promise((resolve) => {
        execFile("/usr/bin/afconvert", ["-f", "WAVE", "-d", "LEI16@22050", tmpAiff, tmpWav], { timeout: 8000 }, (err) => resolve(!err));
      });
      if (!okConv || !fs.existsSync(tmpWav)) return null;
      return { buf: fs.readFileSync(tmpWav), ext: ".wav" };
    } finally {
      try { if (fs.existsSync(tmpAiff)) fs.unlinkSync(tmpAiff); } catch (_e) { /* ignore */ }
      try { if (fs.existsSync(tmpWav)) fs.unlinkSync(tmpWav); } catch (_e) { /* ignore */ }
    }
  }

  async _synthesizeAudio(text) {
    try {
      if (this.settings.ttsProvider === "openai" && this.settings.openaiApiKey) {
        const out = await this._synthesizeOpenAiMp3(text);
        if (out) return out;
      } else if (this.settings.ttsProvider === "elevenlabs" && this.settings.elevenApiKey) {
        const out = await this._synthesizeElevenLabsMp3(text);
        if (out) return out;
      } else if (this.settings.ttsProvider === "piper") {
        const out = await this._synthesizePiperWav(text);
        if (out) return out;
      }
    } catch (_e) {
      // Fall through to local fallback
    }
    // Fallback to Piper if installed, else macOS say
    if (this.settings.ttsProvider !== "piper" && this.listPiperVoices().length > 0) {
      const p = await this._synthesizePiperWav(text);
      if (p) return p;
    }
    return this._synthesizeMacOsWav(text);
  }

  async _playAudioOnMac(buf, ext) {
    const tmp = path.join(os.tmpdir(), "mds_play_" + crypto.randomBytes(6).toString("hex") + (ext || ".wav"));
    try {
      fs.writeFileSync(tmp, buf);
      await new Promise((resolve) => {
        execFile("/usr/bin/afplay", [tmp], { timeout: 20000 }, () => resolve());
      });
    } finally {
      try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_e) { /* ignore */ }
    }
  }

  async speak(text, force = false) {
    const clean = String(text || "").replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 260);
    if (!clean) return;
    this.lastReply = clean;
    if (!force && !this.settings.replyEnabled) {
      this.onChange();
      return;
    }

    this._speaking = true;
    const prevState = this.state;
    if (this.proc) {
      this.state = "speaking";
      this._sendHelperCmd("PAUSE");
    }
    this.onChange();

    try {
      const audio = await this._synthesizeAudio(clean);
      if (audio && audio.buf && audio.buf.length > 0) {
        const sendToEcho = this.settings.audioSource !== "mac" && Boolean(this.echoSatellite);
        if (sendToEcho && this._sendToEchoSatellite(MSG_PLAY_AUDIO, audio.buf)) {
          const waitMs = estimateAudioDurationMs(audio.buf);
          await new Promise((r) => setTimeout(r, waitMs));
        } else {
          await this._playAudioOnMac(audio.buf, audio.ext);
        }
      }
    } finally {
      setTimeout(() => {
        this._speaking = false;
        if (this.proc && this.settings.enabled && !this._stopping) {
          this._handledOffset = 0;
          this._lastRawTranscript = "";
          this.state = "listening";
          this._sendHelperCmd("RESUME");
        } else {
          this.state = prevState === "speaking" ? "off" : prevState;
        }
        this.onChange();
      }, 260);
    }
  }

  _handleHelperLine(line) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch (_e) {
      return;
    }
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "status") {
      if (msg.state === "listening") {
        this.localeActive = msg.locale || this.localeActive;
        this.onDevice = Boolean(msg.onDevice);
        this.lastError = "";
        this._handledOffset = 0;
        this._lastRawTranscript = "";
        if (this.state !== "awake") {
          this.state = "listening";
        }
        this.onChange();
      }
      return;
    }

    if (msg.type === "error") {
      this.state = "error";
      this.lastError = String(msg.message || "Voice error");
      this.onChange();
      return;
    }

    if (msg.type === "partial" || msg.type === "final") {
      if (this._speaking) return;
      this._onTranscript(String(msg.text || ""), msg.type === "final");
    }
  }

  _armAwakeTimeout(ms = 12000) {
    if (this._awakeTimer) {
      clearTimeout(this._awakeTimer);
      this._awakeTimer = null;
    }
    this._awakeTimer = setTimeout(() => {
      if (this.state === "awake" && !this._pendingCommand && this._awakeFinalChunks.length === 0) {
        this.state = this.proc ? "listening" : "off";
        this.onChange();
      }
    }, ms);
  }

  _isLikelyCompleteCommand(rawText) {
    const cmd = stripPoliteFillers(normalizeSpeech(rawText));
    if (!cmd || isIncompleteCommand(cmd)) return false;
    if (
      /^(hello|hi|hey|are you there|good morning|good afternoon|good evening|thank you|thanks|cheers)$/.test(cmd) ||
      /(what time is it|whats the time|tell me the time|what time|^time$|whats the date|what day is it|todays date|^date$|system stats|cpu usage|how is my mac|hows my mac|^stats$)/.test(cmd) ||
      /^(set )?(the )?volume( to)? (\d{1,3})(\s*percent)?$/.test(cmd) ||
      /^(mute|unmute|toggle mute|mute volume|mute sound|mute the sound|mute audio|volume up|louder|turn it up|turn the volume up|turn volume up|increase volume|increase the volume|volume down|quieter|turn it down|turn the volume down|turn volume down|decrease volume|lower volume|lower the volume|play|pause|play music|pause music|stop music|resume music|play pause|next|next track|next song|skip|skip track|skip song|previous|previous track|previous song|last song|go back|screenshot|take a screenshot|capture screen|mission control|show windows|all windows|sleep display|sleep screen|turn off screen|turn off the screen|display sleep|go home|all pages|show pages)$/.test(cmd)
    ) {
      return true;
    }
    if (/^(switch to|go to|show|open page)\s+(.+)$/.test(cmd)) {
      const targetRaw = cmd.replace(/^(switch to|go to|show|open page)\s+/, "");
      return Boolean(this._findMatchingPage(targetRaw));
    }
    const strippedTarget = cmd
      .replace(/^(open up|open|launch|start|run|trigger|press|tap|load|bring up|fire up|show me|show|switch to|go to|visit)\s+/, "")
      .replace(/^(the|my)\s+/, "")
      .replace(/\s+(app|application|browser|window|button|tile)$/, "")
      .trim();
    if (!strippedTarget) return false;
    if (QUICK_SITES[strippedTarget]) return true;
    if (this._findMatchingTile(strippedTarget)) return true;
    if (this._findMatchingApp(strippedTarget)) return true;
    return false;
  }

  _enterAwake(initialCommand, playChime = true) {
    this._clearTimers();
    this.state = "awake";
    this._awakeFinalChunks = [];
    this._pendingCommand = initialCommand || "";
    if (playChime) {
      this._playWakeChime();
    }
    this.onChange();

    if (!initialCommand) {
      this._handledOffset = 0;
      this._lastRawTranscript = "";
      this._sendHelperCmd("ROTATE");
      this._armAwakeTimeout(12000);
    } else {
      this._scheduleCommandExecution(initialCommand, false);
    }
  }

  _scheduleCommandExecution(cmdText, isFinal = false) {
    this._pendingCommand = cmdText;
    if (this._awakeTimer) {
      clearTimeout(this._awakeTimer);
      this._awakeTimer = null;
    }
    if (this._commandDebounce) {
      clearTimeout(this._commandDebounce);
    }
    // Natural, relaxed turn-taking:
    // - Incomplete prefix ("open", "please open", "switch to", "search for") -> wait calmly (3.0 s)
    // - Complete recognized command on Vosk final -> execute promptly (220 ms)
    // - Complete recognized command still on partial -> wait 1.1 s in case user adds more words
    // - Multi-word / not-yet-matched phrase -> wait 750 ms on final / 1.65 s on partial
    const incomplete = isIncompleteCommand(cmdText);
    const complete = !incomplete && this._isLikelyCompleteCommand(cmdText);
    let delayMs;
    if (incomplete) {
      delayMs = 3000;
    } else if (complete) {
      delayMs = isFinal ? 220 : 1100;
    } else {
      delayMs = isFinal ? 750 : 1650;
    }
    this._commandDebounce = setTimeout(() => {
      const toRun = this._pendingCommand.trim();
      this._pendingCommand = "";
      this._awakeFinalChunks = [];
      this._commandDebounce = null;
      if (toRun && !isOnlyFiller(toRun)) {
        this.executeVoiceCommand(toRun).catch(() => {});
      } else {
        this.state = this.proc ? "listening" : "off";
        this.onChange();
      }
    }, delayMs);
  }

  _onTranscript(rawText, isFinal) {
    const norm = normalizeSpeech(rawText);
    if (!norm) return;

    if (norm.length < this._handledOffset || !norm.startsWith(this._lastRawTranscript.slice(0, Math.min(8, this._handledOffset)))) {
      this._handledOffset = 0;
    }
    this._lastRawTranscript = norm;

    const fresh = norm.slice(this._handledOffset).trim();
    if (!fresh) return;

    this.lastHeard = fresh;

    if (this.state === "awake") {
      const variants = buildWakeVariants(this.settings.wakePhrase);
      let cleaned = fresh;
      for (const v of variants) {
        if (cleaned.startsWith(v)) {
          cleaned = cleaned.slice(v.length).trim();
          break;
        }
      }
      if (cleaned) {
        const combined = this._awakeFinalChunks.length
          ? (this._awakeFinalChunks.join(" ") + " " + cleaned).trim()
          : cleaned;
        if (isFinal) {
          this._awakeFinalChunks.push(cleaned);
          this._handledOffset = norm.length;
        }
        if (isOnlyFiller(combined)) {
          // User said a filler like "please" / "can you" — keep waiting calmly for the real command
          this._armAwakeTimeout(12000);
          this.onChange();
          return;
        }
        this._scheduleCommandExecution(combined, isFinal);
      }
      this.onChange();
      return;
    }

    const variants = buildWakeVariants(this.settings.wakePhrase);
    for (const v of variants) {
      const idx = fresh.lastIndexOf(v);
      if (idx !== -1) {
        const afterWake = fresh.slice(idx + v.length).trim();
        if (!afterWake) {
          if (isFinal) {
            // User finished saying just the wake phrase ("Hey Echo") — chime & wait calmly for command
            this._handledOffset = norm.length;
            this._enterAwake("", true);
          } else if (!this._wakeHoldTimer) {
            // Give a relaxed 1.05 s natural breath window in case the user is speaking a one-shot
            // command ("Hey Echo ... please open Safari") so the wake chime never interrupts their mic
            this._wakeHoldTimer = setTimeout(() => {
              this._wakeHoldTimer = null;
              if (this.state === "listening") {
                this._handledOffset = this._lastRawTranscript.length;
                this._enterAwake("", true);
              }
            }, 1050);
          }
          this.onChange();
        } else {
          if (this._wakeHoldTimer) {
            clearTimeout(this._wakeHoldTimer);
            this._wakeHoldTimer = null;
          }
          if (isOnlyFiller(afterWake)) {
            // User said "Hey Echo please..." — enter awake silently without resetting mic!
            this._handledOffset = isFinal ? norm.length : (norm.length - afterWake.length);
            this._awakeFinalChunks = isFinal ? [afterWake] : [];
            this.state = "awake";
            this._armAwakeTimeout(12000);
            this.onChange();
            return;
          }
          // One-shot command right after wake word: skip wake chime so Echo mic isn't paused mid-sentence
          this._handledOffset = isFinal ? norm.length : (norm.length - afterWake.length);
          this._enterAwake(afterWake, false);
          if (isFinal) {
            this._awakeFinalChunks = [afterWake];
            this._scheduleCommandExecution(afterWake, true);
          }
        }
        return;
      }
    }
    // Emit live heard text to Studio UI even while waiting for wake word
    this.onChange();
  }

  _findMatchingTile(query) {
    const cfg = this.bridge && this.bridge.config;
    if (!cfg || !cfg.pages) return null;
    const normQuery = normalizeSpeech(query).replace(/^(the|my)\s+/, "").replace(/\s+(app|application|button|tile)$/, "").trim();
    if (!normQuery) return null;
    const aliased = APP_ALIASES[normQuery] ? normalizeSpeech(APP_ALIASES[normQuery]) : null;

    let best = null;
    let bestScore = 0;
    for (const [pageName, buttons] of Object.entries(cfg.pages)) {
      for (const btn of buttons || []) {
        const lbl = normalizeSpeech(btn.label || "");
        if (!lbl) continue;
        if (lbl === normQuery || (aliased && lbl === aliased)) {
          return { pageName, btn };
        }
        if (normQuery.length >= 3 && lbl.length >= 3) {
          const reLbl = new RegExp("\\b" + escapeRegExp(lbl) + "\\b");
          const reQuery = new RegExp("\\b" + escapeRegExp(normQuery) + "\\b");
          if (reLbl.test(normQuery) || reQuery.test(lbl) || (aliased && (lbl.includes(aliased) || aliased.includes(lbl)))) {
            const sc = 0.92 + Math.min(0.07, lbl.length / 200);
            if (sc > bestScore) {
              bestScore = sc;
              best = { pageName, btn };
            }
            continue;
          }
          const sim = Math.max(fuzzySimilarity(normQuery, lbl), aliased ? fuzzySimilarity(aliased, lbl) : 0);
          if (sim >= 0.68 && sim > bestScore) {
            bestScore = sim;
            best = { pageName, btn };
          }
        }
      }
    }
    return best;
  }

  _findMatchingApp(rawName) {
    const q = normalizeSpeech(rawName);
    if (!q) return null;
    const apps = listInstalledApps();
    const alias = APP_ALIASES[q];
    if (alias) {
      const exactAlias = apps.find((a) => normalizeSpeech(a) === normalizeSpeech(alias));
      if (exactAlias) return exactAlias;
      const prefixAlias = apps.find((a) => normalizeSpeech(a).startsWith(normalizeSpeech(alias)));
      if (prefixAlias) return prefixAlias;
    }
    const exact = apps.find((a) => normalizeSpeech(a) === q);
    if (exact) return exact;
    const noAdobe = apps.find((a) => normalizeSpeech(a.replace(/^Adobe\s+/i, "")) === q);
    if (noAdobe) return noAdobe;
    const starts = apps.find((a) => normalizeSpeech(a).startsWith(q) || normalizeSpeech(a.replace(/^Adobe\s+/i, "")).startsWith(q));
    if (starts) return starts;
    if (q.length >= 3) {
      const contains = apps.find((a) => normalizeSpeech(a).includes(q));
      if (contains) return contains;
      // Fuzzy fallback for British/regional pronunciation variants
      let bestApp = null;
      let bestSim = 0;
      for (const a of apps) {
        const cleanA = a.replace(/^Adobe\s+/i, "");
        const sim = Math.max(fuzzySimilarity(q, a), fuzzySimilarity(q, cleanA));
        if (sim >= 0.72 && sim > bestSim) {
          bestSim = sim;
          bestApp = a;
        }
      }
      if (bestApp) return bestApp;
    }
    return null;
  }

  _findMatchingPage(rawName) {
    const cfg = this.bridge && this.bridge.config;
    if (!cfg || !cfg.pages) return null;
    const q = normalizeSpeech(rawName).replace(/\bpage\b/g, "").trim();
    if (!q) return null;
    if (/^(all|pages|menu|all pages)$/.test(q)) return PAGES_MENU_ID;
    const pages = Object.keys(cfg.pages);
    const exact = pages.find((p) => normalizeSpeech(p) === q);
    if (exact) return exact;
    const partial = pages.find((p) => normalizeSpeech(p).includes(q) || q.includes(normalizeSpeech(p)));
    if (partial) return partial;
    let bestPage = null;
    let bestSim = 0;
    for (const p of pages) {
      const sim = fuzzySimilarity(q, p);
      if (sim >= 0.65 && sim > bestSim) {
        bestSim = sim;
        bestPage = p;
      }
    }
    return bestPage;
  }

  async executeVoiceCommand(rawCommand) {
    this._clearTimers();
    const rawNorm = normalizeSpeech(rawCommand);
    const cmd = stripPoliteFillers(rawNorm);
    if (!cmd) {
      this.state = this.proc ? "listening" : "off";
      this.onChange();
      return { ok: false, reply: "" };
    }

    this.lastHeard = rawCommand;
    let reply = "";
    let actionSummary = "";

    if (/^(hello|hi|hey|are you there|good morning|good afternoon|good evening)$/.test(cmd)) {
      reply = "Hello! I'm right here on your Echo Show and ready to help.";
      actionSummary = "Greeting";
    } else if (/^(thank you|thanks|cheers)$/.test(rawNorm)) {
      reply = "You're welcome!";
      actionSummary = "Ack";
    } else if (/(what time is it|whats the time|tell me the time|more time is it|what time|^time$)/.test(cmd)) {
      const now = new Date();
      const timeStr = now.toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" });
      reply = "It is " + timeStr + ".";
      actionSummary = "Spoke time (" + timeStr + ")";
    } else if (/(whats the date|what day is it|todays date|^date$)/.test(cmd)) {
      const now = new Date();
      const dateStr = now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
      reply = "Today is " + dateStr + ".";
      actionSummary = "Spoke date";
    } else if (/(system stats|cpu usage|how is my mac|hows my mac|^stats$)/.test(cmd)) {
      const stats = this.bridge._computeSystemStats();
      reply = `CPU is at ${stats.cpuPct} percent, and memory is at ${stats.ramPct} percent.`;
      actionSummary = `Stats (CPU ${stats.cpuPct}%, RAM ${stats.ramPct}%)`;
    } else if (/^(type|dictate|write)\s+(.+)$/.test(cmd)) {
      const textToType = cmd.replace(/^(type|dictate|write)\s+/i, "").trim();
      const res = await this.bridge._execSnippet({ text: textToType, pressEnter: false });
      reply = res.ok ? "Typed." : "Please grant Accessibility permission for typing.";
      actionSummary = res.ok ? "Dictated text" : "Accessibility needed";
    } else if (/^(search for|search|google|look up)\s+(.+)$/.test(cmd)) {
      const query = cmd.replace(/^(search for|search|google|look up)\s+/i, "").trim();
      const searchUrl = "https://www.google.com/search?q=" + encodeURIComponent(query);
      execFile("/usr/bin/open", [searchUrl], () => {});
      reply = "Searching for " + query + ".";
      actionSummary = "Web search: " + query;
    } else if (/^(set )?(the )?volume( to)? (\d{1,3})(\s*percent)?$/.test(cmd)) {
      const m = /^(set )?(the )?volume( to)? (\d{1,3})/.exec(cmd);
      const lvl = Math.max(0, Math.min(100, Number.parseInt(m[4], 10)));
      execFile("/usr/bin/osascript", ["-e", `set volume output muted false\nset volume output volume ${lvl}`], () => {});
      reply = `Volume set to ${lvl} percent.`;
      actionSummary = `Volume ${lvl}%`;
    } else if (/^(mute|unmute|toggle mute|mute volume|mute sound|mute the sound|mute audio)$/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "mute" }, this.bridge.config.default_page);
      reply = "Toggled mute.";
      actionSummary = "Mute toggled";
    } else if (/^(volume up|louder|turn it up|turn the volume up|turn volume up|increase volume|increase the volume)$/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "vol_up" }, this.bridge.config.default_page);
      reply = "Volume up.";
      actionSummary = "Volume up";
    } else if (/^(volume down|quieter|turn it down|turn the volume down|turn volume down|decrease volume|lower volume|lower the volume)$/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "vol_down" }, this.bridge.config.default_page);
      reply = "Volume down.";
      actionSummary = "Volume down";
    } else if (/^(play|pause|play music|pause music|stop music|resume music|play pause)$/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "play_pause" }, this.bridge.config.default_page);
      reply = "Toggled playback.";
      actionSummary = "Play / Pause";
    } else if (/^(next|next track|next song|skip|skip track|skip song)$/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "next" }, this.bridge.config.default_page);
      reply = "Next track.";
      actionSummary = "Next track";
    } else if (/^(previous|previous track|previous song|last song|go back)$/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "prev" }, this.bridge.config.default_page);
      reply = "Previous track.";
      actionSummary = "Previous track";
    } else if (/^(screenshot|take a screenshot|capture screen)$/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "screenshot" }, this.bridge.config.default_page);
      reply = "Opening screenshot tool.";
      actionSummary = "Screenshot tool";
    } else if (/^(mission control|show windows|all windows)$/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "mission_control" }, this.bridge.config.default_page);
      reply = "Opening Mission Control.";
      actionSummary = "Mission Control";
    } else if (/^(sleep display|sleep screen|turn off screen|turn off the screen|display sleep)$/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "sleep_display" }, this.bridge.config.default_page);
      reply = "Putting display to sleep.";
      actionSummary = "Sleep display";
    } else if (/^(switch to|go to|show|open page)\s+(.+)$/.test(cmd) || /^(go home|all pages|show pages)$/.test(cmd)) {
      const targetRaw = /^(go home)$/.test(cmd)
        ? this.bridge.config.default_page
        : (/^(all pages|show pages)$/.test(cmd) ? "__pages__" : cmd.replace(/^(switch to|go to|show|open page)\s+/, ""));
      const pageTarget = this._findMatchingPage(targetRaw);
      if (pageTarget) {
        this.bridge.broadcastDeckUpdate(pageTarget);
        reply = pageTarget === PAGES_MENU_ID ? "Showing all pages." : `Switched deck to ${pageTarget}.`;
        actionSummary = "Deck -> " + pageTarget;
      }
    }

    if (!reply && /^(run shortcut|shortcut)\s+(.+)$/.test(cmd)) {
      const scQuery = cmd.replace(/^(run shortcut|shortcut)\s+/, "").trim();
      const shortcuts = await listMacShortcuts();
      const matchedSc = shortcuts.find((s) => normalizeSpeech(s) === scQuery) ||
        shortcuts.find((s) => normalizeSpeech(s).includes(scQuery));
      if (matchedSc) {
        await this.bridge._execShortcut({ name: matchedSc });
        reply = `Running shortcut ${matchedSc}.`;
        actionSummary = "Shortcut: " + matchedSc;
      }
    }

    const strippedTarget = cmd
      .replace(/^(open up|open|launch|start|run|trigger|press|tap|load|bring up|fire up|show me|show|switch to|go to|visit)\s+/, "")
      .replace(/^(the|my)\s+/, "")
      .replace(/\s+(app|application|browser|window|button|tile)$/, "")
      .trim();

    if (!reply && strippedTarget) {
      const tileMatch = this._findMatchingTile(strippedTarget);
      if (tileMatch) {
        const res = await this.bridge.executeAction(tileMatch.btn, tileMatch.pageName);
        if (res.nextPage && res.nextPage !== tileMatch.pageName) {
          this.bridge.broadcastDeckUpdate(res.nextPage);
        }
        reply = res.warning || `Opening ${tileMatch.btn.label}.`;
        actionSummary = `Tile: ${tileMatch.btn.label} (${tileMatch.pageName})`;
      }
    }

    if (!reply && strippedTarget) {
      const matchedApp = this._findMatchingApp(strippedTarget);
      if (matchedApp) {
        const resolved = resolveAppPath(matchedApp);
        if (resolved) {
          execFile("/usr/bin/open", ["-a", resolved], () => {});
          const spoken = matchedApp.replace(/^Adobe\s+/i, "");
          reply = `Opening ${spoken}.`;
          actionSummary = "Opened " + matchedApp;
        }
      }
    }

    if (!reply && strippedTarget) {
      const site = QUICK_SITES[strippedTarget];
      if (site) {
        execFile("/usr/bin/open", [site.url], () => {});
        reply = `Opening ${site.label}.`;
        actionSummary = "Opened " + site.label;
      }
    }

    if (!reply) {
      const shortHeard = rawCommand.trim().slice(0, 40);
      reply = shortHeard
        ? `I heard ${shortHeard}, but didn't find a matching command.`
        : `Sorry, I didn't catch that command.`;
      actionSummary = "Unrecognized: " + rawCommand;
    }

    this.lastAction = actionSummary;
    if (this.bridge) {
      this.bridge.lastEvent = "Voice: " + actionSummary;
      this.bridge.onChange();
    }
    this.onChange();
    await this.speak(reply);
    return { ok: true, reply, actionSummary };
  }
}

module.exports = {
  MacDeckVoiceEngine,
  OPENAI_VOICES,
  ELEVENLABS_VOICES,
  MACOS_VOICES,
  ALLOWED_LOCALES,
  buildWakeVariants,
  normalizeSpeech
};
