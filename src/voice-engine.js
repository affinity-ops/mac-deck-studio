"use strict";

const { execFile, spawn } = require("child_process");
const crypto = require("crypto");
const dns = require("dns");
const fs = require("fs");
const http = require("http");
const net = require("net");
const os = require("os");
const path = require("path");
const { listInstalledApps, listMacShortcuts, resolveAppPath, PAGES_MENU_ID } = require("./bridge-server");

const MSG_PCM = 0x01;
const MSG_CTRL = 0x02;
const MSG_HELLO = 0x03;
const MSG_PLAY_AUDIO = 0x10;
const MSG_PLAY_CHIME = 0x11;
const MSG_STOP_AUDIO = 0x12;
const MAX_PCM_BACKLOG_BYTES = 65536; // ~2 s of 16 kHz PCM; drop stale frames instead of leaking RAM

const PIPER_VOICE_LABELS = {
  "en_GB-alba-medium": "Alba — British Natural & Fast (Female · Recommended)",
  "en_GB-northern_english_male-medium": "Northern Male — British Fast (Male)",
  "en_GB-cori-high": "Cori — British HD (Female · Slower on Intel)"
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
const ALLOWED_CONVERSATION_MODES = new Set(["followup", "always", "wake_only"]);
const ALLOWED_AI_PROVIDERS = new Set(["off", "gemini", "groq", "openai", "ollama"]);
const AI_PROVIDERS = [
  { id: "off", label: "Off (Mac Commands, Weather, News & Facts)" },
  { id: "gemini", label: "Google Gemini 2.5 Flash (API Key)" },
  { id: "groq", label: "Groq Llama 3.3 70B (~250ms · API Key)" },
  { id: "openai", label: "OpenAI GPT-4o Mini (API Key)" },
  { id: "ollama", label: "Local Ollama AI (100% Free & Offline · 127.0.0.1)" }
];
const ALLOWED_LOCALE_IDS = new Set(ALLOWED_LOCALES.map((l) => l.id));
const ALLOWED_MACOS_VOICE_IDS = new Set(MACOS_VOICES.map((v) => v.id));
const ALLOWED_OPENAI_VOICE_IDS = new Set(OPENAI_VOICES.map((v) => v.id));
const ELEVEN_VOICE_ID_RE = /^[a-zA-Z0-9]{10,40}$/;
const FOLLOWUP_WINDOW_MS = 15000;

const WMO_WEATHER_DESC = {
  0: "clear skies",
  1: "mostly clear",
  2: "partly cloudy",
  3: "overcast",
  45: "foggy",
  48: "freezing fog",
  51: "light drizzle",
  53: "drizzle",
  55: "heavy drizzle",
  56: "freezing drizzle",
  57: "heavy freezing drizzle",
  61: "light rain",
  63: "rain",
  65: "heavy rain",
  66: "freezing rain",
  67: "heavy freezing rain",
  71: "light snow",
  73: "snow",
  75: "heavy snow",
  77: "snow grains",
  80: "light rain showers",
  81: "rain showers",
  82: "heavy rain showers",
  85: "light snow showers",
  86: "heavy snow showers",
  95: "thunderstorms",
  96: "thunderstorms with hail",
  99: "heavy thunderstorms with hail"
};

function decodeXmlEntities(str) {
  return String(str || "")
    .replace(/^<!\[CDATA\[/, "")
    .replace(/\]\]>$/, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number.parseInt(n, 10) || 32))
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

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
  "crown": "Google Chrome",
  "browser": "Google Chrome",
  "photoshop": "Adobe Photoshop",
  "photo shop": "Adobe Photoshop",
  "illustrator": "Adobe Illustrator",
  "premiere": "Adobe Premiere Pro",
  "after effects": "Adobe After Effects",
  "lightroom": "Adobe Lightroom",
  "light room": "Adobe Lightroom",
  "music": "Music",
  "spotify": "Spotify",
  "spot if i": "Spotify",
  "spot a phi": "Spotify",
  "mail": "Mail",
  "gmail": "Gmail",
  "g mail": "Gmail",
  "google mail": "Gmail",
  "my email": "Gmail",
  "email": "Gmail",
  "safari": "Safari",
  "safaris": "Safari",
  "so far": "Safari",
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
  "curser": "Cursor",
  "you tube": "YouTube",
  "youtube": "YouTube",
  "ebay": "Ebay",
  "e bay": "Ebay",
  "a bay": "Ebay",
  "he bay": "Ebay",
  "debate": "Ebay",
  "lankinetix": "LanKinetix",
  "lan kinetics": "LanKinetix",
  "land kinetics": "LanKinetix",
  "land kind six": "LanKinetix",
  "lung kind six": "LanKinetix",
  "lan kinetic": "LanKinetix",
  "affinity": "Affinity Smart Ai",
  "affinity smart": "Affinity Smart Ai",
  "affinity smart ai": "Affinity Smart Ai",
  "asai": "ASAI",
  "a s a i": "ASAI",
  "acai": "ASAI",
  "essay": "ASAI",
  "signz": "SIGNZ ADMIN",
  "signs": "SIGNZ ADMIN",
  "signs admin": "SIGNZ ADMIN",
  "signz admin": "SIGNZ ADMIN",
  "apple dev": "Apple Dev",
  "apple developer": "Apple Dev",
  "facebook": "Facebook",
  "face book": "Facebook",
  "windsurf": "Windsurf",
  "wind surf": "Windsurf",
  "kiro": "Kiro",
  "kero": "Kiro",
  "cairo": "Kiro",
  "ollama": "Ollama",
  "o llama": "Ollama",
  "llama": "Ollama",
  "sketchup": "SketchUp",
  "sketch up": "SketchUp",
  "tor": "Tor Browser",
  "tor browser": "Tor Browser",
  "balena": "balenaEtcher",
  "balena etcher": "balenaEtcher",
  "ballerina": "balenaEtcher",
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
  const leadRe = /^(?:please|can you|could you|would you|will you|can i get|go ahead and|just|kindly|i want to|i would like to|id like to|lets|let me|and|also|actually|now|then|hey|okay|ok|well|so|um|uh|er|erm)\s+/i;
  const trailRe = /\s+(?:please|for me|as well|too|also|instead|right now|now|thanks|thank you|cheers|mate)$/i;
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
  return /^(?:please|can you|could you|would you|will you|just|um|uh|er|erm|ok|okay|well|now|hey|echo|yeah|yep|yup|no|nope|hmm|hm|oh|ah|right|so|and|the|a|i)$/i.test(s);
}

