"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("deckHud", {
  onUpdate: (handler) => {
    const listener = (_event, data) => handler(data);
    ipcRenderer.on("hud:update", listener);
    return () => ipcRenderer.removeListener("hud:update", listener);
  },
  copyText: (text) => ipcRenderer.invoke("hud:copy", String(text || "")),
  speakText: (text) => ipcRenderer.invoke("hud:speak", String(text || "")),
  abortRun: () => ipcRenderer.invoke("hud:abort"),
  dismiss: () => ipcRenderer.invoke("hud:dismiss")
});
