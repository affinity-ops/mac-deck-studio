"use strict";

const crypto = require("crypto");
const { execFile, spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { URL } = require("url");
const { StatusMonitorService } = require("./status-monitor");
const { AddonManager, ADDON_ID_RE, ACTION_ID_RE } = require("./addon-manager");
const { encodeQrMatrix } = require("./qr-svg");
const { HA_ENTITY_RE } = require("./home-assistant-client");

const WEB_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const ALLOWED_SLIDER_TARGETS = new Set([
  "mac_volume",
  "obs_volume",
  "ha_brightness",
  "elgato_brightness",
  "elgato_temp",
  "wled_brightness",
  "midi_cc"
]);
const JSON_PATH_RE = /^[a-zA-Z0-9_.\[\]-]{1,96}$/;

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_WS_PAYLOAD_BYTES = 65536;
const PAGES_MENU_ID = "__pages__";
const STATUS_PAGE_ID = "__status__";
const MAX_CUSTOM_ICON_BYTES = 5 * 1024 * 1024;

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const PAGE_NAME_RE = /^[a-zA-Z0-9_-]{1,32}$/;
const SYMBOL_NAME_RE = /^[a-zA-Z0-9._-]{1,64}$/;
const CUSTOM_ICON_RE = /^icon_[0-9a-f]{16}\.(png|jpe?g|webp|gif)$/i;
const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const EXTERNAL_SLOT_ID_RE = /^[a-zA-Z0-9._-]{1,48}$/;
const MAX_PUSH_BODY_BYTES = 65536;
const EXTERNAL_STATE_STALE_MS = 30000;

// Hardcoded macOS virtual key codes (HIToolbox/Events.h) — zero user strings reach AppleScript.
const MAC_KEY_CODES = {
  a: 0, s: 1, d: 2, f: 3, h: 4, g: 5, z: 6, x: 7, c: 8, v: 9, b: 11,
  q: 12, w: 13, e: 14, r: 15, y: 16, t: 17,
  "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "=": 24,
  "9": 25, "7": 26, "-": 27, "8": 28, "0": 29, "]": 30, o: 31,
  u: 32, "[": 33, i: 34, p: 35, return: 36, l: 37, j: 38, "'": 39,
  k: 40, ";": 41, "\\": 42, ",": 43, "/": 44, n: 45, m: 46, ".": 47,
  tab: 48, space: 49, "`": 50, delete: 51, escape: 53,
  f1: 122, f2: 120, f3: 99, f4: 118, f5: 96, f6: 97,
  f7: 98, f8: 100, f9: 101, f10: 109, f11: 103, f12: 111,
  home: 115, pageup: 116, end: 119, pagedown: 121,
  left: 123, right: 124, down: 125, up: 126
};

const MAC_MODIFIERS = {
  command: "command down",
  shift: "shift down",
  option: "option down",
  control: "control down"
};

const HOTKEY_PRESETS = [
  { label: "Mute Mic", key: "m", modifiers: ["command", "shift"], color: "#B91C1C", symbol: "mic.slash.fill" },
  { label: "Copy", key: "c", modifiers: ["command"], color: "#1A73E8", symbol: "doc.on.doc.fill" },
  { label: "Paste", key: "v", modifiers: ["command"], color: "#0F766E", symbol: "doc.on.clipboard.fill" },
  { label: "Undo", key: "z", modifiers: ["command"], color: "#334155", symbol: "arrow.uturn.backward" },
  { label: "Spotlight", key: "space", modifiers: ["command"], color: "#0A84FF", symbol: "magnifyingglass" },
  { label: "Close Tab", key: "w", modifiers: ["command"], color: "#475569", symbol: "xmark.circle.fill" },
  { label: "New Tab", key: "t", modifiers: ["command"], color: "#2563EB", symbol: "plus.square.fill" },
  { label: "Area Shot", key: "4", modifiers: ["command", "shift"], color: "#0284C7", symbol: "camera.fill" },
  { label: "Lock Mac", key: "q", modifiers: ["command", "control"], color: "#1E293B", symbol: "lock.fill" }
];

const LIVE_WIDGETS_META = [
  { widget: "clock", label: "Clock", color: "#1E293B", symbol: "clock.fill", description: "Live time & date (tap to refresh)" },
  { widget: "volume", label: "Volume", color: "#16A34A", symbol: "speaker.wave.3.fill", description: "Live volume % & mute state (tap to mute/unmute)" },
  { widget: "now_playing", label: "Now Playing", color: "#1DB954", symbol: "music.note", description: "Live Spotify / Apple Music track (tap to play/pause)" },
  { widget: "system_stats", label: "Mac Stats", color: "#2563EB", symbol: "cpu", description: "Live CPU & RAM usage (tap for Activity Monitor)" },
  { widget: "mic_mute", label: "Mac Mic", color: "#0F766E", symbol: "mic.fill", description: "Live Mac microphone mute state (tap to mute/unmute)" },
  { widget: "ollama_status", label: "Ollama AI", color: "#7C3AED", symbol: "sparkles", description: "Live local Ollama AI status & model count (tap to open)" },
  { widget: "dnd_status", label: "Focus / DND", color: "#4F46E5", symbol: "moon.fill", description: "Live Focus / Do Not Disturb indicator (tap to toggle)" },
  { widget: "weather", label: "Weather", color: "#0284C7", symbol: "cloud.sun.fill", description: "Live local temperature & conditions (tap to refresh)" },
  { widget: "runner_tps", label: "AI Speed", color: "#16A34A", symbol: "bolt.fill", description: "Live Ollama Tokens/Sec from Deck Runner (tap for dashboard)" },
  { widget: "runner_model", label: "AI Model", color: "#2563EB", symbol: "sparkles", description: "Currently loaded Ollama model & size (tap for dashboard)" },
  { widget: "runner_vram", label: "AI VRAM", color: "#0F766E", symbol: "cpu", description: "Unified Memory / VRAM load & thermal status" },
  { widget: "runner_status", label: "AI Control", color: "#1E293B", symbol: "stop.circle.fill", description: "Active AI pipeline status — turns red to Abort on tap" },
  { widget: "obs_status", label: "OBS Status", color: "#1E293B", symbol: "video.fill", description: "Live OBS Studio scene, recording & stream status (tap to refresh)" },
  { widget: "ha_entity", label: "Home Asst", color: "#0284C7", symbol: "lightbulb.fill", description: "Live Home Assistant entity state (tap to toggle)" },
  { widget: "caffeine_status", label: "Caffeine", color: "#D97706", symbol: "cup.and.saucer.fill", description: "Keep Mac Awake status (tap to toggle caffeinate)" },
  { widget: "pomodoro_status", label: "Focus Timer", color: "#DC2626", symbol: "clock.fill", description: "Live Pomodoro countdown (tap to start/pause 25m focus)" },
  { widget: "elgato_light", label: "Key Light", color: "#D97706", symbol: "lightbulb.fill", description: "Live Elgato Key Light state & brightness (tap to toggle)" },
  { widget: "external_slot", label: "Custom Live", color: "#475569", symbol: "antenna.radiowaves.left.and.right", description: "Custom live tile updated by local daemons or Smart Webhooks" }
];

const ALLOWED_LIVE_WIDGETS = new Set(LIVE_WIDGETS_META.map((w) => w.widget));
const ALLOWED_DECK_THEMES = new Set(["obsidian", "midnight", "carbon", "aurora"]);

const PAGE_MENU_COLORS = [
  "#0F766E", "#7C3AED", "#4F46E5", "#0A84FF",
  "#E86F00", "#16A34A", "#C96A4B", "#2563EB"
];

const ALLOWED_CORS_ORIGINS = new Set([
  "https://localhost",
  "http://localhost",
  "capacitor://localhost",
  "ionic://localhost"
]);

const ALLOWED_APP_ROOTS = [
  "/Applications",
  "/Applications/Utilities",
  "/System/Applications",
  "/System/Applications/Utilities",
  "/System/Library/CoreServices",
  "/System/Volumes/Preboot/Cryptexes/App/System/Applications"
];

const MEDIA_ACTIONS_META = [
  { cmd: "play_pause", label: "Play / Pause", symbol: "playpause.fill", color: "#16A34A" },
  { cmd: "prev", label: "Previous Track", symbol: "backward.fill", color: "#334155" },
  { cmd: "next", label: "Next Track", symbol: "forward.fill", color: "#334155" },
  { cmd: "vol_down", label: "Volume Down", symbol: "speaker.wave.1.fill", color: "#334155" },
  { cmd: "vol_up", label: "Volume Up", symbol: "speaker.wave.3.fill", color: "#334155" },
  { cmd: "mute", label: "Mute Toggle", symbol: "speaker.slash.fill", color: "#B91C1C" },
  { cmd: "mission_control", label: "Mission Control", symbol: "rectangle.3.group.fill", color: "#2563EB" },
  { cmd: "screenshot", label: "Screenshot Tool", symbol: "camera.fill", color: "#0284C7" },
  { cmd: "sleep_display", label: "Sleep Display", symbol: "moon.fill", color: "#1E293B" },
  { cmd: "ambient_clock", label: "Ambient Clock", symbol: "clock.fill", color: "#1E293B" },
  { cmd: "status_board", label: "Status Board", symbol: "cpu", color: "#0F766E" },
  { cmd: "voice_listen", label: "Push to Talk", symbol: "mic.fill", color: "#0A84FF" },
  { cmd: "voice_pause", label: "Pause Mic", symbol: "mic.slash.fill", color: "#D97706" },
  { cmd: "voice_stop", label: "Stop Speaking", symbol: "stop.circle.fill", color: "#DC2626" },
  { cmd: "sound_echo_chime", label: "Sound: Echo Chime", symbol: "bell.fill", color: "#5B4CE2" },
  { cmd: "sound_glass", label: "Sound: Glass", symbol: "waveform", color: "#0284C7" },
  { cmd: "sound_hero", label: "Sound: Hero", symbol: "waveform", color: "#16A34A" },
  { cmd: "sound_ping", label: "Sound: Ping", symbol: "waveform", color: "#0F766E" },
  { cmd: "sound_pop", label: "Sound: Pop", symbol: "waveform", color: "#D97706" },
  { cmd: "sound_funk", label: "Sound: Funk", symbol: "waveform", color: "#7C3AED" },
  { cmd: "sound_submarine", label: "Sound: Submarine", symbol: "waveform", color: "#334155" }
];

const CURATED_SYMBOLS = [
  "play.rectangle.fill", "music.note", "globe", "envelope.fill",
  "message.fill", "video.fill", "terminal.fill", "chevron.left.forwardslash.chevron.right",
  "paintbrush.fill", "camera.fill", "house.fill", "square.grid.2x2.fill",
  "folder.fill", "sparkles", "bolt.fill", "playpause.fill",
  "backward.fill", "forward.fill", "speaker.wave.3.fill", "speaker.wave.1.fill",
  "speaker.slash.fill", "mic.slash.fill", "rectangle.3.group.fill", "moon.fill",
  "lock.fill", "gearshape.fill", "keyboard", "command",
  "text.quote", "wand.and.stars", "square.stack.3d.up.fill", "magnifyingglass",
  "doc.on.doc.fill", "doc.on.clipboard.fill", "arrow.uturn.backward",
  "clock.fill", "cpu", "antenna.radiowaves.left.and.right", "paperplane.fill"
];

// Strictly hardcoded macOS commands; no user input ever reaches a shell.
const MEDIA_COMMANDS = {
  play_pause: [
    "/usr/bin/osascript",
    [
      "-e",
      'if application "Spotify" is running then\n' +
      '  tell application "Spotify" to playpause\n' +
      'else if application "Music" is running then\n' +
      '  tell application "Music" to playpause\n' +
      'else\n' +
      '  tell application "Spotify" to activate\n' +
      "end if"
    ]
  ],
  next: [
    "/usr/bin/osascript",
    [
      "-e",
      'if application "Spotify" is running then\n' +
      '  tell application "Spotify" to next track\n' +
      'else if application "Music" is running then\n' +
      '  tell application "Music" to next track\n' +
      "end if"
    ]
  ],
  prev: [
    "/usr/bin/osascript",
    [
      "-e",
      'if application "Spotify" is running then\n' +
      '  tell application "Spotify" to previous track\n' +
      'else if application "Music" is running then\n' +
      '  tell application "Music" to previous track\n' +
      "end if"
    ]
  ],
  mute: [
    "/usr/bin/osascript",
    ["-e", "set volume output muted (not (output muted of (get volume settings)))"]
  ],
  vol_up: [
    "/usr/bin/osascript",
    [
      "-e",
      "set curVol to output volume of (get volume settings)\n" +
      "set volume output muted false\n" +
      "set volume output volume (curVol + 8)"
    ]
  ],
  vol_down: [
    "/usr/bin/osascript",
    [
      "-e",
      "set curVol to output volume of (get volume settings)\n" +
      "set volume output volume (curVol - 8)"
    ]
  ],
  mission_control: ["/usr/bin/open", ["-a", "/System/Applications/Mission Control.app"]],
  screenshot: ["/usr/bin/open", ["-a", "/System/Applications/Utilities/Screenshot.app"]],
  sleep_display: ["/usr/bin/pmset", ["displaysleepnow"]],
  ambient_clock: null,
  status_board: null,
  voice_listen: null,
  voice_pause: null,
  voice_stop: null,
  sound_echo_chime: null,
  sound_glass: ["/usr/bin/afplay", ["/System/Library/Sounds/Glass.aiff"]],
  sound_hero: ["/usr/bin/afplay", ["/System/Library/Sounds/Hero.aiff"]],
  sound_ping: ["/usr/bin/afplay", ["/System/Library/Sounds/Ping.aiff"]],
  sound_pop: ["/usr/bin/afplay", ["/System/Library/Sounds/Pop.aiff"]],
  sound_funk: ["/usr/bin/afplay", ["/System/Library/Sounds/Funk.aiff"]],
  sound_submarine: ["/usr/bin/afplay", ["/System/Library/Sounds/Submarine.aiff"]]
};

class RateLimiter {
  constructor(maxEvents, windowMs) {
    this.maxEvents = maxEvents;
    this.windowMs = windowMs;
    this.buckets = new Map();
  }

  allow(key) {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = [];
      this.buckets.set(key, bucket);
    }
    while (bucket.length && bucket[0] < cutoff) {
      bucket.shift();
    }
    if (bucket.length >= this.maxEvents) {
      return false;
    }
    bucket.push(now);
    return true;
  }
}

function getLocalLanIp() {
  const ifaces = os.networkInterfaces();
  const preferred = ["en1", "en0"];
  for (const name of preferred) {
    for (const info of ifaces[name] || []) {
      if (info.family === "IPv4" && !info.internal) {
        return info.address;
      }
    }
  }
  for (const list of Object.values(ifaces)) {
    for (const info of list || []) {
      if (info.family === "IPv4" && !info.internal) {
        return info.address;
      }
    }
  }
  return "127.0.0.1";
}

function findAdbBinary() {
  const candidates = [
    "/usr/local/bin/adb",
    "/opt/homebrew/bin/adb",
    path.join(os.homedir(), "Library", "Android", "sdk", "platform-tools", "adb")
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
    } catch (_e) {
      // Ignore
    }
  }
  return null;
}

function isWithinAnyRoot(candidateReal, roots) {
  for (const root of roots) {
    try {
      const rootReal = fs.realpathSync(root);
      if (candidateReal.startsWith(rootReal.replace(/\/+$/, "") + path.sep)) {
        return true;
      }
    } catch (_e) {
      // Ignore missing root
    }
  }
  return false;
}

function resolveAppPath(rawAppName) {
  if (typeof rawAppName !== "string" || !rawAppName.trim()) return null;
  const safeName = path.basename(rawAppName.trim());
  if (!safeName || safeName === "." || safeName === ".." || safeName.includes("/") || safeName.includes("\\")) {
    return null;
  }
  const bundleName = safeName.endsWith(".app") ? safeName : safeName + ".app";

  for (const root of ALLOWED_APP_ROOTS) {
    try {
      const rootReal = fs.realpathSync(root);
      const candidate = path.join(rootReal, bundleName);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
        const candReal = fs.realpathSync(candidate);
        if (isWithinAnyRoot(candReal, ALLOWED_APP_ROOTS)) {
          return candReal;
        }
      }
    } catch (_e) {
      // Continue searching
    }
  }

  try {
    const appsReal = fs.realpathSync("/Applications");
    for (const entry of fs.readdirSync(appsReal)) {
      if (entry.endsWith(".app") || entry.startsWith(".")) continue;
      const subDir = path.join(appsReal, entry);
      if (!fs.statSync(subDir).isDirectory()) continue;
      const candidate = path.join(subDir, bundleName);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
        const candReal = fs.realpathSync(candidate);
        if (isWithinAnyRoot(candReal, ["/Applications"])) {
          return candReal;
        }
      }
    }
  } catch (_e) {
    // Ignore
  }
  return null;
}

function listInstalledApps() {
  const found = new Set();
  const scanRoots = [
    "/Applications",
    "/Applications/Utilities",
    "/System/Applications",
    "/System/Applications/Utilities"
  ];
  for (const root of scanRoots) {
    if (!fs.existsSync(root)) continue;
    try {
      for (const entry of fs.readdirSync(root)) {
        const full = path.join(root, entry);
        let st;
        try {
          st = fs.statSync(full);
        } catch (_e) {
          continue;
        }
        if (entry.endsWith(".app") && st.isDirectory()) {
          found.add(entry.slice(0, -4));
        } else if (root === "/Applications" && st.isDirectory() && !entry.startsWith(".")) {
          try {
            for (const sub of fs.readdirSync(full)) {
              const subFull = path.join(full, sub);
              if (sub.endsWith(".app") && fs.statSync(subFull).isDirectory()) {
                found.add(sub.slice(0, -4));
              }
            }
          } catch (_e) {
            // Ignore unreadable subfolder
          }
        }
      }
    } catch (_e) {
      // Ignore
    }
  }
  if (fs.existsSync("/System/Library/CoreServices/Finder.app")) {
    found.add("Finder");
  }
  return Array.from(found).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
}

function validateHttpUrl(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl.length > 1024) return null;
  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol === "https:" || parsed.protocol === "http:") && parsed.hostname) {
      return trimmed;
    }
  } catch (_e) {
    return null;
  }
  return null;
}

function validateWebhookUrl(rawUrl) {
  const safe = validateHttpUrl(rawUrl);
  if (!safe) return null;
  const parsed = new URL(safe);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  // Block cloud metadata / link-local SSRF targets and wildcard addresses
  if (
    host === "0.0.0.0" ||
    host.startsWith("169.254.") ||
    host.startsWith("fe80:") ||
    host === "metadata.google.internal" ||
    host === "metadata"
  ) {
    return null;
  }
  return safe;
}

function detectImageExtFromBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return ".png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return ".jpg";
  if (buf.subarray(0, 4).toString("ascii") === "GIF8") return ".gif";
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return ".webp";
  return null;
}

function listMacShortcuts() {
  return new Promise((resolve) => {
    execFile("/usr/bin/shortcuts", ["list"], { timeout: 5000, maxBuffer: 1024 * 1024 }, (err, stdout) => {
      if (err || !stdout) {
        resolve([]);
        return;
      }
      const names = stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && line.length <= 128 && !/[\x00-\x1f\x7f]/.test(line));
      const unique = Array.from(new Set(names)).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
      resolve(unique);
    });
  });
}

function resolveCustomIconPath(customIconsDir, filename) {
  if (!customIconsDir || typeof filename !== "string") return null;
  const trimmed = filename.trim();
  if (!CUSTOM_ICON_RE.test(trimmed)) return null;
  try {
    const rootReal = fs.realpathSync(customIconsDir);
    const full = path.join(rootReal, trimmed);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return null;
    const real = fs.realpathSync(full);
    if (!real.startsWith(rootReal.replace(/\/+$/, "") + path.sep)) return null;
    return real;
  } catch (_e) {
    return null;
  }
}