function isIncompleteCommand(norm) {
  const s = stripPoliteFillers(norm);
  if (!s) return true;
  return /^(?:open|opened|opening|open up|launch|launched|start|run|trigger|press|tap|load|bring up|pull up|fire up|show|show me|switch|switch to|go|go to|visit|take me|take me to|set|set the|set volume|set volume to|volume to|search|search for|google|look up|type|dictate|write|run shortcut|shortcut|what|whats|tell me|tell me the|turn|turn the|increase|decrease|lower)(?:\s+(?:the|my|a|to|for|up|down))?$/i.test(s);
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
      variants.add("high " + rest);
      variants.add("i " + rest);
      variants.add("eye " + rest);
      variants.add("my " + rest);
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
    if (/\balba\b/.test(v)) {
      variants.add(v.replace(/\balba\b/g, "alber"));
      variants.add(v.replace(/\balba\b/g, "albar"));
      variants.add(v.replace(/\balba\b/g, "albert"));
      variants.add(v.replace(/\balba\b/g, "elbow"));
      variants.add(v.replace(/\balba\b/g, "alpha"));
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
    this._pendingAlts = [];
    this._awakeFinalChunks = [];
    this._turnUsedWakeWord = false;
    this._chatHistory = [];
    this._userPaused = false;
    this._cachedGeo = null; // { city, lat, lon, fetchedAt }
    this._activeTimers = []; // [{ id, label, endsAt, handle }]
    this._ringingTimer = null; // { id, label, startedAt }
    this._ringingClearHandle = null;
    this._cachedOllamaModel = "";
    this._lastResearchUrl = "";
    this._afplayProc = null;
    this._speakAbortResolve = null;
    this._speakGen = 0;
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
    const geminiApiKey = typeof raw.geminiApiKey === "string" ? raw.geminiApiKey.trim().slice(0, 256) : "";
    const groqApiKey = typeof raw.groqApiKey === "string" ? raw.groqApiKey.trim().slice(0, 256) : "";
    const aiModel = typeof raw.aiModel === "string" ? raw.aiModel.replace(/[^a-zA-Z0-9._:/-]/g, "").slice(0, 80) : "";
    let aiProvider = ALLOWED_AI_PROVIDERS.has(raw.aiProvider)
      ? raw.aiProvider
      : (raw.ollamaChatEnabled ? "ollama" : "off");
    const aiWebSearchEnabled = raw.aiWebSearchEnabled !== false;
    const elevenVoiceId = typeof raw.elevenVoiceId === "string" && ELEVEN_VOICE_ID_RE.test(raw.elevenVoiceId.trim())
      ? raw.elevenVoiceId.trim()
      : ELEVENLABS_VOICES[0].id;
    const locale = ALLOWED_LOCALE_IDS.has(raw.locale) ? raw.locale : "en_GB";
    const rateNum = Number.parseInt(raw.speakRate, 10);
    const speakRate = Number.isFinite(rateNum) ? Math.max(140, Math.min(240, rateNum)) : 188;
    const conversationMode = ALLOWED_CONVERSATION_MODES.has(raw.conversationMode)
      ? raw.conversationMode
      : "followup";

    return {
      enabled: Boolean(raw.enabled),
      wakePhrase: wakeClean,
      audioSource,
      conversationMode,
      aiProvider,
      aiWebSearchEnabled,
      geminiApiKey,
      groqApiKey,
      aiModel,
      ollamaChatEnabled: aiProvider === "ollama",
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
      aiProviders: AI_PROVIDERS,
      openaiVoices: OPENAI_VOICES,
      elevenVoices: ELEVENLABS_VOICES,
      availableVoices: MACOS_VOICES,
      availableLocales: ALLOWED_LOCALES
    };
  }

  getStatus() {
    return {
      enabled: this.settings.enabled,
      paused: this._userPaused,
      state: this.state,
      wakePhrase: this.settings.wakePhrase,
      conversationMode: this.settings.conversationMode,
      aiProvider: this.settings.aiProvider,
      ollamaChatEnabled: this.settings.aiProvider === "ollama",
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
      lastError: this.lastError,
      timers: this._getTimerSnapshots(),
      timerRinging: this._ringingTimer ? { id: this._ringingTimer.id, label: this._ringingTimer.label } : null
    };
  }

  _getTimerSnapshots() {
    const now = Date.now();
    return this._activeTimers
      .filter((t) => t.endsAt > now)
      .map((t) => ({
        id: t.id,
        label: t.label || "Timer",
        endsAt: t.endsAt,
        remainingSec: Math.max(0, Math.ceil((t.endsAt - now) / 1000))
      }));
  }

  dismissRingingTimer() {
    if (this._ringingClearHandle) {
      clearTimeout(this._ringingClearHandle);
      this._ringingClearHandle = null;
    }
    this._ringingTimer = null;
    this.stopSpeaking(false);
    this.onChange();
  }

  playEchoChime() {
    this._playWakeChime();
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
            !this._userPaused &&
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
    this._cachedOllamaModel = "";
    this.settings = this._normalizeSettings({ ...this.settings, ...(next || {}) });
    fs.writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2) + "\n", { mode: 0o600 });
    this._prewarmLocalOllama();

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
      if (this.settings.conversationMode === "always" && this.state === "listening") {
        this._clearTimers();
        this.state = "awake";
        this._sendHelperCmd("WAKE");
      } else if (this.settings.conversationMode !== "always" && prev.conversationMode === "always" && this.state === "awake") {
        this._clearTimers();
        this.state = "listening";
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
    this._prewarmLocalOllama();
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
    for (const t of this._activeTimers) {
      clearTimeout(t.handle);
    }
    this._activeTimers = [];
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

  setPaused(paused) {
    const next = Boolean(paused);
    this._userPaused = next;
    this._clearTimers();
    this._pendingCommand = "";
    this._pendingAlts = [];
    this._awakeFinalChunks = [];
    this._handledOffset = 0;
    this._lastRawTranscript = "";
    if (!this.settings.enabled || !this.proc) {
      this.state = this.settings.enabled ? (this._desiredHelperMode() ? "starting" : "waiting_echo") : "off";
      this.onChange();
      return { paused: this._userPaused, state: this.state };
    }
    if (next) {
      this._sendHelperCmd("PAUSE");
      this.state = "paused";
      if (this.bridge) {
        this.bridge.lastEvent = "Voice: Microphone paused";
        this.bridge.onChange();
      }
    } else {
      this._sendHelperCmd("RESUME");
      if (this.settings.conversationMode === "always") {
        this._sendHelperCmd("WAKE");
        this.state = "awake";
      } else {
        this.state = "listening";
      }
      if (this.bridge) {
        this.bridge.lastEvent = "Voice: Microphone resumed";
        this.bridge.onChange();
      }
    }
    this.onChange();
    return { paused: this._userPaused, state: this.state };
  }

  togglePause() {
    if (!this.settings.enabled) {
      return { paused: true, state: "off" };
    }
    return this.setPaused(!this._userPaused);
  }

  stopSpeaking(listenAfter = true) {
    this._speakGen += 1;
    this._sendToEchoSatellite(MSG_STOP_AUDIO, Buffer.alloc(0));
    if (this._afplayProc) {
      try { this._afplayProc.kill("SIGKILL"); } catch (_e) { /* ignore */ }
      this._afplayProc = null;
    }
    if (this._speakAbortResolve) {
      const fn = this._speakAbortResolve;
      this._speakAbortResolve = null;
      fn();
    }
    this._speaking = false;
    if (this.proc && this.settings.enabled && !this._stopping && !this._userPaused) {
      this._enterStandbyOrFollowup(listenAfter ? true : false);
    } else if (this._userPaused) {
      this.state = "paused";
      this.onChange();
    }
    return { ok: true, state: this.state };
  }

  triggerPushToTalk() {
    this._userPaused = false;
    if (this._speaking) {
      this.stopSpeaking(true);
      return { ok: true };
    }
    if (!this.settings.enabled) {
      this.settings.enabled = true;
      fs.writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2) + "\n", { mode: 0o600 });
      this.start();
    } else {
      this._sendHelperCmd("RESUME");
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
    // Calmer natural conversational cadence (0.94 at default 188; lower = faster, higher = slower)
    const lengthScale = Math.max(0.70, Math.min(1.35, Number((0.94 * (188 / rate)).toFixed(2))));

    // Fast path: persistent warm Piper ONNX worker (generous 25s timeout so HD models like Cori
    // never time out and silently fall back to robotic macOS system voice)
    const worker = this._ensurePiperWorker(chosen.modelPath);
    if (worker && worker.stdin && !worker.stdin.destroyed) {
      const id = crypto.randomBytes(6).toString("hex");
      const warmRes = await new Promise((resolve) => {
        const timer = setTimeout(() => {
          this._piperPending.delete(id);
          resolve(null);
        }, 25000);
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

    // Fallback: one-shot piper CLI invocation (generous 25s timeout)
    const tmpWav = path.join(os.tmpdir(), "mds_piper_" + crypto.randomBytes(6).toString("hex") + ".wav");
    try {
      const ok = await new Promise((resolve) => {
        const child = spawn(
          this.piperPythonPath,
          [
            "-m", "piper",
            "-m", chosen.modelPath,
            "--length-scale", String(lengthScale),
            "--sentence-silence", "0.28",
            "--output_file", tmpWav
          ],
          { stdio: ["pipe", "ignore", "ignore"] }
        );
        const timer = setTimeout(() => {
          try { child.kill("SIGKILL"); } catch (_e) { /* ignore */ }
          resolve(false);
        }, 25000);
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
        const child = execFile("/usr/bin/afplay", [tmp], { timeout: 25000 }, () => {
          if (this._afplayProc === child) this._afplayProc = null;
          resolve();
        });
        this._afplayProc = child;
      });
    } finally {
      try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_e) { /* ignore */ }
    }
  }

  _enterStandbyOrFollowup(keepAwake) {
    if (!this.proc || !this.settings.enabled || this._stopping) {
      this.state = "off";
      this.onChange();
      return;
    }
    this._handledOffset = 0;
    this._lastRawTranscript = "";
    this._pendingCommand = "";
    this._pendingAlts = [];
    this._awakeFinalChunks = [];
    this._turnUsedWakeWord = false;

    if (this._userPaused) {
      this.state = "paused";
      this._sendHelperCmd("PAUSE");
      this.onChange();
      return;
    }

    const stayOpen = keepAwake === true || (keepAwake === null && this.settings.conversationMode !== "wake_only");
    if (this.settings.conversationMode === "always" && keepAwake !== false) {
      this.state = "awake";
      this._sendHelperCmd("RESUME");
      this._sendHelperCmd("WAKE");
    } else if (stayOpen && this.settings.conversationMode === "followup") {
      this.state = "awake";
      this._sendHelperCmd("RESUME");
      this._sendHelperCmd("WAKE");
      this._armAwakeTimeout(FOLLOWUP_WINDOW_MS);
    } else {
      this._chatHistory = [];
      this.state = "listening";
      this._sendHelperCmd("RESUME");
    }
    this.onChange();
  }

  async speak(text, force = false, keepAwake = null) {
    const clean = String(text || "").replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 460);
    if (!clean) {
      this._enterStandbyOrFollowup(keepAwake);
      return;
    }
    this.lastReply = clean;
    if (!force && !this.settings.replyEnabled) {
      this._enterStandbyOrFollowup(keepAwake);
      return;
    }

    const myGen = ++this._speakGen;
    this._speaking = true;
    const prevState = this.state;
    if (this.proc) {
      this.state = "speaking";
      this._sendHelperCmd("PAUSE");
    }
    this.onChange();

    try {
      const audio = await this._synthesizeAudio(clean);
      if (myGen !== this._speakGen) return;
      if (audio && audio.buf && audio.buf.length > 0) {
        const sendToEcho = this.settings.audioSource !== "mac" && Boolean(this.echoSatellite);
        if (sendToEcho && this._sendToEchoSatellite(MSG_PLAY_AUDIO, audio.buf)) {
          const waitMs = estimateAudioDurationMs(audio.buf);
          await new Promise((resolve) => {
            const t = setTimeout(() => {
              if (this._speakAbortResolve === finish) this._speakAbortResolve = null;
              resolve();
            }, waitMs);
            const finish = () => {
              clearTimeout(t);
              resolve();
            };
            this._speakAbortResolve = finish;
          });
        } else {
          await this._playAudioOnMac(audio.buf, audio.ext);
        }
      }
    } finally {
      if (myGen === this._speakGen) {
        setTimeout(() => {
          if (myGen !== this._speakGen) return;
          this._speaking = false;
          if (this.proc && this.settings.enabled && !this._stopping) {
            this._enterStandbyOrFollowup(keepAwake);
          } else {
            this.state = prevState === "speaking" ? "off" : prevState;
            this.onChange();
          }
        }, 260);
      }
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
        if (this._userPaused) {
          this.state = "paused";
          this._sendHelperCmd("PAUSE");
        } else if (this.settings.conversationMode === "always") {
          this.state = "awake";
        } else if (this.state !== "awake") {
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
      if (this._speaking || this._userPaused) return;
      const alts = Array.isArray(msg.alternatives) ? msg.alternatives.map((a) => String(a || "")) : [];
      this._onTranscript(String(msg.text || ""), msg.type === "final", alts);
    }
  }

  _armAwakeTimeout(ms = 12000) {
    if (this._awakeTimer) {
      clearTimeout(this._awakeTimer);
      this._awakeTimer = null;
    }
    if (this.settings.conversationMode === "always") {
      return;
    }
    this._awakeTimer = setTimeout(() => {
      if (this.state === "awake" && !this._pendingCommand && this._awakeFinalChunks.length === 0) {
        this._chatHistory = [];
        this._turnUsedWakeWord = false;
        this.state = this.proc ? "listening" : "off";
        this.onChange();
      }
    }, ms);
  }

  _isLikelyCompleteCommand(rawText) {
    const cmd = stripPoliteFillers(normalizeSpeech(rawText));
    if (!cmd || isIncompleteCommand(cmd)) return false;
    if (
      /^(hello|hi|hey|are you there|good morning|good afternoon|good evening|thank you|thanks|cheers|how are you|hows it going|whats up|what can you do|who are you|stay listening|keep listening|always listen|conversation mode|go to sleep|stop listening|standby|wake word mode|thats all|im done|all done|goodbye|bye|never mind|nevermind|cancel|forget it)$/.test(cmd) ||
      /(what time is it|whats the time|tell me the time|what time|^time$|whats the date|what day is it|todays date|^date$|system stats|system status|mac health|cpu usage|how is my mac|hows my mac|^stats$)/.test(cmd) ||
      /\b(status board|status page|status overview|app status|server status|home lab status|homelab status|service status|check my apps|check all apps|check my servers|check everything)\b/.test(cmd) ||
      /^(?:whats |what is |show |check |get |tell me )?(?:the )?status (?:of|for) \S+/.test(cmd) ||
      /^is \S+(?:\s+\S+){0,3}\s+(?:up|down|online|offline|running|healthy|working)$/.test(cmd) ||
      /\b(weather|forecast|temperature|going to rain|raining outside|how cold is it|how warm is it|how hot is it)\b/.test(cmd) ||
      /\b(news|headlines|bbc news|tech news|world news|business news|sports? news)\b/.test(cmd) ||
      /\b(set a timer|set timer|timer for|cancel timer|cancel the timer|stop timer|how long left|time left on)\b/.test(cmd) ||
      /^(who is|who was|what is|what are|tell me about)\s+\S+/.test(cmd) ||
      /^(set )?(the )?volume( to)? (\d{1,3})(\s*percent)?$/.test(cmd) ||
      /\b(mute|unmute|volume up|louder|turn (it|the volume|volume) up|increase (the )?volume|volume down|quieter|too loud|turn (it|the volume|volume) down|decrease (the )?volume|lower (the )?volume|play music|pause music|stop music|resume music|play pause|next track|next song|skip track|skip song|skip this|previous track|previous song|last song|screenshot|mission control|sleep display|sleep screen|go home|back home|all pages|show pages)\b/.test(cmd) ||
      /^(play|pause|next|skip|previous|go back)$/.test(cmd)
    ) {
      return true;
    }
    if (/^(switch to|go to|show|show me|open page|take me to)\s+(.+)$/.test(cmd)) {
      const targetRaw = cmd.replace(/^(switch to|go to|show me|show|open page|take me to)\s+/, "");
      if (this._findMatchingPage(targetRaw)) return true;
    }
    const strippedTarget = this._stripTargetPhrase(cmd);
    if (!strippedTarget) return false;
    if (QUICK_SITES[strippedTarget]) return true;
    if (this._findMatchingTile(strippedTarget)) return true;
    if (this._findMatchingApp(strippedTarget)) return true;
    return false;
  }

  _stripTargetPhrase(cmd) {
    return String(cmd || "")
      .replace(/^(open up|open|opened|opening|launch|launched|start|started|run|trigger|press|tap|load|bring up|pull up|fire up|show me|show|switch to|go to|visit|take me to)\s+/, "")
      .replace(/^(the|my|a)\s+/, "")
      .replace(/\s+(website|web site|site|page|tab|app|application|browser|window|button|tile|as well|too|also|instead)$/, "")
      .replace(/\s+(website|web site|site|page|tab|app|application|browser|window|button|tile)$/, "")
      .trim();
  }

  _enterAwake(initialCommand, playChime = true, alts = []) {
    this._clearTimers();
    this.state = "awake";
    this._awakeFinalChunks = [];
    this._pendingCommand = initialCommand || "";
    this._pendingAlts = Array.isArray(alts) ? alts : [];
    this._turnUsedWakeWord = true;
    if (playChime) {
      this._playWakeChime();
    }
    this.onChange();

    if (!initialCommand) {
      this._handledOffset = 0;
      this._lastRawTranscript = "";
      this._sendHelperCmd("ROTATE");
      this._armAwakeTimeout(15000);
    } else {
      this._scheduleCommandExecution(initialCommand, false, this._pendingAlts);
    }
  }

  _scheduleCommandExecution(cmdText, isFinal = false, alts = []) {
    this._pendingCommand = cmdText;
    if (Array.isArray(alts) && alts.length) {
      this._pendingAlts = alts;
    }
    if (this._awakeTimer) {
      clearTimeout(this._awakeTimer);
      this._awakeTimer = null;
    }
    if (this._commandDebounce) {
      clearTimeout(this._commandDebounce);
    }
    // Natural, relaxed turn-taking across all N-best hypotheses
    const candidates = [cmdText, ...(this._pendingAlts || [])];
    const incomplete = isIncompleteCommand(cmdText);
    const complete = !incomplete && candidates.some((c) => this._isLikelyCompleteCommand(c));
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
      const runAlts = [...(this._pendingAlts || [])];
      this._pendingCommand = "";
      this._pendingAlts = [];
      this._awakeFinalChunks = [];
      this._commandDebounce = null;
      if (toRun && !isOnlyFiller(toRun)) {
        this.executeVoiceCommand(toRun, runAlts).catch(() => {});
      } else {
        this._enterStandbyOrFollowup(null);
      }
    }, delayMs);
  }

  _stripWakePrefix(text, variants) {
    let cleaned = String(text || "").trim();
    for (const v of variants) {
      if (cleaned.startsWith(v)) {
        return cleaned.slice(v.length).trim();
      }
    }
    return cleaned;
  }

  _onTranscript(rawText, isFinal, alternatives = []) {
    const norm = normalizeSpeech(rawText);
    if (!norm) return;

    const isVoskPcm = this.procMode === "pcm";
    const variants = buildWakeVariants(this.settings.wakePhrase);
    // If wake phrase is two words like "Hey Echo", also accept starting an utterance with just
    // the second word ("echo ...") since Vosk often drops the soft breathy "hey" on far-field mics.
    const primaryWakeWords = normalizeSpeech(this.settings.wakePhrase.split(",")[0] || "hey echo").split(/\s+/);
    const shortWakeName = primaryWakeWords.length >= 2 && primaryWakeWords[1].length >= 4 ? primaryWakeWords[1] : "";

    const normAlts = (Array.isArray(alternatives) ? alternatives : [])
      .map((a) => normalizeSpeech(a))
      .filter((a) => a && a !== norm);

    if (norm.length < this._handledOffset || !norm.startsWith(this._lastRawTranscript.slice(0, Math.min(8, this._handledOffset)))) {
      this._handledOffset = 0;
    }
    this._lastRawTranscript = norm;

    const fresh = norm.slice(this._handledOffset).trim();
    if (!fresh) return;

    this.lastHeard = fresh;

    const resetOffsetAfterFinal = () => {
      if (isFinal) {
        if (isVoskPcm) {
          // Vosk resets its utterance buffer on every final result — never keep a stale offset!
          this._handledOffset = 0;
          this._lastRawTranscript = "";
        } else {
          this._handledOffset = norm.length;
        }
      }
    };

    if (this.state === "awake") {
      let cleaned = this._stripWakePrefix(fresh, variants);
      if (cleaned === fresh && shortWakeName && fresh.startsWith(shortWakeName + " ")) {
        cleaned = fresh.slice(shortWakeName.length).trim();
      }
      if (cleaned !== fresh) {
        this._turnUsedWakeWord = true;
      }
      if (cleaned) {
        const prefix = this._awakeFinalChunks.length ? (this._awakeFinalChunks.join(" ") + " ") : "";
        const combined = (prefix + cleaned).trim();
        const combinedAlts = normAlts
          .map((a) => {
            let s = this._stripWakePrefix(a, variants);
            if (s === a && shortWakeName && a.startsWith(shortWakeName + " ")) {
              s = a.slice(shortWakeName.length).trim();
            }
            return s;
          })
          .filter(Boolean)
          .map((a) => (prefix + a).trim());
        if (isFinal) {
          this._awakeFinalChunks.push(cleaned);
          resetOffsetAfterFinal();
        }
        if (isOnlyFiller(combined)) {
          this.onChange();
          return;
        }
        this._scheduleCommandExecution(combined, isFinal, combinedAlts);
      }
      this.onChange();
      return;
    }

    // Waiting for wake word: scan primary transcript AND all Vosk N-best alternatives
    const wakePool = [fresh, ...normAlts];
    const matchWakeIn = (cand) => {
      for (const v of variants) {
        const idx = cand.lastIndexOf(v);
        if (idx !== -1) {
          return cand.slice(idx + v.length).trim();
        }
      }
      if (shortWakeName && (cand === shortWakeName || cand.startsWith(shortWakeName + " "))) {
        return cand.slice(shortWakeName.length).trim();
      }
      return null;
    };

    for (const cand of wakePool) {
      const afterWake = matchWakeIn(cand);
      if (afterWake !== null) {
        const altAfters = wakePool
          .map((a) => matchWakeIn(a))
          .filter((s) => s && s !== afterWake);

        if (!afterWake) {
          if (isFinal) {
            resetOffsetAfterFinal();
            this._enterAwake("", true);
          } else if (!this._wakeHoldTimer) {
            this._wakeHoldTimer = setTimeout(() => {
              this._wakeHoldTimer = null;
              if (this.state === "listening") {
                this._handledOffset = isVoskPcm ? 0 : this._lastRawTranscript.length;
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
            if (isFinal) {
              resetOffsetAfterFinal();
            } else {
              this._handledOffset = Math.max(0, norm.length - afterWake.length);
            }
            this._awakeFinalChunks = isFinal ? [afterWake] : [];
            this._turnUsedWakeWord = true;
            this.state = "awake";
            this._armAwakeTimeout(FOLLOWUP_WINDOW_MS);
            this.onChange();
            return;
          }
          if (isFinal) {
            resetOffsetAfterFinal();
          } else {
            this._handledOffset = Math.max(0, norm.length - afterWake.length);
          }
          this._enterAwake(afterWake, false, altAfters);
          if (isFinal) {
            this._awakeFinalChunks = [afterWake];
            this._scheduleCommandExecution(afterWake, true, altAfters);
          }
        }
        return;
      }
    }
    // Emit live heard text to Studio UI even while waiting for wake word
    this.onChange();
  }

  _tileSearchTerms(btn) {
    const terms = [];
    const lbl = normalizeSpeech(btn.label || "");
    if (lbl) terms.push(lbl);
    if (btn.action && btn.action.type === "open_app" && btn.action.app) {
      const appNorm = normalizeSpeech(String(btn.action.app).replace(/^Adobe\s+/i, ""));
      if (appNorm && !terms.includes(appNorm)) terms.push(appNorm);
    }
    if (btn.action && btn.action.type === "open_url" && btn.action.url) {
      try {
        const u = new URL(btn.action.url);
        const hostParts = u.hostname
          .replace(/^www\./i, "")
          .split(".")
          .filter((p) => p && !/^(com|co|uk|org|net|io|app|gov|edu|mail|developer)$/.test(p));
        for (const hp of hostParts) {
          const n = normalizeSpeech(hp);
          if (n.length >= 3 && !terms.includes(n)) terms.push(n);
        }
        const pathParts = u.pathname.split("/").filter(Boolean);
        for (const pp of pathParts) {
          const n = normalizeSpeech(pp);
          if (n.length >= 3 && !terms.includes(n)) terms.push(n);
        }
      } catch (_e) {
        // Ignore invalid URL
      }
    }
    return terms;
  }

  _findMatchingTile(query) {
    const cfg = this.bridge && this.bridge.config;
    if (!cfg || !cfg.pages) return null;
    const normQuery = normalizeSpeech(query)
      .replace(/^(the|my)\s+/, "")
      .replace(/\s+(website|web site|site|page|tab|app|application|browser|window|button|tile)$/, "")
      .trim();
    if (!normQuery) return null;
    const aliased = APP_ALIASES[normQuery] ? normalizeSpeech(APP_ALIASES[normQuery]) : null;

    let best = null;
    let bestScore = 0;
    for (const [pageName, buttons] of Object.entries(cfg.pages)) {
      for (const btn of buttons || []) {
        const terms = this._tileSearchTerms(btn);
        for (const term of terms) {
          if (term === normQuery || (aliased && term === aliased)) {
            return { pageName, btn };
          }
          if (normQuery.length >= 3 && term.length >= 3) {
            const reTerm = new RegExp("\\b" + escapeRegExp(term) + "\\b");
            const reQuery = new RegExp("\\b" + escapeRegExp(normQuery) + "\\b");
            if (reTerm.test(normQuery) || reQuery.test(term) || (aliased && (term.includes(aliased) || aliased.includes(term)))) {
              const sc = 0.92 + Math.min(0.07, term.length / 200);
              if (sc > bestScore) {
                bestScore = sc;
                best = { pageName, btn };
              }
              continue;
            }
            const sim = Math.max(fuzzySimilarity(normQuery, term), aliased ? fuzzySimilarity(aliased, term) : 0);
            if (sim >= 0.68 && sim > bestScore) {
              bestScore = sim;
              best = { pageName, btn };
            }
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

  async _resolveGeoLocation(cityQuery) {
    if (this.bridge && typeof this.bridge.resolveWeatherLocation === "function") {
      try {
        const loc = await this.bridge.resolveWeatherLocation(cityQuery || "", false);
        if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lon)) {
          return { city: loc.city, lat: loc.lat, lon: loc.lon };
        }
      } catch (_e) { /* fall through */ }
      if (cityQuery) return null;
    }

    if (cityQuery) {
      try {
        const url = "https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=" + encodeURIComponent(cityQuery);
        const resp = await fetch(url, { signal: AbortSignal.timeout(4000) });
        if (resp.ok) {
          const data = await resp.json();
          const hit = Array.isArray(data && data.results) ? data.results[0] : null;
          if (hit && Number.isFinite(hit.latitude) && Number.isFinite(hit.longitude)) {
            return { city: hit.name || cityQuery, lat: hit.latitude, lon: hit.longitude };
          }
        }
      } catch (_e) { /* fallback below */ }
      return null;
    }

    if (this._cachedGeo && (Date.now() - this._cachedGeo.fetchedAt) < 3600000) {
      return this._cachedGeo;
    }
    const geoUrls = ["https://ipinfo.io/json", "https://ipwho.is/"];
    for (const u of geoUrls) {
      try {
        const resp = await fetch(u, { signal: AbortSignal.timeout(3000) });
        if (!resp.ok) continue;
        const d = await resp.json();
        const locParts = typeof (d && d.loc) === "string" ? d.loc.split(",") : [];
        const lat = Number((d && d.latitude) !== undefined ? d.latitude : locParts[0]);
        const lon = Number((d && d.longitude) !== undefined ? d.longitude : locParts[1]);
        const city = String((d && d.city) || "").trim();
        if (Number.isFinite(lat) && Number.isFinite(lon) && city) {
          this._cachedGeo = { city, lat, lon, fetchedAt: Date.now() };
          return this._cachedGeo;
        }
      } catch (_e) { /* try next */ }
    }
    return { city: "London", lat: 51.5072, lon: -0.1276 };
  }

  async _tryStatusVoiceCommand(cmd) {
    if (!this.bridge || !this.bridge.statusMonitor) return null;

    // 1. Overview / All Apps / Home Lab Status Board
    if (
      /\b(status board|status page|status overview|app status|apps status|server status|servers status|home lab status|homelab status|service status|services status|check my apps|check all apps|check all my apps|check my servers|check all servers|check everything|whats the status of my apps|what is the status of my apps|whats going on with my apps|what is going on with my apps|show status)\b/.test(cmd)
    ) {
      try {
        const res = await this.bridge.showStatusOverview({ speak: false });
        return {
          reply: (res && res.page && res.page.summary) || "Here is your live status board.",
          actionSummary: "Status Board",
          keepAwake: null
        };
      } catch (_e) {
        return { reply: "Sorry, I couldn't refresh your status board right now.", actionSummary: "Status error", keepAwake: null };
      }
    }

    // 2. Mac System Health shorthand
    if (/\b(system status|mac status|mac health|imac status|computer status)\b/.test(cmd)) {
      const macMon = this.bridge.statusMonitor.findMonitorByQuery("mac health");
      if (macMon) {
        const res = await this.bridge.showStatusDetail(macMon.id, { speak: false });
        return {
          reply: (res && res.page && res.page.summary) || "Here is your Mac health status.",
          actionSummary: "Status: Mac Health",
          keepAwake: null
        };
      }
    }

    // 3. Specific app / website / service status queries
    let query = "";
    let m = /^(?:whats |what is |show me |show |check |get |tell me )?(?:the )?status (?:of|for|on)\s+(.+)$/.exec(cmd);
    if (m) query = m[1];
    if (!query) {
      m = /^(?:check|show|get)\s+(.+?)\s+status$/.exec(cmd);
      if (m) query = m[1];
    }
    if (!query) {
      m = /^is\s+(.+?)\s+(?:up|down|online|offline|running|healthy|working|live)$/.exec(cmd);
      if (m) query = m[1];
    }
    if (!query) {
      m = /^(?:how is|hows)\s+(.+?)\s+(?:doing|looking|running)$/.exec(cmd);
      if (m) query = m[1];
    }

    if (!query) return null;
    const cleanQuery = query.replace(/^(?:my|the)\s+/, "").replace(/\s+(?:app|site|website|server|service|repo|project)$/, "").trim();
    if (!cleanQuery || cleanQuery === "my mac" || cleanQuery === "mac") {
      const macMon = this.bridge.statusMonitor.findMonitorByQuery("mac health");
      if (macMon) {
        const res = await this.bridge.showStatusDetail(macMon.id, { speak: false });
        return {
          reply: (res && res.page && res.page.summary) || "Here is your Mac health status.",
          actionSummary: "Status: Mac Health",
          keepAwake: null
        };
      }
    }

    const matched = this.bridge.statusMonitor.findMonitorByQuery(cleanQuery);
    if (matched) {
      try {
        const res = await this.bridge.showStatusDetail(matched.id, { speak: false });
        return {
          reply: (res && res.page && res.page.summary) || `Showing status for ${matched.name}.`,
          actionSummary: `Status: ${matched.name}`,
          keepAwake: null
        };
      } catch (_e) {
        return { reply: `Sorry, I couldn't check ${matched.name} right now.`, actionSummary: `Status error: ${matched.name}`, keepAwake: null };
      }
    }

    // Only intercept explicit "status of X" / "is X up" when X isn't configured yet,
    // showing the Status Board instead of letting an LLM hallucinate a fake status!
    if (/status|online|offline|running|healthy/.test(cmd)) {
      const overview = await this.bridge.showStatusOverview({ speak: false }).catch(() => null);
      const known = this.bridge.statusMonitor.listMonitors().map((x) => x.name).join(", ");
      return {
        reply: `I don't have a monitor set up for ${cleanQuery} yet. I've put your current status board on screen — right now I monitor ${known}. You can add ${cleanQuery} in Mac Deck Studio.`,
        actionSummary: overview ? "Status Board" : "Unknown monitor",
        keepAwake: null
      };
    }
    return null;
  }

  async _fetchWeatherReply(cityQuery) {
    const loc = await this._resolveGeoLocation(cityQuery);
    if (!loc) {
      return `Sorry, I couldn't find weather data for ${cityQuery}.`;
    }
    try {
      const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(loc.lat)}&longitude=${encodeURIComponent(loc.lon)}` +
        "&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m" +
        "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=1";
      const resp = await fetch(url, { signal: AbortSignal.timeout(4500) });
      if (!resp.ok) return "Sorry, I couldn't reach the weather service right now.";
      const data = await resp.json();
      const cur = data && data.current;
      const daily = data && data.daily;
      if (!cur) return "Sorry, weather details aren't available right now.";
      const temp = Math.round(Number(cur.temperature_2m));
      const desc = WMO_WEATHER_DESC[Number(cur.weather_code)] || "mixed conditions";
      const hi = daily && Array.isArray(daily.temperature_2m_max) ? Math.round(Number(daily.temperature_2m_max[0])) : null;
      const lo = daily && Array.isArray(daily.temperature_2m_min) ? Math.round(Number(daily.temperature_2m_min[0])) : null;
      const rain = daily && Array.isArray(daily.precipitation_probability_max) ? Math.round(Number(daily.precipitation_probability_max[0])) : null;
      let out = `In ${loc.city} it's currently ${temp} degrees with ${desc}.`;
      if (hi !== null && lo !== null) {
        out += ` Today's high is ${hi} and the low is ${lo}`;
        if (rain !== null && rain >= 15) {
          out += `, with a ${rain} percent chance of rain.`;
        } else {
          out += ".";
        }
      }
      return out;
    } catch (_e) {
      return "Sorry, I couldn't fetch the weather right now.";
    }
  }

  async _fetchNewsReply(topicRaw) {
    const t = String(topicRaw || "").toLowerCase();
    let feedPath = "uk";
    let label = "UK";
    if (/\b(tech|technology)\b/.test(t)) {
      feedPath = "technology";
      label = "tech";
    } else if (/\b(world|global|international)\b/.test(t)) {
      feedPath = "world";
      label = "world";
    } else if (/\b(business|finance|economy)\b/.test(t)) {
      feedPath = "business";
      label = "business";
    } else if (/\b(sport|sports|football)\b/.test(t)) {
      feedPath = "sport";
      label = "sport";
    }
    const url = feedPath === "sport"
      ? "https://feeds.bbci.co.uk/sport/rss.xml"
      : `https://feeds.bbci.co.uk/news/${feedPath}/rss.xml`;
    try {
      const resp = await fetch(url, { signal: AbortSignal.timeout(4500) });
      if (!resp.ok) return "Sorry, I couldn't fetch the news headlines right now.";
      const xml = await resp.text();
      const items = xml.split(/<item>/i).slice(1);
      const titles = [];
      for (const item of items) {
        const m = /<title>([\s\S]*?)<\/title>/i.exec(item);
        if (!m) continue;
        const clean = decodeXmlEntities(m[1]);
        if (clean && !/^bbc\s+news$/i.test(clean) && !titles.includes(clean)) {
          titles.push(clean);
          if (titles.length >= 3) break;
        }
      }
      if (!titles.length) return "Sorry, I couldn't read any headlines right now.";
      return `Here are the latest BBC ${label} headlines. First: ${titles[0]}.` +
        (titles[1] ? ` Second: ${titles[1]}.` : "") +
        (titles[2] ? ` And third: ${titles[2]}.` : "");
    } catch (_e) {
      return "Sorry, I couldn't reach BBC News right now.";
    }
  }

  async _fetchWikipediaSummary(query) {
    const cleanQ = String(query || "").trim();
    if (!cleanQ || cleanQ.length < 2) return null;
    try {
      const searchUrl =
        "https://en.wikipedia.org/w/api.php?action=opensearch&limit=1&namespace=0&format=json&search=" +
        encodeURIComponent(cleanQ);
      const sResp = await fetch(searchUrl, {
        headers: { "User-Agent": "MacDeckStudio/1.6.5" },
        signal: AbortSignal.timeout(3500)
      });
      if (!sResp.ok) return null;
      const sData = await sResp.json();
      const title = Array.isArray(sData) && Array.isArray(sData[1]) ? sData[1][0] : null;
      if (!title) return null;
      const sumUrl = "https://en.wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(title.replace(/\s+/g, "_"));
      const rResp = await fetch(sumUrl, {
        headers: { "User-Agent": "MacDeckStudio/1.6.5" },
        signal: AbortSignal.timeout(3500)
      });
      if (!rResp.ok) return null;
      const rData = await rResp.json();
      const extract = String((rData && rData.extract) || "").replace(/\s+/g, " ").trim();
      if (!extract) return null;
      const sentences = extract.match(/[^.!?]+[.!?]+/g) || [extract];
      return sentences.slice(0, 2).join(" ").trim().slice(0, 240);
    } catch (_e) {
      return null;
    }
  }

  _tryQuickMath(cmd) {
    const clean = String(cmd || "").replace(/^(what is|whats|calculate|compute|how much is)\s+/, "").trim();
    const pct = /^(\d+(?:\.\d+)?)\s*(?:percent|%)\s+of\s+(\d+(?:\.\d+)?)$/.exec(clean);
    if (pct) {
      const a = Number(pct[1]);
      const b = Number(pct[2]);
      const res = Number(((a / 100) * b).toFixed(4));
      return `${a} percent of ${b} is ${res}.`;
    }
    const bin = /^(\d+(?:\.\d+)?)\s+(plus|add|minus|subtract|times|multiplied by|x|divided by|over)\s+(\d+(?:\.\d+)?)$/.exec(clean);
    if (bin) {
      const a = Number(bin[1]);
      const op = bin[2];
      const b = Number(bin[3]);
      let res;
      if (op === "plus" || op === "add") res = a + b;
      else if (op === "minus" || op === "subtract") res = a - b;
      else if (op === "times" || op === "multiplied by" || op === "x") res = a * b;
      else if (op === "divided by" || op === "over") {
        if (b === 0) return "You can't divide by zero.";
        res = a / b;
      }
      if (Number.isFinite(res)) {
        const rounded = Number.isInteger(res) ? res : Number(res.toFixed(3));
        return `${a} ${op} ${b} is ${rounded}.`;
      }
    }
    return null;
  }

  _setVoiceTimer(seconds, label) {
    const secs = Math.max(1, Math.min(86400, Math.round(seconds)));
    const id = crypto.randomBytes(4).toString("hex");
    const endsAt = Date.now() + secs * 1000;
    const handle = setTimeout(() => {
      this._activeTimers = this._activeTimers.filter((t) => t.id !== id);
      this._ringingTimer = { id, label: label || "Timer", startedAt: Date.now() };
      if (this._ringingClearHandle) clearTimeout(this._ringingClearHandle);
      this._ringingClearHandle = setTimeout(() => {
        this._ringingTimer = null;
        this._ringingClearHandle = null;
        this.onChange();
      }, 22000);
      this.onChange();
      this._playWakeChime();
      const msg = label ? `Reminder: ${label}.` : "Your timer is up!";
      this.speak(msg, true, false).catch(() => {});
    }, secs * 1000);
    this._activeTimers.push({ id, label: label || "", endsAt, handle });
    this.onChange();
  }

  _getAssistantName() {
    const first = String(this.settings.wakePhrase || "Hey Echo").split(",")[0].trim();
    const cleaned = first.replace(/^(?:hey|hi|ok|okay|hello)\s+/i, "").trim();
    return cleaned || "Echo";
  }

  _isPrivateOrLocalIp(ip) {
    if (!ip) return true;
    const clean = String(ip).replace(/^::ffff:/i, "");
    if (clean === "::1" || clean === "::" || clean === "0.0.0.0") return true;
    if (/^(fe80|fc|fd)/i.test(clean)) return true;
    const parts = clean.split(".").map(Number);
    if (parts.length === 4 && parts.every((n) => Number.isFinite(n) && n >= 0 && n <= 255)) {
      if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
      if (parts[0] === 169 && parts[1] === 254) return true;
      if (parts[0] === 192 && parts[1] === 168) return true;
      if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
      if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    }
    return false;
  }

  async _fetchPublicPageExcerpt(rawUrl) {
    try {
      const parsed = new URL(String(rawUrl || ""));
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
      const host = parsed.hostname.toLowerCase();
      if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return "";
      // Skip Google News redirect wrapper URLs & binary downloads
      if (host === "news.google.com" || /\.(pdf|zip|dmg|exe|png|jpg|jpeg|mp4|mp3)$/i.test(parsed.pathname)) return "";
      if (net.isIP(host) && this._isPrivateOrLocalIp(host)) return "";

      const resolved = await dns.promises.lookup(host, { all: true });
      if (!resolved.length || resolved.some((r) => this._isPrivateOrLocalIp(r.address))) return "";

      const resp = await fetch(parsed.toString(), {
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
          Accept: "text/html, text/plain"
        },
        redirect: "error",
        signal: AbortSignal.timeout(2400)
      });
      if (!resp.ok) return "";
      const ctype = String(resp.headers.get("content-type") || "").toLowerCase();
      if (!ctype.includes("text/html") && !ctype.includes("text/plain")) return "";

      const reader = resp.body && resp.body.getReader ? resp.body.getReader() : null;
      let html = "";
      if (reader) {
        const decoder = new TextDecoder("utf-8", { fatal: false });
        let total = 0;
        while (total < 160000) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          html += decoder.decode(value, { stream: true });
        }
        try { reader.cancel(); } catch (_e) { /* ignore */ }
      } else {
        html = (await resp.text()).slice(0, 160000);
      }

      const stripped = html
        .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form)[\s\S]*?<\/\1>/gi, " ");
      const metaDesc =
        /<meta[^>]+name=["']description["'][^>]+content=["']([^"']{20,300})["']/i.exec(stripped) ||
        /<meta[^>]+content=["']([^"']{20,300})["'][^>]+name=["']description["']/i.exec(stripped);
      const pMatches = stripped.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) || [];
      const paras = [];
      if (metaDesc && metaDesc[1]) {
        paras.push(decodeXmlEntities(metaDesc[1]));
      }
      for (const p of pMatches) {
        const txt = decodeXmlEntities(p);
        if (txt.length >= 45 && !/cookie|privacy policy|accept all|subscribe now|sign in/i.test(txt)) {
          paras.push(txt);
          if (paras.join(" ").length >= 850) break;
        }
      }
      return paras.join(" ").slice(0, 900).trim();
    } catch (_e) {
      return "";
    }
  }

  _buildGroundedUserTurn(userText, webContext) {
    if (!webContext) return userText;
    const now = new Date();
    const dateStr = now.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
    return (
      `[LIVE INTERNET SEARCH RESULTS FETCHED RIGHT NOW — ${dateStr}]\n` +
      `${webContext}\n\n` +
      `Answer my question directly using the live internet results above in 1 to 2 natural spoken sentences (do NOT say you lack internet access — the live results are right above):\n` +
      `${userText}`
    );
  }

  _buildAiSystemPrompt(hasWebContext, compact = false) {
    const now = new Date();
    const dateStr = now.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
    const timeStr = now.toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" });
    const name = this._getAssistantName();
    if (compact) {
      return (
        `You are ${name}, a friendly British voice assistant. Date: ${dateStr}, ${timeStr}. ` +
        (hasWebContext
          ? "Use the attached live web results directly to answer. "
          : "Only state facts you know; never guess unknown brands or recent events. ") +
        "Reply in 1 to 2 brief spoken sentences (under 35 words). Plain text only, no markdown or lists."
      );
    }
    return (
      `You are ${name}, a knowledgeable, friendly British AI voice and research assistant. ` +
      `Current local date and time: ${dateStr}, ${timeStr}. ` +
      "You have live internet search integrated via Mac Deck Studio — when live web results are attached to the user's message, trust and use them to answer directly, and NEVER say you lack real-time internet access. " +
      "CRITICAL ACCURACY RULE: Only state facts you are genuinely certain of or that directly appear in the attached web results. " +
      "If no relevant web results are attached and you do not recognise a brand, name, or recent event, NEVER invent a pop band, movie, musical, or company — honestly say you couldn't find reliable information on it. " +
      "Keep every reply brief and conversational: 1 to 2 short spoken sentences (under 45 words) with natural punctuation. " +
      "Never use markdown, asterisks, bullet points, numbered lists, URLs, or emojis." +
      (hasWebContext ? "" : " No live web results matched this turn.")
    );
  }

  _repairQueryEntities(raw) {
    return String(raw || "")
      .replace(/\b(?:one kinetic|one kinetics|land kind six|lung kind six|lan kinetics|land kinetics|lan kinetic)\b/gi, "LanKinetix")
      .replace(/\b(?:a s a i)\b/gi, "Affinity Smart AI");
  }

  _extractKeywords(text) {
    const stop = new Set([
      "what", "whats", "can", "you", "tell", "about", "the", "for", "how", "who", "why", "where", "when",
      "does", "did", "are", "was", "were", "with", "from", "into", "that", "this", "these", "those",
      "please", "could", "would", "should", "research", "look", "find", "out", "check", "online",
      "search", "web", "latest", "recent", "current", "today", "now", "news", "info", "information",
      "know", "give", "some", "more", "spell", "spelt", "called", "named", "mean", "means"
    ]);
    return normalizeSpeech(text)
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !stop.has(w));
  }

  _isSnippetRelevant(queryKeywords, title, text) {
    if (!queryKeywords.length) return true;
    const hay = normalizeSpeech((title || "") + " " + (text || ""));
    if (!hay) return false;
    const hayWords = hay.split(/\s+/);
    let hits = 0;
    for (const kw of queryKeywords) {
      if (hay.includes(kw)) {
        hits += 1;
        continue;
      }
      if (kw.length >= 5 && hayWords.some((hw) => hw.length >= 5 && fuzzySimilarity(kw, hw) >= 0.84)) {
        hits += 1;
      }
    }
    // Single-entity query (e.g. "lankinetix") MUST match that entity; multi-word needs >= 50% match
    const needed = queryKeywords.length === 1 ? 1 : Math.max(1, Math.ceil(queryKeywords.length * 0.5));
    return hits >= needed;
  }

  _shouldRunWebResearch(userText) {
    if (!this.settings.aiWebSearchEnabled) return false;
    const norm = normalizeSpeech(userText);
    if (!norm || norm.length < 4) return false;
    if (/^(hello|hi|hey|good morning|good afternoon|good evening|thanks|thank you|cheers|tell me a joke|another joke|how are you|who are you|nice|cool|awesome|great|okay|ok|yes|no|sure)$/.test(norm)) {
      return false;
    }
    // Only spend network + prompt budget on factual lookups, entities, or live/recent queries
    return /\b(research|look up|search|find out|check online|latest|today|tonight|now|current|currently|recent|news|price|cost|score|winner|won|stock|crypto|bitcoin|election|release|released|happened|update|2024|2025|2026|who is|who was|what is|what are|where is|when is|when did|tell me about|lankinetix|affinity)\b/i.test(norm);
  }

  async _fetchWebResearchContext(rawQuery, maxChars = 1400) {
    const repaired = this._repairQueryEntities(rawQuery);
    const q = String(repaired || "")
      .replace(/^(?:please|can you|could you|would you|what can you tell me about|what do you know about|tell me about|research|look up|find out about|find out|check online for|check online|search online for|search the web for)\s+/i, "")
      .replace(/\b(?:spell|spelt)\s+[a-z\s]{2,20}$/i, "")
      .trim();
    if (!q || q.length < 2) return { context: "", topUrl: "" };

    const queryKeywords = this._extractKeywords(q);
    const snippets = [];
    let topUrl = "https://www.google.com/search?q=" + encodeURIComponent(q);

    const fetchBingRss = async () => {
      const url = `https://www.bing.com/search?q=${encodeURIComponent(q)}&format=rss`;
      const resp = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(1800)
      });
      if (!resp.ok) return [];
      const xml = await resp.text();
      const items = xml.split(/<item>/i).slice(1, 5);
      const out = [];
      for (const item of items) {
        const tm = /<title>([\s\S]*?)<\/title>/i.exec(item);
        const dm = /<description>([\s\S]*?)<\/description>/i.exec(item);
        const lm = /<link>([\s\S]*?)<\/link>/i.exec(item);
        const title = tm ? decodeXmlEntities(tm[1]) : "";
        const desc = dm ? decodeXmlEntities(dm[1]) : "";
        const link = lm ? decodeXmlEntities(lm[1]) : "";
        if ((title || desc) && this._isSnippetRelevant(queryKeywords, title, desc)) {
          out.push({ text: `[Web: ${title}] ${desc}`.slice(0, 260), url: link });
          if (out.length >= 2) break;
        }
      }
      return out;
    };

    const fetchNews = async () => {
      const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-GB&gl=GB&ceid=GB:en`;
      const resp = await fetch(url, { signal: AbortSignal.timeout(1800) });
      if (!resp.ok) return [];
      const xml = await resp.text();
      const items = xml.split(/<item>/i).slice(1, 5);
      const out = [];
      for (const item of items) {
        const tm = /<title>([\s\S]*?)<\/title>/i.exec(item);
        const dm = /<pubDate>([\s\S]*?)<\/pubDate>/i.exec(item);
        const lm = /<link>([\s\S]*?)<\/link>/i.exec(item);
        const title = tm ? decodeXmlEntities(tm[1]) : "";
        const date = dm ? decodeXmlEntities(dm[1]).replace(/\s+\d\d:\d\d:\d\d.*$/, "") : "";
        const link = lm ? decodeXmlEntities(lm[1]) : "";
        if (title && this._isSnippetRelevant(queryKeywords, title, "")) {
          out.push({ text: `[News ${date}] ${title}`, url: link });
          if (out.length >= 2) break;
        }
      }
      return out;
    };

    const fetchWiki = async () => {
      const searchUrl =
        "https://en.wikipedia.org/w/api.php?action=query&list=search&srlimit=3&utf8=1&format=json&srsearch=" +
        encodeURIComponent(q);
      const sResp = await fetch(searchUrl, {
        headers: { "User-Agent": "MacDeckStudio/2.1.0" },
        signal: AbortSignal.timeout(1800)
      });
      if (!sResp.ok) return [];
      const sData = await sResp.json();
      const hits = Array.isArray(sData && sData.query && sData.query.search) ? sData.query.search : [];
      for (const hit of hits) {
        const title = String((hit && hit.title) || "");
        const snip = decodeXmlEntities((hit && hit.snippet) || "");
        if (!title || !this._isSnippetRelevant(queryKeywords, title, snip)) continue;
        const pageUrl = "https://en.wikipedia.org/wiki/" + encodeURIComponent(title.replace(/\s+/g, "_"));
        try {
          const sumResp = await fetch(
            "https://en.wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(title.replace(/\s+/g, "_")),
            { headers: { "User-Agent": "MacDeckStudio/2.1.0" }, signal: AbortSignal.timeout(1400) }
          );
          if (sumResp.ok) {
            const sumData = await sumResp.json();
            const ext = String((sumData && sumData.extract) || "").replace(/\s+/g, " ").trim().slice(0, 300);
            if (ext && this._isSnippetRelevant(queryKeywords, title, ext)) {
              return [{ text: `[Wikipedia: ${title}] ${ext}`, url: pageUrl }];
            }
          }
        } catch (_e) { /* fallback */ }
        if (snip) return [{ text: `[Wikipedia: ${title}] ${snip}`, url: pageUrl }];
      }
      return [];
    };

    const fetchDdg = async () => {
      const url = "https://api.duckduckgo.com/?format=json&no_html=1&skip_disambig=1&q=" + encodeURIComponent(q);
      const resp = await fetch(url, { signal: AbortSignal.timeout(1600) });
      if (!resp.ok) return [];
      const d = await resp.json();
      if (d && d.AbstractText && this._isSnippetRelevant(queryKeywords, d.Heading || "", d.AbstractText)) {
        return [{ text: `[Web Summary] ${String(d.AbstractText).slice(0, 280)}`, url: String(d.AbstractURL || "") }];
      }
      if (d && d.Answer) {
        return [{ text: `[Instant Answer] ${String(d.Answer).slice(0, 200)}`, url: "" }];
      }
      return [];
    };

    const settled = await Promise.allSettled([fetchBingRss(), fetchWiki(), fetchDdg(), fetchNews()]);
    const bingItems = settled[0].status === "fulfilled" ? settled[0].value : [];
    const wikiItems = settled[1].status === "fulfilled" ? settled[1].value : [];
    const ddgItems = settled[2].status === "fulfilled" ? settled[2].value : [];
    const newsItems = settled[3].status === "fulfilled" ? settled[3].value : [];

    const wantsRecent = /\b(latest|today|now|current|price|cost|news|recent|2025|2026|score|winner|stock|crypto|bitcoin|election|release)\b/i.test(q);
    const ordered = wantsRecent
      ? [...newsItems.slice(0, 2), ...bingItems.slice(0, 2), ...ddgItems.slice(0, 1), ...wikiItems.slice(0, 1)]
      : [...bingItems.slice(0, 2), ...ddgItems.slice(0, 1), ...wikiItems.slice(0, 1), ...newsItems.slice(0, 2)];

    for (const item of ordered) {
      if (item && item.text) {
        snippets.push(item.text);
        if (item.url && /^https?:\/\//i.test(item.url) && topUrl.includes("google.com/search")) {
          topUrl = item.url;
        }
      }
    }

    // Only crawl the top webpage when snippets are thin (saves 2-3s on normal queries)
    if (snippets.join("\n").length < 180) {
      const directCandidate = ordered.find(
        (it) => it && it.url && /^https?:\/\//i.test(it.url) && !/news\.google\.com/i.test(it.url) && !/wikipedia\.org/i.test(it.url)
      );
      if (directCandidate) {
        const pageExcerpt = await this._fetchPublicPageExcerpt(directCandidate.url);
        if (pageExcerpt && this._isSnippetRelevant(queryKeywords, "", pageExcerpt)) {
          snippets.unshift(`[Page Excerpt: ${new URL(directCandidate.url).hostname}] ${pageExcerpt}`);
        }
      }
    }

    const context = snippets.join("\n").slice(0, maxChars);
    return { context, topUrl };
  }

  _cleanSpokenAiText(raw) {
    return String(raw || "")
      .replace(/[*_`#>-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 440);
  }

  _recordChatTurn(userText, answer) {
    this._chatHistory.push({ role: "user", content: userText }, { role: "assistant", content: answer });
    if (this._chatHistory.length > 20) {
      this._chatHistory = this._chatHistory.slice(-20);
    }
  }

  async _askGemini(userText, webContext) {
    const key = this.settings.geminiApiKey;
    if (!key) return { ok: false, error: "Add your Gemini API key in Voice Settings to chat with Gemini." };
    const model = this.settings.aiModel || "gemini-2.5-flash";
    const groundedUser = this._buildGroundedUserTurn(userText, webContext);
    const contents = [
      ...this._chatHistory.slice(-12).map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }]
      })),
      { role: "user", parts: [{ text: groundedUser }] }
    ];
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": key
          },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: this._buildAiSystemPrompt(Boolean(webContext)) }] },
            contents,
            generationConfig: {
              maxOutputTokens: 130,
              temperature: 0.6,
              thinkingConfig: { thinkingBudget: 0 }
            }
          }),
          signal: AbortSignal.timeout(9000)
        }
      );
      if (!resp.ok) {
        if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
          return { ok: false, error: "Gemini API key was rejected. Check it in Voice Settings." };
        }
        return { ok: false, error: null };
      }
      const data = await resp.json();
      const parts = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
      const text = this._cleanSpokenAiText(Array.isArray(parts) ? parts.map((p) => p.text || "").join(" ") : "");
      if (!text) return { ok: false, error: null };
      this._recordChatTurn(userText, text);
      return { ok: true, text, label: webContext ? "Gemini + Web" : "Gemini" };
    } catch (_e) {
      return { ok: false, error: null };
    }
  }

  async _askOpenAiCompat(endpoint, apiKey, model, label, userText, webContext) {
    if (!apiKey) return { ok: false, error: `Add your ${label} API key in Voice Settings to enable AI chat.` };
    const groundedUser = this._buildGroundedUserTurn(userText, webContext);
    const messages = [
      { role: "system", content: this._buildAiSystemPrompt(Boolean(webContext)) },
      ...this._chatHistory.slice(-12),
      { role: "user", content: groundedUser }
    ];
    try {
      const resp = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + apiKey
        },
        body: JSON.stringify({
          model,
          messages,
          max_tokens: 130,
          temperature: 0.6
        }),
        signal: AbortSignal.timeout(9000)
      });
      if (!resp.ok) {
        if (resp.status === 401 || resp.status === 403) {
          return { ok: false, error: `${label} API key was rejected. Check it in Voice Settings.` };
        }
        return { ok: false, error: null };
      }
      const data = await resp.json();
      const raw = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      const text = this._cleanSpokenAiText(raw);
      if (!text) return { ok: false, error: null };
      this._recordChatTurn(userText, text);
      return { ok: true, text, label: webContext ? `${label} + Web` : label };
    } catch (_e) {
      return { ok: false, error: null };
    }
  }

  _localOllamaJson(reqPath, method, payloadObj, timeoutMs) {
    return new Promise((resolve, reject) => {
      const bodyStr = payloadObj ? JSON.stringify(payloadObj) : null;
      const headers = { Accept: "application/json" };
      if (bodyStr !== null) {
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] = String(Buffer.byteLength(bodyStr, "utf8"));
      }
      const req = http.request(
        { host: "127.0.0.1", port: 11434, path: reqPath, method, headers, timeout: timeoutMs },
        (res) => {
          const chunks = [];
          let total = 0;
          res.on("data", (c) => {
            total += c.length;
            if (total <= 2 * 1024 * 1024) chunks.push(c);
          });
          res.on("end", () => {
            const raw = Buffer.concat(chunks).toString("utf8");
            let json = null;
            try {
              json = JSON.parse(raw);
            } catch (_e) { /* non-json */ }
            resolve({ status: res.statusCode || 0, json, raw });
          });
        }
      );
      req.on("timeout", () => {
        req.destroy(new Error("timeout"));
      });
      req.on("error", (err) => reject(err));
      if (bodyStr !== null) req.write(bodyStr);
      req.end();
    });
  }

  async _resolveLocalOllamaModel() {
    if (this.settings.aiModel) return this.settings.aiModel;
    if (this._cachedOllamaModel) return this._cachedOllamaModel;
    const tagsResp = await this._localOllamaJson("/api/tags", "GET", null, 3000);
    if (tagsResp.status < 200 || tagsResp.status >= 300) return "";
    const tagsData = tagsResp.json;
    const models = Array.isArray(tagsData && tagsData.models) ? tagsData.models : [];
    if (!models.length) return "";
    // Prefer smallest installed model for fastest voice replies on CPU
    models.sort((a, b) => (Number(a.size) || Infinity) - (Number(b.size) || Infinity));
    this._cachedOllamaModel = String(models[0].name || "");
    return this._cachedOllamaModel;
  }

  _prewarmLocalOllama() {
    if ((this.settings.aiProvider || "off") !== "ollama") return;
    this._resolveLocalOllamaModel()
      .then((model) => {
        if (!model) return;
        return this._localOllamaJson("/api/chat", "POST", { model, keep_alive: "30m", messages: [] }, 10000);
      })
      .catch(() => {});
  }

  async _askLocalOllama(userText, webContext) {
    try {
      const modelName = await this._resolveLocalOllamaModel();
      if (!modelName) {
        return { ok: false, error: "No local Ollama models found on port 11434." };
      }

      const groundedUser = this._buildGroundedUserTurn(userText, webContext);
      const messages = [
        { role: "system", content: this._buildAiSystemPrompt(Boolean(webContext), true) },
        ...this._chatHistory.slice(-4),
        { role: "user", content: groundedUser }
      ];
      const chatResp = await this._localOllamaJson(
        "/api/chat",
        "POST",
        {
          model: modelName,
          stream: false,
          keep_alive: "30m",
          options: { num_predict: 64, num_ctx: 1024, temperature: 0.5 },
          messages
        },
        32000
      );
      if (chatResp.status < 200 || chatResp.status >= 300) {
        return { ok: false, error: `Local Ollama returned status ${chatResp.status}.` };
      }
      const chatData = chatResp.json;
      const text = this._cleanSpokenAiText(chatData && chatData.message && chatData.message.content);
      if (!text) return { ok: false, error: "Local Ollama returned an empty reply." };
      this._recordChatTurn(userText, text);
      return { ok: true, text, label: webContext ? `Ollama + Web (${modelName})` : `Ollama (${modelName})` };
    } catch (err) {
      const msg = err && err.message === "timeout"
        ? "Local Ollama took too long to reply. Try asking again in a moment."
        : "I couldn't reach local Ollama on port 11434. Make sure Ollama is running.";
      return { ok: false, error: msg };
    }
  }

  async _askAiBrain(userText) {
    const provider = this.settings.aiProvider || "off";
    if (provider === "off") return null;

    let webContext = "";
    if (this._shouldRunWebResearch(userText)) {
      const maxChars = provider === "ollama" ? 480 : 1400;
      const research = await this._fetchWebResearchContext(userText, maxChars);
      webContext = research.context || "";
      if (research.topUrl) {
        this._lastResearchUrl = research.topUrl;
      }
    }

    if (provider === "gemini") return this._askGemini(userText, webContext);
    if (provider === "groq") {
      return this._askOpenAiCompat(
        "https://api.groq.com/openai/v1/chat/completions",
        this.settings.groqApiKey,
        this.settings.aiModel || "llama-3.3-70b-versatile",
        "Groq",
        userText,
        webContext
      );
    }
    if (provider === "openai") {
      return this._askOpenAiCompat(
        "https://api.openai.com/v1/chat/completions",
        this.settings.openaiApiKey,
        this.settings.aiModel || "gpt-4o-mini",
        "OpenAI",
        userText,
        webContext
      );
    }
    if (provider === "ollama") return this._askLocalOllama(userText, webContext);
    return null;
  }

  async _tryExecuteCandidate(rawCandidate) {
    const rawNorm = normalizeSpeech(rawCandidate);
    const cmd = stripPoliteFillers(rawNorm);
    if (!cmd) return null;

    if (/^(stay listening|keep listening|always listen|conversation mode|continuous listening|continuous mode)$/.test(cmd)) {
      if (this.settings.conversationMode !== "always") {
        this.settings.conversationMode = "always";
        try {
          fs.writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2) + "\n", { mode: 0o600 });
        } catch (_e) { /* ignore */ }
      }
      return {
        reply: "Sure, I'll stay listening. Just say go to sleep whenever you want me to pause.",
        actionSummary: "Always-On Conversation enabled",
        keepAwake: true
      };
    }

    if (/^(go to sleep|sleep|stop listening|standby|wake word mode|thats all|that is all|im done|i am done|all done|goodbye|bye|bye echo|see you later)$/.test(cmd) ||
        /^(thanks|thank you|cheers)\s+(thats all|im done|bye|goodbye)$/.test(rawNorm)) {
      if (this.settings.conversationMode === "always") {
        this.settings.conversationMode = "followup";
        try {
          fs.writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2) + "\n", { mode: 0o600 });
        } catch (_e) { /* ignore */ }
      }
      const wake = this.settings.wakePhrase.split(",")[0].trim() || "Hey Echo";
      return {
        reply: `Anytime. Just say ${wake} when you need me.`,
        actionSummary: "Returned to standby",
        keepAwake: false
      };
    }

    if (/^(never mind|nevermind|cancel|forget it|nothing)$/.test(cmd)) {
      return { reply: "No problem.", actionSummary: "Cancelled", keepAwake: null };
    }

    if (/^(how are you|how are you doing|hows it going|how is it going|whats up|what is up)$/.test(cmd)) {
      return {
        reply: "Doing great, thanks! What can I open or do for you?",
        actionSummary: "Chitchat",
        keepAwake: true
      };
    }

    if (/(do you have|have you got|are you connected to).*(internet|web|online)/.test(cmd)) {
      const online = this.settings.aiWebSearchEnabled !== false;
      return {
        reply: online
          ? "Yes, I have live web search enabled through Mac Deck Studio. What would you like me to look up?"
          : "Web search is currently switched off in Voice Settings, though I can still check weather, BBC news, and control your Mac.",
        actionSummary: "Internet status",
        keepAwake: true
      };
    }

    if (/^(what can you do|who are you|help|help me)$/.test(cmd)) {
      return {
        reply: "I can check the live status of your apps, websites, servers, and Mac and display a status page on your Echo, check weather and BBC news, set timers, and control your Mac. What would you like?",
        actionSummary: "Help",
        keepAwake: true
      };
    }

    const statusReply = await this._tryStatusVoiceCommand(cmd);
    if (statusReply) {
      return statusReply;
    }

    if (/\b(weather|forecast|temperature|going to rain|raining outside|how cold is it|how warm is it|how hot is it)\b/.test(cmd)) {
      const cityMatch = /\b(?:in|for|at)\s+([a-z][a-z\s]{1,32})$/i.exec(
        cmd.replace(/\b(today|tomorrow|outside|right now|like|please)\b/gi, "").trim()
      );
      const city = cityMatch ? cityMatch[1].trim() : "";
      const weatherReply = await this._fetchWeatherReply(city);
      return {
        reply: weatherReply,
        actionSummary: city ? `Weather (${city})` : "Local Weather",
        keepAwake: null
      };
    }

    if (/\b(news|headlines|bbc news|tech news|world news|business news|sports? news)\b/.test(cmd) &&
        !/^(open|launch)\s+/.test(cmd)) {
      const newsReply = await this._fetchNewsReply(cmd);
      return {
        reply: newsReply,
        actionSummary: "BBC News Headlines",
        keepAwake: null
      };
    }

    if (/^(cancel|stop|clear)\s+(the\s+|my\s+|all\s+)?timers?$/.test(cmd)) {
      const n = this._activeTimers.length;
      for (const t of this._activeTimers) clearTimeout(t.handle);
      this._activeTimers = [];
      return {
        reply: n > 0 ? `Cancelled ${n === 1 ? "your timer" : n + " timers"}.` : "You don't have any active timers.",
        actionSummary: "Cancelled timers",
        keepAwake: null
      };
    }

    if (/(how long left|time left on|check (my |the )?timer)/.test(cmd)) {
      if (!this._activeTimers.length) {
        return { reply: "You don't have any active timers.", actionSummary: "No active timer", keepAwake: null };
      }
      const next = this._activeTimers[0];
      const remSec = Math.max(1, Math.round((next.endsAt - Date.now()) / 1000));
      const mins = Math.floor(remSec / 60);
      const secs = remSec % 60;
      const parts = [];
      if (mins > 0) parts.push(`${mins} minute${mins === 1 ? "" : "s"}`);
      if (secs > 0) parts.push(`${secs} second${secs === 1 ? "" : "s"}`);
      return { reply: `You have ${parts.join(" and ")} left.`, actionSummary: "Timer status", keepAwake: null };
    }

    const timerMatch = /(?:set (?:a )?timer for|timer for|set a|remind me in)\s+(\d+)\s+(second|seconds|minute|minutes|hour|hours)(?:\s+(?:timer|to\s+(.+)))?$/.exec(cmd);
    if (timerMatch) {
      const amount = Number.parseInt(timerMatch[1], 10);
      const unit = timerMatch[2];
      const label = (timerMatch[3] || "").trim();
      const mult = unit.startsWith("hour") ? 3600 : (unit.startsWith("min") ? 60 : 1);
      if (amount > 0) {
        this._setVoiceTimer(amount * mult, label);
        const desc = `${amount} ${unit}`;
        return {
          reply: label ? `Okay, I'll remind you to ${label} in ${desc}.` : `Timer set for ${desc}.`,
          actionSummary: `Timer (${desc})`,
          keepAwake: null
        };
      }
    }

    const mathReply = this._tryQuickMath(cmd);
    if (mathReply) {
      return { reply: mathReply, actionSummary: "Quick Math", keepAwake: null };
    }

    if (/^(hello|hi|hey|are you there|good morning|good afternoon|good evening)$/.test(cmd)) {
      return {
        reply: "Hello! I'm listening — what would you like to do?",
        actionSummary: "Greeting",
        keepAwake: true
      };
    }

    if (/^(thank you|thanks|cheers)$/.test(rawNorm)) {
      return { reply: "You're welcome! Anything else?", actionSummary: "Ack", keepAwake: null };
    }

    if (/(what time is it|whats the time|tell me the time|more time is it|what time|^time$)/.test(cmd)) {
      const now = new Date();
      const timeStr = now.toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" });
      return { reply: "It is " + timeStr + ".", actionSummary: "Spoke time (" + timeStr + ")", keepAwake: null };
    }

    if (/(whats the date|what day is it|todays date|^date$)/.test(cmd)) {
      const now = new Date();
      const dateStr = now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
      return { reply: "Today is " + dateStr + ".", actionSummary: "Spoke date", keepAwake: null };
    }

    if (/(system stats|cpu usage|how is my mac|hows my mac|^stats$)/.test(cmd)) {
      const stats = this.bridge._computeSystemStats();
      return {
        reply: `CPU is at ${stats.cpuPct} percent, and memory is at ${stats.ramPct} percent.`,
        actionSummary: `Stats (CPU ${stats.cpuPct}%, RAM ${stats.ramPct}%)`,
        keepAwake: null
      };
    }

    if (/^(type|dictate|write)\s+(.+)$/.test(cmd)) {
      const textToType = cmd.replace(/^(type|dictate|write)\s+/i, "").trim();
      const res = await this.bridge._execSnippet({ text: textToType, pressEnter: false });
      return {
        reply: res.ok ? "Typed." : "Please grant Accessibility permission for typing.",
        actionSummary: res.ok ? "Dictated text" : "Accessibility needed",
        keepAwake: null
      };
    }

    if (/^(open the source|open that source|open that link|open that page|show me the source|open the article|open search results)$/.test(cmd)) {
      if (this._lastResearchUrl && /^https?:\/\//i.test(this._lastResearchUrl)) {
        execFile("/usr/bin/open", [this._lastResearchUrl], () => {});
        return { reply: "Opening that source in your browser.", actionSummary: "Opened research source", keepAwake: null };
      }
      return { reply: "I haven't looked up a source yet.", actionSummary: "No source URL", keepAwake: null };
    }

    if (/^(google|search google for|search google)\s+(.+)$/.test(cmd) ||
        ((this.settings.aiProvider || "off") === "off" && /^(search for|search|look up)\s+(.+)$/.test(cmd))) {
      const query = cmd.replace(/^(search google for|search google|search for|search|google|look up)\s+/i, "").trim();
      const searchUrl = "https://www.google.com/search?q=" + encodeURIComponent(query);
      this._lastResearchUrl = searchUrl;
      execFile("/usr/bin/open", [searchUrl], () => {});
      return { reply: "Searching Google for " + query + ".", actionSummary: "Web search: " + query, keepAwake: null };
    }

    if (/^(set )?(the )?volume( to)? (\d{1,3})(\s*percent)?$/.test(cmd)) {
      const m = /^(set )?(the )?volume( to)? (\d{1,3})/.exec(cmd);
      const lvl = Math.max(0, Math.min(100, Number.parseInt(m[4], 10)));
      execFile("/usr/bin/osascript", ["-e", `set volume output muted false\nset volume output volume ${lvl}`], () => {});
      return { reply: `Volume set to ${lvl} percent.`, actionSummary: `Volume ${lvl}%`, keepAwake: null };
    }

    if (/\b(mute|unmute)\b/.test(cmd) && !/\b(open|launch|search|type)\b/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "mute" }, this.bridge.config.default_page);
      return { reply: "Toggled mute.", actionSummary: "Mute toggled", keepAwake: null };
    }

    if (/\b(volume up|louder|turn (it|the volume|volume|sound|the sound) up|increase (the )?volume|make it louder)\b/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "vol_up" }, this.bridge.config.default_page);
      return { reply: "Volume up.", actionSummary: "Volume up", keepAwake: null };
    }

    if (/\b(volume down|quieter|too loud|turn (it|the volume|volume|sound|the sound) down|decrease (the )?volume|lower (the )?volume|make it quieter)\b/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "vol_down" }, this.bridge.config.default_page);
      return { reply: "Volume down.", actionSummary: "Volume down", keepAwake: null };
    }

    if (/^(play|pause|play music|pause music|stop music|resume music|play pause|pause it|play it|pause the music|resume playback)$/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "play_pause" }, this.bridge.config.default_page);
      return { reply: "Toggled playback.", actionSummary: "Play / Pause", keepAwake: null };
    }

    if (/^(next|next track|next song|skip|skip track|skip song|skip this|skip this song|skip this track)$/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "next" }, this.bridge.config.default_page);
      return { reply: "Next track.", actionSummary: "Next track", keepAwake: null };
    }

    if (/^(previous|previous track|previous song|last song|go back a track|previous one)$/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "prev" }, this.bridge.config.default_page);
      return { reply: "Previous track.", actionSummary: "Previous track", keepAwake: null };
    }

    if (/^(screenshot|take a screenshot|capture screen)$/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "screenshot" }, this.bridge.config.default_page);
      return { reply: "Opening screenshot tool.", actionSummary: "Screenshot tool", keepAwake: null };
    }

    if (/^(mission control|show windows|all windows)$/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "mission_control" }, this.bridge.config.default_page);
      return { reply: "Opening Mission Control.", actionSummary: "Mission Control", keepAwake: null };
    }

    if (/^(sleep display|sleep screen|turn off screen|turn off the screen|display sleep)$/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "sleep_display" }, this.bridge.config.default_page);
      return { reply: "Putting display to sleep.", actionSummary: "Sleep display", keepAwake: null };
    }

    if (/^(switch to|go to|show me|show|open page|take me to)\s+(.+)$/.test(cmd) || /^(go home|back home|go back home|all pages|show pages)$/.test(cmd)) {
      const targetRaw = /^(go home|back home|go back home)$/.test(cmd)
        ? this.bridge.config.default_page
        : (/^(all pages|show pages)$/.test(cmd) ? "__pages__" : cmd.replace(/^(switch to|go to|show me|show|open page|take me to)\s+/, ""));
      const pageTarget = this._findMatchingPage(targetRaw);
      if (pageTarget) {
        this.bridge.broadcastDeckUpdate(pageTarget);
        return {
          reply: pageTarget === PAGES_MENU_ID ? "Showing all pages." : `Switched deck to ${pageTarget}.`,
          actionSummary: "Deck -> " + pageTarget,
          keepAwake: null
        };
      }
    }

    if (/^(run shortcut|shortcut)\s+(.+)$/.test(cmd)) {
      const scQuery = cmd.replace(/^(run shortcut|shortcut)\s+/, "").trim();
      const shortcuts = await listMacShortcuts();
      const matchedSc = shortcuts.find((s) => normalizeSpeech(s) === scQuery) ||
        shortcuts.find((s) => normalizeSpeech(s).includes(scQuery));
      if (matchedSc) {
        await this.bridge._execShortcut({ name: matchedSc });
        return { reply: `Running shortcut ${matchedSc}.`, actionSummary: "Shortcut: " + matchedSc, keepAwake: null };
      }
    }

    const strippedTarget = this._stripTargetPhrase(cmd);
    if (strippedTarget) {
      const tileMatch = this._findMatchingTile(strippedTarget);
      if (tileMatch) {
        const res = await this.bridge.executeAction(tileMatch.btn, tileMatch.pageName);
        if (res.nextPage && res.nextPage !== tileMatch.pageName) {
          this.bridge.broadcastDeckUpdate(res.nextPage);
        }
        return {
          reply: res.warning || `Opening ${tileMatch.btn.label}.`,
          actionSummary: `Tile: ${tileMatch.btn.label} (${tileMatch.pageName})`,
          keepAwake: null
        };
      }

      const matchedApp = this._findMatchingApp(strippedTarget);
      if (matchedApp) {
        const resolved = resolveAppPath(matchedApp);
        if (resolved) {
          execFile("/usr/bin/open", ["-a", resolved], () => {});
          const spoken = matchedApp.replace(/^Adobe\s+/i, "");
          return { reply: `Opening ${spoken}.`, actionSummary: "Opened " + matchedApp, keepAwake: null };
        }
      }

      const site = QUICK_SITES[strippedTarget];
      if (site) {
        execFile("/usr/bin/open", [site.url], () => {});
        return { reply: `Opening ${site.label}.`, actionSummary: "Opened " + site.label, keepAwake: null };
      }
    }

    // When no AI Chat Brain is enabled, fall back to instant Wikipedia summaries for "who is / what is" questions
    if ((this.settings.aiProvider || "off") === "off") {
      const wikiMatch = /^(?:who is|who was|what is|what are|tell me about)\s+(?:a\s+|an\s+|the\s+)?(.+)$/.exec(cmd);
      if (wikiMatch && wikiMatch[1].trim().length >= 2) {
        const summary = await this._fetchWikipediaSummary(wikiMatch[1].trim());
        if (summary) {
          return { reply: summary, actionSummary: "Fact: " + wikiMatch[1].trim(), keepAwake: null };
        }
      }
    }

    return null;
  }

  async executeVoiceCommand(rawCommand, alternatives = []) {
    this._clearTimers();
    const usedWake = this._turnUsedWakeWord;
    this._turnUsedWakeWord = false;

    const rawNorm = normalizeSpeech(rawCommand);
    const cmd = stripPoliteFillers(rawNorm);
    if (!cmd) {
      this._enterStandbyOrFollowup(null);
      return { ok: false, reply: "" };
    }

    this.lastHeard = rawCommand;
    const candidates = [rawCommand, ...(Array.isArray(alternatives) ? alternatives : [])];
    const seen = new Set();
    let matched = null;
    for (const cand of candidates) {
      const key = normalizeSpeech(cand);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      matched = await this._tryExecuteCandidate(cand);
      if (matched) break;
    }

    if (!matched && (this.settings.aiProvider || "off") !== "off") {
      // Ignore tiny 1-word accidental background mumbles in Follow-Up / Always-On mode before calling AI
      const inConversation = this.settings.conversationMode !== "wake_only" && !usedWake;
      const wordCount = cmd.split(/\s+/).filter(Boolean).length;
      if (inConversation && wordCount <= 1 && !/^(why|how|really|more|continue|again|wait|seriously)$/.test(cmd)) {
        this._enterStandbyOrFollowup(null);
        return { ok: false, reply: "", ignored: true };
      }
      const aiRes = await this._askAiBrain(rawCommand);
      if (aiRes && aiRes.ok && aiRes.text) {
        matched = { reply: aiRes.text, actionSummary: `AI Chat (${aiRes.label})`, keepAwake: true };
      } else if (aiRes && aiRes.error) {
        matched = { reply: aiRes.error, actionSummary: "AI Chat setup needed", keepAwake: false };
      }
    }

    if (!matched) {
      const inConversation = this.settings.conversationMode !== "wake_only" && !usedWake;
      const looksLikeIntent = /^(open|opened|launch|start|run|show|switch|go|visit|play|pause|mute|set|turn|search|type|dictate|what|who|how|tell|pull|bring)\b/.test(cmd);
      const wordCount = cmd.split(/\s+/).filter(Boolean).length;
      if (inConversation && !looksLikeIntent && wordCount <= 2) {
        this._enterStandbyOrFollowup(null);
        return { ok: false, reply: "", ignored: true };
      }

      const shortHeard = rawCommand.trim().slice(0, 40);
      const aiEnabled = (this.settings.aiProvider || "off") !== "off";
      matched = {
        reply: shortHeard
          ? (aiEnabled
            ? `I heard ${shortHeard}, but your AI Brain couldn't reply right now. Try again in a moment.`
            : `I heard ${shortHeard}. Enable an AI Chat Brain in Voice Settings to chat freely, or try a Mac command.`)
          : `Sorry, I didn't catch that.`,
        actionSummary: "Unrecognized: " + rawCommand,
        keepAwake: null
      };
    }

    this.lastAction = matched.actionSummary;
    if (this.bridge) {
      this.bridge.lastEvent = "Voice: " + matched.actionSummary;
      this.bridge.onChange();
    }
    this.onChange();
    await this.speak(matched.reply, false, matched.keepAwake);
    return { ok: true, reply: matched.reply, actionSummary: matched.actionSummary };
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
