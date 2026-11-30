"use strict";

const { execFile, spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const { listInstalledApps, listMacShortcuts, resolveAppPath, PAGES_MENU_ID } = require("./bridge-server");

const ALLOWED_VOICES = [
  { id: "Daniel", label: "Daniel (British English)" },
  { id: "Samantha", label: "Samantha (US English)" },
  { id: "Karen", label: "Karen (Australian English)" },
  { id: "Moira", label: "Moira (Irish English)" },
  { id: "Default", label: "System Default Voice" }
];

const ALLOWED_VOICE_IDS = new Set(ALLOWED_VOICES.map((v) => v.id));

const ALLOWED_LOCALES = [
  { id: "en_GB", label: "English (UK)" },
  { id: "en_US", label: "English (US)" },
  { id: "en_AU", label: "English (Australia)" },
  { id: "en_IE", label: "English (Ireland)" }
];

const ALLOWED_LOCALE_IDS = new Set(ALLOWED_LOCALES.map((l) => l.id));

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
  "code": "Visual Studio Code",
  "chrome": "Google Chrome",
  "browser": "Google Chrome",
  "photoshop": "Adobe Photoshop",
  "illustrator": "Adobe Illustrator",
  "premiere": "Adobe Premiere Pro",
  "after effects": "Adobe After Effects",
  "lightroom": "Adobe Lightroom",
  "music": "Music",
  "spotify": "Spotify",
  "mail": "Mail",
  "safari": "Safari",
  "finder": "Finder",
  "terminal": "Terminal",
  "notes": "Notes",
  "messages": "Messages",
  "settings": "System Settings",
  "system settings": "System Settings",
  "activity monitor": "Activity Monitor",
  "calculator": "Calculator"
};

