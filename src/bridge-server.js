"use strict";

const crypto = require("crypto");
const { execFile } = require("child_process");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { URL } = require("url");

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_WS_PAYLOAD_BYTES = 65536;
const PAGES_MENU_ID = "__pages__";

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const PAGE_NAME_RE = /^[a-zA-Z0-9_-]{1,32}$/;
const SYMBOL_NAME_RE = /^[a-zA-Z0-9._-]{1,64}$/;
const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;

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
  { cmd: "sleep_display", label: "Sleep Display", symbol: "moon.fill", color: "#1E293B" }
];

const CURATED_SYMBOLS = [
  "play.rectangle.fill", "music.note", "globe", "envelope.fill",
  "message.fill", "video.fill", "terminal.fill", "chevron.left.forwardslash.chevron.right",
  "paintbrush.fill", "camera.fill", "house.fill", "square.grid.2x2.fill",
  "folder.fill", "sparkles", "bolt.fill", "playpause.fill",
  "backward.fill", "forward.fill", "speaker.wave.3.fill", "speaker.wave.1.fill",
  "speaker.slash.fill", "rectangle.3.group.fill", "moon.fill", "lock.fill",
  "gearshape.fill"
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
  sleep_display: ["/usr/bin/pmset", ["displaysleepnow"]]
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

function validateAndNormalizeConfig(raw) {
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
      seen.add(slotKey);

      const label = String(btn.label || "").trim().slice(0, 24);
      const color = String(btn.color || "#2B2D42").trim();
      if (!HEX_COLOR_RE.test(color)) throw new Error("Invalid hex color: " + color);

      const act = btn.action;
      if (!act || typeof act !== "object") throw new Error("Button missing action");
      const type = String(act.type || "");
      const cleanBtn = { row: r, col: c, label, color };

      if (type === "open_app") {
        const appName = String(act.app || "").trim();
        if (!resolveAppPath(appName)) throw new Error("App not found in /Applications: " + appName);
        cleanBtn.app = appName;
        cleanBtn.action = { type: "open_app", app: appName };
      } else if (type === "open_url") {
        const safeUrl = validateHttpUrl(String(act.url || ""));
        if (!safeUrl) throw new Error("Website URL must start with https:// or http://");
        const sym = String(btn.symbol || "globe").trim();
        cleanBtn.symbol = SYMBOL_NAME_RE.test(sym) ? sym : "globe";
        cleanBtn.action = { type: "open_url", url: safeUrl };
      } else if (type === "media") {
        const cmd = String(act.cmd || "").trim();
        if (!Object.prototype.hasOwnProperty.call(MEDIA_COMMANDS, cmd)) {
          throw new Error("Unsupported media command: " + cmd);
        }
        const sym = String(btn.symbol || "bolt.fill").trim();
        cleanBtn.symbol = SYMBOL_NAME_RE.test(sym) ? sym : "bolt.fill";
        cleanBtn.action = { type: "media", cmd };
      } else if (type === "page") {
        const target = String(act.page || "").trim();
        if (target !== PAGES_MENU_ID && !validPageNames.has(target)) {
          throw new Error("Target page does not exist: " + target);
        }
        const defaultSym = target === PAGES_MENU_ID ? "square.grid.2x2.fill" : "folder.fill";
        const sym = String(btn.symbol || defaultSym).trim();
        cleanBtn.symbol = SYMBOL_NAME_RE.test(sym) ? sym : defaultSym;
        cleanBtn.action = { type: "page", page: target };
      } else {
        throw new Error("Unsupported action type: " + type);
      }
      cleanButtons.push(cleanBtn);
    }
    pages[pageName] = cleanButtons;
  }

  return {
    grid: { rows, columns, button_spacing, button_radius, button_background },
    default_page,
    pages
  };
}

class TileCache {
  constructor(cacheDir, renderScriptPath) {
    this.cacheDir = cacheDir;
    this.renderScriptPath = renderScriptPath;
    fs.mkdirSync(this.cacheDir, { recursive: true });
    this.b64Cache = new Map();
  }

