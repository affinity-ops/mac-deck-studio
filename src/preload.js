"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("macDeck", {
  getConfig: () => ipcRenderer.invoke("studio:getConfig"),
  saveConfig: (config, activePage) => ipcRenderer.invoke("studio:saveConfig", { config, activePage }),
  getApps: () => ipcRenderer.invoke("studio:getApps"),
  getShortcuts: () => ipcRenderer.invoke("studio:getShortcuts"),
  pickCustomIcon: () => ipcRenderer.invoke("studio:pickCustomIcon"),
  openAccessibilitySettings: () => ipcRenderer.invoke("studio:openAccessibilitySettings"),
  getStatus: () => ipcRenderer.invoke("studio:getStatus"),
  switchPage: (page) => ipcRenderer.invoke("studio:switchPage", page),
  enterAmbient: () => ipcRenderer.invoke("studio:enterAmbient"),
  testAction: (page, row, col) => ipcRenderer.invoke("studio:testAction", { page, row, col }),
  getSettings: () => ipcRenderer.invoke("studio:getSettings"),
  saveSettings: (settings) => ipcRenderer.invoke("studio:saveSettings", settings),
  openWebsite: () => ipcRenderer.invoke("studio:openWebsite"),
  openReleasePage: () => ipcRenderer.invoke("studio:openReleasePage"),
  checkUpdate: () => ipcRenderer.invoke("studio:checkUpdate"),
  exportDeck: () => ipcRenderer.invoke("studio:exportDeck"),
  importDeck: () => ipcRenderer.invoke("studio:importDeck"),
  getVoiceSettings: () => ipcRenderer.invoke("studio:getVoiceSettings"),
  saveVoiceSettings: (settings) => ipcRenderer.invoke("studio:saveVoiceSettings", settings),
  getVoiceStatus: () => ipcRenderer.invoke("studio:getVoiceStatus"),
  voiceListenNow: () => ipcRenderer.invoke("studio:voiceListenNow"),
  voiceTogglePause: () => ipcRenderer.invoke("studio:voiceTogglePause"),
  voiceStopSpeaking: () => ipcRenderer.invoke("studio:voiceStopSpeaking"),
  voiceTestSpeak: () => ipcRenderer.invoke("studio:voiceTestSpeak"),
  voiceRunText: (text) => ipcRenderer.invoke("studio:voiceRunText", text),
  openMicSettings: () => ipcRenderer.invoke("studio:openMicSettings"),
  openSpeechSettings: () => ipcRenderer.invoke("studio:openSpeechSettings"),
  onOpenAbout: (handler) => {
    const listener = () => handler();
    ipcRenderer.on("studio:openAbout", listener);
    return () => ipcRenderer.removeListener("studio:openAbout", listener);
  },
  onVoiceStatus: (handler) => {
    const listener = (_event, status) => handler(status);
    ipcRenderer.on("studio:voiceStatus", listener);
    return () => ipcRenderer.removeListener("studio:voiceStatus", listener);
  },
  onStatus: (handler) => {
    const listener = (_event, status) => handler(status);
    ipcRenderer.on("studio:status", listener);
    return () => ipcRenderer.removeListener("studio:status", listener);
  }
});
