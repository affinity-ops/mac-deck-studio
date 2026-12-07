"use strict";

const fs = require("fs");
const path = require("path");
const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, screen, session, shell, Tray } = require("electron");
const { MacDeckBridgeServer, listInstalledApps, listMacShortcuts, PAGES_MENU_ID } = require("./bridge-server");
const { MacDeckVoiceEngine } = require("./voice-engine");

const ASAI_WEBSITE_URL = "https://affinitysmartai.co.uk";
const GITHUB_RELEASES_API = "https://api.github.com/repos/affinity-ops/mac-deck-studio/releases/latest";
const GITHUB_RELEASES_URL = "https://github.com/affinity-ops/mac-deck-studio/releases/latest";
const MAX_IMPORT_BYTES = 15 * 1024 * 1024;

function isNewerSemver(latestRaw, currentRaw) {
  const parse = (v) => String(v || "").replace(/^v/i, "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  const a = parse(latestRaw);
  const b = parse(currentRaw);
  for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) > (b[i] || 0)) return true;
    if ((a[i] || 0) < (b[i] || 0)) return false;
  }
  return false;
}

let mainWindow = null;
let hudWindow = null;
let hudLastRunnerPort = 8195;
let hudDismissTimer = null;
let tray = null;
let bridge = null;
let voiceEngine = null;
let isQuitting = false;

function getResourcePath(filename) {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, filename);
  }
  return path.join(__dirname, "..", "assets", filename);
}

let trayIconActive = null;
let trayIconPaused = null;
let trayShowingPaused = null;

function createTrayIcon(paused = false) {
  const filename = paused ? "trayPausedTemplate.png" : "trayTemplate.png";
  const imgPath = getResourcePath(filename);
  const img = nativeImage.createFromPath(imgPath);
  if (!img.isEmpty()) {
    img.setTemplateImage(true);
    return img;
  }
  return img;
}