function validateAction(act, validPageNames, allowMulti = true) {
  if (!act || typeof act !== "object") throw new Error("Button missing action");
  const type = String(act.type || "");

  if (type === "open_app") {
    const appName = String(act.app || "").trim();
    if (!resolveAppPath(appName)) throw new Error("App not found in /Applications: " + appName);
    return { type: "open_app", app: appName };
  }
  if (type === "open_url") {
    const safeUrl = validateHttpUrl(String(act.url || ""));
    if (!safeUrl) throw new Error("Website URL must start with https:// or http://");
    return { type: "open_url", url: safeUrl };
  }
  if (type === "media") {
    const cmd = String(act.cmd || "").trim();
    if (!Object.prototype.hasOwnProperty.call(MEDIA_COMMANDS, cmd)) {
      throw new Error("Unsupported media command: " + cmd);
    }
    return { type: "media", cmd };
  }
  if (type === "hotkey") {
    const key = String(act.key || "").trim().toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(MAC_KEY_CODES, key)) {
      throw new Error("Unsupported hotkey: " + key);
    }
    const rawMods = Array.isArray(act.modifiers) ? act.modifiers : [];
    const mods = [];
    for (const m of rawMods) {
      const clean = String(m || "").trim().toLowerCase();
      if (Object.prototype.hasOwnProperty.call(MAC_MODIFIERS, clean) && !mods.includes(clean)) {
        mods.push(clean);
      }
    }
    return { type: "hotkey", key, modifiers: mods };
  }
  if (type === "snippet") {
    const rawText = typeof act.text === "string" ? act.text.replace(/\0/g, "") : "";
    if (!rawText.length || rawText.length > 4000) {
      throw new Error("Snippet text must be 1 to 4000 characters");
    }
    return { type: "snippet", text: rawText, pressEnter: Boolean(act.pressEnter) };
  }
  if (type === "shortcut") {
    const name = String(act.name || "").trim();
    if (!name || name.length > 128 || /[\x00-\x1f\x7f]/.test(name)) {
      throw new Error("Invalid macOS Shortcut name");
    }
    return { type: "shortcut", name };
  }
  if (type === "webhook") {
    const safeUrl = validateWebhookUrl(String(act.url || ""));
    if (!safeUrl) throw new Error("Webhook URL must be a valid http(s) URL (metadata IPs blocked)");
    const method = String(act.method || "POST").toUpperCase() === "GET" ? "GET" : "POST";
    const rawBody = typeof act.body === "string" ? act.body.replace(/\0/g, "").slice(0, 4096) : "";
    const out = { type: "webhook", url: safeUrl, method, body: method === "POST" ? rawBody : "" };
    const jp = typeof act.jsonPath === "string" ? act.jsonPath.trim() : "";
    const targetSlotId = typeof act.targetSlotId === "string" ? act.targetSlotId.trim() : "";
    if (jp && JSON_PATH_RE.test(jp)) out.jsonPath = jp;
    if (targetSlotId && EXTERNAL_SLOT_ID_RE.test(targetSlotId)) out.targetSlotId = targetSlotId;
    return out;
  }
  if (type === "addon") {
    const addonId = String(act.addonId || "").trim().toLowerCase();
    const actionId = String(act.actionId || "").trim().toLowerCase();
    if (!ADDON_ID_RE.test(addonId) || !ACTION_ID_RE.test(actionId)) {
      throw new Error("Invalid addon or action identifier");
    }
    const cleanParams = {};
    if (act.params && typeof act.params === "object" && !Array.isArray(act.params)) {
      for (const [k, v] of Object.entries(act.params)) {
        if (!/^[a-zA-Z0-9_]{1,32}$/.test(k)) continue;
        if (typeof v === "string") cleanParams[k] = v.replace(/\0/g, "").slice(0, 256);
        else if (typeof v === "number" && Number.isFinite(v)) cleanParams[k] = v;
        else if (typeof v === "boolean") cleanParams[k] = v;
      }
    }
    return { type: "addon", addonId, actionId, params: cleanParams };
  }
  if (type === "slider" && allowMulti) {
    const target = String(act.target || "mac_volume").trim().toLowerCase();
    if (!ALLOWED_SLIDER_TARGETS.has(target)) {
      throw new Error("Unsupported slider target: " + target);
    }
    const min = Number.isFinite(Number(act.min)) ? Math.max(0, Math.min(99, Math.round(Number(act.min)))) : 0;
    const max = Number.isFinite(Number(act.max)) ? Math.max(min + 1, Math.min(100, Math.round(Number(act.max)))) : 100;
    const out = { type: "slider", target, min, max };
    if (target === "obs_volume") {
      out.inputName = String(act.inputName || "Mic/Aux").replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 96);
    } else if (target === "ha_brightness") {
      const eid = String(act.entityId || "").trim().toLowerCase();
      if (eid && !HA_ENTITY_RE.test(eid)) throw new Error("Invalid Home Assistant entityId for slider");
      out.entityId = eid;
    } else if (target === "midi_cc") {
      out.channel = Math.max(1, Math.min(16, Number.parseInt(act.channel, 10) || 1));
      out.cc = Math.max(0, Math.min(127, Number.parseInt(act.cc, 10) || 1));
    }
    return out;
  }
  if (type === "live" && allowMulti) {
    const widget = String(act.widget || "").trim();
    if (!ALLOWED_LIVE_WIDGETS.has(widget)) {
      throw new Error("Unsupported live widget: " + widget);
    }
    if (widget === "external_slot") {
      const slotId = String(act.slotId || "default").trim();
      if (!EXTERNAL_SLOT_ID_RE.test(slotId)) {
        throw new Error("Custom live Slot ID must be 1-48 letters, digits, ., _, or -");
      }
      return { type: "live", widget, slotId };
    }
    if (widget === "ha_entity") {
      const entityId = String(act.entityId || "").trim().toLowerCase();
      if (entityId && !HA_ENTITY_RE.test(entityId)) {
        throw new Error("Invalid Home Assistant entity ID (e.g. light.desk_lamp)");
      }
      return { type: "live", widget, entityId };
    }
    return { type: "live", widget };
  }
  if (type === "page") {
    const target = String(act.page || "").trim();
    if (target !== PAGES_MENU_ID && !validPageNames.has(target)) {
      throw new Error("Target page does not exist: " + target);
    }
    return { type: "page", page: target };
  }
  if (type === "delay" && !allowMulti) {
    const ms = Number.parseInt(act.ms, 10);
    if (!(ms >= 100 && ms <= 5000)) {
      throw new Error("Delay must be between 100ms and 5000ms");
    }
    return { type: "delay", ms };
  }
  if (type === "multi" && allowMulti) {
    if (!Array.isArray(act.steps) || act.steps.length < 1 || act.steps.length > 12) {
      throw new Error("Multi-Action routine must have 1 to 12 steps");
    }
    const cleanSteps = act.steps.map((step) => validateAction(step, validPageNames, false));
    return { type: "multi", steps: cleanSteps };
  }
  throw new Error("Unsupported action type: " + type);
}

function defaultSymbolForAction(action) {
  switch (action.type) {
    case "open_url": return "globe";
    case "media": return "bolt.fill";
    case "hotkey": return "keyboard";
    case "snippet": return "text.quote";
    case "shortcut": return "wand.and.stars";
    case "webhook": return "paperplane.fill";
    case "addon": return "puzzlepiece.extension.fill";
    case "slider": return "slider.horizontal.3";
    case "live": {
      const meta = LIVE_WIDGETS_META.find((w) => w.widget === action.widget);
      return meta ? meta.symbol : "clock.fill";
    }
    case "multi": return "square.stack.3d.up.fill";
    case "page": return action.page === PAGES_MENU_ID ? "square.grid.2x2.fill" : "folder.fill";
    default: return "sparkles";
  }
}

function validateAndNormalizeConfig(raw, customIconsDir = null) {
  if (!raw || typeof raw !== "object") throw new Error("Config must be a JSON object");
  const g = raw.grid;
  if (!g || typeof g !== "object") throw new Error("Missing grid object");
  const rows = Number.parseInt(g.rows, 10);
  const columns = Number.parseInt(g.columns, 10);
  const button_spacing = Number.parseInt(g.button_spacing ?? 12, 10);
  const button_radius = Number.parseInt(g.button_radius ?? 22, 10);
  const button_background = Boolean(g.button_background ?? true);

  if (!(rows >= 1 && rows <= 6 && columns >= 1 && columns <= 8)) {
    throw new Error("Grid rows must be 1..6 and columns 1..8");
  }
  if (!(button_spacing >= 0 && button_spacing <= 40 && button_radius >= 0 && button_radius <= 50)) {
    throw new Error("Invalid button spacing or radius");
  }

  const rawPages = raw.pages;
  if (!rawPages || typeof rawPages !== "object" || Object.keys(rawPages).length === 0) {
    throw new Error("Config must include at least one page");
  }
  const pageNames = Object.keys(rawPages);
  if (pageNames.length > 16) throw new Error("Maximum 16 pages allowed");

  const validPageNames = new Set();
  for (const name of pageNames) {
    if (!PAGE_NAME_RE.test(name)) throw new Error("Invalid page name: " + name);
    validPageNames.add(name);
  }

  const default_page = validPageNames.has(raw.default_page) ? raw.default_page : pageNames[0];
  const pages = {};

  for (const pageName of pageNames) {
    const rawButtons = rawPages[pageName];
    if (!Array.isArray(rawButtons)) throw new Error("Page '" + pageName + "' must be a list");
    const seen = new Set();
    const cleanButtons = [];
    for (const btn of rawButtons) {
      if (!btn || typeof btn !== "object") throw new Error("Invalid button entry");
      const r = Number.parseInt(btn.row, 10);
      const c = Number.parseInt(btn.col, 10);
      if (!(r >= 0 && r < rows && c >= 0 && c < columns)) {
        throw new Error("Button out of bounds: (" + r + ", " + c + ")");
      }
      const slotKey = r + ":" + c;
      if (seen.has(slotKey)) throw new Error("Duplicate button at " + slotKey);
      const colSpan = Number.parseInt(btn.colSpan, 10) === 2 && (c + 1 < columns) ? 2 : 1;
      if (colSpan === 2) {
        const nextKey = r + ":" + (c + 1);
        if (seen.has(nextKey)) throw new Error("Wide tile overlaps slot " + nextKey);
        seen.add(nextKey);
      }
      seen.add(slotKey);

      const label = String(btn.label || "").trim().slice(0, 24);
      const color = String(btn.color || "#2B2D42").trim();
      if (!HEX_COLOR_RE.test(color)) throw new Error("Invalid hex color: " + color);

      const cleanAction = validateAction(btn.action, validPageNames, true);
      const cleanBtn = { row: r, col: c, label, color, action: cleanAction };
      if (colSpan === 2) cleanBtn.colSpan = 2;
      if (btn.confirm) cleanBtn.confirm = true;
      if (btn.longPressAction && typeof btn.longPressAction === "object") {
        cleanBtn.longPressAction = validateAction(btn.longPressAction, validPageNames, false);
      }

      if (cleanAction.type === "open_app") {
        cleanBtn.app = cleanAction.app;
      } else {
        const defSym = defaultSymbolForAction(cleanAction);
        const sym = String(btn.symbol || defSym).trim();
        cleanBtn.symbol = SYMBOL_NAME_RE.test(sym) ? sym : defSym;
      }

      if (typeof btn.customIcon === "string" && btn.customIcon.trim()) {
        const iconName = btn.customIcon.trim();
        if (CUSTOM_ICON_RE.test(iconName) && (!customIconsDir || resolveCustomIconPath(customIconsDir, iconName))) {
          cleanBtn.customIcon = iconName;
        }
      }

      cleanButtons.push(cleanBtn);
    }
    pages[pageName] = cleanButtons;
  }

  const pageTriggers = {};
  if (raw.pageTriggers && typeof raw.pageTriggers === "object") {
    for (const [pageName, rawApps] of Object.entries(raw.pageTriggers)) {
      if (!validPageNames.has(pageName) || !Array.isArray(rawApps)) continue;
      const cleanApps = [];
      for (const a of rawApps) {
        const s = String(a || "").trim();
        if (s && s.length <= 64 && !/[\x00-\x1f\x7f]/.test(s) && !cleanApps.includes(s)) {
          cleanApps.push(s);
          if (cleanApps.length >= 12) break;
        }
      }
      if (cleanApps.length > 0) {
        pageTriggers[pageName] = cleanApps;
      }
    }
  }

  return {
    grid: { rows, columns, button_spacing, button_radius, button_background },
    default_page,
    pages,
    pageTriggers
  };
}

class TileCache {
  constructor(cacheDir, renderScriptPath, customIconsDir = null) {
    this.cacheDir = cacheDir;
    this.renderScriptPath = renderScriptPath;
    this.customIconsDir = customIconsDir;
    fs.mkdirSync(this.cacheDir, { recursive: true });
    this.b64Cache = new Map();
    this.liveB64Cache = new Map();
  }

  static tileKey(btn) {
    const payloadObj = {
      v: 1,
      label: String(btn.label || ""),
      color: String(btn.color || "#2B2D42"),
      app: btn.app || null,
      symbol: btn.symbol || null
    };
    if (btn.customIcon) payloadObj.customIcon = btn.customIcon;
    if (btn.bigText) payloadObj.bigText = String(btn.bigText);
    if (btn.subText) payloadObj.subText = String(btn.subText);
    return crypto.createHash("sha256").update(JSON.stringify(payloadObj)).digest("hex").slice(0, 24);
  }

  async ensureDynamicSpecs(specs) {
    const manifest = [];
    const seen = new Set();
    for (const spec of specs) {
      const key = TileCache.tileKey(spec);
      if (!seen.has(key) && !this.liveB64Cache.has(key)) {
        seen.add(key);
        const outPath = path.join(this.cacheDir, "_live_" + key + ".jpg");
        manifest.push({
          key,
          label: String(spec.label || ""),
          color: String(spec.color || "#2B2D42"),
          app: null,
          symbol: spec.symbol || null,
          customIconPath: null,
          bigText: spec.bigText || null,
          subText: spec.subText || null,
          outPath
        });
      }
    }
    if (manifest.length === 0) return;
    const manifestPath = path.join(this.cacheDir, "_live_manifest.json");
    fs.writeFileSync(manifestPath, JSON.stringify(manifest), "utf8");
    await new Promise((resolve) => {
      execFile(
        "/usr/bin/osascript",
        ["-l", "JavaScript", this.renderScriptPath, manifestPath],
        { timeout: 15000 },
        () => resolve()
      );
    });
    try { fs.unlinkSync(manifestPath); } catch (_e) { /* ignore */ }
    for (const item of manifest) {
      try {
        if (fs.existsSync(item.outPath)) {
          this.liveB64Cache.set(item.key, fs.readFileSync(item.outPath).toString("base64"));
          fs.unlinkSync(item.outPath);
        }
      } catch (_e) {
        // Ignore cleanup failure
      }
    }
    while (this.liveB64Cache.size > 96) {
      const oldestKey = this.liveB64Cache.keys().next().value;
      this.liveB64Cache.delete(oldestKey);
    }
  }

  getDynamicBase64(spec) {
    return this.liveB64Cache.get(TileCache.tileKey(spec)) || null;
  }

  async ensureTiles(allPages) {
    const manifest = [];
    const seen = new Set();
    for (const buttons of Object.values(allPages)) {
      for (const btn of buttons) {
        const key = TileCache.tileKey(btn);
        const outPath = path.join(this.cacheDir, key + ".jpg");
        if (!seen.has(key) && !fs.existsSync(outPath)) {
          seen.add(key);
          const customIconPath = btn.customIcon
            ? resolveCustomIconPath(this.customIconsDir, btn.customIcon)
            : null;
          manifest.push({
            key,
            label: String(btn.label || ""),
            color: String(btn.color || "#2B2D42"),
            app: btn.app || null,
            symbol: btn.symbol || null,
            customIconPath,
            outPath
          });
        }
      }
    }

    if (manifest.length > 0) {
      const manifestPath = path.join(this.cacheDir, "_manifest.json");
      fs.writeFileSync(manifestPath, JSON.stringify(manifest), "utf8");
      await new Promise((resolve) => {
        execFile(
          "/usr/bin/osascript",
          ["-l", "JavaScript", this.renderScriptPath, manifestPath],
          { timeout: 30000 },
          () => resolve()
        );
      });
      try {
        fs.unlinkSync(manifestPath);
      } catch (_e) {
        // Ignore cleanup failure
      }
    }

    for (const buttons of Object.values(allPages)) {
      for (const btn of buttons) {
        const key = TileCache.tileKey(btn);
        if (!this.b64Cache.has(key)) {
          const outPath = path.join(this.cacheDir, key + ".jpg");
          if (fs.existsSync(outPath)) {
            this.b64Cache.set(key, fs.readFileSync(outPath).toString("base64"));
          }
        }
      }
    }
  }

  getIconBase64(btn) {
    return this.b64Cache.get(TileCache.tileKey(btn)) || null;
  }
}

function buildWsFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

function isPrivateLanIp(ip) {
  if (!IPV4_RE.test(ip)) return false;
  const parts = ip.split(".").map(Number);
  if (parts.some((n) => n < 0 || n > 255)) return false;
  if (parts[0] === 10) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return false;
}

function extractJsonPath(obj, dotPath) {
  if (!obj || typeof obj !== "object" || typeof dotPath !== "string" || !dotPath.trim()) return undefined;
  const parts = dotPath.trim().replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean);
  let cur = obj;
  for (const part of parts) {
    if (part === "__proto__" || part === "constructor" || part === "prototype") return undefined;
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    if (!Object.prototype.hasOwnProperty.call(cur, part)) return undefined;
    cur = cur[part];
  }
  return cur;
}

function parseCookies(cookieHeader) {
  const out = {};
  if (typeof cookieHeader !== "string" || !cookieHeader) return out;
  for (const pair of cookieHeader.split(";")) {
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    const key = pair.slice(0, eq).trim();
    const val = pair.slice(eq + 1).trim();
    if (key) out[key] = val;
  }
  return out;
}

class MacDeckBridgeServer {
  constructor(options) {
    this.dataDir = options.dataDir;
    this.renderScriptPath = options.renderScriptPath;
    this.defaultConfigPath = options.defaultConfigPath;
    this.voiceHelperPath = options.voiceHelperPath || null;
    this.locationAddonPath = options.locationAddonPath || null;
    this._locationAddon = null;
    this._initLocationAddon();
    this.onChange = options.onChange || (() => {});
    this.onVoiceTrigger = options.onVoiceTrigger || (() => {});
    this.onVoicePauseToggle = options.onVoicePauseToggle || (() => {});
    this.onVoiceStopSpeaking = options.onVoiceStopSpeaking || (() => {});
    this.onVoiceSpeak = options.onVoiceSpeak || null;
    this.onHudUpdate = options.onHudUpdate || null;
    this.onVoiceDismissTimer = options.onVoiceDismissTimer || (() => {});
    this.onEchoChime = options.onEchoChime || (() => {});
    this.getVoiceSnapshot = options.getVoiceSnapshot || (() => null);
    this.onNetworkChange = options.onNetworkChange || (() => {});
    this.clientApkPath = options.clientApkPath || null;
    this.clientApkVersion = options.clientApkVersion || "2.2.1";
    this._bonjourProc = null;
    this._savedMicVolume = 80;
    this._weatherFetchedAt = 0;
    this._cachedGeo = null;
    this._lastAmbientTick = 0;

    fs.mkdirSync(this.dataDir, { recursive: true });
    this.customIconsDir = path.join(this.dataDir, "custom_icons");
    fs.mkdirSync(this.customIconsDir, { recursive: true });
    this.configPath = path.join(this.dataDir, "deck_config.json");
    this.settingsPath = path.join(this.dataDir, "settings.json");
    this.tokenPath = path.join(this.dataDir, ".bridge_token");
    this.pairedPath = path.join(this.dataDir, ".paired_clients.json");

    this.machineName = (os.hostname() || "Mac-Deck-Studio").split(".")[0];
    this.tileCache = new TileCache(path.join(this.dataDir, ".tile_cache"), this.renderScriptPath, this.customIconsDir);
    this.statusMonitor = new StatusMonitorService(this.dataDir);
    this.addonManager = new AddonManager(this.dataDir, {
      midiAddonPath: options.midiAddonPath || null,
      bundledPacksDir: options.bundledPacksDir || null,
      onPomodoroTick: () => {
        this._tickLiveWidgets(true).catch(() => {});
      },
      onPomodoroAnnounce: (msg) => {
        if (this.onEchoChime) this.onEchoChime();
        if (this.onVoiceSpeak) Promise.resolve(this.onVoiceSpeak(msg, true)).catch(() => {});
        this.broadcastToast(msg);
      }
    });
    this.webClientDir = path.join(__dirname, "web-client");
    this.webSessions = new Map();
    this.pairingPin = this._generatePairingPin();
    this.token = this._loadOrCreateToken();
    this.pairedClients = this._loadPairedClients();
    this.settings = this._loadSettings(options.initialAllowedIp || null);
    this.config = this._loadInitialConfig();
    this.httpLimiter = new RateLimiter(80, 10000);
    this.authLimiter = new RateLimiter(15, 60000);
    this.pushLimiter = new RateLimiter(180, 10000);
    this.actionLimiter = new RateLimiter(30, 5000);
    this.externalTileStates = new Map();
    this.runnerPort = 8195;
    this._extPushTimer = null;
    this._extPushInFlight = false;
    this._extPushPending = false;
    this.activeClients = new Set();
    this.lastEvent = "Ready";
    this.lanServer = null;
    this.loopbackServer = null;
    this.boundHost = "127.0.0.1";
    this._overrideHost = null;
    this.adbPath = findAdbBinary();
    this.usbDevices = [];
    this._reversedSerials = new Set();
    this._netTimer = null;
    this._usbTimer = null;
    this._pollingUsb = false;
    this._rebindInFlight = false;
    this._prevCpuSample = this._sampleCpuTimes();
    this.liveState = {
      timeStr: "",
      dateStr: "",
      volume: 50,
      muted: false,
      micMuted: false,
      micVolume: 80,
      playing: false,
      track: "",
      artist: "",
      cpuPct: 0,
      ramPct: 0,
      ollamaOnline: false,
      ollamaModels: 0,
      dndActive: false,
      weatherTemp: "",
      weatherDesc: "",
      weatherCity: "",
      weatherCode: -1,
      weatherIsDay: null,
      weatherFeelsLike: "",
      weatherHigh: "",
      weatherLow: "",
      locationSource: "",
      locationPermission: ""
    };
    this._liveTimer = null;
    this._appWatchTimer = null;
    this._lastFrontApp = "";
    this._lastLiveSignature = "";
    this._pollingApp = false;
    this._pollingLive = false;
  }