function normalizeSpeech(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildWakeVariants(wakePhraseRaw) {
  const parts = String(wakePhraseRaw || "Hey Echo")
    .split(",")
    .map((p) => normalizeSpeech(p))
    .filter((p) => p.length >= 2 && p.length <= 48);

  const variants = new Set(parts.length ? parts : ["hey echo"]);
  for (const v of Array.from(variants)) {
    if (/\becho\b/.test(v)) {
      variants.add(v.replace(/\becho\b/g, "eco"));
      variants.add(v.replace(/\becho\b/g, "ekko"));
      variants.add(v.replace(/\becho\b/g, "ecko"));
    }
    if (/\basai\b/.test(v)) {
      variants.add(v.replace(/\basai\b/g, "a s a i"));
      variants.add(v.replace(/\basai\b/g, "acai"));
    }
  }
  return Array.from(variants).sort((a, b) => b.length - a.length);
}

class MacDeckVoiceEngine {
  constructor(options) {
    this.dataDir = options.dataDir;
    this.helperPath = options.helperPath;
    this.bridge = options.bridge;
    this.onChange = options.onChange || (() => {});

    this.settingsPath = path.join(this.dataDir, "voice_settings.json");
    this.settings = this._loadSettings();

    this.proc = null;
    this.state = "off"; // off | starting | listening | awake | speaking | error
    this.localeActive = this.settings.locale;
    this.onDevice = false;
    this.lastHeard = "";
    this.lastReply = "";
    this.lastAction = "";
    this.lastError = "";

    this._awakeTimer = null;
    this._commandDebounce = null;
    this._pendingCommand = "";
    this._handledOffset = 0;
    this._lastRawTranscript = "";
    this._speaking = false;
    this._restartTimer = null;
    this._stopping = false;
  }

  _loadSettings() {
    if (fs.existsSync(this.settingsPath)) {
      try {
        const s = JSON.parse(fs.readFileSync(this.settingsPath, "utf8"));
        if (s && typeof s === "object") {
          return this._normalizeSettings(s);
        }
      } catch (_e) {
        // Fallback to defaults
      }
    }
    const defaults = this._normalizeSettings({});
    try {
      fs.writeFileSync(this.settingsPath, JSON.stringify(defaults, null, 2) + "\n", { mode: 0o600 });
    } catch (_e) {
      // Ignore write error on init
    }
    return defaults;
  }

  _normalizeSettings(raw) {
    const wakeRaw = typeof raw.wakePhrase === "string" ? raw.wakePhrase.trim() : "Hey Echo";
    const wakeClean = wakeRaw.replace(/[\x00-\x1f\x7f]/g, "").slice(0, 64) || "Hey Echo";
    const voiceName = ALLOWED_VOICE_IDS.has(raw.voiceName) ? raw.voiceName : "Daniel";
    const locale = ALLOWED_LOCALE_IDS.has(raw.locale) ? raw.locale : "en_GB";
    const rateNum = Number.parseInt(raw.speakRate, 10);
    const speakRate = Number.isFinite(rateNum) ? Math.max(140, Math.min(240, rateNum)) : 188;
    return {
      enabled: Boolean(raw.enabled),
      wakePhrase: wakeClean,
      replyEnabled: raw.replyEnabled !== false,
      chimeEnabled: raw.chimeEnabled !== false,
      voiceName,
      locale,
      speakRate
    };
  }

  getSettings() {
    return {
      ...this.settings,
      availableVoices: ALLOWED_VOICES,
      availableLocales: ALLOWED_LOCALES
    };
  }

  getStatus() {
    return {
      enabled: this.settings.enabled,
      state: this.state,
      wakePhrase: this.settings.wakePhrase,
      locale: this.localeActive,
      onDevice: this.onDevice,
      lastHeard: this.lastHeard,
      lastReply: this.lastReply,
      lastAction: this.lastAction,
      lastError: this.lastError
    };
  }

  async saveSettings(next) {
    const prev = { ...this.settings };
    this.settings = this._normalizeSettings({ ...this.settings, ...(next || {}) });
    fs.writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2) + "\n", { mode: 0o600 });

    if (!this.settings.enabled) {
      this.stop();
    } else if (!prev.enabled || prev.locale !== this.settings.locale || !this.proc) {
      this.stop();
      this.start();
    } else {
      this.onChange();
    }
    return this.getSettings();
  }

  start() {
    if (!this.settings.enabled) return;
    if (this.proc) return;
    if (!this.helperPath || !fs.existsSync(this.helperPath)) {
      this.state = "error";
      this.lastError = "Voice helper binary not found in app bundle.";
      this.onChange();
      return;
    }

    this._stopping = false;
    this.lastError = "";
    this.state = "starting";
    this._handledOffset = 0;
    this._lastRawTranscript = "";
    this.onChange();

    const child = spawn(this.helperPath, [this.settings.locale], {
      stdio: ["pipe", "pipe", "pipe"]
    });
    this.proc = child;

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
      }
      if (this._stopping || !this.settings.enabled) {
        this.state = "off";
        this.onChange();
        return;
      }
      // Permission denial codes (1, 2, 3) should not spin-loop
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
  }

  stop() {
    this._stopping = true;
    this._clearTimers();
    if (this._restartTimer) {
      clearTimeout(this._restartTimer);
      this._restartTimer = null;
    }
    if (this.proc) {
      try {
        this.proc.stdin.write("QUIT\n");
      } catch (_e) {
        // Ignore
      }
      const p = this.proc;
      this.proc = null;
      setTimeout(() => {
        try { p.kill("SIGTERM"); } catch (_e) { /* ignore */ }
      }, 250);
    }
    this.state = "off";
    this.onChange();
  }

  _clearTimers() {
    if (this._awakeTimer) {
      clearTimeout(this._awakeTimer);
      this._awakeTimer = null;
    }
    if (this._commandDebounce) {
      clearTimeout(this._commandDebounce);
      this._commandDebounce = null;
    }
  }

  _sendHelperCmd(cmd) {
    if (this.proc && this.proc.stdin && !this.proc.stdin.destroyed) {
      try {
        this.proc.stdin.write(cmd + "\n");
      } catch (_e) {
        // Ignore
      }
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
    const soundPath = "/System/Library/Sounds/Tink.aiff";
    if (fs.existsSync(soundPath)) {
      execFile("/usr/bin/afplay", [soundPath], () => {});
    }
  }

  speak(text, force = false) {
    const clean = String(text || "").replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 240);
    if (!clean) return Promise.resolve();
    this.lastReply = clean;
    if (!force && !this.settings.replyEnabled) {
      this.onChange();
      return Promise.resolve();
    }
    this._speaking = true;
    const prevState = this.state;
    if (this.proc) {
      this.state = "speaking";
      this._sendHelperCmd("PAUSE");
    }
    this.onChange();

    const args = ["-r", String(this.settings.speakRate)];
    if (this.settings.voiceName && this.settings.voiceName !== "Default" && ALLOWED_VOICE_IDS.has(this.settings.voiceName)) {
      args.push("-v", this.settings.voiceName);
    }
    args.push("--", clean);

    return new Promise((resolve) => {
      execFile("/usr/bin/say", args, { timeout: 15000 }, () => {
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
          resolve();
        }, 280);
      });
    });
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

  _enterAwake(initialCommand) {
    this._clearTimers();
    this.state = "awake";
    this._pendingCommand = initialCommand || "";
    this._playWakeChime();
    this.onChange();

    if (!initialCommand) {
      // Fresh speech buffer so the next words are strictly the command
      this._handledOffset = 0;
      this._lastRawTranscript = "";
      this._sendHelperCmd("ROTATE");
      this._awakeTimer = setTimeout(() => {
        if (this.state === "awake" && !this._pendingCommand) {
          this.state = this.proc ? "listening" : "off";
          this.onChange();
        }
      }, 6500);
    } else {
      this._scheduleCommandExecution(initialCommand);
    }
  }

  _scheduleCommandExecution(cmdText) {
    this._pendingCommand = cmdText;
    if (this._awakeTimer) {
      clearTimeout(this._awakeTimer);
      this._awakeTimer = null;
    }
    if (this._commandDebounce) {
      clearTimeout(this._commandDebounce);
    }
    this._commandDebounce = setTimeout(() => {
      const toRun = this._pendingCommand.trim();
      this._pendingCommand = "";
      this._commandDebounce = null;
      if (toRun) {
        this.executeVoiceCommand(toRun).catch(() => {});
      } else {
        this.state = this.proc ? "listening" : "off";
        this.onChange();
      }
    }, 950);
  }

  _onTranscript(rawText, isFinal) {
    const norm = normalizeSpeech(rawText);
    if (!norm) return;

    // Reset handled offset when Apple Speech rotates to a fresh buffer
    if (norm.length < this._handledOffset || !norm.startsWith(this._lastRawTranscript.slice(0, Math.min(8, this._handledOffset)))) {
      this._handledOffset = 0;
    }
    this._lastRawTranscript = norm;

    const fresh = norm.slice(this._handledOffset).trim();
    if (!fresh) return;

    this.lastHeard = fresh;

    if (this.state === "awake") {
      // Strip wake word if user repeated it
      const variants = buildWakeVariants(this.settings.wakePhrase);
      let cleaned = fresh;
      for (const v of variants) {
        if (cleaned.startsWith(v)) {
          cleaned = cleaned.slice(v.length).trim();
          break;
        }
      }
      if (cleaned) {
        this._scheduleCommandExecution(cleaned);
        if (isFinal && this._commandDebounce) {
          clearTimeout(this._commandDebounce);
          this._commandDebounce = null;
          this._handledOffset = norm.length;
          const toRun = cleaned;
          this._pendingCommand = "";
          this.executeVoiceCommand(toRun).catch(() => {});
        }
      }
      this.onChange();
      return;
    }

    // Listening mode: look for any wake phrase variant inside `fresh`
    const variants = buildWakeVariants(this.settings.wakePhrase);
    for (const v of variants) {
      const idx = fresh.lastIndexOf(v);
      if (idx !== -1) {
        const afterWake = fresh.slice(idx + v.length).trim();
        if (!afterWake) {
          this._handledOffset = norm.length;
          this._enterAwake("");
        } else {
          this._handledOffset = norm.length - afterWake.length;
          this._enterAwake(afterWake);
          if (isFinal && this._commandDebounce) {
            clearTimeout(this._commandDebounce);
            this._commandDebounce = null;
            this._handledOffset = norm.length;
            this._pendingCommand = "";
            this.executeVoiceCommand(afterWake).catch(() => {});
          }
        }
        return;
      }
    }
  }

  _findMatchingTile(query) {
    const cfg = this.bridge && this.bridge.config;
    if (!cfg || !cfg.pages) return null;
    const normQuery = normalizeSpeech(query);
    if (!normQuery) return null;

    let best = null;
    for (const [pageName, buttons] of Object.entries(cfg.pages)) {
      for (const btn of buttons || []) {
        const lbl = normalizeSpeech(btn.label || "");
        if (!lbl) continue;
        if (lbl === normQuery) {
          return { pageName, btn };
        }
        if (normQuery.length >= 3 && (lbl.includes(normQuery) || normQuery.includes(lbl))) {
          if (!best || lbl.length < normalizeSpeech(best.btn.label).length) {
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
    return partial || null;
  }

  async executeVoiceCommand(rawCommand) {
    this._clearTimers();
    const cmd = normalizeSpeech(rawCommand);
    if (!cmd) {
      this.state = this.proc ? "listening" : "off";
      this.onChange();
      return { ok: false, reply: "" };
    }

    this.lastHeard = rawCommand;
    let reply = "";
    let actionSummary = "";

    // 1. Greetings / polite responses
    if (/^(hello|hi|hey|are you there)$/.test(cmd)) {
      reply = "Hello! I'm listening and ready.";
      actionSummary = "Greeting";
    } else if (/^(thank you|thanks|cheers)$/.test(cmd)) {
      reply = "You're welcome!";
      actionSummary = "Ack";
    }
    // 2. Time & Date & System Stats
    else if (/(what time is it|whats the time|tell me the time|^time$)/.test(cmd)) {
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
    }
    // 3. Voice dictation ("type ..." / "dictate ...")
    else if (/^(type|dictate|write)\s+(.+)$/.test(cmd)) {
      const textToType = rawCommand.replace(/^(type|dictate|write)\s+/i, "").trim();
      const res = await this.bridge._execSnippet({ text: textToType, pressEnter: false });
      reply = res.ok ? "Typed." : "Please grant Accessibility permission for typing.";
      actionSummary = res.ok ? "Dictated text" : "Accessibility needed";
    }
    // 4. Web search ("search for ..." / "google ...")
    else if (/^(search for|search|google)\s+(.+)$/.test(cmd)) {
      const query = rawCommand.replace(/^(search for|search|google)\s+/i, "").trim();
      const searchUrl = "https://www.google.com/search?q=" + encodeURIComponent(query);
      execFile("/usr/bin/open", [searchUrl], () => {});
      reply = "Searching for " + query + ".";
      actionSummary = "Web search: " + query;
    }
    // 5. Set exact volume ("set volume to 50" / "volume 40")
    else if (/^(set )?volume( to)? (\d{1,3})(\s*percent)?$/.test(cmd)) {
      const m = /^(set )?volume( to)? (\d{1,3})/.exec(cmd);
      const lvl = Math.max(0, Math.min(100, Number.parseInt(m[3], 10)));
      execFile("/usr/bin/osascript", ["-e", `set volume output muted false\nset volume output volume ${lvl}`], () => {});
      reply = `Volume set to ${lvl} percent.`;
      actionSummary = `Volume ${lvl}%`;
    }
    // 6. Media & System Controls
    else if (/^(mute|unmute|toggle mute|mute volume|mute sound)$/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "mute" }, this.bridge.config.default_page);
      reply = "Toggled mute.";
      actionSummary = "Mute toggled";
    } else if (/^(volume up|louder|turn it up|turn volume up|increase volume)$/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "vol_up" }, this.bridge.config.default_page);
      reply = "Volume up.";
      actionSummary = "Volume up";
    } else if (/^(volume down|quieter|turn it down|turn volume down|decrease volume|lower volume)$/.test(cmd)) {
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
    } else if (/^(sleep display|sleep screen|turn off screen|display sleep)$/.test(cmd)) {
      await this.bridge._execSingleAction({ type: "media", cmd: "sleep_display" }, this.bridge.config.default_page);
      reply = "Putting display to sleep.";
      actionSummary = "Sleep display";
    }
    // 7. Page switching ("switch to dev" / "show emails" / "go home" / "show all pages")
    else if (/^(switch to|go to|show|open page)\s+(.+)$/.test(cmd) || /^(go home|all pages|show pages)$/.test(cmd)) {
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

    // 8. Apple Shortcuts ("run shortcut <name>")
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

    // 9. Match any custom tile on any page of the user's deck (routines, webhooks, hotkeys, apps, URLs!)
    if (!reply) {
      const stripped = cmd.replace(/^(open|launch|start|run|trigger|press|tap)\s+/, "").trim();
      const tileMatch = this._findMatchingTile(stripped);
      if (tileMatch) {
        const res = await this.bridge.executeAction(tileMatch.btn, tileMatch.pageName);
        if (res.nextPage && res.nextPage !== tileMatch.pageName) {
          this.bridge.broadcastDeckUpdate(res.nextPage);
        }
        reply = res.warning || `Running ${tileMatch.btn.label}.`;
        actionSummary = `Tile: ${tileMatch.btn.label} (${tileMatch.pageName})`;
      }
    }

    // 10. Open any installed Mac app ("open Photoshop", "launch Spotify", etc.)
    if (!reply) {
      const appQuery = cmd.replace(/^(open|launch|start|switch to)\s+/, "").trim();
      const matchedApp = this._findMatchingApp(appQuery);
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

    // 11. Quick websites ("open youtube", "open gmail", "open affinity smart ai")
    if (!reply) {
      const siteQuery = cmd.replace(/^(open|go to|launch|visit)\s+/, "").trim();
      const site = QUICK_SITES[siteQuery];
      if (site) {
        execFile("/usr/bin/open", [site.url], () => {});
        reply = `Opening ${site.label}.`;
        actionSummary = "Opened " + site.label;
      }
    }

    // 12. Fallback
    if (!reply) {
      reply = `Sorry, I didn't recognize "${rawCommand}".`;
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
  ALLOWED_VOICES,
  ALLOWED_LOCALES,
  buildWakeVariants,
  normalizeSpeech
};
