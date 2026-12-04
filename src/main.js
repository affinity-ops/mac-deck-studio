"use strict";

const fs = require("fs");
const path = require("path");
const { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, session, shell, Tray } = require("electron");
const { MacroDeckBridgeServer, listInstalledApps, listMacShortcuts, PAGES_MENU_ID } = require("./bridge-server");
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

  mainWindow = new BrowserWindow({
    width: 1220,
    height: 760,
    minWidth: 960,
    minHeight: 620,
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

    bridge = new MacroDeckBridgeServer({
      dataDir: app.getPath("userData"),
      renderScriptPath: getResourcePath("render_tiles.js"),
      defaultConfigPath: getResourcePath("default_deck_config.json"),
      clientApkPath,
      clientApkVersion: app.getVersion(),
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
      console.error("Failed to start Macro Deck Bridge:", err);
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