  _sampleCpuTimes() {
    const cpus = os.cpus() || [];
    let idle = 0;
    let total = 0;
    for (const cpu of cpus) {
      const t = cpu.times;
      idle += t.idle;
      total += t.user + t.nice + t.sys + t.irq + t.idle;
    }
    return { idle, total };
  }

  _computeSystemStats() {
    const cur = this._sampleCpuTimes();
    const dIdle = Math.max(0, cur.idle - this._prevCpuSample.idle);
    const dTotal = Math.max(1, cur.total - this._prevCpuSample.total);
    this._prevCpuSample = cur;
    const cpuPct = Math.max(0, Math.min(100, Math.round((1 - dIdle / dTotal) * 100)));
    const totalMem = os.totalmem() || 1;
    const freeMem = os.freemem() || 0;
    const ramPct = Math.max(0, Math.min(100, Math.round(((totalMem - freeMem) / totalMem) * 100)));
    return { cpuPct, ramPct };
  }

  _probeMacVolume() {
    return new Promise((resolve) => {
      execFile(
        "/usr/bin/osascript",
        ["-e", 'set v to get volume settings\nreturn (output volume of v as string) & "|" & (output muted of v as string)'],
        { timeout: 2500 },
        (err, stdout) => {
          if (err || !stdout) {
            resolve(null);
            return;
          }
          const parts = stdout.trim().split("|");
          if (parts.length !== 2) {
            resolve(null);
            return;
          }
          resolve({
            volume: Math.max(0, Math.min(100, Number.parseInt(parts[0], 10) || 0)),
            muted: parts[1].trim().toLowerCase() === "true"
          });
        }
      );
    });
  }

  _probeMacMic() {
    return new Promise((resolve) => {
      execFile(
        "/usr/bin/osascript",
        ["-e", "input volume of (get volume settings)"],
        { timeout: 2000 },
        (err, stdout) => {
          if (err || !stdout) {
            resolve(null);
            return;
          }
          const vol = Math.max(0, Math.min(100, Number.parseInt(stdout.trim(), 10) || 0));
          resolve({ micVolume: vol, micMuted: vol === 0 });
        }
      );
    });
  }