function updateTrayMenu() {
  if (!tray || !bridge) return;
  const status = bridge.getStatus();
  const connected = status.connectedClients.length > 0;
  const firstClient = connected ? status.connectedClients[0] : null;
  const viaLabel = firstClient ? (firstClient.via === "USB" ? "USB Direct" : firstClient.ip) : "";
  const statusLabel = connected
    ? `Echo Connected · ${viaLabel} (${firstClient.page})`
    : `Waiting for Echo (${status.bridgeHost}:${status.bridgePort})`;

  const loginEnabled = Boolean(app.getLoginItemSettings().openAtLogin);
  const voiceStatus = voiceEngine ? voiceEngine.getStatus() : null;
  const voiceWake = voiceStatus ? voiceStatus.wakePhrase.split(",")[0].trim() : "Hey Echo";
  const voiceEnabled = Boolean(voiceStatus && voiceStatus.enabled);
  const voicePaused = Boolean(voiceStatus && (voiceStatus.paused || voiceStatus.state === "paused"));
  const voiceSpeaking = Boolean(voiceStatus && voiceStatus.state === "speaking");
  const convMode = (voiceStatus && voiceStatus.conversationMode) || "followup";

  // Swap menu bar icon dynamically so mic-paused state is instantly visible in the macOS top bar
  if (trayShowingPaused !== voicePaused) {
    if (!trayIconActive) trayIconActive = createTrayIcon(false);
    if (!trayIconPaused) trayIconPaused = createTrayIcon(true);
    const nextIcon = voicePaused ? trayIconPaused : trayIconActive;
    if (nextIcon && !nextIcon.isEmpty()) {
      tray.setImage(nextIcon);
    }
    trayShowingPaused = voicePaused;
  }

  const micStatusLabel = !voiceEnabled
    ? "Voice Assistant: Off"
    : (voicePaused ? "Microphone: Paused" : (convMode === "always" ? "Microphone: Always-On" : `Microphone: Listening ("${voiceWake}")`));

  const menu = Menu.buildFromTemplate([
    { label: statusLabel, enabled: false },
    { label: micStatusLabel, enabled: false },
    { type: "separator" },
    ...(voiceSpeaking
      ? [{
          label: "Stop Speaking (Interrupt)",
          click: () => {
            if (voiceEngine) voiceEngine.stopSpeaking(true);
          }
        }]
      : []),
    {
      label: voicePaused ? "Resume Microphone" : "Pause Microphone",
      enabled: voiceEnabled,
      click: () => {
        if (voiceEngine) voiceEngine.togglePause();
      }
    },
    {
      label: "Listen Now (Push to Talk)",
      click: () => {
        if (voiceEngine) voiceEngine.triggerPushToTalk();
      }
    },
    {
      label: "Conversation Style",
      enabled: voiceEnabled,
      submenu: [
        {
          label: "Natural Follow-Up (15s after reply)",
          type: "radio",
          checked: convMode === "followup",
          click: () => voiceEngine && voiceEngine.saveSettings({ conversationMode: "followup" })
        },
        {
          label: "Always-On (No Wake Word)",
          type: "radio",
          checked: convMode === "always",
          click: () => voiceEngine && voiceEngine.saveSettings({ conversationMode: "always" })
        },
        {
          label: "Wake Word Before Every Command",
          type: "radio",
          checked: convMode === "wake_only",
          click: () => voiceEngine && voiceEngine.saveSettings({ conversationMode: "wake_only" })
        }
      ]
    },
    {
      label: `Voice Assistant Enabled ("${voiceWake}")`,
      type: "checkbox",
      checked: voiceEnabled,
      click: (item) => {
        if (voiceEngine) {
          voiceEngine.saveSettings({ enabled: item.checked });
        }
      }
    },
    { type: "separator" },
    {
      label: "Open Mac Deck Studio",
      click: () => showMainWindow()
    },
    {
      label: "Show All Pages Menu on Echo",
      enabled: connected,
      click: () => bridge.broadcastDeckUpdate(PAGES_MENU_ID)
    },
    {
      label: "Show Ambient Clock on Echo",
      enabled: connected,
      click: () => bridge.broadcastEnterAmbient()
    },
    { type: "separator" },
    {
      label: "Start at Login",
      type: "checkbox",
      checked: loginEnabled,
      click: (item) => {
        app.setLoginItemSettings({ openAtLogin: item.checked });
        pushStatusToRenderer();
      }
    },
    { type: "separator" },
    {
      label: "About Mac Deck Studio (ASAI)",
      click: () => {
        showMainWindow();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send("studio:openAbout");
        }
      }
    },
    {
      label: "Visit affinitysmartai.co.uk",
      click: () => shell.openExternal(ASAI_WEBSITE_URL)
    },
    { type: "separator" },
    {
      label: "Quit Mac Deck Studio",
      accelerator: "Command+Q",
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(menu);
  tray.setToolTip(`Mac Deck Studio — ${statusLabel} · ${micStatusLabel}`);
}

function pushVoiceStatusToRenderer() {
  updateTrayMenu();
  if (voiceEngine) {
    const st = voiceEngine.getStatus();
    if (bridge) {
      bridge.broadcastVoiceState(st);
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("studio:voiceStatus", st);
    }
  }
}

function pushStatusToRenderer() {
  updateTrayMenu();
  if (mainWindow && !mainWindow.isDestroyed() && bridge) {
    mainWindow.webContents.send("studio:status", {
      ...bridge.getStatus(),
      openAtLogin: Boolean(app.getLoginItemSettings().openAtLogin)
    });
  }
}

function showMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return;
  }

  const primaryWork = screen.getPrimaryDisplay().workAreaSize || { width: 1440, height: 900 };
  const winWidth = Math.min(1380, Math.max(1080, primaryWork.width - 48));
  const winHeight = Math.min(840, Math.max(680, primaryWork.height - 48));

  mainWindow = new BrowserWindow({
    width: winWidth,
    height: winHeight,
    minWidth: 1020,
    minHeight: 660,
    title: "Mac Deck Studio",
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 16, y: 18 },
    backgroundColor: "#0f1115",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event) => {
    event.preventDefault();
  });

  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));
  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
    pushStatusToRenderer();
  });

  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      // Keep running cleanly in macOS menu bar so Echo Show 5 stays connected
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function ensureHudWindow() {
  if (hudWindow && !hudWindow.isDestroyed()) return hudWindow;
  const primary = screen.getPrimaryDisplay();
  const work = primary ? primary.workArea : { x: 0, y: 0, width: 1280, height: 800 };
  const hudW = 430;
  const hudH = 300;
  const x = Math.round(work.x + work.width - hudW - 20);
  const y = Math.round(work.y + 20);

  hudWindow = new BrowserWindow({
    width: hudW,
    height: hudH,
    x,
    y,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: true,
    movable: true,
    skipTaskbar: true,
    show: false,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, "hud", "hud-preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });
  hudWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  hudWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  hudWindow.webContents.on("will-navigate", (event) => event.preventDefault());
  hudWindow.loadFile(path.join(__dirname, "hud", "hud.html"));
  hudWindow.on("closed", () => {
    hudWindow = null;
  });
  return hudWindow;
}

function handleHudUpdate(payload) {
  if (!payload || typeof payload !== "object") return;
  if (Number.isInteger(payload.runnerPort)) {
    hudLastRunnerPort = payload.runnerPort;
  }
  if (hudDismissTimer) {
    clearTimeout(hudDismissTimer);
    hudDismissTimer = null;
  }
  if (payload.action === "hide") {
    if (hudWindow && !hudWindow.isDestroyed()) hudWindow.hide();
    return;
  }
  const win = ensureHudWindow();
  const sendNow = () => {
    if (!win || win.isDestroyed()) return;
    win.webContents.send("hud:update", payload);
    if (!win.isVisible()) {
      win.showInactive();
    }
  };
  if (win.webContents.isLoading()) {
    win.webContents.once("did-finish-load", sendNow);
  } else {
    sendNow();
  }
  if (payload.status === "aborted") {
    hudDismissTimer = setTimeout(() => {
      if (hudWindow && !hudWindow.isDestroyed()) hudWindow.hide();
    }, 3500);
  }
}

function registerIpc() {
  ipcMain.handle("studio:getConfig", async () => {
    await bridge.renderAllTiles();
    return bridge.getStudioPayload();
  });

  ipcMain.handle("studio:saveConfig", async (_event, payload) => {
    const cfg = payload && payload.config ? payload.config : payload;
    const activePage = payload && typeof payload.activePage === "string" ? payload.activePage : null;
    return bridge.saveConfig(cfg, activePage);
  });

  ipcMain.handle("studio:getApps", async () => ({ apps: listInstalledApps() }));

  ipcMain.handle("studio:getShortcuts", async () => ({ shortcuts: await listMacShortcuts() }));

  ipcMain.handle("studio:pickCustomIcon", async () => {
    const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const res = await dialog.showOpenDialog(win, {
      title: "Choose Custom Tile Icon",
      properties: ["openFile"],
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }]
    });
    if (res.canceled || !res.filePaths || !res.filePaths.length) {
      return { canceled: true };
    }
    const filename = bridge.importCustomIcon(res.filePaths[0]);
    return { canceled: false, filename };
  });

  ipcMain.handle("studio:openAccessibilitySettings", async () => {
    await shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility");
    return { ok: true };
  });

  ipcMain.handle("studio:getStatus", async () => ({
    ...bridge.getStatus(),
    openAtLogin: Boolean(app.getLoginItemSettings().openAtLogin)
  }));

  ipcMain.handle("studio:switchPage", async (_event, pageName) => {
    if (pageName !== PAGES_MENU_ID && !bridge.config.pages[pageName]) {
      throw new Error("Unknown page: " + pageName);
    }
    const synced = bridge.broadcastDeckUpdate(pageName);
    pushStatusToRenderer();
    return { ok: true, syncedClients: synced };
  });

  ipcMain.handle("studio:enterAmbient", async () => {
    const synced = bridge.broadcastEnterAmbient();
    return { ok: true, syncedClients: synced };
  });

  ipcMain.handle("studio:testAction", async (_event, { page, row, col }) => {
    const btn = bridge.findButton(page, Number(row), Number(col));
    if (!btn) throw new Error("Slot is empty");
    const { nextPage, warning } = await bridge.executeAction(btn, page);
    if (nextPage && nextPage !== page) {
      bridge.broadcastDeckUpdate(nextPage);
    }
    return { ok: true, nextPage, warning: warning || null };
  });

  ipcMain.handle("studio:getSettings", async () => ({
    ...bridge.settings,
    openAtLogin: Boolean(app.getLoginItemSettings().openAtLogin)
  }));

  ipcMain.handle("studio:saveSettings", async (_event, nextSettings) => {
    if (typeof nextSettings.openAtLogin === "boolean") {
      app.setLoginItemSettings({ openAtLogin: nextSettings.openAtLogin });
    }
    const saved = await bridge.saveSettings(nextSettings);
    pushStatusToRenderer();
    return {
      ...saved,
      openAtLogin: Boolean(app.getLoginItemSettings().openAtLogin)
    };
  });

  ipcMain.handle("studio:openWebsite", async () => {
    await shell.openExternal(ASAI_WEBSITE_URL);
    return { ok: true };
  });

  ipcMain.handle("studio:openReleasePage", async () => {
    await shell.openExternal(GITHUB_RELEASES_URL);
    return { ok: true };
  });

  ipcMain.handle("studio:checkUpdate", async () => {
    const currentVersion = app.getVersion();
    try {
      const resp = await fetch(GITHUB_RELEASES_API, {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "Mac-Deck-Studio/" + currentVersion
        },
        signal: AbortSignal.timeout(6000)
      });
      if (!resp.ok) return { hasUpdate: false, currentVersion };
      const data = await resp.json();
      const tag = String(data.tag_name || "").trim();
      const latestVersion = tag.replace(/^v/i, "");
      const htmlUrl = typeof data.html_url === "string" && data.html_url.startsWith("https://github.com/affinity-ops/mac-deck-studio/releases/")
        ? data.html_url
        : GITHUB_RELEASES_URL;
      return {
        hasUpdate: isNewerSemver(latestVersion, currentVersion),
        currentVersion,
        latestVersion,
        url: htmlUrl
      };
    } catch (_e) {
      return { hasUpdate: false, currentVersion };
    }
  });

  ipcMain.handle("studio:exportDeck", async () => {
    const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const res = await dialog.showSaveDialog(win, {
      title: "Export Mac Deck Studio Backup",
      defaultPath: "Mac-Deck-Backup.macdeck.json",
      filters: [{ name: "Mac Deck Pack", extensions: ["macdeck.json", "json"] }]
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    const bundle = bridge.exportDeckBundle();
    fs.writeFileSync(res.filePath, JSON.stringify(bundle, null, 2) + "\n", "utf8");
    return { canceled: false, filePath: res.filePath };
  });

  ipcMain.handle("studio:importDeck", async () => {
    const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const res = await dialog.showOpenDialog(win, {
      title: "Import Mac Deck Studio Pack",
      properties: ["openFile"],
      filters: [{ name: "Mac Deck Pack", extensions: ["json"] }]
    });
    if (res.canceled || !res.filePaths || !res.filePaths.length) return { canceled: true };
    const srcPath = res.filePaths[0];
    const st = fs.statSync(srcPath);
    if (!st.isFile() || st.size <= 0 || st.size > MAX_IMPORT_BYTES) {
      throw new Error("Backup file must be under 15 MB");
    }
    const parsed = JSON.parse(fs.readFileSync(srcPath, "utf8"));
    const imported = await bridge.importDeckBundle(parsed);
    pushStatusToRenderer();
    return { canceled: false, ...imported };
  });

  ipcMain.handle("studio:getVoiceSettings", async () => voiceEngine.getSettings());

  ipcMain.handle("studio:saveVoiceSettings", async (_event, nextSettings) => {
    const saved = await voiceEngine.saveSettings(nextSettings);
    pushVoiceStatusToRenderer();
    return saved;
  });

  ipcMain.handle("studio:getVoiceStatus", async () => voiceEngine.getStatus());

  ipcMain.handle("studio:voiceListenNow", async () => voiceEngine.triggerPushToTalk());

  ipcMain.handle("studio:voiceTogglePause", async () => voiceEngine.togglePause());

  ipcMain.handle("studio:voiceStopSpeaking", async () => voiceEngine.stopSpeaking(true));

  ipcMain.handle("studio:voiceTestSpeak", async () => {
    const wake = voiceEngine.settings.wakePhrase.split(",")[0].trim() || "Hey Echo";
    await voiceEngine.speak(`Hello! I am ready and listening for ${wake}.`, true);
    return { ok: true };
  });

  ipcMain.handle("studio:voiceRunText", async (_event, text) => {
    const clean = String(text || "").trim().slice(0, 240);
    if (!clean) throw new Error("Enter a command to test");
    return voiceEngine.executeVoiceCommand(clean);
  });

  ipcMain.handle("studio:openMicSettings", async () => {
    await shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone");
    return { ok: true };
  });

  ipcMain.handle("studio:openSpeechSettings", async () => {
    await shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_SpeechRecognition");
    return { ok: true };
  });

  ipcMain.handle("hud:copy", async (_event, text) => {
    clipboard.writeText(String(text || "").slice(0, 64000));
    return { ok: true };
  });

  ipcMain.handle("hud:speak", async (_event, text) => {
    const clean = String(text || "").trim().slice(0, 2000);
    if (clean && voiceEngine) {
      voiceEngine.stopSpeaking(true);
      await voiceEngine.speak(clean, true);
    }
    return { ok: true };
  });

  ipcMain.handle("hud:abort", async () => {
    if (voiceEngine) voiceEngine.stopSpeaking(true);
    try {
      await fetch(`http://127.0.0.1:${hudLastRunnerPort}/api/abort`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        signal: AbortSignal.timeout(3000)
      });
    } catch (_e) {
      // Runner may already be stopped
    }
    return { ok: true };
  });

  ipcMain.handle("hud:dismiss", async () => {
    if (hudWindow && !hudWindow.isDestroyed()) hudWindow.hide();
    return { ok: true };
  });

  const runnerBase = () => `http://127.0.0.1:${bridge ? bridge.runnerPort : 8195}`;

  ipcMain.handle("studio:runnerSnapshot", async () => {
    const base = runnerBase();
    try {
      const [tRes, pRes, mRes, mcpRes] = await Promise.all([
        fetch(base + "/api/telemetry", { signal: AbortSignal.timeout(1800) }),
        fetch(base + "/api/pipelines", { signal: AbortSignal.timeout(1800) }),
        fetch(base + "/api/models", { signal: AbortSignal.timeout(1800) }),
        fetch(base + "/api/mcp", { signal: AbortSignal.timeout(1800) })
      ]);
      if (!tRes.ok) return { online: false };
      const [tData, pData, mData, mcpData] = await Promise.all([
        tRes.json(),
        pRes.ok ? pRes.json() : { pipelines: [] },
        mRes.ok ? mRes.json() : { installed: [], running: [] },
        mcpRes.ok ? mcpRes.json() : { total: 0, ready: 0, servers: [] }
      ]);
      return {
        online: true,
        port: bridge ? bridge.runnerPort : 8195,
        telemetry: tData.telemetry || null,
        history: tData.history || [],
        pipelines: pData.pipelines || [],
        models: mData,
        mcp: mcpData
      };
    } catch (_e) {
      return { online: false, port: bridge ? bridge.runnerPort : 8195 };
    }
  });

  ipcMain.handle("studio:runnerRunPipeline", async (_event, { id, input }) => {
    const safeId = String(id || "").trim();
    if (!/^[a-zA-Z0-9_-]{1,48}$/.test(safeId)) throw new Error("Invalid pipeline id");
    const payload = typeof input === "string" && input.trim() ? { input: input.trim() } : {};
    const resp = await fetch(`${runnerBase()}/api/pipelines/${encodeURIComponent(safeId)}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000)
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || `Runner HTTP ${resp.status}`);
    return data;
  });

  ipcMain.handle("studio:runnerSwitchModel", async (_event, { model }) => {
    const cleanModel = String(model || "fast").trim();
    const resp = await fetch(`${runnerBase()}/api/models/switch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: cleanModel, unloadOthers: true }),
      signal: AbortSignal.timeout(4000)
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || `Runner HTTP ${resp.status}`);
    return data;
  });

  ipcMain.handle("studio:runnerUnloadModels", async () => {
    const resp = await fetch(`${runnerBase()}/api/models/unload`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(6000)
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || `Runner HTTP ${resp.status}`);
    return data;
  });

  ipcMain.handle("studio:runnerAbort", async () => {
    if (voiceEngine) voiceEngine.stopSpeaking(true);
    const resp = await fetch(`${runnerBase()}/api/abort`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(4000)
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || `Runner HTTP ${resp.status}`);
    return data;
  });

  ipcMain.handle("studio:runnerOpenDashboard", async () => {
    await shell.openExternal(runnerBase() + "/");
    return { ok: true };
  });

  ipcMain.handle("studio:runnerAddMissionPage", async () => {
    const base = runnerBase();
    let missionButtons = null;
    try {
      const resp = await fetch(base + "/api/packs/macdeck", { signal: AbortSignal.timeout(2500) });
      if (resp.ok) {
        const bundle = await resp.json();
        if (bundle && bundle.config && bundle.config.pages && Array.isArray(bundle.config.pages.ai_mission)) {
          missionButtons = bundle.config.pages.ai_mission;
        }
      }
    } catch (_e) {
      // Fallback below
    }
    if (!missionButtons) {
      missionButtons = [
        { row: 0, col: 0, label: "Status Board", color: "#0F766E", symbol: "cpu", action: { type: "media", cmd: "status_board" } },
        { row: 0, col: 1, label: "AI Speed", color: "#16A34A", symbol: "bolt.fill", action: { type: "live", widget: "runner_tps" } },
        { row: 0, col: 2, label: "AI Model", color: "#2563EB", symbol: "sparkles", action: { type: "live", widget: "runner_model" } },
        { row: 0, col: 3, label: "AI VRAM", color: "#0284C7", symbol: "cpu", action: { type: "live", widget: "runner_vram" } },
        { row: 0, col: 4, label: "ABORT", color: "#DC2626", symbol: "stop.circle.fill", action: { type: "webhook", method: "POST", url: `${base}/api/abort`, body: "{}" } },
        { row: 1, col: 0, label: "Read Summary", color: "#7C3AED", symbol: "speaker.wave.3.fill", action: { type: "webhook", method: "POST", url: `${base}/api/pipelines/summarize-speak/run`, body: "{}" } },
        { row: 1, col: 1, label: "Polish Email", color: "#0F766E", symbol: "envelope.fill", action: { type: "webhook", method: "POST", url: `${base}/api/pipelines/polish-email/run`, body: "{}" } },
        { row: 1, col: 2, label: "Action Items", color: "#0284C7", symbol: "text.quote", action: { type: "webhook", method: "POST", url: `${base}/api/pipelines/action-items/run`, body: "{}" } },
        { row: 1, col: 3, label: "Explain", color: "#D97706", symbol: "wand.and.stars", action: { type: "webhook", method: "POST", url: `${base}/api/pipelines/explain-plainly/run`, body: "{}" } },
        { row: 1, col: 4, label: "Push to Talk", color: "#0A84FF", symbol: "mic.fill", action: { type: "media", cmd: "voice_listen" } },
        { row: 2, col: 0, label: "Fast Model", color: "#0284C7", symbol: "bolt.fill", action: { type: "webhook", method: "POST", url: `${base}/api/models/switch`, body: "{\"model\":\"fast\",\"unloadOthers\":true}" } },
        { row: 2, col: 1, label: "Unload RAM", color: "#475569", symbol: "xmark.circle.fill", action: { type: "webhook", method: "POST", url: `${base}/api/models/unload`, body: "{}" } },
        { row: 2, col: 2, label: "Stop Voice", color: "#B91C1C", symbol: "speaker.slash.fill", action: { type: "media", cmd: "voice_stop" } },
        { row: 2, col: 3, label: "Home", color: "#334155", symbol: "house.fill", action: { type: "page", page: "home" } },
        { row: 2, col: 4, label: "Pages", color: "#4F46E5", symbol: "square.grid.2x2.fill", action: { type: "page", page: "__pages__" } }
      ];
    }

    const cloned = JSON.parse(JSON.stringify(bridge.config));
    const maxR = cloned.grid.rows;
    const maxC = cloned.grid.columns;
    cloned.pages.ai_mission = missionButtons.filter((b) => b.row < maxR && b.col < maxC);
    const saved = await bridge.saveConfig(cloned, "ai_mission");
    pushStatusToRenderer();
    return { ...saved, pageName: "ai_mission" };
  });

  ipcMain.handle("studio:getMonitors", async () => ({
    monitors: bridge.statusMonitor.listMonitors()
  }));

  ipcMain.handle("studio:checkAllMonitors", async () => {
    const results = await bridge.statusMonitor.checkAllMonitors();
    return { monitors: bridge.statusMonitor.listMonitors(), results };
  });

  ipcMain.handle("studio:saveMonitor", async (_event, monitor) => {
    const saved = bridge.statusMonitor.upsertMonitor(monitor);
    await bridge.statusMonitor.checkMonitor(saved.id).catch(() => {});
    return { saved, monitors: bridge.statusMonitor.listMonitors() };
  });

  ipcMain.handle("studio:deleteMonitor", async (_event, id) => {
    const monitors = bridge.statusMonitor.deleteMonitor(id);
    return { monitors };
  });

  ipcMain.handle("studio:pickMonitorFolder", async () => {
    const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const res = await dialog.showOpenDialog(win, {
      title: "Choose Git Project Folder (Read-Only Status Check)",
      properties: ["openDirectory"]
    });
    if (res.canceled || !res.filePaths || !res.filePaths.length) return { canceled: true };
    return { canceled: false, path: res.filePaths[0] };
  });

  ipcMain.handle("studio:showStatusOverview", async (_event, { speak } = {}) => {
    const res = await bridge.showStatusOverview({ speak: Boolean(speak) });
    return { ok: true, synced: res.synced, summary: res.page.summary, monitors: bridge.statusMonitor.listMonitors() };
  });

  ipcMain.handle("studio:showStatusDetail", async (_event, { id, speak } = {}) => {
    const res = await bridge.showStatusDetail(id, { speak: Boolean(speak) });
    return { ok: true, synced: res.synced, summary: res.page.summary, monitors: bridge.statusMonitor.listMonitors() };
  });

  ipcMain.handle("studio:getMcpBridgeInfo", async () => {
    const mcpScript = app.isPackaged
      ? path.join(process.resourcesPath, "mac-deck-mcp.js")
      : path.join(__dirname, "..", "mcp", "mac-deck-mcp.js");
    const snippetObj = {
      mcpServers: {
        "mac-deck": {
          command: "node",
          args: [mcpScript]
        }
      }
    };
    return {
      mcpScript,
      port: bridge.settings.port,
      snippet: JSON.stringify(snippetObj, null, 2)
    };
  });

  ipcMain.handle("studio:testMcpStatusPush", async () => {
    const pushed = await bridge.showExternalStatusPage({
      title: "Agent Bridge Test",
      overallStatus: "ok",
      headline: "READY",
      subline: "MCP Connected",
      summary: "Mac Deck MCP bridge is connected. Antigravity and Claude can now push live status pages and voice alerts to your Echo Show 5.",
      metrics: [
        { label: "Bridge", value: "ONLINE", subtext: "127.0.0.1:" + bridge.settings.port, status: "ok" },
        { label: "Echo Voice", value: "PIPER", subtext: "Ready to speak", status: "ok" },
        { label: "Code Guard", value: "SAFE", subtext: "Read-only checks", status: "info" }
      ],
      speak: true,
      chime: true,
      toast: "MCP Bridge Test Sent!"
    });
    return { ok: true, clients: pushed.synced };
  });

  // Addons & Third-Party Packs IPC
  ipcMain.handle("studio:listAddons", async () => bridge.addonManager.listAddons());
  ipcMain.handle("studio:getAddonSettings", async () => bridge.addonManager.getSettings(true));
  ipcMain.handle("studio:saveAddonSettings", async (_event, patch) => {
    const saved = bridge.addonManager.saveSettings(patch || {});
    pushStatusToRenderer();
    return saved;
  });
  ipcMain.handle("studio:installAddonPage", async (_event, addonId) => {
    const res = await bridge.installAddonPagePack(addonId);
    pushStatusToRenderer();
    return res;
  });
  ipcMain.handle("studio:importAddonPack", async () => {
    const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const res = await dialog.showOpenDialog(win, {
      title: "Import Community Addon Pack (.addon.json)",
      properties: ["openFile"],
      filters: [{ name: "Mac Deck Addon Pack", extensions: ["json"] }]
    });
    if (res.canceled || !res.filePaths || !res.filePaths.length) return { canceled: true };
    const srcPath = res.filePaths[0];
    const st = fs.statSync(srcPath);
    if (!st.isFile() || st.size <= 0 || st.size > 1024 * 1024) {
      throw new Error("Addon file must be under 1 MB");
    }
    const parsed = JSON.parse(fs.readFileSync(srcPath, "utf8"));
    const imported = bridge.addonManager.importUserAddon(parsed);
    return { canceled: false, addon: imported, addons: bridge.addonManager.listAddons() };
  });
  ipcMain.handle("studio:exportAddonPack", async (_event, addonId) => {
    const exp = bridge.addonManager.exportAddon(addonId);
    if (!exp) throw new Error("Addon not found");
    const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const res = await dialog.showSaveDialog(win, {
      title: "Export Addon Pack",
      defaultPath: path.join(app.getPath("desktop"), `${exp.id}.addon.json`),
      filters: [{ name: "Mac Deck Addon Pack", extensions: ["json"] }]
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    fs.writeFileSync(res.filePath, JSON.stringify(exp, null, 2) + "\n", "utf8");
    return { canceled: false, filePath: res.filePath };
  });
  ipcMain.handle("studio:deleteUserAddon", async (_event, addonId) => {
    const ok = bridge.addonManager.deleteUserAddon(addonId);
    return { ok, addons: bridge.addonManager.listAddons() };
  });
  ipcMain.handle("studio:testObs", async () => bridge.addonManager.testObs());
  ipcMain.handle("studio:testHomeAssistant", async () => bridge.addonManager.testHomeAssistant());
  ipcMain.handle("studio:listAudioDevices", async () => bridge.addonManager.listAudioDevices());
  ipcMain.handle("studio:fetchOnlineCatalog", async (_event, forceRefresh) => {
    return bridge.addonManager.fetchOnlineCatalog(Boolean(forceRefresh));
  });
  ipcMain.handle("studio:installOnlinePack", async (_event, { file, addPage }) => {
    const installed = await bridge.addonManager.installOnlinePack(file);
    let pageRes = null;
    if (addPage) {
      pageRes = await bridge.installAddonPagePack(installed.id);
    }
    pushStatusToRenderer();
    return {
      addon: installed,
      addons: bridge.addonManager.listAddons(),
      pageResult: pageRes
    };
  });
  ipcMain.handle("studio:testElgato", async () => bridge.addonManager.testElgato());
  ipcMain.handle("studio:testWled", async () => bridge.addonManager.testWled());
  ipcMain.handle("studio:testMidi", async () => bridge.addonManager.testMidi());

  // Built-in Web / iPad Client & QR Pairing IPC
  ipcMain.handle("studio:getWebPairingInfo", async () => bridge.getWebPairingInfo());
  ipcMain.handle("studio:rotatePairingPin", async () => bridge.rotatePairingPin());
}

function setupAppMenu() {
  const template = [
    {
      label: app.name,
      submenu: [
        {
          label: "About Mac Deck Studio",
          click: () => {
            showMainWindow();
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send("studio:openAbout");
            }
          }
        },
        {
          label: "Visit affinitysmartai.co.uk (ASAI)",
          click: () => shell.openExternal(ASAI_WEBSITE_URL)
        },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        {
          label: "Quit Mac Deck Studio",
          accelerator: "Command+Q",
          click: () => {
            isQuitting = true;
            app.quit();
          }
        }
      ]
    },
    { role: "editMenu" },
    { role: "windowMenu" }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => showMainWindow());

  app.whenReady().then(async () => {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          "Content-Security-Policy": [
            "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self'"
          ]
        }
      });
    });

    const clientApkPath = app.isPackaged
      ? path.join(process.resourcesPath, "MacDeckClient.apk")
      : path.join(__dirname, "..", "android-client", "MacDeckClient.apk");

    bridge = new MacDeckBridgeServer({
      dataDir: app.getPath("userData"),
      renderScriptPath: getResourcePath("render_tiles.js"),
      defaultConfigPath: getResourcePath("default_deck_config.json"),
      voiceHelperPath: getResourcePath("mac-deck-voice"),
      locationAddonPath: getResourcePath("mac-deck-location.node"),
      midiAddonPath: getResourcePath("mac-deck-midi.node"),
      bundledPacksDir: app.isPackaged ? path.join(process.resourcesPath, "packs") : path.join(__dirname, "..", "packs"),
      clientApkPath,
      clientApkVersion: "2.2.1",
      initialAllowedIp: null,
      onChange: () => pushStatusToRenderer(),
      onVoiceTrigger: () => {
        if (voiceEngine) voiceEngine.triggerPushToTalk();
      },
      onVoicePauseToggle: () => {
        if (voiceEngine) voiceEngine.togglePause();
      },
      onVoiceStopSpeaking: () => {
        if (voiceEngine) voiceEngine.stopSpeaking(true);
      },
      onVoiceSpeak: async (text, interrupt) => {
        if (!voiceEngine) return;
        if (interrupt) voiceEngine.stopSpeaking(true);
        await voiceEngine.speak(text, true);
      },
      onHudUpdate: (payload) => handleHudUpdate(payload),
      onVoiceDismissTimer: () => {
        if (voiceEngine) voiceEngine.dismissRingingTimer();
      },
      onEchoChime: () => {
        if (voiceEngine) voiceEngine.playEchoChime();
      },
      getVoiceSnapshot: () => (voiceEngine ? voiceEngine.getStatus() : null),
      onNetworkChange: (host) => {
        if (voiceEngine) {
          voiceEngine.rebindLanServer(host).catch(() => {});
        }
      }
    });

    voiceEngine = new MacDeckVoiceEngine({
      dataDir: app.getPath("userData"),
      helperPath: getResourcePath("mac-deck-voice"),
      voskScriptPath: getResourcePath("vosk_recognizer.py"),
      piperWorkerPath: getResourcePath("piper_worker.py"),
      bridge,
      onChange: () => pushVoiceStatusToRenderer()
    });

    try {
      await bridge.start();
    } catch (err) {
      console.error("Failed to start Mac Deck Bridge:", err);
    }

    try {
      await voiceEngine.startSatelliteServer();
    } catch (err) {
      console.error("Failed to start Voice Satellite Server:", err);
    }

    if (voiceEngine.settings.enabled) {
      voiceEngine.start();
    }

    setupAppMenu();
    tray = new Tray(createTrayIcon());
    updateTrayMenu();
    registerIpc();
    showMainWindow();

    app.on("activate", () => showMainWindow());
  });

  app.on("before-quit", async () => {
    isQuitting = true;
    if (voiceEngine) {
      await voiceEngine.stop();
    }
    if (bridge) {
      await bridge.stop();
    }
  });
}
