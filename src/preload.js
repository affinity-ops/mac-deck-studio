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
  runnerSnapshot: () => ipcRenderer.invoke("studio:runnerSnapshot"),
  runnerRunPipeline: (id, input) => ipcRenderer.invoke("studio:runnerRunPipeline", { id, input }),
  runnerSwitchModel: (model) => ipcRenderer.invoke("studio:runnerSwitchModel", { model }),
  runnerUnloadModels: () => ipcRenderer.invoke("studio:runnerUnloadModels"),
  runnerAbort: () => ipcRenderer.invoke("studio:runnerAbort"),
  runnerOpenDashboard: () => ipcRenderer.invoke("studio:runnerOpenDashboard"),
  runnerAddMissionPage: () => ipcRenderer.invoke("studio:runnerAddMissionPage"),
  getMonitors: () => ipcRenderer.invoke("studio:getMonitors"),
  checkAllMonitors: () => ipcRenderer.invoke("studio:checkAllMonitors"),
  saveMonitor: (monitor) => ipcRenderer.invoke("studio:saveMonitor", monitor),
  deleteMonitor: (id) => ipcRenderer.invoke("studio:deleteMonitor", id),
  pickMonitorFolder: () => ipcRenderer.invoke("studio:pickMonitorFolder"),
  showStatusOverview: (speak) => ipcRenderer.invoke("studio:showStatusOverview", { speak }),
  showStatusDetail: (id, speak) => ipcRenderer.invoke("studio:showStatusDetail", { id, speak }),
  getMcpBridgeInfo: () => ipcRenderer.invoke("studio:getMcpBridgeInfo"),
  testMcpStatusPush: () => ipcRenderer.invoke("studio:testMcpStatusPush"),
  listAddons: () => ipcRenderer.invoke("studio:listAddons"),
  getAddonSettings: () => ipcRenderer.invoke("studio:getAddonSettings"),
  saveAddonSettings: (patch) => ipcRenderer.invoke("studio:saveAddonSettings", patch),
  installAddonPage: (addonId) => ipcRenderer.invoke("studio:installAddonPage", addonId),
  importAddonPack: () => ipcRenderer.invoke("studio:importAddonPack"),
  exportAddonPack: (addonId) => ipcRenderer.invoke("studio:exportAddonPack", addonId),
  deleteUserAddon: (addonId) => ipcRenderer.invoke("studio:deleteUserAddon", addonId),
  testObs: () => ipcRenderer.invoke("studio:testObs"),
  testHomeAssistant: () => ipcRenderer.invoke("studio:testHomeAssistant"),
  listAudioDevices: () => ipcRenderer.invoke("studio:listAudioDevices"),
  fetchOnlineCatalog: (forceRefresh) => ipcRenderer.invoke("studio:fetchOnlineCatalog", Boolean(forceRefresh)),
  installOnlinePack: (file, addPage = false) => ipcRenderer.invoke("studio:installOnlinePack", { file, addPage }),
  testElgato: () => ipcRenderer.invoke("studio:testElgato"),
  testWled: () => ipcRenderer.invoke("studio:testWled"),
  testMidi: () => ipcRenderer.invoke("studio:testMidi"),
  getWebPairingInfo: () => ipcRenderer.invoke("studio:getWebPairingInfo"),
  rotatePairingPin: () => ipcRenderer.invoke("studio:rotatePairingPin"),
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