  static tileKey(btn) {
    const payload = JSON.stringify({
      v: 1,
      label: String(btn.label || ""),
      color: String(btn.color || "#2B2D42"),
      app: btn.app || null,
      symbol: btn.symbol || null
    });
    return crypto.createHash("sha256").update(payload).digest("hex").slice(0, 24);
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
          manifest.push({
            key,
            label: String(btn.label || ""),
            color: String(btn.color || "#2B2D42"),
            app: btn.app || null,
            symbol: btn.symbol || null,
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

class MacroDeckBridgeServer {
  constructor(options) {
    this.dataDir = options.dataDir;
    this.renderScriptPath = options.renderScriptPath;
    this.defaultConfigPath = options.defaultConfigPath;
    this.onChange = options.onChange || (() => {});

    fs.mkdirSync(this.dataDir, { recursive: true });
    this.configPath = path.join(this.dataDir, "deck_config.json");
    this.settingsPath = path.join(this.dataDir, "settings.json");
    this.tokenPath = path.join(this.dataDir, ".bridge_token");
    this.pairedPath = path.join(this.dataDir, ".paired_clients.json");

    this.machineName = (os.hostname() || "Mac-Deck-Studio").split(".")[0];
    this.tileCache = new TileCache(path.join(this.dataDir, ".tile_cache"), this.renderScriptPath);
    this.token = this._loadOrCreateToken();
    this.pairedClients = this._loadPairedClients();
    this.settings = this._loadSettings(options.initialAllowedIp || "192.168.0.129");
    this.config = this._loadInitialConfig();
    this.httpLimiter = new RateLimiter(80, 10000);
    this.actionLimiter = new RateLimiter(30, 5000);
    this.activeClients = new Set();
    this.lastEvent = "Ready";
    this.server = null;
    this.boundHost = "127.0.0.1";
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
          return {
            port: Number.parseInt(s.port, 10) || 8191,
            allowedIps: Array.isArray(s.allowedIps) ? s.allowedIps.filter((ip) => IPV4_RE.test(ip)) : [],
            allowPrivateLan: Boolean(s.allowPrivateLan),
            autoPairAllowedIp: s.autoPairAllowedIp !== false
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
      autoPairAllowedIp: true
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
    const pageNames = Object.keys(this.config.pages).slice(0, rows * cols);
    return pageNames.map((pname, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const low = pname.toLowerCase();
      let symbol = "folder.fill";
      if (low === "home") symbol = "house.fill";
      else if (/web|site|link|net/.test(low)) symbol = "globe";
      else if (/creat|art|design|photo/.test(low)) symbol = "paintbrush.fill";
      else if (/dev|code|term/.test(low)) symbol = "terminal.fill";
      else if (/music|media|audio|video/.test(low)) symbol = "music.note";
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
  }

  async renderAllTiles() {
    const allPages = {
      ...this.config.pages,
      [PAGES_MENU_ID]: this._virtualPagesButtons()
    };
    await this.tileCache.ensureTiles(allPages);
  }

  async saveConfig(newConfig, activePage) {
    const validated = validateAndNormalizeConfig(newConfig);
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
    this.settings = {
      port,
      allowedIps,
      allowPrivateLan: Boolean(nextSettings.allowPrivateLan),
      autoPairAllowedIp: nextSettings.autoPairAllowedIp !== false
    };
    fs.writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2) + "\n", { mode: 0o600 });
    if (portChanged) {
      await this.restart();
    }
    this.onChange();
    return this.settings;
  }

  getStudioPayload() {
    const previews = {};
    for (const [pageName, buttons] of Object.entries(this.config.pages)) {
      for (const btn of buttons) {
        const b64 = this.tileCache.getIconBase64(btn);
        if (b64) {
          previews[`${pageName}:${btn.row}:${btn.col}`] = b64;
        }
      }
    }
    return {
      config: this.config,
      previews,
      mediaActions: MEDIA_ACTIONS_META,
      symbols: CURATED_SYMBOLS
    };
  }

  getStatus() {
    return {
      machineName: this.machineName,
      bridgeHost: this.boundHost,
      bridgePort: this.settings.port,
      allowedIps: [...this.settings.allowedIps],
      connectedClients: Array.from(this.activeClients).map((c) => ({ ip: c.peerIp, page: c.currentPage })),
      lastEvent: this.lastEvent
    };
  }

  _buildConfigMessage() {
    const g = this.config.grid;
    return {
      Method: "GET_CONFIG",
      Rows: g.rows,
      Columns: g.columns,
      ButtonSpacing: g.button_spacing,
      ButtonRadius: g.button_radius,
      ButtonBackground: g.button_background
    };
  }

  _buildButtonsMessage(pageName) {
    const buttons = pageName === PAGES_MENU_ID
      ? this._virtualPagesButtons()
      : (this.config.pages[pageName] || this.config.pages[this.config.default_page] || []);
    return {
      Method: "GET_BUTTONS",
      Buttons: buttons.map((btn) => ({
        Position_X: btn.col,
        Position_Y: btn.row,
        BackgroundColorHex: btn.color,
        IconBase64: this.tileCache.getIconBase64(btn),
        LabelBase64: null
      }))
    };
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
      if (targetPage && (targetPage === PAGES_MENU_ID || this.config.pages[targetPage])) {
        client.currentPage = targetPage;
      } else if (client.currentPage !== PAGES_MENU_ID && !this.config.pages[client.currentPage]) {
        client.currentPage = this.config.default_page;
      }
      try {
        this._sendWsJson(client.socket, this._buildConfigMessage());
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
      : (this.config.pages[pageName] || []);
    return list.find((b) => b.row === row && b.col === col) || null;
  }

  executeAction(btn, currentPage) {
    const action = btn.action || {};
    if (action.type === "page") {
      const target = String(action.page || "");
      if (target === PAGES_MENU_ID || this.config.pages[target]) {
        this.lastEvent = target === PAGES_MENU_ID ? "Opened All Pages" : `Switched page -> ${target}`;
        this.onChange();
        return target;
      }
      return currentPage;
    }

    if (action.type === "open_app") {
      const resolved = resolveAppPath(action.app);
      if (!resolved) return currentPage;
      this.lastEvent = `Opened ${path.basename(resolved, ".app")}`;
      execFile("/usr/bin/open", ["-a", resolved], () => {});
      this.onChange();
      return currentPage;
    }

    if (action.type === "open_url") {
      const safeUrl = validateHttpUrl(action.url);
      if (!safeUrl) return currentPage;
      this.lastEvent = `Opened ${new URL(safeUrl).hostname}`;
      execFile("/usr/bin/open", [safeUrl], () => {});
      this.onChange();
      return currentPage;
    }

    if (action.type === "media") {
      const entry = MEDIA_COMMANDS[action.cmd];
      if (!entry) return currentPage;
      this.lastEvent = `Triggered ${action.cmd}`;
      execFile(entry[0], entry[1], () => {});
      this.onChange();
      return currentPage;
    }
    return currentPage;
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

  _handleHttpRequest(req, res) {
    const peerIp = this._normalizeIp(req.socket.remoteAddress || "");
    const origin = req.headers.origin;
    const secHeaders = this._securityHeaders(origin);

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
    if (req.method !== "GET") {
      res.writeHead(405, { ...secHeaders, "Content-Type": "application/json" });
      res.end('{"error":"method_not_allowed"}');
      return;
    }

    const reqPath = (req.url || "/").split("?")[0];
    if (reqPath === "/ping") {
      res.writeHead(200, { ...secHeaders, "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ machineName: this.machineName }));
      return;
    }

    // /api/auth/status -> 404 forces Macro Deck Client v3.5.0 to use Protocol 2 WebSocket cleanly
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

    const client = { peerIp, socket, currentPage: this.config.default_page, authenticated: false };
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
          if (!this._authorizeClient(peerIp, clientId, msg.Token)) {
            socket.write(buildWsFrame(0x8, Buffer.from([0x03, 0xf0])));
            socket.end();
            return;
          }
          client.authenticated = true;
          this.activeClients.add(client);
          this._sendWsJson(socket, this._buildConfigMessage());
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
              const nextPage = this.executeAction(btn, client.currentPage);
              if (nextPage !== client.currentPage) {
                client.currentPage = nextPage;
                this._sendWsJson(socket, this._buildButtonsMessage(client.currentPage));
              }
            }
          }
        } else if (method === "BUTTON_LONG_PRESS") {
          client.currentPage = client.currentPage === PAGES_MENU_ID ? this.config.default_page : PAGES_MENU_ID;
          this._sendWsJson(socket, this._buildButtonsMessage(client.currentPage));
          this.onChange();
        }
      }
    };

    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      processFrames();
    });

    const cleanup = () => {
      this.activeClients.delete(client);
      this.onChange();
    };
    socket.on("close", cleanup);
    socket.on("error", cleanup);
  }

  async start(overrideHost) {
    await this.renderAllTiles();
    const bindHost = overrideHost || getLocalLanIp();
    if (bindHost === "0.0.0.0") {
      throw new Error("Refusing to bind 0.0.0.0");
    }
    this.boundHost = bindHost;
    this.server = http.createServer((req, res) => this._handleHttpRequest(req, res));
    this.server.on("upgrade", (req, socket) => this._handleUpgrade(req, socket));

    await new Promise((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(this.settings.port, bindHost, () => resolve());
    });
    this.onChange();
  }

  async stop() {
    for (const client of Array.from(this.activeClients)) {
      try {
        client.socket.destroy();
      } catch (_e) {
        // Ignore
      }
    }
    this.activeClients.clear();
    if (this.server) {
      await new Promise((resolve) => this.server.close(() => resolve()));
      this.server = null;
    }
  }

  async restart() {
    await this.stop();
    await this.start();
  }
}

module.exports = {
  MacroDeckBridgeServer,
  PAGES_MENU_ID,
  getLocalLanIp,
  listInstalledApps,
  resolveAppPath,
  validateAndNormalizeConfig,
  validateHttpUrl
};