  _probeOllama() {
    return new Promise((resolve) => {
      const req = http.request(
        { host: "127.0.0.1", port: 11434, path: "/api/tags", method: "GET", timeout: 1500 },
        (res) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            if ((res.statusCode || 0) < 200 || (res.statusCode || 0) >= 300) {
              resolve({ online: false, models: 0 });
              return;
            }
            try {
              const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
              const count = Array.isArray(data && data.models) ? data.models.length : 0;
              resolve({ online: true, models: count });
            } catch (_e) {
              resolve({ online: false, models: 0 });
            }
          });
        }
      );
      req.on("timeout", () => {
        req.destroy();
        resolve({ online: false, models: 0 });
      });
      req.on("error", () => resolve({ online: false, models: 0 }));
      req.end();
    });
  }

  _probeDnd() {
    return new Promise((resolve) => {
      execFile(
        "/usr/bin/defaults",
        ["read", "com.apple.controlcenter", "NSStatusItem Visible FocusModes"],
        { timeout: 1500 },
        (err, stdout) => {
          if (err || !stdout) {
            resolve(false);
            return;
          }
          resolve(stdout.trim() === "1");
        }
      );
    });
  }

  _initLocationAddon() {
    if (process.platform !== "darwin" || !this.locationAddonPath) return;
    try {
      if (!fs.existsSync(this.locationAddonPath)) return;
      const addon = require(this.locationAddonPath);
      if (addon && typeof addon.getLocation === "function") {
        this._locationAddon = addon;
        if (typeof addon.setUpdateListener === "function") {
          addon.setUpdateListener((res) => {
            this._handleAsyncCoreLocationFix(res).catch(() => {});
          });
        }
      }
    } catch (_e) {
      this._locationAddon = null;
    }
  }

  async _handleAsyncCoreLocationFix(res) {
    if (!res || !res.ok || !Number.isFinite(Number(res.lat)) || !Number.isFinite(Number(res.lon))) return;
    const configuredLoc = String((this.settings && this.settings.weatherLocation) || "").trim();
    if (configuredLoc) return; // User manually pinned a city
    let city = String(res.city || "").trim();
    if (!city) {
      city = await this._reverseGeocodeCoords(Number(res.lat), Number(res.lon));
    }
    const now = Date.now();
    this._cachedGeo = {
      city: city || "Local",
      lat: Number(res.lat),
      lon: Number(res.lon),
      query: "",
      source: "corelocation",
      fetchedAt: now
    };
    this.liveState.locationSource = "corelocation";
    this.liveState.locationPermission = "authorized";
    this._weatherFetchedAt = 0;
    await this._probeWeather(false);
    this.broadcastAmbientState();
    this.broadcastDeckUpdate();
    this.onChange();
  }

  _probeMacCoreLocation() {
    if (process.platform !== "darwin") {
      return Promise.resolve({ ok: false, code: "unavailable" });
    }
    if (this._locationAddon && typeof this._locationAddon.getLocation === "function") {
      return new Promise((resolve) => {
        try {
          this._locationAddon.getLocation((res) => {
            if (res && res.ok && Number.isFinite(Number(res.lat)) && Number.isFinite(Number(res.lon))) {
              resolve({
                ok: true,
                city: String(res.city || "").trim(),
                lat: Number(res.lat),
                lon: Number(res.lon),
                authStatus: res.authStatus
              });
            } else {
              resolve({
                ok: false,
                code: String((res && res.code) || "error"),
                authStatus: res ? res.authStatus : undefined,
                error: String((res && res.error) || "")
              });
            }
          }, 8);
        } catch (_e) {
          resolve({ ok: false, code: "error" });
        }
      });
    }
    if (!this.voiceHelperPath || !fs.existsSync(this.voiceHelperPath)) {
      return Promise.resolve({ ok: false, code: "missing_helper" });
    }
    return new Promise((resolve) => {
      execFile(
        this.voiceHelperPath,
        ["--locate"],
        { timeout: 17000, maxBuffer: 64 * 1024 },
        (_err, stdout) => {
          const text = String(stdout || "").trim();
          const lastLine = text ? text.split(/\r?\n/).pop() : "";
          if (lastLine) {
            try {
              const parsed = JSON.parse(lastLine);
              if (parsed && parsed.ok && Number.isFinite(Number(parsed.lat)) && Number.isFinite(Number(parsed.lon))) {
                resolve({
                  ok: true,
                  city: String(parsed.city || "").trim(),
                  lat: Number(parsed.lat),
                  lon: Number(parsed.lon)
                });
                return;
              }
              resolve({
                ok: false,
                code: String((parsed && parsed.code) || "error"),
                authStatus: parsed ? parsed.authStatus : undefined,
                error: String((parsed && parsed.error) || "")
              });
              return;
            } catch (_e) { /* fall through */ }
          }
          resolve({ ok: false, code: "error" });
        }
      );
    });
  }

  async _reverseGeocodeCoords(lat, lon) {
    try {
      const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&localityLanguage=en`;
      const resp = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (resp.ok) {
        const d = await resp.json();
        const city = String((d && (d.city || d.locality || d.principalSubdivision)) || "").trim();
        if (city) return city;
      }
    } catch (_e) { /* ignore */ }
    return "";
  }

  async _geocodeCityName(name) {
    try {
      const gUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=en&format=json`;
      const gr = await fetch(gUrl, { signal: AbortSignal.timeout(4500) });
      if (gr.ok) {
        const gd = await gr.json();
        const hit = gd && Array.isArray(gd.results) ? gd.results[0] : null;
        if (hit && Number.isFinite(Number(hit.latitude)) && Number.isFinite(Number(hit.longitude))) {
          return {
            city: String(hit.name || name).trim(),
            lat: Number(hit.latitude),
            lon: Number(hit.longitude)
          };
        }
      }
    } catch (_e) { /* ignore */ }
    return null;
  }

  async resolveWeatherLocation(explicitCity = "", force = false) {
    const explicit = String(explicitCity || "").trim();
    if (explicit) {
      const hit = await this._geocodeCityName(explicit);
      if (hit) return { ...hit, source: "query" };
      return null;
    }

    const now = Date.now();
    const configuredLoc = String((this.settings && this.settings.weatherLocation) || "").trim();
    const cachedTtl = (this._cachedGeo && this._cachedGeo.source === "corelocation")
      ? 6 * 60 * 60 * 1000
      : (configuredLoc ? 6 * 60 * 60 * 1000 : 15 * 60 * 1000);
    const geoFresh = !force
      && this._cachedGeo
      && this._cachedGeo.query === configuredLoc
      && (now - this._cachedGeo.fetchedAt) < cachedTtl;
    if (geoFresh) {
      return this._cachedGeo;
    }

    let resolved = null;

    // 1. Optional manual city override in Settings (empty by default)
    if (configuredLoc) {
      const hit = await this._geocodeCityName(configuredLoc);
      if (hit) {
        resolved = { ...hit, query: configuredLoc, source: "manual", fetchedAt: now };
        this.liveState.locationSource = "manual";
        this.liveState.locationPermission = "manual";
      }
    }

    // 2. Primary automatic detection: native macOS CoreLocation (Apple Wi-Fi positioning + CLGeocoder)
    if (!resolved) {
      const cl = await this._probeMacCoreLocation();
      if (cl && cl.ok) {
        let city = cl.city;
        if (!city) {
          city = await this._reverseGeocodeCoords(cl.lat, cl.lon);
        }
        resolved = {
          city: city || "Local",
          lat: cl.lat,
          lon: cl.lon,
          query: configuredLoc,
          source: "corelocation",
          fetchedAt: now
        };
        this.liveState.locationSource = "corelocation";
        this.liveState.locationPermission = "authorized";
      } else {
        this.liveState.locationPermission = (cl && cl.code) || "unavailable";
      }
    }

    // 3. Fallback: IP geolocation (prefer IPv4-accurate providers before IPv6 regional hubs)
    if (!resolved) {
      const ipProviders = [
        async () => {
          const r = await fetch("https://ipinfo.io/json", { signal: AbortSignal.timeout(4000) });
          if (!r.ok) return null;
          const d = await r.json();
          const parts = String((d && d.loc) || "").split(",");
          const lat = Number(parts[0]);
          const lon = Number(parts[1]);
          const city = String((d && d.city) || "").trim();
          return (Number.isFinite(lat) && Number.isFinite(lon) && city) ? { city, lat, lon } : null;
        },
        async () => {
          const r = await fetch("http://ip-api.com/json/", { signal: AbortSignal.timeout(4000) });
          if (!r.ok) return null;
          const d = await r.json();
          if (d && d.status && d.status !== "success") return null;
          const lat = Number(d && d.lat);
          const lon = Number(d && d.lon);
          const city = String((d && d.city) || "").trim();
          return (Number.isFinite(lat) && Number.isFinite(lon) && city) ? { city, lat, lon } : null;
        },
        async () => {
          const r = await fetch("https://ipwho.is/", { signal: AbortSignal.timeout(4000) });
          if (!r.ok) return null;
          const d = await r.json();
          if (d && d.success === false) return null;
          const lat = Number(d && d.latitude);
          const lon = Number(d && d.longitude);
          const city = String((d && d.city) || "").trim();
          return (Number.isFinite(lat) && Number.isFinite(lon) && city) ? { city, lat, lon } : null;
        }
      ];
      for (const fn of ipProviders) {
        try {
          const hit = await fn();
          if (hit) {
            resolved = { ...hit, query: configuredLoc, source: "ip", fetchedAt: now };
            this.liveState.locationSource = "ip";
            break;
          }
        } catch (_e) { /* try next provider */ }
      }
    }

    if (resolved) {
      this._cachedGeo = resolved;
    } else if (!this._cachedGeo) {
      this._cachedGeo = {
        city: configuredLoc || "London",
        lat: 51.5072,
        lon: -0.1276,
        query: configuredLoc,
        source: "fallback",
        fetchedAt: now
      };
      this.liveState.locationSource = "fallback";
    }
    return this._cachedGeo;
  }

  async _probeWeather(force = false) {
    const now = Date.now();
    const configuredLoc = String((this.settings && this.settings.weatherLocation) || "").trim();
    const geoStale = !this._cachedGeo
      || this._cachedGeo.query !== configuredLoc
      || (now - this._cachedGeo.fetchedAt) > (this._cachedGeo.source === "corelocation" ? 6 * 60 * 60 * 1000 : 15 * 60 * 1000);
    if (!force && !geoStale && this._weatherFetchedAt && (now - this._weatherFetchedAt) < 15 * 60 * 1000 && this.liveState.weatherTemp) {
      return;
    }
    try {
      const loc = await this.resolveWeatherLocation("", force || geoStale);
      if (!loc) return;
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(loc.lat)}&longitude=${encodeURIComponent(loc.lon)}&current=temperature_2m,apparent_temperature,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto`;
      const resp = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (!resp.ok) return;
      const data = await resp.json();
      const cur = data && data.current;
      if (!cur) return;
      const temp = Math.round(Number(cur.temperature_2m));
      const code = Number.isFinite(Number(cur.weather_code)) ? Number(cur.weather_code) : -1;
      const isDay = cur.is_day === 1 ? true : (cur.is_day === 0 ? false : null);
      const feelsNum = Number(cur.apparent_temperature);
      const daily = data && data.daily;
      const hiNum = daily && Array.isArray(daily.temperature_2m_max) ? Number(daily.temperature_2m_max[0]) : NaN;
      const loNum = daily && Array.isArray(daily.temperature_2m_min) ? Number(daily.temperature_2m_min[0]) : NaN;
      const descMap = {
        0: "Clear", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast",
        45: "Foggy", 48: "Rime fog",
        51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle",
        56: "Freezing drizzle", 57: "Freezing drizzle",
        61: "Light rain", 63: "Rain", 65: "Heavy rain",
        66: "Freezing rain", 67: "Freezing rain",
        71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains",
        80: "Light showers", 81: "Showers", 82: "Heavy showers",
        85: "Snow showers", 86: "Heavy snow",
        95: "Thunderstorm", 96: "Storm & hail", 99: "Severe storm"
      };
      this.liveState.weatherTemp = Number.isFinite(temp) ? `${temp}°C` : "";
      this.liveState.weatherDesc = descMap[code] || "Mixed";
      this.liveState.weatherCity = loc.city;
      this.liveState.weatherCode = code;
      this.liveState.weatherIsDay = isDay;
      this.liveState.weatherFeelsLike = Number.isFinite(feelsNum) ? `${Math.round(feelsNum)}°C` : "";
      this.liveState.weatherHigh = Number.isFinite(hiNum) ? `${Math.round(hiNum)}°` : "";
      this.liveState.weatherLow = Number.isFinite(loNum) ? `${Math.round(loNum)}°` : "";
      this._weatherFetchedAt = now;
    } catch (_e) {
      // Keep last cached weather
    }
  }

  _probeNowPlaying() {
    return new Promise((resolve) => {
      const script =
        'if application "Spotify" is running then\n' +
        '  tell application "Spotify"\n' +
        '    set st to (player state as string)\n' +
        '    set nm to ""\n' +
        '    set ar to ""\n' +
        '    try\n' +
        '      set nm to (name of current track as string)\n' +
        '      set ar to (artist of current track as string)\n' +
        '    end try\n' +
        '    return st & "|" & nm & "|" & ar\n' +
        '  end tell\n' +
        'else if application "Music" is running then\n' +
        '  tell application "Music"\n' +
        '    set st to (player state as string)\n' +
        '    set nm to ""\n' +
        '    set ar to ""\n' +
        '    try\n' +
        '      set nm to (name of current track as string)\n' +
        '      set ar to (artist of current track as string)\n' +
        '    end try\n' +
        '    return st & "|" & nm & "|" & ar\n' +
        '  end tell\n' +
        'else\n' +
        '  return "stopped||"\n' +
        'end if';
      execFile("/usr/bin/osascript", ["-e", script], { timeout: 2500 }, (err, stdout) => {
        if (err || !stdout) {
          resolve({ playing: false, track: "", artist: "" });
          return;
        }
        const parts = stdout.trim().split("|");
        const st = (parts[0] || "").trim().toLowerCase();
        const track = (parts[1] || "").trim();
        const artist = (parts[2] || "").trim();
        resolve({ playing: st === "playing", track, artist });
      });
    });
  }

  _probeFrontmostApp() {
    return new Promise((resolve) => {
      execFile(
        "/usr/bin/osascript",
        [
          "-l",
          "JavaScript",
          "-e",
          'ObjC.import("AppKit"); var a = $.NSWorkspace.sharedWorkspace.frontmostApplication; a && !a.isNil() ? ObjC.unwrap(a.localizedName) : "";'
        ],
        { timeout: 2000 },
        (err, stdout) => {
          resolve(err || !stdout ? "" : stdout.trim());
        }
      );
    });
  }

  _collectLiveWidgets(pagesSubset) {
    const found = new Set();
    for (const btns of pagesSubset) {
      for (const btn of btns || []) {
        if (btn.action && btn.action.type === "live" && btn.action.widget) {
          found.add(btn.action.widget);
        }
      }
    }
    return found;
  }

  async _refreshLiveState(neededWidgets) {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    this.liveState.timeStr = hh + ":" + mm;
    this.liveState.dateStr = days[now.getDay()] + " " + now.getDate() + " " + months[now.getMonth()];

    if (neededWidgets.has("system_stats")) {
      const stats = this._computeSystemStats();
      this.liveState.cpuPct = stats.cpuPct;
      this.liveState.ramPct = stats.ramPct;
    }
    if (neededWidgets.has("volume")) {
      const vol = await this._probeMacVolume();
      if (vol) {
        this.liveState.volume = vol.volume;
        this.liveState.muted = vol.muted;
      }
    }
    if (neededWidgets.has("now_playing")) {
      const np = await this._probeNowPlaying();
      if (np) {
        this.liveState.playing = np.playing;
        this.liveState.track = np.track;
        this.liveState.artist = np.artist || "";
      }
    }
    if (neededWidgets.has("mic_mute")) {
      const mic = await this._probeMacMic();
      if (mic) {
        this.liveState.micMuted = mic.micMuted;
        this.liveState.micVolume = mic.micVolume;
        if (mic.micVolume > 0) this._savedMicVolume = mic.micVolume;
      }
    }
    if (neededWidgets.has("ollama_status")) {
      const ol = await this._probeOllama();
      this.liveState.ollamaOnline = ol.online;
      this.liveState.ollamaModels = ol.models;
    }
    if (neededWidgets.has("dnd_status")) {
      this.liveState.dndActive = await this._probeDnd();
    }
    if (neededWidgets.has("weather")) {
      await this._probeWeather(false);
    }
  }

  _getLiveTileSpec(btn) {
    const widget = btn.action && btn.action.widget;
    if (widget === "clock") {
      return {
        label: btn.label || "Clock",
        color: btn.color || "#1E293B",
        bigText: this.liveState.timeStr || "00:00",
        subText: this.liveState.dateStr || ""
      };
    }
    if (widget === "volume") {
      if (this.liveState.muted) {
        return {
          label: "Muted",
          color: "#B91C1C",
          bigText: "MUTE",
          subText: this.liveState.volume + "%"
        };
      }
      return {
        label: btn.label || "Volume",
        color: btn.color || "#16A34A",
        bigText: this.liveState.volume + "%",
        subText: "Sound On"
      };
    }
    if (widget === "now_playing") {
      const trackShort = (this.liveState.track || "").slice(0, 14);
      if (this.liveState.playing) {
        return {
          label: trackShort || (btn.label || "Playing"),
          color: "#1DB954",
          bigText: "▶",
          subText: trackShort ? "Playing" : "Music"
        };
      }
      return {
        label: trackShort || (btn.label || "Music"),
        color: "#334155",
        bigText: "❚❚",
        subText: trackShort ? "Paused" : "Stopped"
      };
    }
    if (widget === "system_stats") {
      return {
        label: btn.label || "Mac Stats",
        color: this.liveState.cpuPct >= 80 ? "#B91C1C" : (btn.color || "#2563EB"),
        bigText: this.liveState.cpuPct + "%",
        subText: "RAM " + this.liveState.ramPct + "%"
      };
    }
    if (widget === "mic_mute") {
      if (this.liveState.micMuted) {
        return {
          label: "Mic Muted",
          color: "#B91C1C",
          bigText: "MUTED",
          subText: "Tap to unmute"
        };
      }
      return {
        label: btn.label || "Mac Mic",
        color: btn.color || "#0F766E",
        bigText: "LIVE",
        subText: "Input " + this.liveState.micVolume + "%"
      };
    }
    if (widget === "ollama_status") {
      if (this.liveState.ollamaOnline) {
        return {
          label: btn.label || "Ollama AI",
          color: "#16A34A",
          bigText: "ON",
          subText: this.liveState.ollamaModels + " model" + (this.liveState.ollamaModels === 1 ? "" : "s")
        };
      }
      return {
        label: btn.label || "Ollama AI",
        color: "#334155",
        bigText: "OFF",
        subText: "Tap to open"
      };
    }
    if (widget === "dnd_status") {
      return {
        label: btn.label || "Focus",
        color: this.liveState.dndActive ? "#7C3AED" : "#334155",
        bigText: this.liveState.dndActive ? "DND" : "OFF",
        subText: this.liveState.dndActive ? "Active" : "Notifications On"
      };
    }
    if (widget === "weather") {
      return {
        label: this.liveState.weatherCity || btn.label || "Weather",
        color: btn.color || "#0284C7",
        bigText: this.liveState.weatherTemp || "--°C",
        subText: this.liveState.weatherDesc || "Tap to update"
      };
    }
    if (widget === "obs_status") {
      const obs = this.addonManager.obs.getState();
      if (!obs.connected) {
        return { label: btn.label || "OBS", color: "#334155", bigText: "OFFLINE", subText: "Configure in Addons" };
      }
      if (obs.streaming) {
        return { label: btn.label || "OBS LIVE", color: "#DC2626", bigText: "LIVE", subText: (obs.currentScene || "Streaming").slice(0, 18) };
      }
      if (obs.recording) {
        return { label: btn.label || "OBS REC", color: "#B91C1C", bigText: "REC", subText: (obs.currentScene || "Recording").slice(0, 18) };
      }
      return { label: btn.label || "OBS", color: "#0F766E", bigText: "READY", subText: (obs.currentScene || "Connected").slice(0, 18) };
    }
    if (widget === "ha_entity") {
      const eid = String((btn.action && btn.action.entityId) || "").trim().toLowerCase();
      const cached = eid ? this.addonManager.ha.entityCache.get(eid) : null;
      if (cached) {
        const isOn = cached.state === "on" || cached.state === "home" || cached.state === "open";
        const big = cached.brightness !== null
          ? cached.brightness + "%"
          : (cached.unit ? `${cached.state}${cached.unit}` : cached.state.toUpperCase()).slice(0, 10);
        return {
          label: btn.label || cached.friendlyName.slice(0, 16),
          color: isOn ? "#16A34A" : "#334155",
          bigText: big,
          subText: eid.slice(0, 18)
        };
      }
      return {
        label: btn.label || "Home Asst",
        color: btn.color || "#0284C7",
        bigText: "HA",
        subText: eid ? eid.slice(0, 18) : "Set entity"
      };
    }
    if (widget === "caffeine_status") {
      const active = this.addonManager.caffeine.isActive();
      return {
        label: btn.label || "Caffeine",
        color: active ? "#D97706" : "#334155",
        bigText: active ? "AWAKE" : "OFF",
        subText: active ? "Sleep blocked" : "Tap to keep awake"
      };
    }
    if (widget === "pomodoro_status") {
      const p = this.addonManager.pomodoro.getState();
      if (p.mode === "idle") {
        return {
          label: btn.label || "Focus",
          color: "#334155",
          bigText: "25:00",
          subText: p.completedSessions > 0 ? `${p.completedSessions} done · Tap` : "Tap to focus"
        };
      }
      const isFocus = p.mode === "focus";
      return {
        label: p.running ? (isFocus ? "FOCUS" : "BREAK") : "PAUSED",
        color: !p.running ? "#D97706" : (isFocus ? "#DC2626" : "#16A34A"),
        bigText: p.formatted,
        subText: p.running ? "Tap to pause" : "Tap to resume"
      };
    }
    if (widget === "elgato_light") {
      const st = this.addonManager.lights.elgatoState;
      return {
        label: btn.label || "Key Light",
        color: st.on ? "#D97706" : "#334155",
        bigText: st.on ? `${st.brightness}%` : "OFF",
        subText: st.online ? "Elgato LAN" : "Tap to toggle"
      };
    }
    if (
      widget === "runner_tps" ||
      widget === "runner_model" ||
      widget === "runner_vram" ||
      widget === "runner_status" ||
      widget === "external_slot"
    ) {
      const stateKey = widget === "external_slot"
        ? "external:" + String((btn.action && btn.action.slotId) || "default")
        : widget;
      const ext = this.externalTileStates.get(stateKey);
      const isFresh = Boolean(ext && (Date.now() - ext.updatedAt) <= EXTERNAL_STATE_STALE_MS);
      if (isFresh) {
        return {
          label: ext.label || btn.label || "AI",
          color: ext.color || btn.color || "#1E293B",
          bigText: ext.bigText || "READY",
          subText: ext.subText || ""
        };
      }
      if (widget === "runner_tps") {
        return { label: btn.label || "AI Speed", color: "#334155", bigText: "-- t/s", subText: "Runner idle" };
      }
      if (widget === "runner_model") {
        return { label: btn.label || "AI Model", color: "#334155", bigText: "NONE", subText: "Not loaded" };
      }
      if (widget === "runner_vram") {
        return { label: btn.label || "AI VRAM", color: "#334155", bigText: "-- GB", subText: "Waiting..." };
      }
      if (widget === "runner_status") {
        return { label: btn.label || "AI Control", color: "#1E293B", bigText: "OFFLINE", subText: "Start runner" };
      }
      return {
        label: btn.label || "Custom Live",
        color: btn.color || "#475569",
        bigText: "WAIT",
        subText: String((btn.action && btn.action.slotId) || "default").slice(0, 18)
      };
    }
    return null;
  }

  _getTileBase64(btn) {
    if (btn && btn.action && btn.action.type === "live") {
      const spec = this._getLiveTileSpec(btn);
      if (spec) {
        const dyn = this.tileCache.getDynamicBase64(spec);
        if (dyn) return dyn;
      }
    }
    if (btn && (btn.bigText || btn.subText || (btn.action && btn.action.type === "status_cmd"))) {
      const dyn = this.tileCache.getDynamicBase64(btn);
      if (dyn) return dyn;
    }
    return this.tileCache.getIconBase64(btn) || this.tileCache.getDynamicBase64(btn);
  }

  _loadOrCreateToken() {
    if (fs.existsSync(this.tokenPath)) {
      const existing = fs.readFileSync(this.tokenPath, "utf8").trim();
      if (existing.length >= 12) return existing;
    }
    const token = crypto.randomBytes(12).toString("base64url");
    fs.writeFileSync(this.tokenPath, token + "\n", { mode: 0o600 });
    return token;
  }

  _loadPairedClients() {
    if (!fs.existsSync(this.pairedPath)) return new Set();
    try {
      const list = JSON.parse(fs.readFileSync(this.pairedPath, "utf8"));
      if (Array.isArray(list)) {
        return new Set(list.filter((s) => typeof s === "string" && s.length <= 128));
      }
    } catch (_e) {
      // Ignore malformed file
    }
    return new Set();
  }

  _savePairedClients() {
    fs.writeFileSync(
      this.pairedPath,
      JSON.stringify(Array.from(this.pairedClients).sort(), null, 2) + "\n",
      { mode: 0o600 }
    );
  }

  _loadSettings(defaultEchoIp) {
    if (fs.existsSync(this.settingsPath)) {
      try {
        const s = JSON.parse(fs.readFileSync(this.settingsPath, "utf8"));
        if (s && typeof s === "object") {
          const theme = ALLOWED_DECK_THEMES.has(s.deckTheme) ? s.deckTheme : "obsidian";
          const amb = Number.parseInt(s.ambientTimeoutSec, 10);
          const weatherLocation = typeof s.weatherLocation === "string"
            ? s.weatherLocation.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 80)
            : "";
          return {
            port: Number.parseInt(s.port, 10) || 8191,
            allowedIps: Array.isArray(s.allowedIps) ? s.allowedIps.filter((ip) => IPV4_RE.test(ip)) : [],
            allowPrivateLan: Boolean(s.allowPrivateLan),
            autoPairAllowedIp: s.autoPairAllowedIp !== false,
            usbDirectMode: s.usbDirectMode !== false,
            deckTheme: theme,
            ambientTimeoutSec: Number.isFinite(amb) && amb >= 0 && amb <= 3600 ? amb : 300,
            weatherLocation
          };
        }
      } catch (_e) {
        // Fallback to defaults
      }
    }
    const defaults = {
      port: 8191,
      allowedIps: defaultEchoIp ? [defaultEchoIp] : [],
      allowPrivateLan: !defaultEchoIp,
      autoPairAllowedIp: true,
      usbDirectMode: true,
      deckTheme: "obsidian",
      ambientTimeoutSec: 300,
      weatherLocation: ""
    };
    fs.writeFileSync(this.settingsPath, JSON.stringify(defaults, null, 2) + "\n", { mode: 0o600 });
    return defaults;
  }

  _loadInitialConfig() {
    if (!fs.existsSync(this.configPath) && this.defaultConfigPath && fs.existsSync(this.defaultConfigPath)) {
      fs.copyFileSync(this.defaultConfigPath, this.configPath);
    }
    if (fs.existsSync(this.configPath)) {
      return JSON.parse(fs.readFileSync(this.configPath, "utf8"));
    }
    return {
      grid: { rows: 3, columns: 5, button_spacing: 12, button_radius: 22, button_background: true },
      default_page: "home",
      pages: { home: [] }
    };
  }

  _virtualPagesButtons() {
    const rows = this.config.grid.rows;
    const cols = this.config.grid.columns;
    const maxSlots = Math.max(1, rows * cols);
    // Reserve one slot on the Pages Home Hub for the built-in Live Status Board tile
    const pageNames = Object.keys(this.config.pages).slice(0, Math.max(0, maxSlots - 1));
    const buttons = pageNames.map((pname, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const low = pname.toLowerCase();
      let symbol = "folder.fill";
      if (low === "home") symbol = "house.fill";
      else if (/web|site|link|net/.test(low)) symbol = "globe";
      else if (/creat|art|design|photo/.test(low)) symbol = "paintbrush.fill";
      else if (/dev|code|term/.test(low)) symbol = "terminal.fill";
      else if (/music|media|audio|video/.test(low)) symbol = "music.note";
      else if (/ai|mission|status/.test(low)) symbol = "sparkles";
      const label = pname.replace(/[-_]+/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase()).slice(0, 14);
      return {
        row: r,
        col: c,
        label,
        color: PAGE_MENU_COLORS[idx % PAGE_MENU_COLORS.length],
        symbol,
        action: { type: "page", page: pname }
      };
    });

    const statusIdx = buttons.length;
    if (statusIdx < maxSlots) {
      buttons.push({
        row: Math.floor(statusIdx / cols),
        col: statusIdx % cols,
        label: "Status Board",
        color: "#0F766E",
        symbol: "cpu",
        action: { type: "media", cmd: "status_board" }
      });
    }
    return buttons;
  }

  async renderAllTiles() {
    const allPages = {
      ...this.config.pages,
      [PAGES_MENU_ID]: this._virtualPagesButtons()
    };
    const staticPages = {};
    const liveButtons = [];
    for (const [pname, btns] of Object.entries(allPages)) {
      staticPages[pname] = [];
      for (const btn of btns) {
        if (btn.action && btn.action.type === "live") {
          liveButtons.push(btn);
        } else {
          staticPages[pname].push(btn);
        }
      }
    }
    await this.tileCache.ensureTiles(staticPages);
    if (liveButtons.length > 0) {
      const needed = this._collectLiveWidgets([liveButtons]);
      await this._refreshLiveState(needed);
      const specs = liveButtons.map((b) => this._getLiveTileSpec(b)).filter(Boolean);
      await this.tileCache.ensureDynamicSpecs(specs);
    }
  }

  exportDeckBundle() {
    const embeddedIcons = {};
    for (const btns of Object.values(this.config.pages || {})) {
      for (const btn of btns) {
        if (btn.customIcon && !embeddedIcons[btn.customIcon]) {
          const full = resolveCustomIconPath(this.customIconsDir, btn.customIcon);
          if (full) {
            try {
              const st = fs.statSync(full);
              if (st.size > 0 && st.size <= 2 * 1024 * 1024) {
                embeddedIcons[btn.customIcon] = fs.readFileSync(full).toString("base64");
              }
            } catch (_e) {
              // Ignore unreadable icon
            }
          }
        }
      }
    }
    return {
      format: "mac-deck-studio",
      formatVersion: 1,
      appVersion: "1.4.0",
      exportedAt: new Date().toISOString(),
      config: this.config,
      embeddedIcons
    };
  }

  async importDeckBundle(rawBundle) {
    if (!rawBundle || typeof rawBundle !== "object") {
      throw new Error("Invalid Mac Deck backup file");
    }
    const rawConfig = rawBundle.config && typeof rawBundle.config === "object" ? rawBundle.config : rawBundle;
    if (!rawConfig.pages || typeof rawConfig.pages !== "object") {
      throw new Error("Backup file does not contain valid deck pages");
    }

    const iconMap = {};
    if (rawBundle.embeddedIcons && typeof rawBundle.embeddedIcons === "object") {
      const entries = Object.entries(rawBundle.embeddedIcons).slice(0, 64);
      for (const [origName, b64] of entries) {
        if (typeof b64 !== "string" || b64.length > 3 * 1024 * 1024) continue;
        try {
          const buf = Buffer.from(b64, "base64");
          if (buf.length === 0 || buf.length > 2 * 1024 * 1024) continue;
          const ext = detectImageExtFromBuffer(buf);
          if (!ext) continue;
          const newName = "icon_" + crypto.randomBytes(8).toString("hex") + ext;
          fs.writeFileSync(path.join(this.customIconsDir, newName), buf);
          iconMap[origName] = newName;
        } catch (_e) {
          // Ignore malformed embedded icon
        }
      }
    }

    const cloned = JSON.parse(JSON.stringify(rawConfig));
    let skippedApps = 0;
    for (const [pageName, btns] of Object.entries(cloned.pages)) {
      if (!Array.isArray(btns)) continue;
      const kept = [];
      for (const btn of btns) {
        if (!btn || typeof btn !== "object" || !btn.action) continue;
        if (btn.customIcon && iconMap[btn.customIcon]) {
          btn.customIcon = iconMap[btn.customIcon];
        } else if (btn.customIcon && !resolveCustomIconPath(this.customIconsDir, btn.customIcon)) {
          delete btn.customIcon;
        }
        if (btn.action.type === "open_app" && !resolveAppPath(btn.action.app)) {
          skippedApps += 1;
          continue;
        }
        if (btn.action.type === "multi" && Array.isArray(btn.action.steps)) {
          btn.action.steps = btn.action.steps.filter((st) => {
            if (st && st.type === "open_app" && !resolveAppPath(st.app)) {
              skippedApps += 1;
              return false;
            }
            return true;
          });
          if (btn.action.steps.length === 0) continue;
        }
        kept.push(btn);
      }
      cloned.pages[pageName] = kept;
    }

    const saved = await this.saveConfig(cloned, cloned.default_page);
    return {
      ...saved,
      importedPages: Object.keys(saved.config.pages).length,
      skippedApps
    };
  }

  importCustomIcon(sourcePath) {
    if (typeof sourcePath !== "string" || !sourcePath.trim()) {
      throw new Error("Invalid image path");
    }
    const resolved = fs.realpathSync(sourcePath);
    const st = fs.statSync(resolved);
    if (!st.isFile()) throw new Error("Selected path is not a file");
    if (st.size <= 0 || st.size > MAX_CUSTOM_ICON_BYTES) {
      throw new Error("Image must be under 5 MB");
    }
    const ext = path.extname(resolved).toLowerCase();
    if (![".png", ".jpg", ".jpeg", ".webp", ".gif"].includes(ext)) {
      throw new Error("Supported formats: PNG, JPG, WebP, GIF");
    }
    const filename = "icon_" + crypto.randomBytes(8).toString("hex") + ext;
    const dest = path.join(this.customIconsDir, filename);
    fs.copyFileSync(resolved, dest);
    return filename;
  }

  async saveConfig(newConfig, activePage) {
    const validated = validateAndNormalizeConfig(newConfig, this.customIconsDir);
    const tmpPath = this.configPath + ".tmp";
    fs.writeFileSync(tmpPath, JSON.stringify(validated, null, 2) + "\n", "utf8");
    fs.renameSync(tmpPath, this.configPath);
    this.config = validated;
    await this.renderAllTiles();
    const synced = this.broadcastDeckUpdate(activePage);
    this.lastEvent = synced > 0 ? `Synced to ${synced} device(s)` : "Saved locally";
    this.onChange();
    return { ...this.getStudioPayload(), syncedClients: synced };
  }

  async saveSettings(nextSettings) {
    if (!nextSettings || typeof nextSettings !== "object") {
      throw new Error("Invalid settings object");
    }
    const port = Number.parseInt(nextSettings.port, 10);
    if (!(port >= 1024 && port <= 65535)) {
      throw new Error("Port must be between 1024 and 65535");
    }
    const rawIps = Array.isArray(nextSettings.allowedIps) ? nextSettings.allowedIps : [];
    const allowedIps = [];
    for (const ip of rawIps) {
      const trimmed = String(ip || "").trim();
      if (!trimmed) continue;
      if (!IPV4_RE.test(trimmed)) throw new Error("Invalid IPv4 address: " + trimmed);
      allowedIps.push(trimmed);
    }
    const portChanged = port !== this.settings.port;
    const usbToggled = Boolean(nextSettings.usbDirectMode !== false) !== Boolean(this.settings.usbDirectMode);
    const deckTheme = ALLOWED_DECK_THEMES.has(nextSettings.deckTheme)
      ? nextSettings.deckTheme
      : (this.settings.deckTheme || "obsidian");
    const parsedAmb = Number.parseInt(nextSettings.ambientTimeoutSec, 10);
    const ambientTimeoutSec = Number.isFinite(parsedAmb) && parsedAmb >= 0 && parsedAmb <= 3600
      ? parsedAmb
      : (this.settings.ambientTimeoutSec ?? 300);
    const weatherLocation = typeof nextSettings.weatherLocation === "string"
      ? nextSettings.weatherLocation.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 80)
      : (this.settings.weatherLocation || "");
    const appearanceChanged = deckTheme !== this.settings.deckTheme || ambientTimeoutSec !== this.settings.ambientTimeoutSec;
    const weatherLocChanged = weatherLocation !== (this.settings.weatherLocation || "");
    this.settings = {
      port,
      allowedIps,
      allowPrivateLan: Boolean(nextSettings.allowPrivateLan),
      autoPairAllowedIp: nextSettings.autoPairAllowedIp !== false,
      usbDirectMode: nextSettings.usbDirectMode !== false,
      deckTheme,
      ambientTimeoutSec,
      weatherLocation
    };
    fs.writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2) + "\n", { mode: 0o600 });
    if (weatherLocChanged) {
      this._cachedGeo = null;
      this._weatherFetchedAt = 0;
      this._probeWeather(true).then(() => {
        this.broadcastAmbientState();
        this._tickLiveWidgets(true).catch(() => {});
      }).catch(() => {});
    }
    if (portChanged) {
      this._reversedSerials.clear();
      await this.restart();
    } else if (usbToggled) {
      this._reversedSerials.clear();
      if (this.settings.usbDirectMode) {
        this._tickUsbBridge(true).catch(() => {});
      } else {
        this.usbDevices = [];
      }
    }
    if (appearanceChanged && !portChanged) {
      this.broadcastDeckUpdate();
    }
    this.onChange();
    return this.settings;
  }

  _generatePairingPin() {
    return String(crypto.randomInt(100000, 1000000));
  }

  rotatePairingPin() {
    this.pairingPin = this._generatePairingPin();
    return this.getWebPairingInfo();
  }

  getWebPairingInfo() {
    const host = this.boundHost && this.boundHost !== "127.0.0.1" ? this.boundHost : getLocalLanIp();
    const url = `http://${host}:${this.settings.port}/`;
    let qr = null;
    try {
      qr = encodeQrMatrix(url);
    } catch (_e) {
      qr = null;
    }
    return {
      url,
      pin: this.pairingPin,
      machineName: this.machineName,
      port: this.settings.port,
      activeWebSessions: this.webSessions.size,
      qr
    };
  }

  async installAddonPagePack(addonId) {
    const pack = this.addonManager.buildPagePack(addonId, this.config.grid);
    let pageName = pack.pageName;
    if (this.config.pages[pageName]) {
      let n = 2;
      while (this.config.pages[`${pageName}_${n}`] && n < 20) n++;
      pageName = `${pageName}_${n}`.slice(0, 32);
    }
    const nextConfig = JSON.parse(JSON.stringify(this.config));
    nextConfig.pages[pageName] = pack.buttons;
    if (Array.isArray(pack.autoSwitchApps) && pack.autoSwitchApps.length > 0) {
      nextConfig.pageTriggers = nextConfig.pageTriggers || {};
      nextConfig.pageTriggers[pageName] = pack.autoSwitchApps;
    }
    const saved = await this.saveConfig(nextConfig, pageName);
    this.lastEvent = `Installed Addon page: ${pageName}`;
    this.onChange();
    return { ...saved, installedPage: pageName };
  }

  getStudioPayload() {
    const previews = {};
    for (const [pageName, buttons] of Object.entries(this.config.pages)) {
      for (const btn of buttons) {
        const b64 = this._getTileBase64(btn);
        if (b64) {
          previews[`${pageName}:${btn.row}:${btn.col}`] = b64;
        }
      }
    }
    return {
      config: this.config,
      previews,
      mediaActions: MEDIA_ACTIONS_META,
      hotkeyPresets: HOTKEY_PRESETS,
      liveWidgets: LIVE_WIDGETS_META,
      symbols: CURATED_SYMBOLS,
      addons: this.addonManager.listAddons(),
      addonSettings: this.addonManager.getSettings(true),
      webPairing: this.getWebPairingInfo()
    };
  }

  getStatus() {
    return {
      machineName: this.machineName,
      bridgeHost: this.boundHost,
      bridgePort: this.settings.port,
      allowedIps: [...this.settings.allowedIps],
      adbAvailable: Boolean(this.adbPath),
      usbDirectMode: Boolean(this.settings.usbDirectMode),
      deckTheme: this.settings.deckTheme || "obsidian",
      ambientTimeoutSec: this.settings.ambientTimeoutSec ?? 300,
      clientApkVersion: this.clientApkVersion,
      clientApkAvailable: Boolean(this.clientApkPath && fs.existsSync(this.clientApkPath)),
      usbDevices: [...this.usbDevices],
      connectedClients: Array.from(this.activeClients).map((c) => ({
        ip: c.peerIp,
        page: c.currentPage,
        name: c.deviceName || (c.peerIp === "127.0.0.1" || c.peerIp === "::1" ? "Echo Show 5" : "Touch Client"),
        type: c.deviceType || "android",
        via: c.peerIp === "127.0.0.1" || c.peerIp === "::1" ? "USB" : "Wi-Fi"
      })),
      weatherCity: this.liveState.weatherCity || "",
      locationSource: this.liveState.locationSource || "",
      locationPermission: this.liveState.locationPermission || "",
      lastEvent: this.lastEvent
    };
  }

  _buildConfigMessage(currentPage = null) {
    const g = this.config.grid;
    const pageNames = Object.keys(this.config.pages || {});
    return {
      Method: "GET_CONFIG",
      Rows: g.rows,
      Columns: g.columns,
      ButtonSpacing: g.button_spacing,
      ButtonRadius: g.button_radius,
      ButtonBackground: g.button_background,
      Theme: this.settings.deckTheme || "obsidian",
      AmbientTimeoutSec: this.settings.ambientTimeoutSec ?? 300,
      Pages: pageNames,
      CurrentPage: currentPage || this.config.default_page,
      MachineName: this.machineName,
      ClientApkVersion: this.clientApkVersion,
      ClientApkAvailable: Boolean(this.clientApkPath && fs.existsSync(this.clientApkPath))
    };
  }

  async _pushStatusPageToEcho(pageObj, { speak = false, chime = false } = {}) {
    if (!pageObj || !Array.isArray(pageObj.buttons)) return { synced: 0, page: pageObj };
    await this.tileCache.ensureDynamicSpecs(pageObj.buttons);
    const synced = this.broadcastDeckUpdate(STATUS_PAGE_ID);
    this.lastEvent = `Status: ${pageObj.title}`;
    this.onChange();
    if (chime && this.onEchoChime) {
      this.onEchoChime();
    }
    if (speak && pageObj.summary && this.onVoiceSpeak) {
      Promise.resolve(this.onVoiceSpeak(pageObj.summary, true)).catch(() => {});
    }
    return { synced, page: pageObj };
  }

  async showStatusOverview({ speak = false, chime = false } = {}) {
    const results = await this.statusMonitor.checkAllMonitors();
    const pageObj = this.statusMonitor.buildOverviewPage(results);
    const res = await this._pushStatusPageToEcho(pageObj, { speak, chime });
    return { ...res, results };
  }

  async showStatusDetail(monitorId, { speak = false, chime = false } = {}) {
    const result = await this.statusMonitor.checkMonitor(monitorId);
    const pageObj = this.statusMonitor.buildDetailPage(result);
    const res = await this._pushStatusPageToEcho(pageObj, { speak, chime });
    return { ...res, result };
  }

  async showExternalStatusPage(payload) {
    const pageObj = this.statusMonitor.buildExternalStatusPage(payload || {});
    const res = await this._pushStatusPageToEcho(pageObj, {
      speak: Boolean(payload && payload.speak),
      chime: Boolean(payload && payload.chime)
    });
    if (payload && payload.toast) {
      this.broadcastToast(String(payload.toast).slice(0, 120), payload.overallStatus === "error");
    }
    return res;
  }

  _buildButtonsMessage(pageName) {
    const pageNames = Object.keys(this.config.pages || {});
    const resolvedPage = pageName === PAGES_MENU_ID
      ? PAGES_MENU_ID
      : (pageName === STATUS_PAGE_ID
          ? STATUS_PAGE_ID
          : (this.config.pages[pageName] ? pageName : this.config.default_page));
    const buttons = resolvedPage === PAGES_MENU_ID
      ? this._virtualPagesButtons()
      : (resolvedPage === STATUS_PAGE_ID
          ? this.statusMonitor.getActiveButtons()
          : (this.config.pages[resolvedPage] || []));
    const pageIndex = (resolvedPage === PAGES_MENU_ID || resolvedPage === STATUS_PAGE_ID) ? -1 : pageNames.indexOf(resolvedPage);
    return {
      Method: "GET_BUTTONS",
      CurrentPage: resolvedPage,
      Pages: pageNames,
      PageIndex: pageIndex,
      TotalPages: pageNames.length,
      Buttons: buttons.map((btn) => {
        const liveSpec = btn.action && btn.action.type === "live" ? this._getLiveTileSpec(btn) : null;
        const isSlider = Boolean(btn.action && btn.action.type === "slider");
        const repeatable = Boolean(
          btn.action && btn.action.type === "media" &&
          (btn.action.cmd === "vol_up" || btn.action.cmd === "vol_down")
        );
        const out = {
          Position_X: btn.col,
          Position_Y: btn.row,
          BackgroundColorHex: liveSpec ? liveSpec.color : btn.color,
          Color: liveSpec ? liveSpec.color : btn.color,
          Label: liveSpec ? liveSpec.label : btn.label,
          IconBase64: this._getTileBase64(btn),
          LabelBase64: null,
          Repeatable: repeatable,
          ColSpan: btn.colSpan === 2 ? 2 : 1,
          Confirm: Boolean(btn.confirm)
        };
        if (isSlider) {
          out.TileKind = "slider";
          out.SliderMin = btn.action.min ?? 0;
          out.SliderMax = btn.action.max ?? 100;
          out.SliderValue = btn.action.target === "mac_volume" ? this.liveState.volume : 50;
        }
        return out;
      })
    };
  }

  _buildAmbientMessage() {
    const voiceSnap = this.getVoiceSnapshot ? this.getVoiceSnapshot() : null;
    const weatherText = this.liveState.weatherTemp
      ? `${this.liveState.weatherTemp} · ${this.liveState.weatherDesc || ""}`.trim()
      : "";
    return {
      Method: "AMBIENT_STATE",
      Time: this.liveState.timeStr || "",
      Date: this.liveState.dateStr || "",
      Volume: this.liveState.volume,
      Muted: Boolean(this.liveState.muted),
      Playing: Boolean(this.liveState.playing),
      Track: this.liveState.track || "",
      Artist: this.liveState.artist || "",
      Weather: weatherText,
      WeatherCity: this.liveState.weatherCity || "",
      WeatherTemp: this.liveState.weatherTemp || "",
      WeatherDesc: this.liveState.weatherDesc || "",
      WeatherCode: Number.isFinite(this.liveState.weatherCode) ? this.liveState.weatherCode : -1,
      WeatherIsDay: this.liveState.weatherIsDay === null ? -1 : (this.liveState.weatherIsDay ? 1 : 0),
      WeatherFeelsLike: this.liveState.weatherFeelsLike || "",
      WeatherHigh: this.liveState.weatherHigh || "",
      WeatherLow: this.liveState.weatherLow || "",
      CpuPct: this.liveState.cpuPct,
      RamPct: this.liveState.ramPct,
      FrontApp: this._lastFrontApp || "",
      Timers: (voiceSnap && Array.isArray(voiceSnap.timers)) ? voiceSnap.timers : []
    };
  }

  broadcastVoiceState(voicePayload) {
    if (!voicePayload || this.activeClients.size === 0) return;
    const msg = {
      Method: "VOICE_STATE",
      State: String(voicePayload.state || "off"),
      Paused: Boolean(voicePayload.paused),
      Heard: String(voicePayload.lastHeard || "").slice(0, 140),
      Reply: String(voicePayload.lastReply || "").slice(0, 180),
      Timers: Array.isArray(voicePayload.timers) ? voicePayload.timers : [],
      TimerRinging: voicePayload.timerRinging || null
    };
    for (const client of Array.from(this.activeClients)) {
      try {
        this._sendWsJson(client.socket, msg);
      } catch (_e) {
        this.activeClients.delete(client);
      }
    }
  }

  broadcastToast(message, isError = false) {
    if (!message || this.activeClients.size === 0) return;
    const msg = {
      Method: "TOAST",
      Message: String(message).slice(0, 120),
      IsError: Boolean(isError)
    };
    for (const client of Array.from(this.activeClients)) {
      try {
        this._sendWsJson(client.socket, msg);
      } catch (_e) {
        this.activeClients.delete(client);
      }
    }
  }

  broadcastEnterAmbient() {
    let sent = 0;
    const ambient = this._buildAmbientMessage();
    for (const client of Array.from(this.activeClients)) {
      try {
        this._sendWsJson(client.socket, ambient);
        this._sendWsJson(client.socket, { Method: "ENTER_AMBIENT" });
        sent += 1;
      } catch (_e) {
        this.activeClients.delete(client);
      }
    }
    if (sent > 0) {
      this._refreshAndPushAmbient().catch(() => {});
    }
    return sent;
  }

  broadcastAmbientState() {
    if (this.activeClients.size === 0) return;
    const msg = this._buildAmbientMessage();
    for (const client of Array.from(this.activeClients)) {
      try {
        this._sendWsJson(client.socket, msg);
      } catch (_e) {
        this.activeClients.delete(client);
      }
    }
  }

  _sendWsJson(socket, obj) {
    if (!socket || socket.destroyed) return false;
    const payload = Buffer.from(JSON.stringify(obj), "utf8");
    socket.write(buildWsFrame(0x1, payload));
    return true;
  }

  broadcastDeckUpdate(targetPage) {
    let sent = 0;
    for (const client of Array.from(this.activeClients)) {
      if (targetPage && (targetPage === PAGES_MENU_ID || targetPage === STATUS_PAGE_ID || this.config.pages[targetPage])) {
        client.currentPage = targetPage;
      } else if (client.currentPage !== PAGES_MENU_ID && client.currentPage !== STATUS_PAGE_ID && !this.config.pages[client.currentPage]) {
        client.currentPage = this.config.default_page;
      }
      try {
        this._sendWsJson(client.socket, this._buildConfigMessage(client.currentPage));
        this._sendWsJson(client.socket, this._buildButtonsMessage(client.currentPage));
        sent += 1;
      } catch (_e) {
        this.activeClients.delete(client);
      }
    }
    return sent;
  }

  findButton(pageName, row, col) {
    const list = pageName === PAGES_MENU_ID
      ? this._virtualPagesButtons()
      : (pageName === STATUS_PAGE_ID
          ? this.statusMonitor.getActiveButtons()
          : (this.config.pages[pageName] || []));
    return list.find((b) => b.row === row && b.col === col) || null;
  }

  _execKeyCode(keyCode, modList) {
    return new Promise((resolve) => {
      const safeCode = Number.parseInt(keyCode, 10);
      if (!Number.isFinite(safeCode) || safeCode < 0 || safeCode > 127) {
        resolve({ ok: false, warning: "Invalid key code" });
        return;
      }
      const modClause = modList.length > 0 ? ` using {${modList.join(", ")}}` : "";
      const script = `tell application "System Events" to key code ${safeCode}${modClause}`;
      execFile("/usr/bin/osascript", ["-e", script], { timeout: 5000 }, (err, _stdout, stderr) => {
        if (err) {
          const msg = String(stderr || err.message || "");
          if (/1002|not allowed to send keystrokes|assistive access/i.test(msg)) {
            resolve({
              ok: false,
              warning: "Grant Accessibility permission to Mac Deck Studio in System Settings -> Privacy & Security -> Accessibility"
            });
            return;
          }
          resolve({ ok: false, warning: "Could not send shortcut" });
          return;
        }
        resolve({ ok: true });
      });
    });
  }

  _readClipboardText() {
    return new Promise((resolve) => {
      execFile("/usr/bin/pbpaste", [], { timeout: 2000, maxBuffer: 65536 }, (err, stdout) => {
        resolve(err ? null : stdout);
      });
    });
  }

  _writeClipboardText(text) {
    return new Promise((resolve) => {
      const child = spawn("/usr/bin/pbcopy", [], { stdio: ["pipe", "ignore", "ignore"] });
      child.on("error", () => resolve(false));
      child.on("close", (code) => resolve(code === 0));
      child.stdin.end(String(text || ""), "utf8");
    });
  }

  async _execHotkey(action) {
    const key = String(action.key || "").toLowerCase();
    const keyCode = MAC_KEY_CODES[key];
    if (keyCode === undefined) return { ok: false, warning: "Unsupported key" };
    const mods = [];
    for (const m of Array.isArray(action.modifiers) ? action.modifiers : []) {
      const mapped = MAC_MODIFIERS[String(m || "").toLowerCase()];
      if (mapped && !mods.includes(mapped)) mods.push(mapped);
    }
    return this._execKeyCode(keyCode, mods);
  }

  async _execSnippet(action) {
    const text = typeof action.text === "string" ? action.text.replace(/\0/g, "").slice(0, 4000) : "";
    if (!text) return { ok: false };
    const prevClip = await this._readClipboardText();
    const copied = await this._writeClipboardText(text);
    if (!copied) return { ok: false, warning: "Could not write snippet to clipboard" };
    const pasteRes = await this._execKeyCode(MAC_KEY_CODES.v, [MAC_MODIFIERS.command]);
    if (pasteRes.ok && action.pressEnter) {
      await new Promise((r) => setTimeout(r, 80));
      await this._execKeyCode(MAC_KEY_CODES.return, []);
    }
    if (prevClip !== null) {
      setTimeout(() => {
        this._writeClipboardText(prevClip);
      }, 350);
    }
    return pasteRes;
  }

  async _execShortcut(action) {
    const name = String(action.name || "").trim();
    if (!name || name.length > 128 || /[\x00-\x1f\x7f]/.test(name)) {
      return { ok: false, warning: "Invalid Shortcut name" };
    }
    const available = await listMacShortcuts();
    if (!available.includes(name)) {
      return { ok: false, warning: `Shortcut '${name}' not found in Shortcuts.app` };
    }
    execFile("/usr/bin/shortcuts", ["run", name], () => {});
    return { ok: true };
  }

  async _execWebhook(action) {
    const safeUrl = validateWebhookUrl(action.url);
    if (!safeUrl) return { ok: false, warning: "Blocked or invalid webhook URL" };
    const method = action.method === "GET" ? "GET" : "POST";
    const headers = { "User-Agent": "Mac-Deck-Studio/1.4.0" };
    const opts = {
      method,
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(8000)
    };
    if (method === "POST" && action.body) {
      let isJson = false;
      try {
        JSON.parse(action.body);
        isJson = true;
      } catch (_e) {
        isJson = false;
      }
      headers["Content-Type"] = isJson ? "application/json" : "text/plain; charset=utf-8";
      opts.body = action.body;
    }
    try {
      const resp = await fetch(safeUrl, opts);
      if (!resp.ok) {
        return { ok: false, warning: `Webhook returned HTTP ${resp.status}` };
      }
      // Bidirectional Smart Webhook: parse JSON response & update live tile slot if configured
      if (action.jsonPath && action.targetSlotId) {
        try {
          const text = (await resp.text()).slice(0, 65536);
          const parsed = JSON.parse(text);
          const val = extractJsonPath(parsed, action.jsonPath);
          if (val !== undefined && val !== null) {
            const bigText = String(typeof val === "object" ? JSON.stringify(val) : val).slice(0, 14);
            this.externalTileStates.set("external:" + action.targetSlotId, {
              label: action.targetSlotId.slice(0, 18),
              color: "#16A34A",
              bigText,
              subText: "Updated",
              updatedAt: Date.now()
            });
            this._tickLiveWidgets(true).catch(() => {});
          }
        } catch (_e) {
          // Non-JSON body; still succeeded
        }
      }
      return { ok: true, status: resp.status };
    } catch (err) {
      return { ok: false, warning: "Webhook error: " + (err && err.message ? err.message : "request failed") };
    }
  }

  async _execLiveTap(action) {
    const widget = action.widget;
    if (widget === "volume") {
      await new Promise((r) => execFile(MEDIA_COMMANDS.mute[0], MEDIA_COMMANDS.mute[1], () => r()));
      setTimeout(() => this._tickLiveWidgets(true), 220);
      return { ok: true, label: "Toggled Mute" };
    }
    if (widget === "now_playing") {
      await new Promise((r) => execFile(MEDIA_COMMANDS.play_pause[0], MEDIA_COMMANDS.play_pause[1], () => r()));
      setTimeout(() => this._tickLiveWidgets(true), 300);
      return { ok: true, label: "Toggled Play/Pause" };
    }
    if (widget === "system_stats") {
      execFile("/usr/bin/open", ["-a", "/System/Applications/Utilities/Activity Monitor.app"], () => {});
      return { ok: true, label: "Opened Activity Monitor" };
    }
    if (widget === "mic_mute") {
      const nextVol = this.liveState.micMuted ? Math.max(25, this._savedMicVolume || 80) : 0;
      await new Promise((r) => {
        execFile("/usr/bin/osascript", ["-e", `set volume input volume ${nextVol}`], () => r());
      });
      this.liveState.micMuted = nextVol === 0;
      this.liveState.micVolume = nextVol;
      setTimeout(() => this._tickLiveWidgets(true), 180);
      return { ok: true, label: nextVol === 0 ? "Mac Mic Muted" : "Mac Mic Unmuted" };
    }
    if (widget === "ollama_status") {
      const appPath = resolveAppPath("Ollama");
      if (appPath) {
        execFile("/usr/bin/open", ["-a", appPath], () => {});
        setTimeout(() => this._tickLiveWidgets(true), 1500);
        return { ok: true, label: "Opened Ollama" };
      }
      await this._tickLiveWidgets(true);
      return { ok: true, label: this.liveState.ollamaOnline ? "Ollama Online" : "Ollama Offline" };
    }
    if (widget === "dnd_status") {
      const avail = await listMacShortcuts();
      const dndShortcut = avail.find((n) => /do not disturb|focus/i.test(n));
      if (dndShortcut) {
        execFile("/usr/bin/shortcuts", ["run", dndShortcut], () => {});
        setTimeout(() => this._tickLiveWidgets(true), 600);
        return { ok: true, label: `Ran ${dndShortcut}` };
      }
      await this._tickLiveWidgets(true);
      return { ok: true, label: this.liveState.dndActive ? "Focus Active" : "Focus Off" };
    }
    if (widget === "weather") {
      await this._probeWeather(true);
      await this._tickLiveWidgets(true);
      return { ok: true, label: this.liveState.weatherTemp ? `Weather: ${this.liveState.weatherTemp}` : "Refreshed Weather" };
    }
    if (widget === "runner_status") {
      const ext = this.externalTileStates.get("runner_status");
      const isFresh = Boolean(ext && (Date.now() - ext.updatedAt) <= EXTERNAL_STATE_STALE_MS);
      if (isFresh && ext.active) {
        try {
          await fetch(`http://127.0.0.1:${this.runnerPort}/api/abort`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}",
            signal: AbortSignal.timeout(3000)
          });
          this.onVoiceStopSpeaking();
          return { ok: true, label: "Aborted active AI run" };
        } catch (_e) {
          return { ok: false, label: "Could not reach Deck Runner to abort" };
        }
      }
      execFile("/usr/bin/open", [`http://127.0.0.1:${this.runnerPort}/`], () => {});
      return { ok: true, label: "Opened AI Mission Control" };
    }
    if (widget === "runner_tps" || widget === "runner_model" || widget === "runner_vram") {
      execFile("/usr/bin/open", [`http://127.0.0.1:${this.runnerPort}/`], () => {});
      return { ok: true, label: "Opened AI Mission Control" };
    }
    if (widget === "obs_status") {
      const res = await this.addonManager.testObs();
      await this._tickLiveWidgets(true);
      return { ok: res.ok, label: res.ok ? `OBS: ${res.currentScene || "Connected"}` : (res.error || "OBS Offline") };
    }
    if (widget === "ha_entity") {
      const eid = String(action.entityId || "").trim().toLowerCase();
      if (!eid) return { ok: false, label: "Set Home Assistant entity ID" };
      const domain = eid.includes(".") ? eid.split(".")[0] : "homeassistant";
      const res = await this.addonManager.ha.callService(domain, "toggle", { entity_id: eid });
      setTimeout(() => {
        this.addonManager.ha.getState(eid).then(() => this._tickLiveWidgets(true)).catch(() => {});
      }, 350);
      return { ok: res.ok, label: res.ok ? `Toggled ${eid}` : (res.error || "HA Error") };
    }
    if (widget === "caffeine_status") {
      const res = this.addonManager.caffeine.toggle();
      await this._tickLiveWidgets(true);
      return { ok: !res.warning, label: res.label || "Caffeine toggled" };
    }
    if (widget === "pomodoro_status") {
      const res = this.addonManager.pomodoro.togglePause();
      await this._tickLiveWidgets(true);
      return { ok: true, label: res.label || "Pomodoro toggled" };
    }
    if (widget === "elgato_light") {
      const res = await this.addonManager.lights.toggleElgato();
      await this._tickLiveWidgets(true);
      return { ok: res.ok, label: res.ok ? res.label : (res.error || "Elgato offline") };
    }
    if (widget === "external_slot") {
      await this._tickLiveWidgets(true);
      return { ok: true, label: "Refreshed Custom Tile" };
    }
    await this._tickLiveWidgets(true);
    return { ok: true, label: "Refreshed Live Tile" };
  }

  async _execSingleAction(action, currentPage) {
    if (!action || typeof action !== "object") return { nextPage: currentPage, warning: null };

    if (action.type === "status_cmd") {
      if (action.cmd === "detail" && action.monitorId) {
        await this.showStatusDetail(action.monitorId, { speak: true });
        return { nextPage: STATUS_PAGE_ID, warning: null };
      }
      if (action.cmd === "refresh_detail" && action.monitorId) {
        await this.showStatusDetail(action.monitorId, { speak: false });
        return { nextPage: STATUS_PAGE_ID, warning: null };
      }
      if (action.cmd === "refresh_overview") {
        await this.showStatusOverview({ speak: false });
        return { nextPage: STATUS_PAGE_ID, warning: null };
      }
      if (action.cmd === "speak") {
        const sum = this.statusMonitor.activePage && this.statusMonitor.activePage.summary;
        if (sum && this.onVoiceSpeak) {
          Promise.resolve(this.onVoiceSpeak(sum, true)).catch(() => {});
        }
        return { nextPage: currentPage, warning: null };
      }
      return { nextPage: currentPage, warning: null };
    }

    if (action.type === "page") {
      const target = String(action.page || "");
      if (target === PAGES_MENU_ID || target === STATUS_PAGE_ID || this.config.pages[target]) {
        this.lastEvent = target === PAGES_MENU_ID ? "Opened All Pages" : `Switched page -> ${target}`;
        this.onChange();
        return { nextPage: target, warning: null };
      }
      return { nextPage: currentPage, warning: null };
    }

    if (action.type === "open_app") {
      const resolved = resolveAppPath(action.app);
      if (!resolved) return { nextPage: currentPage, warning: null };
      const appTitle = path.basename(resolved, ".app");
      this.lastEvent = `Opened ${appTitle}`;
      execFile("/usr/bin/open", ["-a", resolved], (err) => {
        if (err) {
          this.lastEvent = `Failed to open ${appTitle}`;
          this.onChange();
        }
      });
      this.onChange();
      return { nextPage: currentPage, warning: null };
    }

    if (action.type === "open_url") {
      const safeUrl = validateHttpUrl(action.url);
      if (!safeUrl) return { nextPage: currentPage, warning: null };
      const host = new URL(safeUrl).hostname;
      this.lastEvent = `Opened ${host}`;
      execFile("/usr/bin/open", [safeUrl], (err) => {
        if (err) {
          this.lastEvent = `Failed to open ${host}`;
          this.onChange();
        }
      });
      this.onChange();
      return { nextPage: currentPage, warning: null };
    }

    if (action.type === "media") {
      if (action.cmd === "ambient_clock") {
        this.lastEvent = "Switched Echo to Ambient Clock";
        this.broadcastEnterAmbient();
        this.onChange();
        return { nextPage: currentPage, warning: null };
      }
      if (action.cmd === "status_board") {
        await this.showStatusOverview({ speak: false });
        return { nextPage: STATUS_PAGE_ID, warning: null };
      }
      if (action.cmd === "sound_echo_chime") {
        this.lastEvent = "Played Echo Chime";
        this.onEchoChime();
        this.broadcastToast("Echo Chime");
        this.onChange();
        return { nextPage: currentPage, warning: null };
      }
      if (action.cmd === "voice_listen") {
        this.lastEvent = "Voice: Push-to-Talk triggered";
        this.onVoiceTrigger();
        this.onChange();
        return { nextPage: currentPage, warning: null };
      }
      if (action.cmd === "voice_pause") {
        this.onVoicePauseToggle();
        this.onChange();
        return { nextPage: currentPage, warning: null };
      }
      if (action.cmd === "voice_stop") {
        this.lastEvent = "Voice: Interrupted reply";
        this.onVoiceStopSpeaking();
        this.onChange();
        return { nextPage: currentPage, warning: null };
      }
      const entry = MEDIA_COMMANDS[action.cmd];
      if (!entry) return { nextPage: currentPage, warning: null };
      const meta = MEDIA_ACTIONS_META.find((m) => m.cmd === action.cmd);
      this.lastEvent = meta ? meta.label : `Triggered ${action.cmd}`;
      execFile(entry[0], entry[1], () => {});
      if (action.cmd === "vol_up" || action.cmd === "vol_down" || action.cmd === "mute" || action.cmd === "play_pause" || action.cmd === "next" || action.cmd === "prev") {
        setTimeout(() => this._refreshAndPushAmbient().catch(() => {}), 260);
      }
      this.onChange();
      return { nextPage: currentPage, warning: null };
    }

    if (action.type === "hotkey") {
      const res = await this._execHotkey(action);
      this.lastEvent = res.ok ? `Sent hotkey ${[...(action.modifiers || []), action.key].join("+")}` : (res.warning || "Hotkey failed");
      this.onChange();
      return { nextPage: currentPage, warning: res.ok ? null : res.warning };
    }

    if (action.type === "snippet") {
      const res = await this._execSnippet(action);
      this.lastEvent = res.ok ? "Pasted text snippet" : (res.warning || "Snippet failed");
      this.onChange();
      return { nextPage: currentPage, warning: res.ok ? null : res.warning };
    }

    if (action.type === "shortcut") {
      const res = await this._execShortcut(action);
      this.lastEvent = res.ok ? `Ran Shortcut: ${action.name}` : (res.warning || "Shortcut failed");
      this.onChange();
      return { nextPage: currentPage, warning: res.ok ? null : res.warning };
    }

    if (action.type === "webhook") {
      const res = await this._execWebhook(action);
      this.lastEvent = res.ok ? `Webhook ${res.status} OK` : (res.warning || "Webhook failed");
      this.onChange();
      return { nextPage: currentPage, warning: res.ok ? null : res.warning };
    }

    if (action.type === "addon") {
      const res = await this.addonManager.executeAddonAction(action, {
        execHotkey: (hk) => this._execHotkey(hk),
        execOpenUrl: (u) => {
          const safeUrl = validateHttpUrl(u);
          if (!safeUrl) return { ok: false, warning: "Invalid URL" };
          execFile("/usr/bin/open", [safeUrl], () => {});
          return { ok: true, label: `Opened ${new URL(safeUrl).hostname}` };
        }
      });
      this.lastEvent = res.ok ? (res.label || `Addon: ${action.addonId}`) : (res.warning || res.error || "Addon failed");
      this.onChange();
      if (action.addonId === "obs-studio" || action.addonId === "home-assistant" || action.addonId === "mac-pro-tricks") {
        setTimeout(() => this._tickLiveWidgets(true).catch(() => {}), 300);
      }
      return { nextPage: currentPage, warning: res.ok ? null : (res.warning || res.error) };
    }

    if (action.type === "slider") {
      // Tap fallback on fixed-button clients (Echo Show 5): step volume/value by +10% wrapping at max
      const min = action.min ?? 0;
      const max = action.max ?? 100;
      const cur = action.target === "mac_volume" ? this.liveState.volume : 50;
      const next = cur + 10 > max ? min : cur + 10;
      const res = await this._execSliderSet(action, next);
      return { nextPage: currentPage, warning: res.ok ? null : res.warning };
    }

    if (action.type === "live") {
      const res = await this._execLiveTap(action);
      this.lastEvent = res.label || "Live tile tapped";
      this.onChange();
      return { nextPage: currentPage, warning: null };
    }

    if (action.type === "delay") {
      const ms = Math.min(5000, Math.max(100, Number.parseInt(action.ms, 10) || 400));
      await new Promise((r) => setTimeout(r, ms));
      return { nextPage: currentPage, warning: null };
    }

    return { nextPage: currentPage, warning: null };
  }

  async _execSliderSet(action, rawValue) {
    if (!action || action.type !== "slider") return { ok: false, warning: "Not a slider tile" };
    const min = action.min ?? 0;
    const max = action.max ?? 100;
    const clamped = Math.max(min, Math.min(max, Math.round(Number(rawValue) || 0)));

    if (action.target === "mac_volume") {
      await new Promise((resolve) => {
        execFile(
          "/usr/bin/osascript",
          ["-e", `set volume output muted false\nset volume output volume ${clamped}`],
          () => resolve()
        );
      });
      this.liveState.volume = clamped;
      this.liveState.muted = false;
      this.lastEvent = `Volume set to ${clamped}%`;
      this.broadcastAmbientState();
      this._tickLiveWidgets(true).catch(() => {});
      this.onChange();
      return { ok: true, value: clamped };
    }

    if (action.target === "obs_volume") {
      const res = await this.addonManager.obs.setInputVolumePercent(action.inputName || "Mic/Aux", clamped);
      this.lastEvent = res.ok ? res.label : (res.error || "OBS slider failed");
      this.onChange();
      return { ok: res.ok, warning: res.error };
    }

    if (action.target === "ha_brightness") {
      const eid = String(action.entityId || "").trim().toLowerCase();
      if (!eid) return { ok: false, warning: "Set Home Assistant light entity ID" };
      const res = clamped <= 0
        ? await this.addonManager.ha.callService("light", "turn_off", { entity_id: eid })
        : await this.addonManager.ha.callService("light", "turn_on", { entity_id: eid, brightness_pct: clamped });
      this.lastEvent = res.ok ? `${eid} -> ${clamped}%` : (res.error || "HA dimmer failed");
      this.onChange();
      return { ok: res.ok, warning: res.error };
    }

    if (action.target === "elgato_brightness") {
      const res = await this.addonManager.lights.setElgato({ on: clamped > 0, brightness: clamped });
      this.lastEvent = res.ok ? res.label : (res.error || "Elgato slider failed");
      this.onChange();
      this._tickLiveWidgets(true).catch(() => {});
      return { ok: res.ok, warning: res.error };
    }

    if (action.target === "elgato_temp") {
      const kelvin = Math.round(2900 + (clamped / 100) * (7000 - 2900));
      const res = await this.addonManager.lights.setElgato({ on: true, kelvin });
      this.lastEvent = res.ok ? `Key Light ${kelvin}K` : (res.error || "Elgato temp failed");
      this.onChange();
      return { ok: res.ok, warning: res.error };
    }

    if (action.target === "wled_brightness") {
      const res = await this.addonManager.lights.setWled({ on: clamped > 0, brightnessPct: clamped });
      this.lastEvent = res.ok ? `WLED ${clamped}%` : (res.error || "WLED slider failed");
      this.onChange();
      return { ok: res.ok, warning: res.error };
    }

    if (action.target === "midi_cc") {
      const res = this.addonManager.midi.sendCCPercent({
        channel: action.channel || 1,
        cc: action.cc ?? 1,
        percent: clamped
      });
      this.lastEvent = res.ok ? res.label : (res.warning || "CoreMIDI failed");
      this.onChange();
      return { ok: res.ok, warning: res.warning };
    }

    return { ok: false, warning: "Unsupported slider target" };
  }

  async executeAction(btn, currentPage) {
    const action = btn.action || {};
    if (action.type === "multi" && Array.isArray(action.steps)) {
      let nextPage = currentPage;
      let warning = null;
      const steps = action.steps.slice(0, 12);
      for (const step of steps) {
        if (!step || step.type === "multi") continue;
        const res = await this._execSingleAction(step, nextPage);
        nextPage = res.nextPage;
        if (res.warning && !warning) warning = res.warning;
      }
      this.lastEvent = warning || `Ran routine: ${btn.label || "Multi-Action"}`;
      this.onChange();
      return { nextPage, warning };
    }
    return this._execSingleAction(action, currentPage);
  }

  _normalizeIp(rawIp) {
    if (!rawIp) return "";
    return rawIp.startsWith("::ffff:") ? rawIp.slice(7) : rawIp;
  }

  _isIpAllowed(peerIp) {
    if (peerIp === "127.0.0.1" || peerIp === "::1") return true;
    if (this.settings.allowedIps.includes(peerIp)) return true;
    if (this.settings.allowPrivateLan && isPrivateLanIp(peerIp)) return true;
    return false;
  }

  _authorizeClient(peerIp, clientId, presentedToken) {
    if (!this._isIpAllowed(peerIp)) return false;
    if (typeof presentedToken === "string" && presentedToken.length === this.token.length) {
      if (crypto.timingSafeEqual(Buffer.from(presentedToken), Buffer.from(this.token))) {
        if (clientId && !this.pairedClients.has(clientId)) {
          this.pairedClients.add(clientId);
          this._savePairedClients();
        }
        return true;
      }
    }
    if (clientId && this.pairedClients.has(clientId)) return true;
    if (this.settings.autoPairAllowedIp && clientId && clientId.length <= 128) {
      this.pairedClients.add(clientId);
      this._savePairedClients();
      return true;
    }
    return false;
  }

  _securityHeaders(origin) {
    const headers = {
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      "Cache-Control": "no-store"
    };
    if (origin && ALLOWED_CORS_ORIGINS.has(origin)) {
      headers["Access-Control-Allow-Origin"] = origin;
      headers["Access-Control-Allow-Methods"] = "GET, OPTIONS";
      headers["Access-Control-Allow-Headers"] = "Content-Type";
      headers.Vary = "Origin";
    }
    return headers;
  }

  _isLoopbackIp(peerIp) {
    return peerIp === "127.0.0.1" || peerIp === "::1";
  }

  _verifyBearerToken(req) {
    const auth = String(req.headers.authorization || "");
    if (!auth.startsWith("Bearer ")) return false;
    const presented = auth.slice(7).trim();
    if (presented.length !== this.token.length || presented.length === 0) return false;
    try {
      return crypto.timingSafeEqual(Buffer.from(presented, "utf8"), Buffer.from(this.token, "utf8"));
    } catch (_e) {
      return false;
    }
  }

  _readJsonBody(req, maxBytes = MAX_PUSH_BODY_BYTES) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let total = 0;
      let done = false;
      req.on("data", (chunk) => {
        if (done) return;
        total += chunk.length;
        if (total > maxBytes) {
          done = true;
          reject(Object.assign(new Error("Payload too large"), { statusCode: 413 }));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => {
        if (done) return;
        done = true;
        if (total === 0) {
          resolve({});
          return;
        }
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            reject(Object.assign(new Error("JSON body must be an object"), { statusCode: 400 }));
            return;
          }
          resolve(parsed);
        } catch (_e) {
          reject(Object.assign(new Error("Invalid JSON body"), { statusCode: 400 }));
        }
      });
      req.on("error", () => {
        if (!done) {
          done = true;
          reject(Object.assign(new Error("Request read failed"), { statusCode: 400 }));
        }
      });
    });
  }

  _sanitizeExternalTilePatch(raw) {
    if (!raw || typeof raw !== "object") return null;
    const cleanText = (v, maxLen) => (typeof v === "string"
      ? v.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, maxLen)
      : "");
    const colorRaw = typeof raw.color === "string" ? raw.color.trim() : "";
    const color = HEX_COLOR_RE.test(colorRaw) ? colorRaw : null;
    const label = cleanText(raw.label, 24);
    const bigText = cleanText(raw.bigText, 12);
    const subText = cleanText(raw.subText, 24);
    const symbolRaw = typeof raw.symbol === "string" ? raw.symbol.trim() : "";
    const symbol = SYMBOL_NAME_RE.test(symbolRaw) ? symbolRaw : null;
    return {
      label: label || null,
      color,
      bigText: bigText || null,
      subText,
      symbol,
      active: Boolean(raw.active),
      updatedAt: Date.now()
    };
  }

  _scheduleExternalTilePush() {
    if (this._extPushTimer) {
      this._extPushPending = true;
      return;
    }
    this._extPushTimer = setTimeout(() => {
      this._extPushTimer = null;
      this._flushExternalTilePush().catch(() => {});
    }, 350);
  }

  async _flushExternalTilePush() {
    if (this._extPushInFlight) {
      this._extPushPending = true;
      return;
    }
    this._extPushInFlight = true;
    try {
      const visiblePages = new Set();
      for (const c of this.activeClients) {
        if (c.currentPage && c.currentPage !== PAGES_MENU_ID) {
          visiblePages.add(c.currentPage);
        }
      }
      const externalLiveBtns = [];
      for (const pageName of visiblePages) {
        for (const btn of this.config.pages[pageName] || []) {
          const w = btn && btn.action && btn.action.type === "live" ? btn.action.widget : "";
          if (w === "runner_tps" || w === "runner_model" || w === "runner_vram" || w === "runner_status" || w === "external_slot") {
            externalLiveBtns.push(btn);
          }
        }
      }
      if (externalLiveBtns.length === 0) return;
      const specs = externalLiveBtns.map((b) => this._getLiveTileSpec(b)).filter(Boolean);
      await this.tileCache.ensureDynamicSpecs(specs);
      for (const client of Array.from(this.activeClients)) {
        if (visiblePages.has(client.currentPage)) {
          try {
            this._sendWsJson(client.socket, this._buildButtonsMessage(client.currentPage));
          } catch (_e) {
            this.activeClients.delete(client);
          }
        }
      }
    } finally {
      this._extPushInFlight = false;
      if (this._extPushPending) {
        this._extPushPending = false;
        this._scheduleExternalTilePush();
      }
    }
  }

  async _handleLocalApiRequest(req, res, peerIp, reqPath, secHeaders) {
    // Strictly local-only Push API: loopback IP + Bearer .bridge_token + zero browser Origin
    const apiHeaders = {
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8"
    };

    if (!this._isLoopbackIp(peerIp)) {
      res.writeHead(403, apiHeaders);
      res.end('{"error":"loopback_only"}');
      return;
    }
    if (req.headers.origin) {
      res.writeHead(403, apiHeaders);
      res.end('{"error":"browser_origin_blocked"}');
      return;
    }
    if (!this.pushLimiter.allow(peerIp)) {
      res.writeHead(429, apiHeaders);
      res.end('{"error":"rate_limited"}');
      return;
    }
    if (!this._verifyBearerToken(req)) {
      res.writeHead(401, apiHeaders);
      res.end('{"error":"unauthorized"}');
      return;
    }

    if (req.method === "GET" && reqPath === "/api/v1/info") {
      const voiceSnap = this.getVoiceSnapshot ? this.getVoiceSnapshot() : null;
      res.writeHead(200, apiHeaders);
      res.end(JSON.stringify({
        ok: true,
        machineName: this.machineName,
        version: this.clientApkVersion,
        port: this.settings.port,
        connectedClients: this.activeClients.size,
        pages: Object.keys(this.config.pages || {}),
        monitors: this.statusMonitor.listMonitors().map((m) => ({ id: m.id, name: m.name, kind: m.kind })),
        voiceReady: Boolean(voiceSnap && voiceSnap.enabled),
        weather: {
          city: this.liveState.weatherCity || "",
          temp: this.liveState.weatherTemp || "",
          desc: this.liveState.weatherDesc || "",
          source: this.liveState.locationSource || "",
          permission: this.liveState.locationPermission || ""
        }
      }));
      return;
    }

    if (req.method === "GET" && reqPath === "/api/v1/monitors") {
      const results = await this.statusMonitor.checkAllMonitors();
      res.writeHead(200, apiHeaders);
      res.end(JSON.stringify({ ok: true, results }));
      return;
    }

    if (req.method !== "POST") {
      res.writeHead(405, apiHeaders);
      res.end('{"error":"method_not_allowed"}');
      return;
    }

    let body;
    try {
      body = await this._readJsonBody(req, MAX_PUSH_BODY_BYTES);
    } catch (err) {
      res.writeHead(err.statusCode || 400, apiHeaders);
      res.end(JSON.stringify({ error: err.message || "invalid_body" }));
      return;
    }

    if (reqPath === "/api/v1/tile-state") {
      if (Number.isInteger(body.runnerPort) && body.runnerPort >= 1024 && body.runnerPort <= 65535) {
        this.runnerPort = body.runnerPort;
      }
      const updates = body.tiles && typeof body.tiles === "object" && !Array.isArray(body.tiles)
        ? body.tiles
        : (typeof body.widget === "string" ? { [body.widget]: body } : null);
      if (!updates) {
        res.writeHead(400, apiHeaders);
        res.end('{"error":"missing_tiles_object"}');
        return;
      }
      let updatedCount = 0;
      const entries = Object.entries(updates).slice(0, 24);
      for (const [rawKey, rawPatch] of entries) {
        const key = String(rawKey || "").trim();
        let stateKey = null;
        if (key === "runner_tps" || key === "runner_model" || key === "runner_vram" || key === "runner_status") {
          stateKey = key;
        } else if (key.startsWith("external:")) {
          const slotId = key.slice("external:".length);
          if (EXTERNAL_SLOT_ID_RE.test(slotId)) stateKey = key;
        } else if (EXTERNAL_SLOT_ID_RE.test(key)) {
          stateKey = "external:" + key;
        }
        if (!stateKey) continue;
        const clean = this._sanitizeExternalTilePatch(rawPatch);
        if (!clean) continue;
        this.externalTileStates.set(stateKey, clean);
        updatedCount += 1;
      }
      if (updatedCount > 0) {
        this._scheduleExternalTilePush();
      }
      res.writeHead(200, apiHeaders);
      res.end(JSON.stringify({ ok: true, updated: updatedCount, clients: this.activeClients.size }));
      return;
    }

    if (reqPath === "/api/v1/toast") {
      const msg = typeof body.message === "string" ? body.message.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 120) : "";
      if (!msg) {
        res.writeHead(400, apiHeaders);
        res.end('{"error":"missing_message"}');
        return;
      }
      this.broadcastToast(msg, Boolean(body.isError));
      this.lastEvent = msg;
      this.onChange();
      res.writeHead(200, apiHeaders);
      res.end(JSON.stringify({ ok: true, clients: this.activeClients.size }));
      return;
    }

    if (reqPath === "/api/v1/speak") {
      const text = typeof body.text === "string" ? body.text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, " ").trim().slice(0, 2000) : "";
      if (!text) {
        res.writeHead(400, apiHeaders);
        res.end('{"error":"missing_text"}');
        return;
      }
      if (!this.onVoiceSpeak) {
        res.writeHead(503, apiHeaders);
        res.end('{"error":"voice_unavailable"}');
        return;
      }
      Promise.resolve(this.onVoiceSpeak(text, body.interrupt !== false)).catch(() => {});
      res.writeHead(202, apiHeaders);
      res.end(JSON.stringify({ ok: true, accepted: true }));
      return;
    }

    if (reqPath === "/api/v1/speak/stop") {
      this.onVoiceStopSpeaking();
      res.writeHead(200, apiHeaders);
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (reqPath === "/api/v1/status-page") {
      const pushed = await this.showExternalStatusPage(body);
      res.writeHead(200, apiHeaders);
      res.end(JSON.stringify({ ok: true, clients: pushed.synced, title: pushed.page.title }));
      return;
    }

    if (reqPath === "/api/v1/page") {
      const target = String(body.page || "").trim();
      if (target === "ambient") {
        const sent = this.broadcastEnterAmbient();
        res.writeHead(200, apiHeaders);
        res.end(JSON.stringify({ ok: true, page: "ambient", clients: sent }));
        return;
      }
      if (target === STATUS_PAGE_ID || target === "status") {
        const pushed = await this.showStatusOverview({ speak: Boolean(body.speak) });
        res.writeHead(200, apiHeaders);
        res.end(JSON.stringify({ ok: true, page: STATUS_PAGE_ID, clients: pushed.synced }));
        return;
      }
      if (target === PAGES_MENU_ID || this.config.pages[target]) {
        const sent = this.broadcastDeckUpdate(target);
        res.writeHead(200, apiHeaders);
        res.end(JSON.stringify({ ok: true, page: target, clients: sent }));
        return;
      }
      res.writeHead(404, apiHeaders);
      res.end('{"error":"unknown_page"}');
      return;
    }

    if (reqPath === "/api/v1/chime") {
      this.onEchoChime();
      res.writeHead(200, apiHeaders);
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (reqPath === "/api/v1/hud") {
      if (this.onHudUpdate) {
        const cleanHud = {
          action: ["show", "update", "hide"].includes(body.action) ? body.action : "update",
          runId: typeof body.runId === "string" ? body.runId.slice(0, 64) : "",
          title: typeof body.title === "string" ? body.title.replace(/[\x00-\x1f\x7f]/g, " ").slice(0, 80) : "AI Mission Control",
          status: typeof body.status === "string" ? body.status.replace(/[\x00-\x1f\x7f]/g, " ").slice(0, 32) : "idle",
          model: typeof body.model === "string" ? body.model.replace(/[\x00-\x1f\x7f]/g, " ").slice(0, 80) : "",
          tps: Number.isFinite(Number(body.tps)) ? Number(body.tps) : 0,
          tool: typeof body.tool === "string" ? body.tool.replace(/[\x00-\x1f\x7f]/g, " ").slice(0, 64) : "",
          text: typeof body.text === "string" ? body.text.replace(/\0/g, "").slice(0, 16000) : "",
          runnerPort: Number.isInteger(body.runnerPort) && body.runnerPort >= 1024 && body.runnerPort <= 65535
            ? body.runnerPort
            : this.runnerPort
        };
        this.onHudUpdate(cleanHud);
      }
      res.writeHead(200, apiHeaders);
      res.end(JSON.stringify({ ok: true, hudSupported: Boolean(this.onHudUpdate) }));
      return;
    }

    res.writeHead(404, apiHeaders);
    res.end('{"error":"not_found"}');
  }

  _webSecurityHeaders() {
    return {
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' ws: wss:; frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      "Cache-Control": "no-store"
    };
  }

  _getValidWebSession(req) {
    const cookies = parseCookies(req.headers.cookie || "");
    const sid = cookies.macdeck_sid;
    if (!sid || sid.length < 32 || sid.length > 128) return null;
    const sess = this.webSessions.get(sid);
    if (!sess) return null;
    if (Date.now() > sess.expiresAt) {
      this.webSessions.delete(sid);
      return null;
    }
    return sess;
  }

  _serveWebAsset(res, filename, contentType) {
    const safeName = path.basename(filename);
    const resolved = path.resolve(this.webClientDir, safeName);
    const rootWithSep = path.resolve(this.webClientDir) + path.sep;
    if (!resolved.startsWith(rootWithSep) || !fs.existsSync(resolved)) {
      res.writeHead(404, { ...this._webSecurityHeaders(), "Content-Type": "application/json" });
      res.end('{"error":"not_found"}');
      return;
    }
    try {
      const data = fs.readFileSync(resolved);
      res.writeHead(200, {
        ...this._webSecurityHeaders(),
        "Content-Type": contentType,
        "Content-Length": String(data.length)
      });
      res.end(data);
    } catch (_e) {
      res.writeHead(500, { ...this._webSecurityHeaders(), "Content-Type": "application/json" });
      res.end('{"error":"asset_read_failed"}');
    }
  }

  async _handleWebAuthRequest(req, res, peerIp, reqPath) {
    const headers = this._webSecurityHeaders();
    if (reqPath === "/auth/session" && req.method === "GET") {
      const sess = this._getValidWebSession(req);
      res.writeHead(200, { ...headers, "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({
        authenticated: Boolean(sess),
        machineName: this.machineName,
        deviceName: sess ? sess.deviceName : "",
        csrfToken: sess ? sess.csrfToken : ""
      }));
      return;
    }

    if (reqPath === "/auth/pair" && req.method === "POST") {
      if (!this.authLimiter.allow(peerIp)) {
        res.writeHead(429, { ...headers, "Content-Type": "application/json" });
        res.end('{"error":"Too many pairing attempts. Wait a minute and try again."}');
        return;
      }
      let body = {};
      try {
        body = await this._readJsonBody(req, 4096);
      } catch (_e) {
        res.writeHead(400, { ...headers, "Content-Type": "application/json" });
        res.end('{"error":"Invalid request body"}');
        return;
      }
      const presentedPin = String(body.pin || "").replace(/\D/g, "");
      const expectedPin = String(this.pairingPin || "");
      let pinOk = false;
      if (presentedPin.length === expectedPin.length && expectedPin.length === 6) {
        try {
          pinOk = crypto.timingSafeEqual(Buffer.from(presentedPin, "utf8"), Buffer.from(expectedPin, "utf8"));
        } catch (_e) {
          pinOk = false;
        }
      }
      if (!pinOk) {
        res.writeHead(401, { ...headers, "Content-Type": "application/json" });
        res.end('{"error":"Incorrect 6-digit Pairing PIN"}');
        return;
      }
      const sid = crypto.randomBytes(32).toString("hex");
      const csrfToken = crypto.randomBytes(24).toString("hex");
      const deviceName = String(body.deviceName || "Web / iPad").replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 32) || "Web / iPad";
      this.webSessions.set(sid, {
        sid,
        csrfToken,
        deviceName,
        peerIp,
        createdAt: Date.now(),
        expiresAt: Date.now() + WEB_SESSION_TTL_MS
      });
      // Prune oldest sessions if more than 32 exist
      if (this.webSessions.size > 32) {
        const oldest = this.webSessions.keys().next().value;
        this.webSessions.delete(oldest);
      }
      // TODO(security): Bridge currently serves plain HTTP on private LAN; add `Secure` + `__Host-` prefix once optional local TLS/HTTPS cert mode is enabled.
      const cookieParts = [
        `macdeck_sid=${sid}`,
        "HttpOnly",
        "SameSite=Strict",
        "Path=/",
        `Max-Age=${Math.floor(WEB_SESSION_TTL_MS / 1000)}`
      ];
      if (req.socket && req.socket.encrypted) cookieParts.push("Secure");
      res.writeHead(200, {
        ...headers,
        "Content-Type": "application/json; charset=utf-8",
        "Set-Cookie": cookieParts.join("; ")
      });
      res.end(JSON.stringify({ ok: true, csrfToken, machineName: this.machineName }));
      this.lastEvent = `Paired Web/iPad device: ${deviceName}`;
      this.onChange();
      return;
    }

    if (reqPath === "/auth/logout" && req.method === "POST") {
      const sess = this._getValidWebSession(req);
      if (sess) {
        const presentedCsrf = String(req.headers["x-csrf-token"] || "");
        let csrfOk = false;
        if (presentedCsrf.length === sess.csrfToken.length && presentedCsrf.length > 0) {
          try {
            csrfOk = crypto.timingSafeEqual(Buffer.from(presentedCsrf, "utf8"), Buffer.from(sess.csrfToken, "utf8"));
          } catch (_e) {
            csrfOk = false;
          }
        }
        if (!csrfOk) {
          res.writeHead(403, { ...headers, "Content-Type": "application/json" });
          res.end('{"error":"Invalid CSRF token"}');
          return;
        }
        this.webSessions.delete(sess.sid);
      }
      res.writeHead(200, {
        ...headers,
        "Content-Type": "application/json",
        "Set-Cookie": "macdeck_sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"
      });
      res.end('{"ok":true}');
      return;
    }

    res.writeHead(405, { ...headers, "Content-Type": "application/json" });
    res.end('{"error":"method_not_allowed"}');
  }

  _handleHttpRequest(req, res) {
    const peerIp = this._normalizeIp(req.socket.remoteAddress || "");
    const origin = req.headers.origin;
    const secHeaders = this._securityHeaders(origin);
    const reqPath = (req.url || "/").split("?")[0];

    if (reqPath.startsWith("/api/v1/")) {
      this._handleLocalApiRequest(req, res, peerIp, reqPath, secHeaders).catch(() => {
        if (!res.headersSent) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end('{"error":"internal_error"}');
        }
      });
      return;
    }

    if (!this._isIpAllowed(peerIp)) {
      res.writeHead(403, { ...secHeaders, "Content-Type": "application/json" });
      res.end('{"error":"forbidden"}');
      return;
    }
    if (!this.httpLimiter.allow(peerIp)) {
      res.writeHead(429, { ...secHeaders, "Content-Type": "application/json" });
      res.end('{"error":"rate_limited"}');
      return;
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204, secHeaders);
      res.end();
      return;
    }
    if (reqPath === "/auth/session" || reqPath === "/auth/pair" || reqPath === "/auth/logout") {
      this._handleWebAuthRequest(req, res, peerIp, reqPath).catch(() => {
        if (!res.headersSent) {
          res.writeHead(500, { ...this._webSecurityHeaders(), "Content-Type": "application/json" });
          res.end('{"error":"internal_error"}');
        }
      });
      return;
    }
    if (req.method !== "GET") {
      res.writeHead(405, { ...secHeaders, "Content-Type": "application/json" });
      res.end('{"error":"method_not_allowed"}');
      return;
    }

    // Built-in Zero-Dependency Web / PWA Touch Client (iPad, iPhone, Tablet, Any Browser)
    if (reqPath === "/" || reqPath === "/index.html") {
      this._serveWebAsset(res, "index.html", "text/html; charset=utf-8");
      return;
    }
    if (reqPath === "/web/web-deck.css") {
      this._serveWebAsset(res, "web-deck.css", "text/css; charset=utf-8");
      return;
    }
    if (reqPath === "/web/web-deck.js") {
      this._serveWebAsset(res, "web-deck.js", "application/javascript; charset=utf-8");
      return;
    }
    if (reqPath === "/web/icon.svg") {
      this._serveWebAsset(res, "icon.svg", "image/svg+xml");
      return;
    }
    if (reqPath === "/manifest.webmanifest") {
      this._serveWebAsset(res, "manifest.webmanifest", "application/manifest+json; charset=utf-8");
      return;
    }

    if (reqPath === "/ping") {
      res.writeHead(200, { ...secHeaders, "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({
        machineName: this.machineName,
        version: this.clientApkVersion,
        clientApkVersion: this.clientApkVersion,
        clientApkAvailable: Boolean(this.clientApkPath && fs.existsSync(this.clientApkPath))
      }));
      return;
    }

    if (reqPath === "/update/client.apk") {
      if (!this.clientApkPath || !fs.existsSync(this.clientApkPath)) {
        res.writeHead(404, { ...secHeaders, "Content-Type": "application/json" });
        res.end('{"error":"apk_not_found"}');
        return;
      }
      try {
        const st = fs.statSync(this.clientApkPath);
        if (!st.isFile() || st.size <= 0 || st.size > 20 * 1024 * 1024) {
          res.writeHead(404, { ...secHeaders, "Content-Type": "application/json" });
          res.end('{"error":"apk_invalid"}');
          return;
        }
        res.writeHead(200, {
          ...secHeaders,
          "Content-Type": "application/vnd.android.package-archive",
          "Content-Length": String(st.size),
          "Content-Disposition": 'attachment; filename="MacDeckClient.apk"'
        });
        fs.createReadStream(this.clientApkPath).pipe(res);
      } catch (_e) {
        res.writeHead(500, { ...secHeaders, "Content-Type": "application/json" });
        res.end('{"error":"apk_read_failed"}');
      }
      return;
    }

    // Unknown HTTP paths return 404 JSON so clients proceed cleanly to WebSocket upgrade
    res.writeHead(404, { ...secHeaders, "Content-Type": "application/json" });
    res.end('{"error":"not_found"}');
  }

  _handleUpgrade(req, socket) {
    const peerIp = this._normalizeIp(socket.remoteAddress || "");
    if (!this._isIpAllowed(peerIp)) {
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }
    const reqPath = (req.url || "/").split("?")[0];
    let webSession = null;
    if (reqPath === "/ws") {
      webSession = this._getValidWebSession(req);
      if (!webSession) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }
    }
    const wsKey = req.headers["sec-websocket-key"];
    if (!wsKey || typeof wsKey !== "string") {
      socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
      socket.destroy();
      return;
    }

    const accept = crypto.createHash("sha1").update(wsKey + WS_GUID).digest("base64");
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    // Start connected Echo Show 5 / Web / touch deck clients on the Pages Home Hub (__pages__)
    const client = {
      peerIp,
      socket,
      currentPage: PAGES_MENU_ID,
      authenticated: Boolean(webSession),
      deviceName: webSession ? webSession.deviceName : "",
      deviceType: webSession ? "web_pwa" : "android"
    };
    let buffer = Buffer.alloc(0);

    const processFrames = () => {
      while (buffer.length >= 2) {
        const b1 = buffer[0];
        const b2 = buffer[1];
        const opcode = b1 & 0x0f;
        const masked = Boolean(b2 & 0x80);
        let len = b2 & 0x7f;
        let offset = 2;

        if (len === 126) {
          if (buffer.length < 4) return;
          len = buffer.readUInt16BE(2);
          offset = 4;
        } else if (len === 127) {
          if (buffer.length < 10) return;
          len = Number(buffer.readBigUInt64BE(2));
          offset = 10;
        }

        if (len > MAX_WS_PAYLOAD_BYTES) {
          socket.destroy();
          return;
        }

        const totalLen = offset + (masked ? 4 : 0) + len;
        if (buffer.length < totalLen) return;

        let payload = buffer.subarray(offset + (masked ? 4 : 0), totalLen);
        if (masked) {
          const mask = buffer.subarray(offset, offset + 4);
          const unmasked = Buffer.alloc(len);
          for (let i = 0; i < len; i++) {
            unmasked[i] = payload[i] ^ mask[i & 3];
          }
          payload = unmasked;
        }
        buffer = buffer.subarray(totalLen);

        if (opcode === 0x8) {
          socket.write(buildWsFrame(0x8, Buffer.alloc(0)));
          socket.end();
          return;
        }
        if (opcode === 0x9) {
          socket.write(buildWsFrame(0xA, payload));
          continue;
        }
        if (opcode !== 0x1) continue;
        if (!this.actionLimiter.allow(peerIp)) continue;

        let msg;
        try {
          msg = JSON.parse(payload.toString("utf8"));
        } catch (_e) {
          continue;
        }
        if (!msg || typeof msg !== "object") continue;

        const method = String(msg.Method || "");
        if (method === "CONNECTED") {
          const clientId = String(msg["Client-Id"] || "").trim();
          if (!client.authenticated && !this._authorizeClient(peerIp, clientId, msg.Token)) {
            socket.write(buildWsFrame(0x8, Buffer.from([0x03, 0xf0])));
            socket.end();
            return;
          }
          client.authenticated = true;
          if (typeof msg.DeviceName === "string" && msg.DeviceName.trim()) {
            client.deviceName = msg.DeviceName.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 32);
          }
          if (typeof msg.DeviceType === "string" && msg.DeviceType.trim()) {
            client.deviceType = msg.DeviceType.replace(/[^a-z0-9_-]/gi, "").slice(0, 24);
          }
          this.activeClients.add(client);
          this._sendWsJson(socket, this._buildConfigMessage(client.currentPage));
          const voiceSnap = this.getVoiceSnapshot ? this.getVoiceSnapshot() : null;
          if (voiceSnap) {
            this._sendWsJson(socket, {
              Method: "VOICE_STATE",
              State: String(voiceSnap.state || "off"),
              Paused: Boolean(voiceSnap.paused),
              Heard: String(voiceSnap.lastHeard || "").slice(0, 140),
              Reply: String(voiceSnap.lastReply || "").slice(0, 180),
              Timers: Array.isArray(voiceSnap.timers) ? voiceSnap.timers : [],
              TimerRinging: voiceSnap.timerRinging || null
            });
          }
          this._refreshAndPushAmbient().catch(() => {});
          this.onChange();
        } else if (!client.authenticated) {
          socket.write(buildWsFrame(0x8, Buffer.from([0x03, 0xf0])));
          socket.end();
          return;
        } else if (method === "GET_BUTTONS") {
          this._sendWsJson(socket, this._buildButtonsMessage(client.currentPage));
        } else if (method === "BUTTON_PRESS") {
          const parts = String(msg.Message || "").split("_");
          if (parts.length === 2 && /^\d+$/.test(parts[0]) && /^\d+$/.test(parts[1])) {
            const btn = this.findButton(client.currentPage, Number(parts[0]), Number(parts[1]));
            if (btn) {
              const prevPage = client.currentPage;
              this.executeAction(btn, prevPage).then(({ nextPage, warning }) => {
                if (nextPage && nextPage !== client.currentPage) {
                  client.currentPage = nextPage;
                  this._sendWsJson(socket, this._buildButtonsMessage(client.currentPage));
                }
                const actType = btn.action && btn.action.type;
                if (warning) {
                  this._sendWsJson(socket, { Method: "TOAST", Message: String(warning).slice(0, 120), IsError: true });
                } else if (actType && actType !== "page" && !(actType === "media" && (btn.action.cmd === "vol_up" || btn.action.cmd === "vol_down"))) {
                  this._sendWsJson(socket, { Method: "TOAST", Message: String(this.lastEvent || btn.label || "Done").slice(0, 120), IsError: false });
                }
              }).catch(() => {});
            }
          }
        } else if (method === "BUTTON_LONG_PRESS") {
          const parts = String(msg.Message || "").split("_");
          let handledSecondary = false;
          if (parts.length === 2 && /^\d+$/.test(parts[0]) && /^\d+$/.test(parts[1])) {
            const btn = this.findButton(client.currentPage, Number(parts[0]), Number(parts[1]));
            if (btn && btn.longPressAction) {
              handledSecondary = true;
              const prevPage = client.currentPage;
              this._execSingleAction(btn.longPressAction, prevPage).then(({ nextPage, warning }) => {
                if (nextPage && nextPage !== client.currentPage) {
                  client.currentPage = nextPage;
                  this._sendWsJson(socket, this._buildButtonsMessage(client.currentPage));
                }
                this._sendWsJson(socket, {
                  Method: "TOAST",
                  Message: String(warning || this.lastEvent || "Hold action triggered").slice(0, 120),
                  IsError: Boolean(warning)
                });
              }).catch(() => {});
            }
          }
          if (!handledSecondary) {
            client.currentPage = client.currentPage === PAGES_MENU_ID ? this.config.default_page : PAGES_MENU_ID;
            this._sendWsJson(socket, this._buildButtonsMessage(client.currentPage));
            this.onChange();
          }
        } else if (method === "SLIDER_SET") {
          const r = Number.parseInt(msg.Row, 10);
          const c = Number.parseInt(msg.Col, 10);
          const val = Number(msg.Value);
          if (Number.isInteger(r) && Number.isInteger(c) && Number.isFinite(val)) {
            const btn = this.findButton(client.currentPage, r, c);
            if (btn && btn.action && btn.action.type === "slider") {
              this._execSliderSet(btn.action, val).catch(() => {});
            }
          }
        } else if (method === "VOICE_STOP") {
          this.onVoiceStopSpeaking();
        } else if (method === "PAGE_NEXT" || method === "PAGE_PREV") {
          const pageNames = Object.keys(this.config.pages || {});
          if (pageNames.length > 1) {
            const curIdx = pageNames.indexOf(client.currentPage);
            const delta = method === "PAGE_NEXT" ? 1 : -1;
            const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + pageNames.length) % pageNames.length;
            client.currentPage = pageNames[nextIdx];
            this._sendWsJson(socket, this._buildButtonsMessage(client.currentPage));
            this.lastEvent = `Switched page -> ${client.currentPage}`;
            this.onChange();
          }
        } else if (method === "SET_PAGE") {
          const target = String(msg.Page || msg.Message || "").trim();
          if (target === PAGES_MENU_ID || target === STATUS_PAGE_ID || this.config.pages[target]) {
            client.currentPage = target;
            this._sendWsJson(socket, this._buildButtonsMessage(client.currentPage));
            this.lastEvent = target === PAGES_MENU_ID ? "Opened All Pages" : `Switched page -> ${target}`;
            this.onChange();
          }
        } else if (method === "SET_VOLUME") {
          const rawVol = Number.parseInt(msg.Volume, 10);
          if (Number.isFinite(rawVol) && rawVol >= 0 && rawVol <= 100) {
            const safeVol = Math.max(0, Math.min(100, rawVol));
            execFile(
              "/usr/bin/osascript",
              ["-e", `set volume output muted false\nset volume output volume ${safeVol}`],
              () => {
                this.liveState.volume = safeVol;
                this.liveState.muted = false;
                this.broadcastAmbientState();
                this._tickLiveWidgets(true).catch(() => {});
              }
            );
          }
        } else if (method === "MEDIA_CMD") {
          const cmd = String(msg.Cmd || "").trim();
          if (["play_pause", "prev", "next", "mute", "vol_up", "vol_down"].includes(cmd) && MEDIA_COMMANDS[cmd]) {
            const entry = MEDIA_COMMANDS[cmd];
            execFile(entry[0], entry[1], () => {
              setTimeout(() => this._refreshAndPushAmbient().catch(() => {}), 260);
            });
          }
        } else if (method === "VOICE_ACTION") {
          const act = String(msg.Action || "").trim();
          if (act === "listen") this.onVoiceTrigger();
          else if (act === "pause") this.onVoicePauseToggle();
          else if (act === "stop") this.onVoiceStopSpeaking();
          else if (act === "dismiss_timer") this.onVoiceDismissTimer();
        } else if (method === "REQUEST_AMBIENT") {
          this._refreshAndPushAmbient().catch(() => {});
        }
      }
    };

    socket.on("data", (chunk) => {
      buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk]);
      processFrames();
    });

    const cleanup = () => {
      this.activeClients.delete(client);
      this.onChange();
    };
    socket.on("close", cleanup);
    socket.on("error", cleanup);
  }

  async _tickFrontmostApp() {
    if (this._pollingApp || this.activeClients.size === 0) return;
    const triggers = this.config && this.config.pageTriggers ? this.config.pageTriggers : {};
    const entries = Object.entries(triggers).filter(([, apps]) => Array.isArray(apps) && apps.length > 0);
    if (entries.length === 0) return;

    this._pollingApp = true;
    try {
      const front = await this._probeFrontmostApp();
      if (!front || front === this._lastFrontApp) return;
      this._lastFrontApp = front;
      const frontLow = front.toLowerCase();
      for (const [pageName, apps] of entries) {
        if (!this.config.pages[pageName]) continue;
        const matched = apps.some((a) => {
          const al = String(a || "").toLowerCase();
          return al === frontLow || al.replace(/^adobe\s+/, "") === frontLow.replace(/^adobe\s+/, "");
        });
        if (matched) {
          let switched = false;
          for (const client of Array.from(this.activeClients)) {
            if (client.currentPage !== PAGES_MENU_ID && client.currentPage !== pageName) {
              client.currentPage = pageName;
              try {
                this._sendWsJson(client.socket, this._buildButtonsMessage(pageName));
                switched = true;
              } catch (_e) {
                this.activeClients.delete(client);
              }
            }
          }
          if (switched) {
            this.lastEvent = `Auto-switched -> ${pageName} (${front})`;
            this.onChange();
          }
          break;
        }
      }
    } finally {
      this._pollingApp = false;
    }
  }

  async _refreshAndPushAmbient() {
    if (this.activeClients.size === 0) return;
    const needed = new Set(["clock", "volume", "now_playing", "system_stats", "weather"]);
    await this._refreshLiveState(needed);
    this.broadcastAmbientState();
  }

  _startBonjour() {
    this._stopBonjour();
    try {
      const safeName = String(this.machineName || "Mac-Deck-Studio").replace(/[^\w .-]/g, "").slice(0, 48) || "Mac-Deck-Studio";
      const portStr = String(this.settings.port || 8191);
      const proc = spawn("/usr/bin/dns-sd", ["-R", safeName, "_macdeck._tcp", "local", portStr, "v=" + this.clientApkVersion], {
        stdio: "ignore"
      });
      proc.on("error", () => {});
      this._bonjourProc = proc;
    } catch (_e) {
      this._bonjourProc = null;
    }
  }

  _stopBonjour() {
    if (this._bonjourProc) {
      try {
        this._bonjourProc.kill("SIGTERM");
      } catch (_e) { /* ignore */ }
      this._bonjourProc = null;
    }
  }

  async _tickLiveWidgets(force = false) {
    if (this._pollingLive) return;
    if (this.activeClients.size === 0 && !force) return;

    const now = Date.now();
    const shouldPushAmbient = this.activeClients.size > 0 && (force || (now - this._lastAmbientTick) >= 7500);

    const visiblePages = new Set();
    for (const c of this.activeClients) {
      if (c.currentPage && c.currentPage !== PAGES_MENU_ID) {
        visiblePages.add(c.currentPage);
      }
    }
    const pageLists = Array.from(visiblePages).map((p) => this.config.pages[p] || []);
    const liveBtns = [];
    for (const list of pageLists) {
      for (const btn of list) {
        if (btn.action && btn.action.type === "live") liveBtns.push(btn);
      }
    }
    if (liveBtns.length === 0 && !shouldPushAmbient) return;

    this._pollingLive = true;
    try {
      const needed = this._collectLiveWidgets([liveBtns]);
      if (shouldPushAmbient) {
        needed.add("clock");
        needed.add("volume");
        needed.add("now_playing");
        needed.add("system_stats");
        needed.add("weather");
      }
      await this._refreshLiveState(needed);
      if (shouldPushAmbient) {
        this._lastAmbientTick = now;
        this.broadcastAmbientState();
      }
      if (liveBtns.length === 0) return;
      const specs = liveBtns.map((b) => this._getLiveTileSpec(b)).filter(Boolean);
      const sig = JSON.stringify(specs);
      if (!force && sig === this._lastLiveSignature) return;
      this._lastLiveSignature = sig;
      await this.tileCache.ensureDynamicSpecs(specs);
      for (const client of Array.from(this.activeClients)) {
        if (visiblePages.has(client.currentPage)) {
          try {
            this._sendWsJson(client.socket, this._buildButtonsMessage(client.currentPage));
          } catch (_e) {
            this.activeClients.delete(client);
          }
        }
      }
    } finally {
      this._pollingLive = false;
    }
  }

  _createHttpServer() {
    const srv = http.createServer((req, res) => this._handleHttpRequest(req, res));
    srv.on("upgrade", (req, socket) => this._handleUpgrade(req, socket));
    return srv;
  }

  async _bindLanServer(host) {
    if (this.lanServer) {
      await new Promise((resolve) => this.lanServer.close(() => resolve()));
      this.lanServer = null;
    }
    if (!host || host === "127.0.0.1" || host === "0.0.0.0") {
      this.boundHost = "127.0.0.1";
      return;
    }
    const srv = this._createHttpServer();
    await new Promise((resolve, reject) => {
      srv.once("error", reject);
      srv.listen(this.settings.port, host, () => resolve());
    });
    this.lanServer = srv;
    this.boundHost = host;
  }

  async _tickNetworkIp() {
    if (this._overrideHost || this._rebindInFlight) return;
    const latestIp = getLocalLanIp();
    if (latestIp === this.boundHost) return;
    this._rebindInFlight = true;
    try {
      await this._bindLanServer(latestIp);
      this.onNetworkChange(latestIp);
      this.lastEvent = latestIp === "127.0.0.1"
        ? "Wi-Fi offline (USB mode active on 127.0.0.1)"
        : `Network changed -> ${latestIp}:${this.settings.port}`;
      this.onChange();
    } catch (_e) {
      // Retry on next tick
    } finally {
      this._rebindInFlight = false;
    }
  }

  async _tickUsbBridge(force = false) {
    if (!this.settings.usbDirectMode || this._pollingUsb) return;
    if (!this.adbPath) {
      this.adbPath = findAdbBinary();
      if (!this.adbPath) return;
    }
    this._pollingUsb = true;
    try {
      const serials = await new Promise((resolve) => {
        execFile(this.adbPath, ["devices"], { timeout: 10000 }, (err, stdout) => {
          if (err || !stdout) {
            resolve([]);
            return;
          }
          const found = [];
          for (const line of stdout.split(/\r?\n/)) {
            const m = /^([a-zA-Z0-9._:-]+)\s+device$/.exec(line.trim());
            if (m && !m[1].includes(":")) {
              found.push(m[1]);
            }
          }
          resolve(found);
        });
      });

      const currentSet = new Set(serials);
      let changed = serials.length !== this.usbDevices.length || serials.some((s, i) => s !== this.usbDevices[i]);

      for (const oldSerial of Array.from(this._reversedSerials)) {
        if (!currentSet.has(oldSerial)) {
          this._reversedSerials.delete(oldSerial);
          changed = true;
        }
      }

      const portSpec = "tcp:" + this.settings.port;
      const voicePortSpec = "tcp:" + (this.settings.port + 1);
      for (const serial of serials) {
        if (force || !this._reversedSerials.has(serial)) {
          const ok = await new Promise((resolve) => {
            execFile(this.adbPath, ["-s", serial, "reverse", portSpec, portSpec], { timeout: 6000 }, (err) => {
              if (err) {
                resolve(false);
                return;
              }
              execFile(this.adbPath, ["-s", serial, "reverse", voicePortSpec, voicePortSpec], { timeout: 6000 }, () => {
                resolve(true);
              });
            });
          });
          if (ok) {
            this._reversedSerials.add(serial);
            this.lastEvent = `USB Direct ready (${serial} -> 127.0.0.1:${this.settings.port})`;
            changed = true;
          }
        }
      }

      this.usbDevices = serials;
      if (changed) {
        this.onChange();
      }
    } finally {
      this._pollingUsb = false;
    }
  }

  _startWatchers() {
    this._stopWatchers();
    this._appWatchTimer = setInterval(() => {
      this._tickFrontmostApp().catch(() => {});
    }, 1500);
    this._liveTimer = setInterval(() => {
      this._tickLiveWidgets(false).catch(() => {});
    }, 4000);
    this._netTimer = setInterval(() => {
      this._tickNetworkIp().catch(() => {});
    }, 5000);
    this._usbTimer = setInterval(() => {
      this._tickUsbBridge(false).catch(() => {});
    }, 4000);
    this._tickUsbBridge(true).catch(() => {});
  }

  _stopWatchers() {
    if (this._appWatchTimer) {
      clearInterval(this._appWatchTimer);
      this._appWatchTimer = null;
    }
    if (this._liveTimer) {
      clearInterval(this._liveTimer);
      this._liveTimer = null;
    }
    if (this._netTimer) {
      clearInterval(this._netTimer);
      this._netTimer = null;
    }
    if (this._usbTimer) {
      clearInterval(this._usbTimer);
      this._usbTimer = null;
    }
  }

  async start(overrideHost) {
    await this.renderAllTiles();
    this._overrideHost = overrideHost || null;
    const bindHost = overrideHost || getLocalLanIp();
    if (bindHost === "0.0.0.0") {
      throw new Error("Refusing to bind 0.0.0.0");
    }

    // Always bind local loopback (127.0.0.1) so USB Direct Mode works even offline or across Wi-Fi switches
    const loSrv = this._createHttpServer();
    await new Promise((resolve, reject) => {
      loSrv.once("error", reject);
      loSrv.listen(this.settings.port, "127.0.0.1", () => resolve());
    });
    this.loopbackServer = loSrv;

    try {
      await this._bindLanServer(bindHost);
    } catch (_e) {
      this.boundHost = "127.0.0.1";
    }
    this._startBonjour();
    this._startWatchers();
    this.onChange();
  }

  async stop() {
    this._stopWatchers();
    this._stopBonjour();
    if (this.addonManager) {
      this.addonManager.stop();
    }
    if (this._extPushTimer) {
      clearTimeout(this._extPushTimer);
      this._extPushTimer = null;
    }
    for (const client of Array.from(this.activeClients)) {
      try {
        client.socket.destroy();
      } catch (_e) {
        // Ignore
      }
    }
    this.activeClients.clear();
    if (this.lanServer) {
      await new Promise((resolve) => this.lanServer.close(() => resolve()));
      this.lanServer = null;
    }
    if (this.loopbackServer) {
      await new Promise((resolve) => this.loopbackServer.close(() => resolve()));
      this.loopbackServer = null;
    }
  }

  async restart() {
    await this.stop();
    await this.start();
  }
}

module.exports = {
  MacDeckBridgeServer,
  PAGES_MENU_ID,
  STATUS_PAGE_ID,
  MAC_KEY_CODES,
  HOTKEY_PRESETS,
  getLocalLanIp,
  listInstalledApps,
  listMacShortcuts,
  resolveAppPath,
  validateAndNormalizeConfig,
  validateHttpUrl,
  extractJsonPath,
  parseCookies
};
