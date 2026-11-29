"use strict";

const path = require("path");
const { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, session, shell, Tray } = require("electron");
const { MacroDeckBridgeServer, listInstalledApps, listMacShortcuts, PAGES_MENU_ID } = require("./bridge-server");

const ASAI_WEBSITE_URL = "https://affinitysmartai.co.uk";

let mainWindow = null;
let tray = null;
let bridge = null;
let isQuitting = false;

function getResourcePath(filename) {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, filename);
  }
  return path.join(__dirname, "..", "assets", filename);
}

function createTrayIcon() {
  // Crisp monochrome 18x18 template icon for macOS menu bar
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18">' +
    '<rect x="1" y="3" width="4.4" height="5.2" rx="1.1" fill="#000"/>' +
    '<rect x="6.8" y="3" width="4.4" height="5.2" rx="1.1" fill="#000"/>' +
    '<rect x="12.6" y="3" width="4.4" height="5.2" rx="1.1" fill="#000"/>' +
    '<rect x="1" y="9.8" width="4.4" height="5.2" rx="1.1" fill="#000"/>' +
    '<rect x="6.8" y="9.8" width="4.4" height="5.2" rx="1.1" fill="#000"/>' +
    '<rect x="12.6" y="9.8" width="4.4" height="5.2" rx="1.1" fill="#000"/>' +
    "</svg>";
  const img = nativeImage.createFromDataURL("data:image/svg+xml;base64," + Buffer.from(svg).toString("base64"));
  img.setTemplateImage(true);
  return img;
}

function updateTrayMenu() {
  if (!tray || !bridge) return;
  const status = bridge.getStatus();
  const connected = status.connectedClients.length > 0;
  const statusLabel = connected
    ? `Echo Connected · ${status.connectedClients[0].ip} (${status.connectedClients[0].page})`
    : `Waiting for Echo (${status.bridgeHost}:${status.bridgePort})`;

  const loginEnabled = Boolean(app.getLoginItemSettings().openAtLogin);

  const menu = Menu.buildFromTemplate([
    { label: statusLabel, enabled: false },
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
  tray.setToolTip(`Mac Deck Studio — ${statusLabel}`);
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

    bridge = new MacroDeckBridgeServer({
      dataDir: app.getPath("userData"),
      renderScriptPath: getResourcePath("render_tiles.js"),
      defaultConfigPath: getResourcePath("default_deck_config.json"),
      initialAllowedIp: null,
      onChange: () => pushStatusToRenderer()
    });

    try {
      await bridge.start();
    } catch (err) {
      console.error("Failed to start Macro Deck Bridge:", err);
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
    if (bridge) {
      await bridge.stop();
    }
  });
}
