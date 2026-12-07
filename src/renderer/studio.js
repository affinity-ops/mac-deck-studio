"use strict";

(() => {
  const COLOR_SWATCHES = [
    "#1DB954", "#E52D27", "#1A73E8", "#0A84FF", "#5B4CE2",
    "#7C3AED", "#D97757", "#E86F00", "#0F766E", "#16A34A",
    "#B91C1C", "#334155", "#24292F", "#1E293B"
  ];

  const URL_PRESETS = [
    { label: "YouTube", url: "https://www.youtube.com", color: "#E52D27", symbol: "play.rectangle.fill" },
    { label: "Gmail", url: "https://mail.google.com", color: "#D93025", symbol: "envelope.fill" },
    { label: "GitHub", url: "https://github.com", color: "#24292F", symbol: "chevron.left.forwardslash.chevron.right" },
    { label: "Calendar", url: "https://calendar.google.com", color: "#1A73E8", symbol: "sparkles" },
    { label: "ChatGPT", url: "https://chatgpt.com", color: "#0F766E", symbol: "message.fill" },
    { label: "Netflix", url: "https://www.netflix.com", color: "#B91C1C", symbol: "video.fill" }
  ];

  const api = window.macDeck;

  const state = {
    config: null,
    previews: {},
    apps: [],
    shortcuts: [],
    mediaActions: [],
    hotkeyPresets: [],
    liveWidgets: [],
    symbols: [],
    addons: [],
    addonSettings: null,
    webPairing: null,
    lastStatus: null,
    currentPage: "home",
    selected: { row: 0, col: 0 },
    dirty: false,
    dirtySlots: new Set(),
    saving: false,
    dragSource: null,
    dragPage: null,
    tabHoverTimer: null,
    tabHoverTarget: null,
    recordingHotkey: false,
    undoStack: [],
    contextTarget: null
  };

  const els = {
    brandIcon: document.getElementById("brandIcon"),
    statusPill: document.getElementById("statusPill"),
    statusDot: document.getElementById("statusDot"),
    statusText: document.getElementById("statusText"),
    btnUpdateAvailable: document.getElementById("btnUpdateAvailable"),
    lastEvent: document.getElementById("lastEvent"),
    btnVoice: document.getElementById("btnVoice"),
    btnAddons: document.getElementById("btnAddons"),
    btnQrPair: document.getElementById("btnQrPair"),
    btnAiMission: document.getElementById("btnAiMission"),
    panelAddon: document.getElementById("panelAddon"),
    addonSelect: document.getElementById("addonSelect"),
    addonActionSelect: document.getElementById("addonActionSelect"),
    addonParamsWrap: document.getElementById("addonParamsWrap"),
    btnOpenAddonsFromInspector: document.getElementById("btnOpenAddonsFromInspector"),
    panelSlider: document.getElementById("panelSlider"),
    sliderTargetSelect: document.getElementById("sliderTargetSelect"),
    sliderTargetExtraWrap: document.getElementById("sliderTargetExtraWrap"),
    sliderTargetExtraLabel: document.getElementById("sliderTargetExtraLabel"),
    sliderTargetExtraInput: document.getElementById("sliderTargetExtraInput"),
    webhookJsonPathInput: document.getElementById("webhookJsonPathInput"),
    webhookTargetSlotInput: document.getElementById("webhookTargetSlotInput"),
    liveHaEntityWrap: document.getElementById("liveHaEntityWrap"),
    liveHaEntityInput: document.getElementById("liveHaEntityInput"),
    tileColSpan2: document.getElementById("tileColSpan2"),
    tileConfirm: document.getElementById("tileConfirm"),
    addonsBackdrop: document.getElementById("addonsBackdrop"),
    addonsModalTabs: document.getElementById("addonsModalTabs"),
    addonsTabCatalog: document.getElementById("addonsTabCatalog"),
    addonsTabOnline: document.getElementById("addonsTabOnline"),
    addonsTabObs: document.getElementById("addonsTabObs"),
    addonsTabHa: document.getElementById("addonsTabHa"),
    addonsTabHardware: document.getElementById("addonsTabHardware"),
    onlineCatalogSearch: document.getElementById("onlineCatalogSearch"),
    btnRefreshOnlineCatalog: document.getElementById("btnRefreshOnlineCatalog"),
    onlineCatalogStatus: document.getElementById("onlineCatalogStatus"),
    onlineCatalogGrid: document.getElementById("onlineCatalogGrid"),
    elgatoHostInput: document.getElementById("elgatoHostInput"),
    elgatoPortInput: document.getElementById("elgatoPortInput"),
    wledHostInput: document.getElementById("wledHostInput"),
    hueHostInput: document.getElementById("hueHostInput"),
    hueUserInput: document.getElementById("hueUserInput"),
    pomoAutoCaffeineInput: document.getElementById("pomoAutoCaffeineInput"),
    pomoAnnounceInput: document.getElementById("pomoAnnounceInput"),
    btnSaveHardware: document.getElementById("btnSaveHardware"),
    btnTestElgato: document.getElementById("btnTestElgato"),
    btnTestWled: document.getElementById("btnTestWled"),
    btnTestMidi: document.getElementById("btnTestMidi"),
    hardwareTestOutput: document.getElementById("hardwareTestOutput"),
    btnCloseAddons: document.getElementById("btnCloseAddons"),
    btnDismissAddons: document.getElementById("btnDismissAddons"),
    btnImportAddonPack: document.getElementById("btnImportAddonPack"),
    addonsCatalogGrid: document.getElementById("addonsCatalogGrid"),
    obsEnabledInput: document.getElementById("obsEnabledInput"),
    obsHostInput: document.getElementById("obsHostInput"),
    obsPortInput: document.getElementById("obsPortInput"),
    obsPasswordInput: document.getElementById("obsPasswordInput"),
    btnSaveObs: document.getElementById("btnSaveObs"),
    btnTestObs: document.getElementById("btnTestObs"),
    obsTestOutput: document.getElementById("obsTestOutput"),
    haEnabledInput: document.getElementById("haEnabledInput"),
    haUrlInput: document.getElementById("haUrlInput"),
    haTokenInput: document.getElementById("haTokenInput"),
    btnSaveHa: document.getElementById("btnSaveHa"),
    btnTestHa: document.getElementById("btnTestHa"),
    btnRefreshAudioDevices: document.getElementById("btnRefreshAudioDevices"),
    haTestOutput: document.getElementById("haTestOutput"),
    qrBackdrop: document.getElementById("qrBackdrop"),
    btnCloseQr: document.getElementById("btnCloseQr"),
    btnDismissQr: document.getElementById("btnDismissQr"),
    qrSvgWrap: document.getElementById("qrSvgWrap"),
    qrUrlText: document.getElementById("qrUrlText"),
    qrPinText: document.getElementById("qrPinText"),
    btnQrCopyUrl: document.getElementById("btnQrCopyUrl"),
    btnQrRotatePin: document.getElementById("btnQrRotatePin"),
    qrDevicesList: document.getElementById("qrDevicesList"),
    aiDot: document.getElementById("aiDot"),
    aiBtnLabel: document.getElementById("aiBtnLabel"),
    aiBackdrop: document.getElementById("aiBackdrop"),
    aiModalSub: document.getElementById("aiModalSub"),
    aiStatTps: document.getElementById("aiStatTps"),
    aiStatTpsSub: document.getElementById("aiStatTpsSub"),
    aiStatModel: document.getElementById("aiStatModel"),
    aiStatModelSub: document.getElementById("aiStatModelSub"),
    aiStatVram: document.getElementById("aiStatVram"),
    aiStatVramSub: document.getElementById("aiStatVramSub"),
    aiStatMcp: document.getElementById("aiStatMcp"),
    aiStatMcpSub: document.getElementById("aiStatMcpSub"),
    btnAiAddPage: document.getElementById("btnAiAddPage"),
    btnAiFastModel: document.getElementById("btnAiFastModel"),
    btnAiHeavyModel: document.getElementById("btnAiHeavyModel"),
    btnAiUnloadRam: document.getElementById("btnAiUnloadRam"),
    btnAiOpenDash: document.getElementById("btnAiOpenDash"),
    btnAiAbort: document.getElementById("btnAiAbort"),
    aiTestInput: document.getElementById("aiTestInput"),
    aiPipelineList: document.getElementById("aiPipelineList"),
    aiLiveOutput: document.getElementById("aiLiveOutput"),
    btnCloseAiModal: document.getElementById("btnCloseAiModal"),
    btnDismissAiModal: document.getElementById("btnDismissAiModal"),
    aiModalTabs: document.getElementById("aiModalTabs"),
    aiTabMonitors: document.getElementById("aiTabMonitors"),
    aiTabMcp: document.getElementById("aiTabMcp"),
    aiTabAssistant: document.getElementById("aiTabAssistant"),
    btnMonShowOverview: document.getElementById("btnMonShowOverview"),
    btnMonSpeakOverview: document.getElementById("btnMonSpeakOverview"),
    btnMonCheckAll: document.getElementById("btnMonCheckAll"),
    btnMonToggleForm: document.getElementById("btnMonToggleForm"),
    monFormWrap: document.getElementById("monFormWrap"),
    monNameInput: document.getElementById("monNameInput"),
    monAliasesInput: document.getElementById("monAliasesInput"),
    monUrlInput: document.getElementById("monUrlInput"),
    monHostInput: document.getElementById("monHostInput"),
    monPortInput: document.getElementById("monPortInput"),
    monRepoInput: document.getElementById("monRepoInput"),
    monAppInput: document.getElementById("monAppInput"),
    btnMonPickFolder: document.getElementById("btnMonPickFolder"),
    btnMonSave: document.getElementById("btnMonSave"),
    btnMonCancel: document.getElementById("btnMonCancel"),
    monList: document.getElementById("monList"),
    btnMcpTestPush: document.getElementById("btnMcpTestPush"),
    btnMcpCopyConfig: document.getElementById("btnMcpCopyConfig"),
    mcpConfigSnippet: document.getElementById("mcpConfigSnippet"),
    btnVoicePause: document.getElementById("btnVoicePause"),
    voiceDot: document.getElementById("voiceDot"),
    voiceBtnLabel: document.getElementById("voiceBtnLabel"),
    bridgeEndpoint: document.getElementById("bridgeEndpoint"),
    btnAbout: document.getElementById("btnAbout"),
    btnFooterAbout: document.getElementById("btnFooterAbout"),
    btnSettings: document.getElementById("btnSettings"),
    btnAmbientEcho: document.getElementById("btnAmbientEcho"),
    btnShowOnEcho: document.getElementById("btnShowOnEcho"),
    btnSaveSync: document.getElementById("btnSaveSync"),
    dirtyDot: document.getElementById("dirtyDot"),
    saveLabel: document.getElementById("saveLabel"),
    pageTabs: document.getElementById("pageTabs"),
    btnNewPage: document.getElementById("btnNewPage"),
    btnDeletePage: document.getElementById("btnDeletePage"),
    newPageForm: document.getElementById("newPageForm"),
    newPageInput: document.getElementById("newPageInput"),
    btnCreatePageConfirm: document.getElementById("btnCreatePageConfirm"),
    btnCreatePageCancel: document.getElementById("btnCreatePageCancel"),
    trashDropzone: document.getElementById("trashDropzone"),
    triggerChips: document.getElementById("triggerChips"),
    triggerAppSelect: document.getElementById("triggerAppSelect"),
    btnAddTriggerApp: document.getElementById("btnAddTriggerApp"),
    echoBezel: document.querySelector(".echo-bezel"),
    echoScreen: document.getElementById("echoScreen"),
    echoVoiceGlow: document.getElementById("echoVoiceGlow"),
    deckGrid: document.getElementById("deckGrid"),
    slotHeading: document.getElementById("slotHeading"),
    slotSub: document.getElementById("slotSub"),
    btnTestAction: document.getElementById("btnTestAction"),
    btnClearSlot: document.getElementById("btnClearSlot"),
    actionTypeTabs: document.getElementById("actionTypeTabs"),
    panelApp: document.getElementById("panelApp"),
    panelUrl: document.getElementById("panelUrl"),
    panelMedia: document.getElementById("panelMedia"),
    panelHotkey: document.getElementById("panelHotkey"),
    panelSnippet: document.getElementById("panelSnippet"),
    panelShortcut: document.getElementById("panelShortcut"),
    panelMulti: document.getElementById("panelMulti"),
    panelWebhook: document.getElementById("panelWebhook"),
    panelLive: document.getElementById("panelLive"),
    panelPage: document.getElementById("panelPage"),
    panelCustomIcon: document.getElementById("panelCustomIcon"),
    panelSymbol: document.getElementById("panelSymbol"),
    appSearchInput: document.getElementById("appSearchInput"),
    appPickerList: document.getElementById("appPickerList"),
    urlInput: document.getElementById("urlInput"),
    urlPresets: document.getElementById("urlPresets"),
    mediaPickerList: document.getElementById("mediaPickerList"),
    hotkeyRecorderBtn: document.getElementById("hotkeyRecorderBtn"),
    hotkeyDisplay: document.getElementById("hotkeyDisplay"),
    hotkeyRecorderHint: document.getElementById("hotkeyRecorderHint"),
    hotkeyPresets: document.getElementById("hotkeyPresets"),
    btnOpenAccessibility: document.getElementById("btnOpenAccessibility"),
    snippetInput: document.getElementById("snippetInput"),
    snippetPressEnter: document.getElementById("snippetPressEnter"),
    btnOpenAccessibilitySnippet: document.getElementById("btnOpenAccessibilitySnippet"),
    shortcutSelect: document.getElementById("shortcutSelect"),
    shortcutHint: document.getElementById("shortcutHint"),
    btnRefreshShortcuts: document.getElementById("btnRefreshShortcuts"),
    multiStepsList: document.getElementById("multiStepsList"),
    multiStepType: document.getElementById("multiStepType"),
    multiStepSelect: document.getElementById("multiStepSelect"),
    multiStepText: document.getElementById("multiStepText"),
    btnAddMultiStep: document.getElementById("btnAddMultiStep"),
    webhookMethodSelect: document.getElementById("webhookMethodSelect"),
    webhookUrlInput: document.getElementById("webhookUrlInput"),
    webhookBodyWrap: document.getElementById("webhookBodyWrap"),
    webhookBodyInput: document.getElementById("webhookBodyInput"),
    liveWidgetPickerList: document.getElementById("liveWidgetPickerList"),
    liveSlotIdWrap: document.getElementById("liveSlotIdWrap"),
    liveSlotIdInput: document.getElementById("liveSlotIdInput"),
    targetPageSelect: document.getElementById("targetPageSelect"),
    labelInput: document.getElementById("labelInput"),
    colorSwatches: document.getElementById("colorSwatches"),
    colorPicker: document.getElementById("colorPicker"),
    colorHexValue: document.getElementById("colorHexValue"),
    btnPickCustomIcon: document.getElementById("btnPickCustomIcon"),
    customIconName: document.getElementById("customIconName"),
    btnClearCustomIcon: document.getElementById("btnClearCustomIcon"),
    panelMovePage: document.getElementById("panelMovePage"),
    moveToPageSelect: document.getElementById("moveToPageSelect"),
    btnMoveToPage: document.getElementById("btnMoveToPage"),
    symbolGrid: document.getElementById("symbolGrid"),
    settingsBackdrop: document.getElementById("settingsBackdrop"),
    settingsAllowedIps: document.getElementById("settingsAllowedIps"),
    settingsAllowPrivateLan: document.getElementById("settingsAllowPrivateLan"),
    settingsUsbDirectMode: document.getElementById("settingsUsbDirectMode"),
    settingsDeckTheme: document.getElementById("settingsDeckTheme"),
    settingsAmbientTimeout: document.getElementById("settingsAmbientTimeout"),
    settingsWeatherLocation: document.getElementById("settingsWeatherLocation"),
    settingsGridPreset: document.getElementById("settingsGridPreset"),
    settingsPort: document.getElementById("settingsPort"),
    settingsOpenAtLogin: document.getElementById("settingsOpenAtLogin"),
    btnExportDeck: document.getElementById("btnExportDeck"),
    btnImportDeck: document.getElementById("btnImportDeck"),
    btnCloseSettings: document.getElementById("btnCloseSettings"),
    btnCancelSettings: document.getElementById("btnCancelSettings"),
    btnSaveSettings: document.getElementById("btnSaveSettings"),
    aboutBackdrop: document.getElementById("aboutBackdrop"),
    aboutIcon: document.getElementById("aboutIcon"),
    btnCloseAbout: document.getElementById("btnCloseAbout"),
    btnDismissAbout: document.getElementById("btnDismissAbout"),
    btnVisitAsai: document.getElementById("btnVisitAsai"),
    voiceBackdrop: document.getElementById("voiceBackdrop"),
    btnCloseVoice: document.getElementById("btnCloseVoice"),
    btnCancelVoice: document.getElementById("btnCancelVoice"),
    btnSaveVoice: document.getElementById("btnSaveVoice"),
    voiceModalDot: document.getElementById("voiceModalDot"),
    voiceModalState: document.getElementById("voiceModalState"),
    voiceTranscriptLine: document.getElementById("voiceTranscriptLine"),
    voiceErrorBox: document.getElementById("voiceErrorBox"),
    voiceErrorText: document.getElementById("voiceErrorText"),
    btnOpenMicSettings: document.getElementById("btnOpenMicSettings"),
    btnOpenSpeechSettings: document.getElementById("btnOpenSpeechSettings"),
    voiceEnabledCheck: document.getElementById("voiceEnabledCheck"),
    voiceWakeInput: document.getElementById("voiceWakeInput"),
    voiceConversationSelect: document.getElementById("voiceConversationSelect"),
    voiceAudioSourceSelect: document.getElementById("voiceAudioSourceSelect"),
    voiceProviderSelect: document.getElementById("voiceProviderSelect"),
    voicePiperWrap: document.getElementById("voicePiperWrap"),
    voicePiperSelect: document.getElementById("voicePiperSelect"),
    voiceOpenAiVoiceWrap: document.getElementById("voiceOpenAiVoiceWrap"),
    voiceOpenAiSelect: document.getElementById("voiceOpenAiSelect"),
    voiceOpenAiKeyWrap: document.getElementById("voiceOpenAiKeyWrap"),
    voiceOpenAiKeyInput: document.getElementById("voiceOpenAiKeyInput"),
    voiceElevenVoiceWrap: document.getElementById("voiceElevenVoiceWrap"),
    voiceElevenSelect: document.getElementById("voiceElevenSelect"),
    voiceElevenKeyWrap: document.getElementById("voiceElevenKeyWrap"),
    voiceElevenKeyInput: document.getElementById("voiceElevenKeyInput"),
    voiceMacOsWrap: document.getElementById("voiceMacOsWrap"),
    voiceNameSelect: document.getElementById("voiceNameSelect"),
    voiceLocaleSelect: document.getElementById("voiceLocaleSelect"),
    voiceSpeedSlider: document.getElementById("voiceSpeedSlider"),
    voiceSpeedValue: document.getElementById("voiceSpeedValue"),
    voiceReplyCheck: document.getElementById("voiceReplyCheck"),
    voiceChimeCheck: document.getElementById("voiceChimeCheck"),
    voiceAiProviderSelect: document.getElementById("voiceAiProviderSelect"),
    voiceGeminiKeyWrap: document.getElementById("voiceGeminiKeyWrap"),
    voiceGeminiKeyInput: document.getElementById("voiceGeminiKeyInput"),
    voiceGroqKeyWrap: document.getElementById("voiceGroqKeyWrap"),
    voiceGroqKeyInput: document.getElementById("voiceGroqKeyInput"),
    voiceAiModelWrap: document.getElementById("voiceAiModelWrap"),
    voiceAiModelInput: document.getElementById("voiceAiModelInput"),
    voiceAiWebSearchWrap: document.getElementById("voiceAiWebSearchWrap"),
    voiceAiWebSearchCheck: document.getElementById("voiceAiWebSearchCheck"),
    btnVoiceModalPause: document.getElementById("btnVoiceModalPause"),
    btnVoiceListenNow: document.getElementById("btnVoiceListenNow"),
    btnVoiceTestSpeak: document.getElementById("btnVoiceTestSpeak"),
    voiceTestCommandInput: document.getElementById("voiceTestCommandInput"),
    btnVoiceRunText: document.getElementById("btnVoiceRunText"),
    tileContextMenu: document.getElementById("tileContextMenu"),
    ctxDuplicateTile: document.getElementById("ctxDuplicateTile"),
    ctxRemoveTile: document.getElementById("ctxRemoveTile"),
    toastRegion: document.getElementById("toastRegion")
  };

  function mountBrandSvg() {
    const svgText =
      '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none">' +
      '<rect x="1.5" y="2.5" width="3.5" height="4.5" rx="1" fill="currentColor"/>' +
      '<rect x="6.25" y="2.5" width="3.5" height="4.5" rx="1" fill="currentColor" opacity="0.72"/>' +
      '<rect x="11" y="2.5" width="3.5" height="4.5" rx="1" fill="currentColor" opacity="0.45"/>' +
      '<rect x="1.5" y="9" width="3.5" height="4.5" rx="1" fill="currentColor" opacity="0.55"/>' +
      '<rect x="6.25" y="9" width="3.5" height="4.5" rx="1" fill="currentColor"/>' +
      '<rect x="11" y="9" width="3.5" height="4.5" rx="1" fill="currentColor" opacity="0.8"/>' +
      "</svg>";
    const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
    els.brandIcon.replaceChildren(doc.documentElement.cloneNode(true));
    if (els.aboutIcon) {
      const bigSvg = doc.documentElement.cloneNode(true);
      bigSvg.setAttribute("width", "28");
      bigSvg.setAttribute("height", "28");
      els.aboutIcon.replaceChildren(bigSvg);
    }
  }

  function showToast(message, isError = false, undoFn = null) {
    const toast = document.createElement("div");
    toast.className = isError ? "toast error" : "toast";
    const span = document.createElement("span");
    span.textContent = message;
    toast.appendChild(span);
    if (typeof undoFn === "function") {
      const undoBtn = document.createElement("button");
      undoBtn.type = "button";
      undoBtn.className = "toast-undo";
      undoBtn.textContent = "Undo";
      undoBtn.addEventListener("click", () => {
        toast.remove();
        undoFn();
      });
      toast.appendChild(undoBtn);
    }
    els.toastRegion.appendChild(toast);
    setTimeout(() => toast.remove(), undoFn ? 5000 : 3200);
  }

  function setDirty(isDirty, slotKey = null, markPreviewStale = true) {
    state.dirty = isDirty;
    if (!isDirty) {
      state.dirtySlots.clear();
    } else if (markPreviewStale) {
      if (slotKey) {
        state.dirtySlots.add(slotKey);
      } else {
        state.dirtySlots.add(state.currentPage + ":" + state.selected.row + ":" + state.selected.col);
      }
    }
    els.dirtyDot.classList.toggle("hidden", !isDirty);
    els.saveLabel.textContent = isDirty ? "Save & Sync" : "Synced";
  }

  function getPageButtons(pageName = state.currentPage) {
    if (!state.config || !state.config.pages) return [];
    if (!state.config.pages[pageName]) state.config.pages[pageName] = [];
    return state.config.pages[pageName];
  }

  function findButton(row, col, pageName = state.currentPage) {
    return getPageButtons(pageName).find((b) => b.row === row && b.col === col) || null;
  }

  function upsertButton(row, col, btn) {
    const list = getPageButtons();
    const idx = list.findIndex((b) => b.row === row && b.col === col);
    if (btn === null) {
      if (idx !== -1) list.splice(idx, 1);
    } else {
      btn.row = row;
      btn.col = col;
      if (idx !== -1) list[idx] = btn;
      else list.push(btn);
    }
    setDirty(true, state.currentPage + ":" + row + ":" + col);
  }

  function ensureButtonForSelected(defaultType = "open_app") {
    const { row, col } = state.selected;
    let btn = findButton(row, col);
    if (btn) return btn;

    if (defaultType === "open_app") {
      const firstApp = state.apps[0] || "Finder";
      btn = {
        row, col,
        label: firstApp.slice(0, 14),
        color: "#1A73E8",
        app: firstApp,
        action: { type: "open_app", app: firstApp }
      };
    } else if (defaultType === "open_url") {
      btn = {
        row, col,
        label: "Website",
        color: "#0A84FF",
        symbol: "globe",
        action: { type: "open_url", url: "https://www.youtube.com" }
      };
    } else if (defaultType === "media") {
      const m = state.mediaActions[0] || { cmd: "play_pause", label: "Play/Pause", symbol: "playpause.fill", color: "#16A34A" };
      btn = {
        row, col,
        label: m.label.slice(0, 14),
        color: m.color,
        symbol: m.symbol,
        action: { type: "media", cmd: m.cmd }
      };
    } else if (defaultType === "hotkey") {
      btn = {
        row, col,
        label: "Mute Mic",
        color: "#B91C1C",
        symbol: "mic.slash.fill",
        action: { type: "hotkey", key: "m", modifiers: ["command", "shift"] }
      };
    } else if (defaultType === "snippet") {
      btn = {
        row, col,
        label: "Snippet",
        color: "#0F766E",
        symbol: "text.quote",
        action: { type: "snippet", text: "https://affinitysmartai.co.uk", pressEnter: false }
      };
    } else if (defaultType === "shortcut") {
      const firstSc = state.shortcuts[0] || "";
      btn = {
        row, col,
        label: (firstSc || "Shortcut").slice(0, 14),
        color: "#5B4CE2",
        symbol: "wand.and.stars",
        action: { type: "shortcut", name: firstSc }
      };
    } else if (defaultType === "multi") {
      const firstApp = state.apps[0] || "Finder";
      btn = {
        row, col,
        label: "Work Mode",
        color: "#7C3AED",
        symbol: "square.stack.3d.up.fill",
        action: { type: "multi", steps: [{ type: "open_app", app: firstApp }] }
      };
    } else if (defaultType === "webhook") {
      btn = {
        row, col,
        label: "Webhook",
        color: "#0F766E",
        symbol: "paperplane.fill",
        action: { type: "webhook", url: "https://", method: "POST", body: "" }
      };
    } else if (defaultType === "addon") {
      const firstAddon = state.addons[0] || { id: "adobe-photoshop", color: "#001E36", symbol: "paintbrush.fill", actions: [{ id: "new_layer", label: "New Layer" }] };
      const firstAct = (firstAddon.actions && firstAddon.actions[0]) || { id: "new_layer", label: "Addon", color: firstAddon.color, symbol: firstAddon.symbol };
      btn = {
        row, col,
        label: (firstAct.label || firstAddon.name || "Addon").slice(0, 24),
        color: firstAct.color || firstAddon.color || "#4F46E5",
        symbol: firstAct.symbol || firstAddon.symbol || "puzzlepiece.extension.fill",
        action: { type: "addon", addonId: firstAddon.id, actionId: firstAct.id, params: {} }
      };
    } else if (defaultType === "slider") {
      btn = {
        row, col,
        label: "Volume",
        color: "#16A34A",
        symbol: "slider.horizontal.3",
        colSpan: col + 1 < state.config.grid.columns && !findButton(row, col + 1) ? 2 : 1,
        action: { type: "slider", target: "mac_volume", min: 0, max: 100 }
      };
    } else if (defaultType === "live") {
      const w = state.liveWidgets[0] || { widget: "clock", label: "Clock", color: "#1E293B", symbol: "clock.fill" };
      btn = {
        row, col,
        label: w.label,
        color: w.color,
        symbol: w.symbol,
        action: { type: "live", widget: w.widget }
      };
    } else {
      btn = {
        row, col,
        label: "Pages",
        color: "#7C3AED",
        symbol: "square.grid.2x2.fill",
        action: { type: "page", page: "__pages__" }
      };
    }
    upsertButton(row, col, btn);
    return btn;
  }

  function applyDeckTheme(themeName) {
    if (!els.echoScreen) return;
    const valid = ["obsidian", "midnight", "carbon", "aurora"];
    const chosen = valid.includes(themeName) ? themeName : "obsidian";
    for (const t of valid) {
      els.echoScreen.classList.toggle("theme-" + t, t === chosen);
    }
  }

  function applyStatus(s) {
    if (!s) return;
    state.lastStatus = s;
    if (els.qrBackdrop && !els.qrBackdrop.classList.contains("hidden")) {
      renderQrDevices();
    }
    if (s.deckTheme) applyDeckTheme(s.deckTheme);
    const usbTag = s.usbDirectMode && s.usbDevices && s.usbDevices.length > 0
      ? " · USB Ready (127.0.0.1:" + s.bridgePort + ")"
      : "";
    els.bridgeEndpoint.textContent = s.bridgeHost + ":" + s.bridgePort + usbTag;
    const eventText = String(s.lastEvent || "Ready").replace(/__pages__/g, "Pages");
    els.lastEvent.textContent = eventText;
    els.lastEvent.title = eventText;
    if (s.connectedClients && s.connectedClients.length > 0) {
      const c = s.connectedClients[0];
      const viaShort = c.via === "USB" ? "USB" : c.ip;
      const viaFull = c.via === "USB" ? "USB Direct (127.0.0.1)" : c.ip;
      const pageLabel = c.page === "__pages__" ? "Pages" : c.page;
      els.statusDot.classList.add("online");
      els.statusText.textContent = "Echo · " + viaShort + " (" + pageLabel + ")";
      els.statusPill.title = "Echo Show 5 Connected via " + viaFull + " · Current page: " + pageLabel;
    } else {
      els.statusDot.classList.remove("online");
      els.statusText.textContent = s.usbDevices && s.usbDevices.length > 0
        ? "USB Ready · Waiting"
        : "Waiting for Echo";
      els.statusPill.title = s.usbDevices && s.usbDevices.length > 0
        ? "USB Direct tunnel active on 127.0.0.1 — Mac Deck Client connects automatically"
        : "Waiting for Mac Deck Client on your Echo Show 5";
    }
  }

  function clearTabHover() {
    if (state.tabHoverTimer) {
      clearTimeout(state.tabHoverTimer);
      state.tabHoverTimer = null;
    }
    state.tabHoverTarget = null;
    for (const tab of els.pageTabs.querySelectorAll(".page-tab.drop-target")) {
      tab.classList.remove("drop-target");
    }
  }

  function hideContextMenu() {
    state.contextTarget = null;
    if (els.tileContextMenu) els.tileContextMenu.classList.add("hidden");
  }

  function clearTabReorderIndicators() {
    for (const tab of els.pageTabs.querySelectorAll(".page-tab.reorder-before, .page-tab.reorder-after")) {
      tab.classList.remove("reorder-before", "reorder-after");
    }
  }

  function clearDragState() {
    clearTabHover();
    clearTabReorderIndicators();
    state.dragSource = null;
    state.dragPage = null;
    if (els.trashDropzone) {
      els.trashDropzone.classList.add("hidden");
      els.trashDropzone.classList.remove("drag-over");
    }
    for (const tab of els.pageTabs.querySelectorAll(".page-tab.dragging")) {
      tab.classList.remove("dragging");
    }
    for (const tile of els.deckGrid.querySelectorAll(".deck-tile.dragging, .deck-tile.drag-over, .deck-tile.drag-insert-before, .deck-tile.drag-insert-after")) {
      tile.classList.remove("dragging", "drag-over", "drag-insert-before", "drag-insert-after");
    }
  }

  function removeTileAt(pageName, row, col) {
    const list = getPageButtons(pageName);
    const idx = list.findIndex((b) => b.row === row && b.col === col);
    if (idx === -1) return false;
    const removed = list.splice(idx, 1)[0];
    const key = pageName + ":" + row + ":" + col;
    const prevPreview = state.previews[key];
    delete state.previews[key];
    state.dirtySlots.delete(key);

    state.undoStack.push({
      page: pageName,
      btn: JSON.parse(JSON.stringify(removed)),
      preview: prevPreview
    });
    if (state.undoStack.length > 20) state.undoStack.shift();

    setDirty(true, null, false);
    renderAll();
    showToast("Removed '" + (removed.label || "tile") + "' — press Cmd+S to sync", false, undoLastRemoval);
    return true;
  }

  function undoLastRemoval() {
    if (!state.undoStack.length) return false;
    const item = state.undoStack.pop();
    if (!state.config.pages[item.page]) return false;
    let targetRow = item.btn.row;
    let targetCol = item.btn.col;
    if (
      targetRow >= state.config.grid.rows ||
      targetCol >= state.config.grid.columns ||
      findButton(targetRow, targetCol, item.page)
    ) {
      const slot = findFirstEmptySlot(item.page);
      if (!slot) {
        showToast("Could not undo — page '" + item.page + "' is full", true);
        return false;
      }
      targetRow = slot.row;
      targetCol = slot.col;
    }
    item.btn.row = targetRow;
    item.btn.col = targetCol;
    state.config.pages[item.page].push(item.btn);
    const key = item.page + ":" + targetRow + ":" + targetCol;
    if (item.preview) state.previews[key] = item.preview;
    state.currentPage = item.page;
    state.selected = { row: targetRow, col: targetCol };
    setDirty(true, null, false);
    renderAll();
    showToast("Restored '" + (item.btn.label || "tile") + "'");
    return true;
  }

  function duplicateTileAt(pageName, row, col) {
    const src = findButton(row, col, pageName);
    if (!src) return false;
    const slot = findFirstEmptySlot(pageName);
    if (!slot) {
      showToast("Page '" + pageName + "' is full — free a slot first", true);
      return false;
    }
    const copy = JSON.parse(JSON.stringify(src));
    copy.row = slot.row;
    copy.col = slot.col;
    state.config.pages[pageName].push(copy);
    const srcKey = pageName + ":" + row + ":" + col;
    const dstKey = pageName + ":" + slot.row + ":" + slot.col;
    if (state.previews[srcKey]) state.previews[dstKey] = state.previews[srcKey];
    state.selected = { row: slot.row, col: slot.col };
    setDirty(true, null, false);
    renderAll();
    showToast("Duplicated '" + (copy.label || "tile") + "'");
    return true;
  }

  function findFirstEmptySlot(pageName) {
    const rows = state.config.grid.rows;
    const cols = state.config.grid.columns;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!findButton(r, c, pageName)) return { row: r, col: c };
      }
    }
    return null;
  }

  function buildPageSlotArray(pageName) {
    const rows = state.config.grid.rows;
    const cols = state.config.grid.columns;
    const total = rows * cols;
    const slots = new Array(total).fill(null);
    const list = getPageButtons(pageName);
    for (const btn of list) {
      const idx = btn.row * cols + btn.col;
      if (idx >= 0 && idx < total) {
        const key = pageName + ":" + btn.row + ":" + btn.col;
        slots[idx] = {
          btn,
          preview: state.previews[key],
          dirty: state.dirtySlots.has(key)
        };
      }
    }
    return slots;
  }

  function applyPageSlotArray(pageName, slots) {
    const rows = state.config.grid.rows;
    const cols = state.config.grid.columns;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const key = pageName + ":" + r + ":" + c;
        delete state.previews[key];
        state.dirtySlots.delete(key);
      }
    }
    const nextButtons = [];
    for (let i = 0; i < slots.length; i++) {
      const entry = slots[i];
      if (!entry || !entry.btn) continue;
      const r = Math.floor(i / cols);
      const c = i % cols;
      entry.btn.row = r;
      entry.btn.col = c;
      nextButtons.push(entry.btn);
      const key = pageName + ":" + r + ":" + c;
      if (entry.preview !== undefined) state.previews[key] = entry.preview;
      if (entry.dirty) state.dirtySlots.add(key);
    }
    state.config.pages[pageName] = nextButtons;
  }

  function isNavPageEntry(entry) {
    if (!entry || !entry.btn || !entry.btn.action || entry.btn.action.type !== "page") return false;
    const target = entry.btn.action.page;
    return target === "__pages__" || target === state.config.default_page;
  }

  function getTrailingNavStart(slots) {
    let start = slots.length;
    while (start > 0 && isNavPageEntry(slots[start - 1])) {
      start -= 1;
    }
    return start;
  }

  function closeGapAt(slots, gapIdx) {
    const navStart = getTrailingNavStart(slots);
    const limit = gapIdx < navStart ? navStart : slots.length;
    let i = gapIdx;
    while (i + 1 < limit && slots[i + 1] !== null) {
      slots[i] = slots[i + 1];
      slots[i + 1] = null;
      i += 1;
    }
  }

  function insertIntoPageSlots(slots, dstIdx, movedEntry) {
    if (slots[dstIdx] === null) {
      slots[dstIdx] = movedEntry;
      return true;
    }
    const navStart = getTrailingNavStart(slots);
    let emptyAfter = -1;
    for (let i = dstIdx + 1; i < navStart; i++) {
      if (slots[i] === null) { emptyAfter = i; break; }
    }
    if (emptyAfter === -1) {
      for (let i = Math.max(dstIdx + 1, navStart); i < slots.length; i++) {
        if (slots[i] === null) { emptyAfter = i; break; }
      }
    }
    if (emptyAfter !== -1) {
      for (let i = emptyAfter; i > dstIdx; i--) {
        slots[i] = slots[i - 1];
      }
      slots[dstIdx] = movedEntry;
      return true;
    }
    let emptyBefore = -1;
    for (let i = dstIdx - 1; i >= 0; i--) {
      if (slots[i] === null) { emptyBefore = i; break; }
    }
    if (emptyBefore !== -1) {
      for (let i = emptyBefore; i < dstIdx; i++) {
        slots[i] = slots[i + 1];
      }
      slots[dstIdx] = movedEntry;
      return true;
    }
    return false;
  }

  function moveOrSwapBetweenPages(srcPage, r1, c1, dstPage, r2, c2, forceSwap = false) {
    if (srcPage === dstPage && r1 === r2 && c1 === c2) return false;
    const cols = state.config.grid.columns;
    const srcIdx = r1 * cols + c1;
    const dstIdx = r2 * cols + c2;

    if (srcPage === dstPage) {
      const slots = buildPageSlotArray(srcPage);
      const srcEntry = slots[srcIdx];
      if (!srcEntry) return false;

      if (forceSwap) {
        const dstEntry = slots[dstIdx];
        slots[dstIdx] = srcEntry;
        slots[srcIdx] = dstEntry;
      } else {
        const [moved] = slots.splice(srcIdx, 1);
        slots.splice(dstIdx, 0, moved);
      }

      applyPageSlotArray(srcPage, slots);
      if (state.currentPage === dstPage) {
        state.selected = { row: r2, col: c2 };
      }
      setDirty(true, null, false);
      renderAll();
      return true;
    }

    const srcSlots = buildPageSlotArray(srcPage);
    const dstSlots = buildPageSlotArray(dstPage);
    const srcEntry = srcSlots[srcIdx];
    const dstEntry = dstSlots[dstIdx];
    if (!srcEntry) return false;

    let didSwap = false;
    if (forceSwap) {
      srcSlots[srcIdx] = dstEntry;
      dstSlots[dstIdx] = srcEntry;
      if (!dstEntry) closeGapAt(srcSlots, srcIdx);
      didSwap = Boolean(dstEntry);
    } else if (insertIntoPageSlots(dstSlots, dstIdx, srcEntry)) {
      srcSlots[srcIdx] = null;
      closeGapAt(srcSlots, srcIdx);
    } else {
      // Destination page is 100% full — swap cleanly instead of losing a tile
      srcSlots[srcIdx] = dstEntry;
      dstSlots[dstIdx] = srcEntry;
      didSwap = true;
    }

    applyPageSlotArray(srcPage, srcSlots);
    applyPageSlotArray(dstPage, dstSlots);

    if (state.currentPage === dstPage) {
      state.selected = { row: r2, col: c2 };
    }
    setDirty(true, null, false);
    renderAll();

    if (didSwap && dstEntry) {
      showToast("Swapped '" + srcEntry.btn.label + "' (" + srcPage + ") with '" + dstEntry.btn.label + "' (" + dstPage + ")");
    } else {
      showToast("Moved '" + srcEntry.btn.label + "' to '" + dstPage + "' (Row " + (r2 + 1) + " · Col " + (c2 + 1) + ") — press Cmd+S to sync");
    }
    return true;
  }

  function moveTileToPageFirstEmpty(srcPage, r1, c1, dstPage) {
    if (!dstPage || srcPage === dstPage) return false;
    const srcBtn = findButton(r1, c1, srcPage);
    if (!srcBtn) return false;
    const slot = findFirstEmptySlot(dstPage);
    if (!slot) {
      showToast("Page '" + dstPage + "' is full — hover over the tab while dragging to swap with a specific slot", true);
      return false;
    }
    return moveOrSwapBetweenPages(srcPage, r1, c1, dstPage, slot.row, slot.col, false);
  }

  function reorderPage(srcName, dstName, insertAfter) {
    if (!srcName || !dstName || srcName === dstName) return false;
    const keys = Object.keys(state.config.pages);
    const fromIdx = keys.indexOf(srcName);
    if (fromIdx === -1 || !keys.includes(dstName)) return false;

    const nextKeys = keys.slice();
    nextKeys.splice(fromIdx, 1);
    let toIdx = nextKeys.indexOf(dstName);
    if (toIdx === -1) return false;
    if (insertAfter) toIdx += 1;
    nextKeys.splice(toIdx, 0, srcName);

    const unchanged = nextKeys.every((k, i) => k === keys[i]);
    if (unchanged) return false;

    const reorderedPages = {};
    for (const k of nextKeys) {
      reorderedPages[k] = state.config.pages[k];
    }
    state.config.pages = reorderedPages;
    setDirty(true, null, false);
    renderPageTabs();
    renderInspector();
    showToast("Reordered page '" + srcName + "' — press Cmd+S to sync");
    return true;
  }

  function renderTriggerBar() {
    els.triggerChips.replaceChildren();
    if (!state.config.pageTriggers) state.config.pageTriggers = {};
    const linked = Array.isArray(state.config.pageTriggers[state.currentPage])
      ? state.config.pageTriggers[state.currentPage]
      : [];

    if (!linked.length) {
      const none = document.createElement("span");
      none.className = "field-hint";
      none.textContent = "None (manual switch)";
      els.triggerChips.appendChild(none);
    } else {
      for (const appName of linked) {
        const chip = document.createElement("span");
        chip.className = "trigger-chip";
        const label = document.createElement("span");
        label.textContent = appName;
        const rm = document.createElement("button");
        rm.type = "button";
        rm.className = "trigger-chip-remove";
        rm.textContent = "×";
        rm.title = "Unlink " + appName;
        rm.addEventListener("click", () => {
          const arr = state.config.pageTriggers[state.currentPage] || [];
          const idx = arr.indexOf(appName);
          if (idx !== -1) arr.splice(idx, 1);
          if (!arr.length) delete state.config.pageTriggers[state.currentPage];
          setDirty(true, null, false);
          renderPageTabs();
        });
        chip.appendChild(label);
        chip.appendChild(rm);
        els.triggerChips.appendChild(chip);
      }
    }

    els.triggerAppSelect.replaceChildren();
    const available = state.apps.filter((a) => !linked.includes(a));
    if (!available.length) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "No apps available";
      els.triggerAppSelect.appendChild(opt);
      els.btnAddTriggerApp.disabled = true;
    } else {
      els.btnAddTriggerApp.disabled = linked.length >= 12;
      for (const appName of available) {
        const opt = document.createElement("option");
        opt.value = appName;
        opt.textContent = appName;
        els.triggerAppSelect.appendChild(opt);
      }
    }
  }

  function renderPageTabs() {
    els.pageTabs.replaceChildren();
    const pages = Object.keys(state.config.pages);
    const triggers = state.config.pageTriggers || {};
    for (const name of pages) {
      const tab = document.createElement("button");
      tab.type = "button";
      const hasTrigger = Array.isArray(triggers[name]) && triggers[name].length > 0;
      tab.className = "page-tab" + (name === state.currentPage ? " active" : "") + (hasTrigger ? " has-trigger" : "");
      tab.textContent = name;
      tab.draggable = pages.length > 1;
      tab.dataset.page = name;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", String(name === state.currentPage));
      tab.title = hasTrigger
        ? "Auto-switches when " + triggers[name].join(", ") + " is active · Drag tab to reorder · Drag a tile here to move it"
        : "Click to view '" + name + "' · Drag tab to reorder · Drag a tile here to move it";

      tab.addEventListener("click", () => {
        state.currentPage = name;
        renderAll();
      });

      tab.addEventListener("dragstart", (ev) => {
        if (pages.length <= 1) {
          ev.preventDefault();
          return;
        }
        hideContextMenu();
        state.dragSource = null;
        state.dragPage = name;
        tab.classList.add("dragging");
        ev.dataTransfer.effectAllowed = "move";
        ev.dataTransfer.setData("text/plain", "page:" + name);
      });

      tab.addEventListener("dragend", () => {
        clearDragState();
      });

      tab.addEventListener("dragover", (ev) => {
        if (state.dragPage) {
          if (state.dragPage === name) return;
          ev.preventDefault();
          ev.stopPropagation();
          ev.dataTransfer.dropEffect = "move";
          clearTabReorderIndicators();
          const rect = tab.getBoundingClientRect();
          const insertAfter = ev.clientX >= rect.left + rect.width / 2;
          tab.classList.add(insertAfter ? "reorder-after" : "reorder-before");
          return;
        }
        if (!state.dragSource) return;
        if (state.dragSource.page === name && state.currentPage === name) return;
        ev.preventDefault();
        ev.dataTransfer.dropEffect = "move";
        tab.classList.add("drop-target");
        if (name !== state.currentPage && state.tabHoverTarget !== name) {
          if (state.tabHoverTimer) clearTimeout(state.tabHoverTimer);
          state.tabHoverTarget = name;
          state.tabHoverTimer = setTimeout(() => {
            state.tabHoverTimer = null;
            if (!state.dragSource) return;
            state.currentPage = name;
            renderPageTabs();
            renderDeckGrid();
          }, 550);
        }
      });

      tab.addEventListener("dragleave", (ev) => {
        if (ev.relatedTarget && tab.contains(ev.relatedTarget)) return;
        tab.classList.remove("drop-target", "reorder-before", "reorder-after");
        if (state.tabHoverTarget === name) {
          if (state.tabHoverTimer) clearTimeout(state.tabHoverTimer);
          state.tabHoverTimer = null;
          state.tabHoverTarget = null;
        }
      });

      tab.addEventListener("drop", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (state.dragPage) {
          const srcPageName = state.dragPage;
          const rect = tab.getBoundingClientRect();
          const insertAfter = ev.clientX >= rect.left + rect.width / 2;
          clearDragState();
          reorderPage(srcPageName, name, insertAfter);
          return;
        }
        const src = state.dragSource;
        clearDragState();
        if (!src || src.page === name) return;
        moveTileToPageFirstEmpty(src.page, src.row, src.col, name);
      });

      els.pageTabs.appendChild(tab);
    }
    els.btnDeletePage.disabled = pages.length <= 1 || state.currentPage === state.config.default_page;
    renderTriggerBar();
  }

  function renderDeckGrid() {
    els.deckGrid.replaceChildren();
    const rows = state.config.grid.rows;
    const cols = state.config.grid.columns;
    els.deckGrid.style.gridTemplateColumns = "repeat(" + cols + ", minmax(0, 1fr))";
    els.deckGrid.style.gridTemplateRows = "repeat(" + rows + ", minmax(0, 1fr))";
    if (els.echoBezel) {
      const ratio = Math.max(1.25, Math.min(2.15, (cols / rows) * 1.04));
      els.echoBezel.style.aspectRatio = ratio.toFixed(3);
    }

    const covered = new Set();
    for (const b of getPageButtons(state.currentPage)) {
      if (b.colSpan === 2 && b.col + 1 < cols) {
        covered.add(b.row + ":" + (b.col + 1));
      }
    }

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (covered.has(r + ":" + c)) continue;
        const btn = findButton(r, c);
        const tile = document.createElement("button");
        tile.type = "button";
        tile.className = "deck-tile" + (btn ? "" : " empty");
        if (btn && btn.colSpan === 2 && c + 1 < cols) {
          tile.classList.add("span-2");
          tile.style.gridColumn = "span 2";
        }
        if (state.selected.row === r && state.selected.col === c) {
          tile.classList.add("selected");
        }
        tile.draggable = Boolean(btn);
        tile.setAttribute("aria-label", btn ? btn.label : "Empty slot row " + (r + 1) + " col " + (c + 1));

        if (btn) {
          const previewKey = state.currentPage + ":" + r + ":" + c;
          const b64 = state.previews[previewKey];
          if (btn.action && btn.action.type === "slider") {
            const fallback = document.createElement("div");
            fallback.className = "tile-fallback slider-preview";
            fallback.style.backgroundColor = btn.color || "#16A34A";
            const nameSpan = document.createElement("span");
            nameSpan.textContent = (btn.label || "Slider") + " 62%";
            const bar = document.createElement("div");
            bar.className = "slider-preview-bar";
            const fill = document.createElement("div");
            fill.className = "slider-preview-fill";
            bar.appendChild(fill);
            fallback.appendChild(nameSpan);
            fallback.appendChild(bar);
            tile.appendChild(fallback);
          } else if (b64 && !state.dirtySlots.has(previewKey)) {
            const img = document.createElement("img");
            img.className = "tile-img";
            img.alt = btn.label;
            img.src = "data:image/jpeg;base64," + b64;
            tile.appendChild(img);
          } else {
            const fallback = document.createElement("div");
            fallback.className = "tile-fallback";
            fallback.style.backgroundColor = btn.color || "#2B2D42";
            const nameSpan = document.createElement("span");
            nameSpan.textContent = btn.label || "Untitled";
            fallback.appendChild(nameSpan);
            tile.appendChild(fallback);
          }

          const rmBtn = document.createElement("span");
          rmBtn.className = "tile-remove-btn";
          rmBtn.setAttribute("role", "button");
          rmBtn.setAttribute("aria-label", "Remove " + (btn.label || "tile"));
          rmBtn.title = "Remove tile";
          rmBtn.textContent = "×";
          rmBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            hideContextMenu();
            removeTileAt(state.currentPage, r, c);
          });
          tile.appendChild(rmBtn);
        } else {
          const plus = document.createElement("span");
          plus.className = "tile-plus";
          plus.textContent = "+";
          tile.appendChild(plus);
        }

        tile.addEventListener("click", () => {
          hideContextMenu();
          state.selected = { row: r, col: c };
          renderDeckGrid();
          renderInspector();
        });

        tile.addEventListener("contextmenu", (ev) => {
          if (!btn) return;
          ev.preventDefault();
          state.selected = { row: r, col: c };
          state.contextTarget = { page: state.currentPage, row: r, col: c };
          renderDeckGrid();
          renderInspector();
          els.tileContextMenu.classList.remove("hidden");
          const menuW = 165;
          const menuH = 80;
          const x = Math.min(ev.clientX, window.innerWidth - menuW - 8);
          const y = Math.min(ev.clientY, window.innerHeight - menuH - 8);
          els.tileContextMenu.style.left = Math.max(8, x) + "px";
          els.tileContextMenu.style.top = Math.max(8, y) + "px";
        });

        tile.addEventListener("dragstart", (ev) => {
          hideContextMenu();
          state.dragPage = null;
          state.dragSource = { page: state.currentPage, row: r, col: c };
          tile.classList.add("dragging");
          if (els.trashDropzone) els.trashDropzone.classList.remove("hidden");
          ev.dataTransfer.effectAllowed = "move";
          ev.dataTransfer.setData("text/plain", state.currentPage + ":" + r + ":" + c);
        });

        tile.addEventListener("dragend", () => {
          clearDragState();
        });

        tile.addEventListener("dragover", (ev) => {
          if (!state.dragSource) return;
          if (state.dragSource.page === state.currentPage && state.dragSource.row === r && state.dragSource.col === c) return;
          ev.preventDefault();
          ev.dataTransfer.dropEffect = "move";
          tile.classList.remove("drag-over", "drag-insert-before", "drag-insert-after");
          if (state.dragSource.page === state.currentPage && !ev.altKey && btn) {
            const srcIdx = state.dragSource.row * cols + state.dragSource.col;
            const dstIdx = r * cols + c;
            tile.classList.add(dstIdx < srcIdx ? "drag-insert-before" : "drag-insert-after");
          } else {
            tile.classList.add("drag-over");
          }
        });

        tile.addEventListener("dragleave", () => {
          tile.classList.remove("drag-over", "drag-insert-before", "drag-insert-after");
        });

        tile.addEventListener("drop", (ev) => {
          ev.preventDefault();
          const src = state.dragSource;
          const forceSwap = Boolean(ev.altKey);
          clearDragState();
          if (!src) return;
          moveOrSwapBetweenPages(src.page, src.row, src.col, state.currentPage, r, c, forceSwap);
        });

        els.deckGrid.appendChild(tile);
      }
    }
  }

  function renderAppPicker(selectedApp) {
    const q = els.appSearchInput.value.trim().toLowerCase();
    els.appPickerList.replaceChildren();
    const filtered = state.apps.filter((name) => !q || name.toLowerCase().includes(q));
    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.className = "picker-item";
      empty.textContent = "No matching apps found";
      els.appPickerList.appendChild(empty);
      return;
    }
    for (const appName of filtered) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = appName === selectedApp ? "picker-item active" : "picker-item";
      item.setAttribute("role", "option");
      const labelSpan = document.createElement("span");
      labelSpan.textContent = appName;
      item.appendChild(labelSpan);
      item.addEventListener("click", () => {
        const btn = ensureButtonForSelected("open_app");
        btn.app = appName;
        delete btn.symbol;
        btn.action = { type: "open_app", app: appName };
        btn.label = appName.replace(/^Adobe\s+/i, "").slice(0, 14);
        setDirty(true);
        renderDeckGrid();
        renderInspector();
      });
      els.appPickerList.appendChild(item);
    }
  }

  function renderMediaPicker(selectedCmd) {
    els.mediaPickerList.replaceChildren();
    for (const m of state.mediaActions) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = m.cmd === selectedCmd ? "picker-item active" : "picker-item";
      const labelSpan = document.createElement("span");
      labelSpan.textContent = m.label;
      const tag = document.createElement("span");
      tag.className = "picker-item-tag";
      tag.textContent = m.cmd;
      item.appendChild(labelSpan);
      item.appendChild(tag);
      item.addEventListener("click", () => {
        const btn = ensureButtonForSelected("media");
        delete btn.app;
        btn.action = { type: "media", cmd: m.cmd };
        btn.label = m.label.slice(0, 14);
        btn.symbol = m.symbol;
        btn.color = m.color;
        setDirty(true);
        renderDeckGrid();
        renderInspector();
      });
      els.mediaPickerList.appendChild(item);
    }
  }

  function renderSymbolGrid(selectedSym) {
    els.symbolGrid.replaceChildren();
    for (const sym of state.symbols) {
      const btnEl = document.createElement("button");
      btnEl.type = "button";
      btnEl.className = sym === selectedSym ? "symbol-btn active" : "symbol-btn";
      btnEl.textContent = sym.replace(/\.fill$/, "");
      btnEl.title = sym;
      btnEl.addEventListener("click", () => {
        const btn = findButton(state.selected.row, state.selected.col);
        if (!btn) return;
        btn.symbol = sym;
        setDirty(true);
        renderInspector();
      });
      els.symbolGrid.appendChild(btnEl);
    }
  }

  function renderSwatches(activeColor) {
    els.colorSwatches.replaceChildren();
    for (const hex of COLOR_SWATCHES) {
      const sw = document.createElement("button");
      sw.type = "button";
      sw.className = hex.toLowerCase() === String(activeColor || "").toLowerCase() ? "swatch active" : "swatch";
      sw.style.backgroundColor = hex;
      sw.title = hex;
      sw.addEventListener("click", () => {
        const btn = ensureButtonForSelected("open_app");
        btn.color = hex;
        setDirty(true);
        renderDeckGrid();
        renderInspector();
      });
      els.colorSwatches.appendChild(sw);
    }
  }

  function renderUrlPresets() {
    els.urlPresets.replaceChildren();
    for (const preset of URL_PRESETS) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "preset-chip";
      chip.textContent = preset.label;
      chip.addEventListener("click", () => {
        const btn = ensureButtonForSelected("open_url");
        delete btn.app;
        btn.label = preset.label;
        btn.color = preset.color;
        btn.symbol = preset.symbol;
        btn.action = { type: "open_url", url: preset.url };
        setDirty(true);
        renderDeckGrid();
        renderInspector();
      });
      els.urlPresets.appendChild(chip);
    }
  }

  function renderTargetPageOptions(selectedTarget) {
    els.targetPageSelect.replaceChildren();
    const allOpt = document.createElement("option");
    allOpt.value = "__pages__";
    allOpt.textContent = "All Pages Menu (auto-lists every page)";
    if (selectedTarget === "__pages__") allOpt.selected = true;
    els.targetPageSelect.appendChild(allOpt);
    for (const name of Object.keys(state.config.pages)) {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      if (name === selectedTarget) opt.selected = true;
      els.targetPageSelect.appendChild(opt);
    }
  }

  const MOD_SYMBOLS = {
    control: "⌃",
    option: "⌥",
    shift: "⇧",
    command: "⌘"
  };

  function formatHotkey(action) {
    if (!action || action.type !== "hotkey") return "None";
    const order = ["control", "option", "shift", "command"];
    const mods = Array.isArray(action.modifiers) ? action.modifiers : [];
    const parts = order.filter((m) => mods.includes(m)).map((m) => MOD_SYMBOLS[m]);
    const keyMap = {
      space: "Space", return: "Return", tab: "Tab", escape: "Esc", delete: "Del",
      left: "←", right: "→", up: "↑", down: "↓", home: "Home", end: "End",
      pageup: "PgUp", pagedown: "PgDn"
    };
    const k = String(action.key || "").toLowerCase();
    parts.push(keyMap[k] || k.toUpperCase());
    return parts.join(" ");
  }

  function mapKeyboardEventToKey(ev) {
    const code = ev.code || "";
    if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^F([1-9]|1[0-2])$/.test(code)) return code.toLowerCase();
    const special = {
      Space: "space", Enter: "return", Tab: "tab", Escape: "escape",
      Backspace: "delete", Delete: "delete",
      ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down",
      Home: "home", End: "end", PageUp: "pageup", PageDown: "pagedown",
      Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]",
      Semicolon: ";", Quote: "'", Comma: ",", Period: ".",
      Slash: "/", Backslash: "\\", Backquote: "`"
    };
    return special[code] || null;
  }

  function stopHotkeyRecording() {
    state.recordingHotkey = false;
    els.hotkeyRecorderBtn.classList.remove("recording");
    els.hotkeyRecorderHint.textContent = "Click to record";
  }

  function renderHotkeyPresets() {
    els.hotkeyPresets.replaceChildren();
    for (const preset of state.hotkeyPresets) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "preset-chip";
      chip.textContent = preset.label;
      chip.addEventListener("click", () => {
        stopHotkeyRecording();
        const btn = ensureButtonForSelected("hotkey");
        delete btn.app;
        btn.label = preset.label;
        btn.color = preset.color;
        btn.symbol = preset.symbol;
        btn.action = { type: "hotkey", key: preset.key, modifiers: [...preset.modifiers] };
        setDirty(true);
        renderDeckGrid();
        renderInspector();
      });
      els.hotkeyPresets.appendChild(chip);
    }
  }

  function renderShortcutOptions(selectedName) {
    els.shortcutSelect.replaceChildren();
    if (!state.shortcuts.length) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "No shortcuts found in Apple Shortcuts.app";
      els.shortcutSelect.appendChild(opt);
      els.shortcutSelect.disabled = true;
      els.shortcutHint.textContent = "Create a shortcut in macOS Shortcuts.app, then click Refresh List.";
      return;
    }
    els.shortcutSelect.disabled = false;
    els.shortcutHint.textContent = "Runs any Shortcut created in macOS Shortcuts.app (including HomeKit & Focus Modes).";
    for (const name of state.shortcuts) {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      if (name === selectedName) opt.selected = true;
      els.shortcutSelect.appendChild(opt);
    }
  }

  function describeStep(step) {
    if (!step || typeof step !== "object") return "Step";
    if (step.type === "open_app") return "App: " + step.app;
    if (step.type === "open_url") {
      try { return "URL: " + new URL(step.url).hostname; } catch (_e) { return "URL: " + step.url; }
    }
    if (step.type === "media") {
      const found = state.mediaActions.find((m) => m.cmd === step.cmd);
      return "Media: " + (found ? found.label : step.cmd);
    }
    if (step.type === "shortcut") return "Shortcut: " + step.name;
    if (step.type === "delay") return "Wait " + step.ms + " ms";
    if (step.type === "page") return "Page: " + (step.page === "__pages__" ? "All Pages" : step.page);
    if (step.type === "hotkey") return "Hotkey: " + formatHotkey(step);
    if (step.type === "snippet") return "Snippet: " + String(step.text || "").slice(0, 20);
    return step.type;
  }

  function renderMultiStepValueControl() {
    const kind = els.multiStepType.value;
    if (kind === "open_url") {
      els.multiStepSelect.classList.add("hidden");
      els.multiStepText.classList.remove("hidden");
      els.multiStepText.placeholder = "https://mail.google.com";
      return;
    }
    els.multiStepText.classList.add("hidden");
    els.multiStepSelect.classList.remove("hidden");
    els.multiStepSelect.replaceChildren();
    if (kind === "open_app") {
      for (const appName of state.apps) {
        const opt = document.createElement("option");
        opt.value = appName;
        opt.textContent = appName;
        els.multiStepSelect.appendChild(opt);
      }
    } else if (kind === "media") {
      for (const m of state.mediaActions) {
        const opt = document.createElement("option");
        opt.value = m.cmd;
        opt.textContent = m.label;
        els.multiStepSelect.appendChild(opt);
      }
    } else if (kind === "shortcut") {
      const list = state.shortcuts.length ? state.shortcuts : ["(No Apple Shortcuts found)"];
      for (const sc of list) {
        const opt = document.createElement("option");
        opt.value = state.shortcuts.length ? sc : "";
        opt.textContent = sc;
        els.multiStepSelect.appendChild(opt);
      }
    } else if (kind === "delay") {
      for (const ms of [250, 500, 1000, 2000, 3000]) {
        const opt = document.createElement("option");
        opt.value = String(ms);
        opt.textContent = ms >= 1000 ? (ms / 1000) + " second" + (ms > 1000 ? "s" : "") : ms + " ms";
        els.multiStepSelect.appendChild(opt);
      }
    } else if (kind === "page") {
      const allOpt = document.createElement("option");
      allOpt.value = "__pages__";
      allOpt.textContent = "All Pages Menu";
      els.multiStepSelect.appendChild(allOpt);
      for (const name of Object.keys(state.config.pages)) {
        const opt = document.createElement("option");
        opt.value = name;
        opt.textContent = name;
        els.multiStepSelect.appendChild(opt);
      }
    }
  }

  function renderMultiSteps(steps) {
    els.multiStepsList.replaceChildren();
    const list = Array.isArray(steps) ? steps : [];
    if (!list.length) {
      const empty = document.createElement("div");
      empty.className = "field-hint";
      empty.textContent = "No steps yet — add an app, website, media action, or shortcut below.";
      els.multiStepsList.appendChild(empty);
    } else {
      list.forEach((step, idx) => {
        const row = document.createElement("div");
        row.className = "multi-step-item";
        const left = document.createElement("div");
        left.className = "multi-step-left";
        const badge = document.createElement("span");
        badge.className = "multi-step-badge";
        badge.textContent = String(idx + 1);
        const txt = document.createElement("span");
        txt.className = "multi-step-text";
        txt.textContent = describeStep(step);
        left.appendChild(badge);
        left.appendChild(txt);

        const rm = document.createElement("button");
        rm.type = "button";
        rm.className = "multi-step-remove";
        rm.textContent = "×";
        rm.title = "Remove step";
        rm.addEventListener("click", () => {
          const btn = findButton(state.selected.row, state.selected.col);
          if (!btn || btn.action.type !== "multi") return;
          btn.action.steps.splice(idx, 1);
          setDirty(true);
          renderInspector();
        });

        row.appendChild(left);
        row.appendChild(rm);
        els.multiStepsList.appendChild(row);
      });
    }
    els.btnAddMultiStep.disabled = list.length >= 8;
    renderMultiStepValueControl();
  }

  function applyGridResize(newRows, newCols) {
    const oldRows = state.config.grid.rows;
    const oldCols = state.config.grid.columns;
    if (newRows === oldRows && newCols === oldCols) return false;
    const capacity = newRows * newCols;
    for (const [pageName, btns] of Object.entries(state.config.pages)) {
      if (btns.length > capacity) {
        throw new Error(
          "Page '" + pageName + "' has " + btns.length + " tiles, which won't fit in " +
          newRows + "×" + newCols + " (" + capacity + " slots). Clear or move tiles first."
        );
      }
    }
    for (const btns of Object.values(state.config.pages)) {
      const occupied = new Set();
      const overflow = [];
      for (const b of btns) {
        if (b.row < newRows && b.col < newCols) {
          occupied.add(b.row + ":" + b.col);
        } else {
          overflow.push(b);
        }
      }
      for (const b of overflow) {
        let placed = false;
        for (let r = 0; r < newRows && !placed; r++) {
          for (let c = 0; c < newCols && !placed; c++) {
            const k = r + ":" + c;
            if (!occupied.has(k)) {
              b.row = r;
              b.col = c;
              occupied.add(k);
              placed = true;
            }
          }
        }
      }
    }
    state.config.grid.rows = newRows;
    state.config.grid.columns = newCols;
    if (state.selected.row >= newRows) state.selected.row = newRows - 1;
    if (state.selected.col >= newCols) state.selected.col = newCols - 1;
    return true;
  }

  function renderLiveWidgetPicker(selectedWidget) {
    els.liveWidgetPickerList.replaceChildren();
    for (const w of state.liveWidgets) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "picker-item live-widget-item" + (w.widget === selectedWidget ? " active" : "");
      const title = document.createElement("span");
      title.textContent = w.label;
      const desc = document.createElement("span");
      desc.className = "live-widget-desc";
      desc.textContent = w.description;
      item.appendChild(title);
      item.appendChild(desc);
      item.addEventListener("click", () => {
        const btn = ensureButtonForSelected("live");
        delete btn.app;
        delete btn.customIcon;
        btn.label = w.label;
        btn.color = w.color;
        btn.symbol = w.symbol;
        btn.action = w.widget === "external_slot"
          ? { type: "live", widget: "external_slot", slotId: (els.liveSlotIdInput && els.liveSlotIdInput.value.trim()) || "custom_1" }
          : { type: "live", widget: w.widget };
        setDirty(true);
        renderDeckGrid();
        renderInspector();
      });
      els.liveWidgetPickerList.appendChild(item);
    }
  }

  function renderAddonInspector(btn) {
    if (!els.addonSelect || !els.addonActionSelect || !els.addonParamsWrap) return;
    const addons = state.addons || [];
    const curAddonId = (btn && btn.action && btn.action.type === "addon" && btn.action.addonId) || (addons[0] && addons[0].id) || "";
    const selectedAddon = addons.find((a) => a.id === curAddonId) || addons[0] || null;

    els.addonSelect.replaceChildren();
    for (const a of addons) {
      const opt = document.createElement("option");
      opt.value = a.id;
      opt.textContent = a.name + " (" + a.category + ")";
      if (selectedAddon && a.id === selectedAddon.id) opt.selected = true;
      els.addonSelect.appendChild(opt);
    }

    els.addonActionSelect.replaceChildren();
    const actions = (selectedAddon && selectedAddon.actions) || [];
    const curActionId = (btn && btn.action && btn.action.type === "addon" && btn.action.actionId) || (actions[0] && actions[0].id) || "";
    const selectedAct = actions.find((act) => act.id === curActionId) || actions[0] || null;

    for (const act of actions) {
      const opt = document.createElement("option");
      opt.value = act.id;
      opt.textContent = act.label;
      if (selectedAct && act.id === selectedAct.id) opt.selected = true;
      els.addonActionSelect.appendChild(opt);
    }

    els.addonParamsWrap.replaceChildren();
    const paramFields = (selectedAct && selectedAct.paramFields) || [];
    const curParams = (btn && btn.action && btn.action.params) || {};
    for (const pf of paramFields) {
      const wrap = document.createElement("div");
      wrap.className = "field-group";
      const lbl = document.createElement("label");
      lbl.className = "field-label";
      lbl.textContent = pf.label;
      const inp = document.createElement("input");
      inp.type = "text";
      inp.className = "input";
      inp.placeholder = pf.placeholder || "";
      inp.value = curParams[pf.key] !== undefined ? String(curParams[pf.key]) : "";
      inp.addEventListener("input", () => {
        const targetBtn = ensureButtonForSelected("addon");
        if (targetBtn.action.type !== "addon") return;
        targetBtn.action.params = targetBtn.action.params || {};
        targetBtn.action.params[pf.key] = inp.value;
        setDirty(true);
      });
      wrap.appendChild(lbl);
      wrap.appendChild(inp);
      els.addonParamsWrap.appendChild(wrap);
    }
  }

  function renderSliderInspector(btn) {
    if (!els.sliderTargetSelect || !els.sliderTargetExtraWrap) return;
    const target = (btn && btn.action && btn.action.type === "slider" && btn.action.target) || "mac_volume";
    els.sliderTargetSelect.value = target;
    if (target === "obs_volume") {
      els.sliderTargetExtraWrap.classList.remove("hidden");
      els.sliderTargetExtraLabel.textContent = "OBS Audio Input Name";
      els.sliderTargetExtraInput.placeholder = "Mic/Aux";
      els.sliderTargetExtraInput.value = (btn && btn.action && btn.action.inputName) || "Mic/Aux";
    } else if (target === "ha_brightness") {
      els.sliderTargetExtraWrap.classList.remove("hidden");
      els.sliderTargetExtraLabel.textContent = "Home Assistant Light Entity ID";
      els.sliderTargetExtraInput.placeholder = "light.desk_lamp";
      els.sliderTargetExtraInput.value = (btn && btn.action && btn.action.entityId) || "";
    } else if (target === "midi_cc") {
      els.sliderTargetExtraWrap.classList.remove("hidden");
      els.sliderTargetExtraLabel.textContent = "CoreMIDI Channel:CC (e.g. 1:7)";
      els.sliderTargetExtraInput.placeholder = "1:7";
      const ch = (btn && btn.action && btn.action.channel) || 1;
      const cc = (btn && btn.action && btn.action.cc !== undefined) ? btn.action.cc : 1;
      els.sliderTargetExtraInput.value = ch + ":" + cc;
    } else {
      els.sliderTargetExtraWrap.classList.add("hidden");
    }
  }

  function renderInspector() {
    stopHotkeyRecording();
    const { row, col } = state.selected;
    const btn = findButton(row, col);
    els.slotHeading.textContent = "Row " + (row + 1) + " · Col " + (col + 1);
    els.slotSub.textContent = btn ? (btn.label + " (" + btn.action.type + ")") : "Empty slot — pick an action below";
    els.btnClearSlot.disabled = !btn;
    els.btnTestAction.disabled = !btn || state.dirty;

    const activeType = btn ? btn.action.type : "open_app";
    for (const tab of els.actionTypeTabs.querySelectorAll(".seg-btn")) {
      tab.classList.toggle("active", tab.dataset.type === activeType);
    }

    els.panelApp.classList.toggle("hidden", activeType !== "open_app");
    els.panelUrl.classList.toggle("hidden", activeType !== "open_url");
    els.panelMedia.classList.toggle("hidden", activeType !== "media");
    els.panelHotkey.classList.toggle("hidden", activeType !== "hotkey");
    els.panelSnippet.classList.toggle("hidden", activeType !== "snippet");
    els.panelShortcut.classList.toggle("hidden", activeType !== "shortcut");
    els.panelMulti.classList.toggle("hidden", activeType !== "multi");
    els.panelWebhook.classList.toggle("hidden", activeType !== "webhook");
    if (els.panelAddon) els.panelAddon.classList.toggle("hidden", activeType !== "addon");
    if (els.panelSlider) els.panelSlider.classList.toggle("hidden", activeType !== "slider");
    els.panelLive.classList.toggle("hidden", activeType !== "live");
    els.panelPage.classList.toggle("hidden", activeType !== "page");
    els.panelCustomIcon.classList.toggle("hidden", !btn || activeType === "live" || activeType === "slider");
    els.panelSymbol.classList.toggle("hidden", activeType === "open_app" || activeType === "live" || activeType === "slider" || Boolean(btn && btn.customIcon));

    els.labelInput.value = btn ? (btn.label || "") : "";
    if (els.tileColSpan2) {
      const canSpan = Boolean(btn) && (col + 1 < state.config.grid.columns) && (!findButton(row, col + 1) || btn.colSpan === 2);
      els.tileColSpan2.disabled = !canSpan;
      els.tileColSpan2.checked = Boolean(btn && btn.colSpan === 2);
    }
    if (els.tileConfirm) {
      els.tileConfirm.disabled = !btn;
      els.tileConfirm.checked = Boolean(btn && btn.confirm);
    }
    const color = btn ? (btn.color || "#2B2D42") : "#1A73E8";
    els.colorPicker.value = color;
    els.colorHexValue.textContent = color.toUpperCase();
    renderSwatches(color);

    if (btn && btn.customIcon) {
      els.customIconName.textContent = btn.customIcon;
      els.btnClearCustomIcon.classList.remove("hidden");
    } else {
      els.customIconName.textContent = "Using default icon";
      els.btnClearCustomIcon.classList.add("hidden");
    }

    if (activeType === "open_app") {
      renderAppPicker(btn && btn.action.type === "open_app" ? btn.action.app : "");
    } else if (activeType === "open_url") {
      els.urlInput.value = btn && btn.action.type === "open_url" ? (btn.action.url || "") : "";
      renderSymbolGrid(btn ? btn.symbol : "globe");
    } else if (activeType === "media") {
      renderMediaPicker(btn && btn.action.type === "media" ? btn.action.cmd : "");
      renderSymbolGrid(btn ? btn.symbol : "playpause.fill");
    } else if (activeType === "hotkey") {
      els.hotkeyDisplay.textContent = btn && btn.action.type === "hotkey" ? formatHotkey(btn.action) : "⌘ ⇧ M";
      renderSymbolGrid(btn ? btn.symbol : "keyboard");
    } else if (activeType === "snippet") {
      els.snippetInput.value = btn && btn.action.type === "snippet" ? (btn.action.text || "") : "";
      els.snippetPressEnter.checked = Boolean(btn && btn.action.type === "snippet" && btn.action.pressEnter);
      renderSymbolGrid(btn ? btn.symbol : "text.quote");
    } else if (activeType === "shortcut") {
      renderShortcutOptions(btn && btn.action.type === "shortcut" ? btn.action.name : "");
      renderSymbolGrid(btn ? btn.symbol : "wand.and.stars");
    } else if (activeType === "multi") {
      renderMultiSteps(btn && btn.action.type === "multi" ? btn.action.steps : []);
      renderSymbolGrid(btn ? btn.symbol : "square.stack.3d.up.fill");
    } else if (activeType === "webhook") {
      const m = btn && btn.action.type === "webhook" && btn.action.method === "GET" ? "GET" : "POST";
      els.webhookMethodSelect.value = m;
      els.webhookUrlInput.value = btn && btn.action.type === "webhook" ? (btn.action.url || "") : "";
      els.webhookBodyInput.value = btn && btn.action.type === "webhook" ? (btn.action.body || "") : "";
      els.webhookBodyWrap.classList.toggle("hidden", m === "GET");
      if (els.webhookJsonPathInput) els.webhookJsonPathInput.value = (btn && btn.action.jsonPath) || "";
      if (els.webhookTargetSlotInput) els.webhookTargetSlotInput.value = (btn && btn.action.targetSlotId) || "";
      renderSymbolGrid(btn ? btn.symbol : "paperplane.fill");
    } else if (activeType === "addon") {
      renderAddonInspector(btn);
      renderSymbolGrid(btn ? btn.symbol : "puzzlepiece.extension.fill");
    } else if (activeType === "slider") {
      renderSliderInspector(btn);
    } else if (activeType === "live") {
      const liveWidget = btn && btn.action.type === "live" ? btn.action.widget : "clock";
      renderLiveWidgetPicker(liveWidget);
      if (els.liveSlotIdWrap && els.liveSlotIdInput) {
        const isExt = liveWidget === "external_slot";
        els.liveSlotIdWrap.classList.toggle("hidden", !isExt);
        els.liveSlotIdInput.value = isExt && btn && btn.action.slotId ? btn.action.slotId : "";
      }
      if (els.liveHaEntityWrap && els.liveHaEntityInput) {
        const isHa = liveWidget === "ha_entity";
        els.liveHaEntityWrap.classList.toggle("hidden", !isHa);
        els.liveHaEntityInput.value = isHa && btn && btn.action.entityId ? btn.action.entityId : "";
      }
    } else if (activeType === "page") {
      renderTargetPageOptions(btn && btn.action.type === "page" ? btn.action.page : "__pages__");
      renderSymbolGrid(btn ? btn.symbol : "square.grid.2x2.fill");
    }

    const otherPages = Object.keys(state.config.pages).filter((p) => p !== state.currentPage);
    if (btn && otherPages.length > 0) {
      const prevChoice = els.moveToPageSelect.value;
      els.moveToPageSelect.replaceChildren();
      for (const name of otherPages) {
        const opt = document.createElement("option");
        opt.value = name;
        opt.textContent = name;
        if (name === prevChoice) opt.selected = true;
        els.moveToPageSelect.appendChild(opt);
      }
      els.panelMovePage.classList.remove("hidden");
    } else {
      els.panelMovePage.classList.add("hidden");
    }
  }

  function renderAll() {
    renderPageTabs();
    renderDeckGrid();
    renderInspector();
  }

  async function saveAndSync() {
    if (state.saving || !state.config) return;
    state.saving = true;
    els.btnSaveSync.disabled = true;
    els.saveLabel.textContent = "Syncing...";
    try {
      const resp = await api.saveConfig(state.config, state.currentPage);
      state.config = resp.config;
      state.previews = resp.previews || {};
      setDirty(false);
      renderAll();
      const count = resp.syncedClients || 0;
      showToast(count > 0 ? "Saved & switched Echo Show 5 to '" + state.currentPage + "'!" : "Saved! Ready when Echo Show 5 connects.");
    } catch (err) {
      showToast(err.message || "Failed to save config", true);
      els.saveLabel.textContent = "Save & Sync";
    } finally {
      state.saving = false;
      els.btnSaveSync.disabled = false;
    }
  }

  async function openSettingsModal() {
    const s = await api.getSettings();
    els.settingsAllowedIps.value = (s.allowedIps || []).join(", ");
    els.settingsAllowPrivateLan.checked = Boolean(s.allowPrivateLan);
    els.settingsUsbDirectMode.checked = s.usbDirectMode !== false;
    if (els.settingsDeckTheme) els.settingsDeckTheme.value = s.deckTheme || "obsidian";
    if (els.settingsAmbientTimeout) els.settingsAmbientTimeout.value = String(s.ambientTimeoutSec ?? 300);
    if (els.settingsWeatherLocation) els.settingsWeatherLocation.value = s.weatherLocation || "";
    els.settingsPort.value = String(s.port || 8191);
    els.settingsOpenAtLogin.checked = Boolean(s.openAtLogin);
    if (state.config && state.config.grid) {
      const key = state.config.grid.rows + "x" + state.config.grid.columns;
      els.settingsGridPreset.value = key;
    }
    els.settingsBackdrop.classList.remove("hidden");
  }

  function closeSettingsModal() {
    els.settingsBackdrop.classList.add("hidden");
  }

  function syncVoiceProviderVisibility() {
    const p = els.voiceProviderSelect.value;
    const ai = els.voiceAiProviderSelect ? els.voiceAiProviderSelect.value : "off";
    els.voicePiperWrap.classList.toggle("hidden", p !== "piper");
    els.voiceOpenAiVoiceWrap.classList.toggle("hidden", p !== "openai");
    els.voiceOpenAiKeyWrap.classList.toggle("hidden", p !== "openai" && ai !== "openai");
    els.voiceElevenVoiceWrap.classList.toggle("hidden", p !== "elevenlabs");
    els.voiceElevenKeyWrap.classList.toggle("hidden", p !== "elevenlabs");
    els.voiceMacOsWrap.classList.toggle("hidden", p !== "macos");
    if (els.voiceGeminiKeyWrap) els.voiceGeminiKeyWrap.classList.toggle("hidden", ai !== "gemini");
    if (els.voiceGroqKeyWrap) els.voiceGroqKeyWrap.classList.toggle("hidden", ai !== "groq");
    if (els.voiceAiModelWrap) els.voiceAiModelWrap.classList.toggle("hidden", ai === "off");
    if (els.voiceAiWebSearchWrap) els.voiceAiWebSearchWrap.classList.toggle("hidden", ai === "off");
  }

  function applyVoiceStatus(vs) {
    if (!vs) return;
    const st = vs.state || "off";
    const primaryWake = String(vs.wakePhrase || "Hey Echo").split(",")[0].trim() || "Hey Echo";
    const hwTag = vs.echoConnected ? ("Echo Show 5 · " + (vs.echoVia || "LAN")) : (vs.activeInput || "Mac Mic");
    els.voiceDot.className = "voice-dot" + (st !== "off" ? " " + st : "");
    els.voiceModalDot.className = "voice-dot" + (st !== "off" ? " " + st : "");
    els.btnVoice.classList.toggle("voice-active", st === "listening" || st === "speaking");
    els.btnVoice.classList.toggle("voice-awake", st === "awake");
    if (els.echoVoiceGlow) {
      els.echoVoiceGlow.className = "echo-voice-glow" + (st === "awake" ? " awake" : (st === "speaking" ? " speaking" : ""));
    }

    const isPaused = st === "paused" || Boolean(vs.paused);
    const isSpeaking = st === "speaking";
    const voiceEnabled = Boolean(vs.enabled);
    state.voiceSpeaking = isSpeaking;
    if (els.btnVoicePause) {
      els.btnVoicePause.classList.toggle("hidden", !voiceEnabled);
      els.btnVoicePause.textContent = isSpeaking ? "Stop Speaking" : (isPaused ? "Resume Mic" : "Pause Mic");
      els.btnVoicePause.classList.toggle("btn-voice-stop", isSpeaking);
      els.btnVoicePause.classList.toggle("btn-voice-paused", !isSpeaking && isPaused);
    }
    if (els.btnVoiceModalPause) {
      els.btnVoiceModalPause.disabled = !voiceEnabled;
      els.btnVoiceModalPause.textContent = isSpeaking ? "Stop Speaking" : (isPaused ? "Resume Mic" : "Pause Mic");
      els.btnVoiceModalPause.classList.toggle("btn-voice-stop", isSpeaking);
      els.btnVoiceModalPause.classList.toggle("btn-voice-paused", !isSpeaking && isPaused);
    }

    if (st === "paused") {
      els.voiceBtnLabel.textContent = "Mic Paused";
      els.voiceModalState.textContent = "Microphone Paused — click Resume Mic whenever you're ready";
    } else if (st === "awake") {
      const alwaysOn = vs.conversationMode === "always";
      els.voiceBtnLabel.textContent = alwaysOn ? "Always-On" : "Listening...";
      els.voiceModalState.textContent = alwaysOn
        ? "Always-On Conversation (" + hwTag + ") — just speak naturally!"
        : "Conversation Active (" + hwTag + ") — speak naturally, no wake word needed!";
    } else if (st === "speaking") {
      els.voiceBtnLabel.textContent = "Speaking...";
      els.voiceModalState.textContent = "Speaking reply on " + (vs.echoConnected && vs.audioSource !== "mac" ? "Echo Show 5 speaker" : "Mac speaker") + "...";
    } else if (st === "listening") {
      els.voiceBtnLabel.textContent = primaryWake;
      els.btnVoice.title = "Listening on " + hwTag + ' for "' + primaryWake + '" — click to configure';
      els.voiceModalState.textContent =
        "Listening via " + hwTag + (vs.onDevice ? " (on-device)" : "") + ' for "' + primaryWake + '"';
    } else if (st === "waiting_echo") {
      els.voiceBtnLabel.textContent = "Echo Voice...";
      els.voiceModalState.textContent = "Waiting for MacDeckVoice app on Echo Show 5 (port " + (vs.voicePort || 8192) + ")";
    } else if (st === "starting") {
      els.voiceBtnLabel.textContent = "Voice...";
      els.voiceModalState.textContent = "Starting speech recognizer...";
    } else if (st === "error") {
      els.voiceBtnLabel.textContent = "Voice !";
      els.voiceModalState.textContent = "Voice permission or setup required";
    } else {
      els.voiceBtnLabel.textContent = "Voice (Off)";
      els.voiceModalState.textContent = vs.echoConnected
        ? "Echo Show 5 Voice Satellite connected (" + vs.echoVia + ") — enable below"
        : "Voice Assistant is Off";
    }

    if (vs.lastError) {
      els.voiceErrorText.textContent = vs.lastError;
      els.voiceErrorBox.classList.remove("hidden");
    } else {
      els.voiceErrorBox.classList.add("hidden");
    }

    if (vs.lastHeard || vs.lastReply) {
      const parts = [];
      if (vs.lastHeard) parts.push('Heard: "' + vs.lastHeard + '"');
      if (vs.lastReply) parts.push('Reply: "' + vs.lastReply + '"');
      els.voiceTranscriptLine.textContent = parts.join(" · ");
    } else {
      els.voiceTranscriptLine.textContent =
        'Say "' + primaryWake + ', open Safari" or "' + primaryWake + ', switch to dev" right to your Echo Show 5.';
    }
  }

  function fillSelectOptions(sel, items, selectedVal) {
    sel.replaceChildren();
    for (const item of items || []) {
      const opt = document.createElement("option");
      opt.value = item.id;
      opt.textContent = item.label;
      if (item.id === selectedVal) opt.selected = true;
      sel.appendChild(opt);
    }
  }

  function updateVoiceSpeedReadout(rawRate) {
    const rate = Math.max(140, Math.min(240, Number.parseInt(rawRate, 10) || 188));
    // Matches voice-engine.js Piper lengthScale = clamp(0.82 * (188 / rate), 0.65, 1.25)
    const lengthScale = Math.max(0.65, Math.min(1.25, 0.82 * (188 / rate)));
    const mult = (1 / lengthScale).toFixed(2);
    const label = rate <= 156 ? "Slow" : (rate <= 176 ? "Normal" : (rate <= 202 ? "Brisk" : (rate <= 224 ? "Fast" : "Very Fast")));
    els.voiceSpeedValue.textContent = mult + "× · " + label;
  }

  async function openVoiceModal() {
    if (!api.getVoiceSettings) return;
    const [vs, status] = await Promise.all([api.getVoiceSettings(), api.getVoiceStatus()]);
    els.voiceEnabledCheck.checked = Boolean(vs.enabled);
    els.voiceWakeInput.value = vs.wakePhrase || "Hey Echo";
    els.voiceConversationSelect.value = vs.conversationMode || "followup";
    els.voiceAudioSourceSelect.value = vs.audioSource || "auto";
    els.voiceProviderSelect.value = vs.ttsProvider || (vs.piperInstalled ? "piper" : "macos");
    const rateVal = Math.max(140, Math.min(240, Number(vs.speakRate) || 188));
    els.voiceSpeedSlider.value = String(rateVal);
    updateVoiceSpeedReadout(rateVal);
    els.voiceReplyCheck.checked = vs.replyEnabled !== false;
    els.voiceChimeCheck.checked = vs.chimeEnabled !== false;
    if (els.voiceAiProviderSelect) {
      els.voiceAiProviderSelect.value = vs.aiProvider || (vs.ollamaChatEnabled ? "ollama" : "off");
    }
    if (els.voiceGeminiKeyInput) els.voiceGeminiKeyInput.value = vs.geminiApiKey || "";
    if (els.voiceGroqKeyInput) els.voiceGroqKeyInput.value = vs.groqApiKey || "";
    if (els.voiceAiModelInput) els.voiceAiModelInput.value = vs.aiModel || "";
    if (els.voiceAiWebSearchCheck) els.voiceAiWebSearchCheck.checked = vs.aiWebSearchEnabled !== false;
    els.voiceOpenAiKeyInput.value = vs.openaiApiKey || "";
    els.voiceElevenKeyInput.value = vs.elevenApiKey || "";

    const piperList = vs.piperVoices && vs.piperVoices.length
      ? vs.piperVoices
      : [{ id: "en_GB-cori-high", label: "Piper not installed (falls back to macOS)" }];
    fillSelectOptions(els.voicePiperSelect, piperList, vs.piperVoice);
    fillSelectOptions(els.voiceOpenAiSelect, vs.openaiVoices, vs.openaiVoice);
    fillSelectOptions(els.voiceElevenSelect, vs.elevenVoices, vs.elevenVoiceId);
    fillSelectOptions(els.voiceNameSelect, vs.availableVoices, vs.voiceName);
    fillSelectOptions(els.voiceLocaleSelect, vs.availableLocales, vs.locale);

    syncVoiceProviderVisibility();
    applyVoiceStatus(status);
    els.voiceBackdrop.classList.remove("hidden");
  }

  function closeVoiceModal() {
    els.voiceBackdrop.classList.add("hidden");
  }

  function openAboutModal() {
    els.aboutBackdrop.classList.remove("hidden");
  }

  function closeAboutModal() {
    els.aboutBackdrop.classList.add("hidden");
  }

  function wireEvents() {
    for (const tab of els.actionTypeTabs.querySelectorAll(".seg-btn")) {
      tab.addEventListener("click", () => {
        const type = tab.dataset.type;
        const { row, col } = state.selected;
        const existing = findButton(row, col);
        if (!existing) {
          ensureButtonForSelected(type);
        } else if (existing.action.type !== type) {
          if (type === "open_app") {
            const firstApp = state.apps[0] || "Finder";
            existing.app = firstApp;
            delete existing.symbol;
            existing.action = { type: "open_app", app: firstApp };
          } else if (type === "open_url") {
            delete existing.app;
            existing.symbol = existing.symbol || "globe";
            existing.action = { type: "open_url", url: "https://www.youtube.com" };
          } else if (type === "media") {
            delete existing.app;
            existing.symbol = "playpause.fill";
            existing.action = { type: "media", cmd: "play_pause" };
          } else if (type === "hotkey") {
            delete existing.app;
            existing.symbol = "keyboard";
            existing.action = { type: "hotkey", key: "m", modifiers: ["command", "shift"] };
          } else if (type === "snippet") {
            delete existing.app;
            existing.symbol = "text.quote";
            existing.action = { type: "snippet", text: "https://affinitysmartai.co.uk", pressEnter: false };
          } else if (type === "shortcut") {
            delete existing.app;
            existing.symbol = "wand.and.stars";
            existing.action = { type: "shortcut", name: state.shortcuts[0] || "" };
          } else if (type === "multi") {
            delete existing.app;
            existing.symbol = "square.stack.3d.up.fill";
            const firstApp = state.apps[0] || "Finder";
            existing.action = { type: "multi", steps: [{ type: "open_app", app: firstApp }] };
          } else if (type === "webhook") {
            delete existing.app;
            existing.symbol = "paperplane.fill";
            existing.action = { type: "webhook", url: "https://", method: "POST", body: "" };
          } else if (type === "addon") {
            delete existing.app;
            const firstAddon = state.addons[0] || { id: "adobe-photoshop", actions: [{ id: "new_layer", label: "New Layer", color: "#001E36", symbol: "paintbrush.fill" }] };
            const firstAct = firstAddon.actions[0];
            existing.label = (firstAct.label || "Addon").slice(0, 24);
            existing.color = firstAct.color || firstAddon.color || "#4F46E5";
            existing.symbol = firstAct.symbol || firstAddon.symbol || "puzzlepiece.extension.fill";
            existing.action = { type: "addon", addonId: firstAddon.id, actionId: firstAct.id, params: {} };
          } else if (type === "slider") {
            delete existing.app;
            delete existing.customIcon;
            existing.label = "Volume";
            existing.color = "#16A34A";
            existing.symbol = "slider.horizontal.3";
            existing.action = { type: "slider", target: "mac_volume", min: 0, max: 100 };
          } else if (type === "live") {
            delete existing.app;
            delete existing.customIcon;
            existing.symbol = "clock.fill";
            existing.action = { type: "live", widget: "clock" };
          } else if (type === "page") {
            delete existing.app;
            existing.symbol = "square.grid.2x2.fill";
            existing.action = { type: "page", page: "__pages__" };
          }
          setDirty(true);
        }
        renderDeckGrid();
        renderInspector();
      });
    }

    els.appSearchInput.addEventListener("input", () => {
      const btn = findButton(state.selected.row, state.selected.col);
      renderAppPicker(btn && btn.action.type === "open_app" ? btn.action.app : "");
    });

    els.urlInput.addEventListener("input", () => {
      const btn = ensureButtonForSelected("open_url");
      btn.action = { type: "open_url", url: els.urlInput.value.trim() };
      setDirty(true);
    });

    els.hotkeyRecorderBtn.addEventListener("click", () => {
      if (state.recordingHotkey) {
        stopHotkeyRecording();
        return;
      }
      state.recordingHotkey = true;
      els.hotkeyRecorderBtn.classList.add("recording");
      els.hotkeyRecorderHint.textContent = "Press key combo now...";
    });

    els.btnOpenAccessibility.addEventListener("click", () => api.openAccessibilitySettings());
    els.btnOpenAccessibilitySnippet.addEventListener("click", () => api.openAccessibilitySettings());

    els.snippetInput.addEventListener("input", () => {
      const btn = ensureButtonForSelected("snippet");
      btn.action = {
        type: "snippet",
        text: els.snippetInput.value,
        pressEnter: els.snippetPressEnter.checked
      };
      setDirty(true);
    });

    els.snippetPressEnter.addEventListener("change", () => {
      const btn = ensureButtonForSelected("snippet");
      btn.action = {
        type: "snippet",
        text: els.snippetInput.value,
        pressEnter: els.snippetPressEnter.checked
      };
      setDirty(true);
    });

    els.shortcutSelect.addEventListener("change", () => {
      const name = els.shortcutSelect.value;
      if (!name) return;
      const btn = ensureButtonForSelected("shortcut");
      delete btn.app;
      btn.action = { type: "shortcut", name };
      btn.label = name.slice(0, 14);
      setDirty(true);
      renderDeckGrid();
      renderInspector();
    });

    els.btnRefreshShortcuts.addEventListener("click", async () => {
      try {
        const res = await api.getShortcuts();
        state.shortcuts = res.shortcuts || [];
        renderInspector();
        showToast("Found " + state.shortcuts.length + " Apple Shortcut(s)");
      } catch (_e) {
        showToast("Could not refresh Shortcuts list", true);
      }
    });

    els.multiStepType.addEventListener("change", renderMultiStepValueControl);

    els.btnAddMultiStep.addEventListener("click", () => {
      const btn = ensureButtonForSelected("multi");
      if (btn.action.type !== "multi") {
        btn.action = { type: "multi", steps: [] };
      }
      if (!Array.isArray(btn.action.steps)) btn.action.steps = [];
      if (btn.action.steps.length >= 8) {
        showToast("Maximum 8 steps per routine", true);
        return;
      }
      const kind = els.multiStepType.value;
      let step = null;
      if (kind === "open_app") {
        const appName = els.multiStepSelect.value;
        if (!appName) return;
        step = { type: "open_app", app: appName };
      } else if (kind === "open_url") {
        const url = els.multiStepText.value.trim();
        if (!/^https?:\/\//i.test(url)) {
          showToast("Enter a URL starting with https:// or http://", true);
          return;
        }
        step = { type: "open_url", url };
        els.multiStepText.value = "";
      } else if (kind === "media") {
        step = { type: "media", cmd: els.multiStepSelect.value };
      } else if (kind === "shortcut") {
        const sc = els.multiStepSelect.value;
        if (!sc) {
          showToast("No Apple Shortcuts available to add", true);
          return;
        }
        step = { type: "shortcut", name: sc };
      } else if (kind === "delay") {
        step = { type: "delay", ms: Number.parseInt(els.multiStepSelect.value, 10) || 500 };
      } else if (kind === "page") {
        step = { type: "page", page: els.multiStepSelect.value };
      }
      if (!step) return;
      btn.action.steps.push(step);
      setDirty(true);
      renderInspector();
    });

    els.btnPickCustomIcon.addEventListener("click", async () => {
      const btn = findButton(state.selected.row, state.selected.col);
      if (!btn) return;
      try {
        const res = await api.pickCustomIcon();
        if (!res || res.canceled || !res.filename) return;
        btn.customIcon = res.filename;
        setDirty(true);
        renderDeckGrid();
        renderInspector();
        showToast("Custom icon selected — press Cmd+S to render & sync");
      } catch (err) {
        showToast(err.message || "Could not load image", true);
      }
    });

    els.btnClearCustomIcon.addEventListener("click", () => {
      const btn = findButton(state.selected.row, state.selected.col);
      if (!btn) return;
      delete btn.customIcon;
      setDirty(true);
      renderDeckGrid();
      renderInspector();
    });

    function syncWebhookFromInputs() {
      const btn = ensureButtonForSelected("webhook");
      const method = els.webhookMethodSelect.value === "GET" ? "GET" : "POST";
      els.webhookBodyWrap.classList.toggle("hidden", method === "GET");
      const nextAct = {
        type: "webhook",
        url: els.webhookUrlInput.value.trim(),
        method,
        body: method === "POST" ? els.webhookBodyInput.value : ""
      };
      const jp = els.webhookJsonPathInput ? els.webhookJsonPathInput.value.trim() : "";
      const slot = els.webhookTargetSlotInput ? els.webhookTargetSlotInput.value.trim() : "";
      if (jp) nextAct.jsonPath = jp;
      if (slot) nextAct.targetSlotId = slot;
      btn.action = nextAct;
      setDirty(true);
    }

    els.webhookMethodSelect.addEventListener("change", syncWebhookFromInputs);
    els.webhookUrlInput.addEventListener("input", syncWebhookFromInputs);
    els.webhookBodyInput.addEventListener("input", syncWebhookFromInputs);
    if (els.webhookJsonPathInput) els.webhookJsonPathInput.addEventListener("input", syncWebhookFromInputs);
    if (els.webhookTargetSlotInput) els.webhookTargetSlotInput.addEventListener("input", syncWebhookFromInputs);

    if (els.liveHaEntityInput) {
      els.liveHaEntityInput.addEventListener("input", () => {
        const btn = findButton(state.selected.row, state.selected.col);
        if (!btn || !btn.action || btn.action.type !== "live" || btn.action.widget !== "ha_entity") return;
        btn.action.entityId = els.liveHaEntityInput.value.trim().toLowerCase().slice(0, 96);
        setDirty(true);
      });
    }

    if (els.tileColSpan2) {
      els.tileColSpan2.addEventListener("change", () => {
        const btn = findButton(state.selected.row, state.selected.col);
        if (!btn) return;
        if (els.tileColSpan2.checked) btn.colSpan = 2;
        else delete btn.colSpan;
        setDirty(true);
        renderDeckGrid();
        renderInspector();
      });
    }

    if (els.tileConfirm) {
      els.tileConfirm.addEventListener("change", () => {
        const btn = findButton(state.selected.row, state.selected.col);
        if (!btn) return;
        if (els.tileConfirm.checked) btn.confirm = true;
        else delete btn.confirm;
        setDirty(true);
      });
    }

    if (els.liveSlotIdInput) {
      els.liveSlotIdInput.addEventListener("input", () => {
        const btn = findButton(state.selected.row, state.selected.col);
        if (!btn || !btn.action || btn.action.type !== "live" || btn.action.widget !== "external_slot") return;
        const clean = els.liveSlotIdInput.value.trim().replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 48);
        btn.action.slotId = clean || "custom_1";
        setDirty(true);
      });
    }

    els.btnAddTriggerApp.addEventListener("click", () => {
      const appName = els.triggerAppSelect.value;
      if (!appName) return;
      if (!state.config.pageTriggers) state.config.pageTriggers = {};
      if (!Array.isArray(state.config.pageTriggers[state.currentPage])) {
        state.config.pageTriggers[state.currentPage] = [];
      }
      const arr = state.config.pageTriggers[state.currentPage];
      if (!arr.includes(appName) && arr.length < 12) {
        arr.push(appName);
        setDirty(true, null, false);
        renderPageTabs();
        showToast("Page '" + state.currentPage + "' will auto-open when " + appName + " is active — press Cmd+S");
      }
    });

    els.btnUpdateAvailable.addEventListener("click", () => {
      if (api.openReleasePage) api.openReleasePage();
    });

    els.btnExportDeck.addEventListener("click", async () => {
      try {
        const res = await api.exportDeck();
        if (!res || res.canceled) return;
        showToast("Exported deck backup!");
      } catch (err) {
        showToast(err.message || "Export failed", true);
      }
    });

    els.btnImportDeck.addEventListener("click", async () => {
      try {
        const res = await api.importDeck();
        if (!res || res.canceled) return;
        state.config = res.config;
        state.previews = res.previews || {};
        state.currentPage = state.config.default_page || Object.keys(state.config.pages)[0];
        state.selected = { row: 0, col: 0 };
        setDirty(false);
        renderAll();
        closeSettingsModal();
        const skippedNote = res.skippedApps > 0 ? " (skipped " + res.skippedApps + " app(s) not installed on this Mac)" : "";
        showToast("Imported " + res.importedPages + " page(s)" + skippedNote + "!");
      } catch (err) {
        showToast(err.message || "Import failed", true);
      }
    });

    els.targetPageSelect.addEventListener("change", () => {
      const btn = ensureButtonForSelected("page");
      btn.action = { type: "page", page: els.targetPageSelect.value };
      btn.label = els.targetPageSelect.value === "__pages__" ? "Pages" : els.targetPageSelect.value;
      setDirty(true);
      renderDeckGrid();
      renderInspector();
    });

    els.labelInput.addEventListener("input", () => {
      const btn = findButton(state.selected.row, state.selected.col);
      if (!btn) return;
      btn.label = els.labelInput.value;
      setDirty(true);
      renderDeckGrid();
    });

    els.colorPicker.addEventListener("input", () => {
      const btn = ensureButtonForSelected("open_app");
      btn.color = els.colorPicker.value.toUpperCase();
      els.colorHexValue.textContent = btn.color;
      setDirty(true);
      renderDeckGrid();
      renderSwatches(btn.color);
    });

    els.btnClearSlot.addEventListener("click", () => {
      removeTileAt(state.currentPage, state.selected.row, state.selected.col);
    });

    if (els.trashDropzone) {
      els.trashDropzone.addEventListener("dragover", (ev) => {
        if (!state.dragSource) return;
        ev.preventDefault();
        ev.dataTransfer.dropEffect = "move";
        els.trashDropzone.classList.add("drag-over");
      });
      els.trashDropzone.addEventListener("dragleave", () => {
        els.trashDropzone.classList.remove("drag-over");
      });
      els.trashDropzone.addEventListener("drop", (ev) => {
        ev.preventDefault();
        const src = state.dragSource;
        clearDragState();
        if (!src) return;
        removeTileAt(src.page, src.row, src.col);
      });
    }

    if (els.ctxDuplicateTile) {
      els.ctxDuplicateTile.addEventListener("click", () => {
        const t = state.contextTarget;
        hideContextMenu();
        if (t) duplicateTileAt(t.page, t.row, t.col);
      });
    }

    if (els.ctxRemoveTile) {
      els.ctxRemoveTile.addEventListener("click", () => {
        const t = state.contextTarget;
        hideContextMenu();
        if (t) removeTileAt(t.page, t.row, t.col);
      });
    }

    window.addEventListener("click", (ev) => {
      if (els.tileContextMenu && !els.tileContextMenu.contains(ev.target)) {
        hideContextMenu();
      }
    });

    els.btnMoveToPage.addEventListener("click", () => {
      const targetPage = els.moveToPageSelect.value;
      if (!targetPage) return;
      moveTileToPageFirstEmpty(state.currentPage, state.selected.row, state.selected.col, targetPage);
    });

    els.pageTabs.addEventListener("dragover", (ev) => {
      if (!state.dragPage) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = "move";
    });

    els.pageTabs.addEventListener("drop", (ev) => {
      if (!state.dragPage) return;
      ev.preventDefault();
      const srcPageName = state.dragPage;
      const tabs = Array.from(els.pageTabs.querySelectorAll(".page-tab"));
      let targetTab = null;
      let insertAfter = true;
      for (const t of tabs) {
        if (t.dataset.page === srcPageName) continue;
        const rect = t.getBoundingClientRect();
        if (ev.clientY <= rect.bottom + 8 && ev.clientX < rect.left + rect.width / 2) {
          targetTab = t;
          insertAfter = false;
          break;
        }
        targetTab = t;
        insertAfter = true;
      }
      clearDragState();
      if (targetTab && targetTab.dataset.page) {
        reorderPage(srcPageName, targetTab.dataset.page, insertAfter);
      }
    });

    window.addEventListener("dragend", () => {
      if (state.dragSource || state.dragPage) clearDragState();
    });

    window.addEventListener("pointermove", (ev) => {
      if ((state.dragSource || state.dragPage) && ev.buttons === 0) {
        clearDragState();
      }
    });

    els.btnTestAction.addEventListener("click", async () => {
      try {
        const res = await api.testAction(state.currentPage, state.selected.row, state.selected.col);
        if (res && res.warning) {
          showToast(res.warning, true);
        } else {
          showToast("Triggered action on your iMac");
        }
      } catch (err) {
        showToast(err.message || "Could not run action", true);
      }
    });

    els.btnSaveSync.addEventListener("click", saveAndSync);

    if (els.btnAmbientEcho) {
      els.btnAmbientEcho.addEventListener("click", async () => {
        try {
          const res = await api.enterAmbient();
          showToast(res.syncedClients > 0 ? "Switched Echo Show 5 to Ambient Clock" : "No Echo Show 5 connected right now");
        } catch (err) {
          showToast(err.message || "Could not open Ambient Clock", true);
        }
      });
    }

    els.btnShowOnEcho.addEventListener("click", async () => {
      if (state.dirty) await saveAndSync();
      try {
        const res = await api.switchPage(state.currentPage);
        showToast(res.syncedClients > 0 ? "Switched Echo Show 5 to '" + state.currentPage + "'" : "No Echo Show 5 connected right now");
      } catch (err) {
        showToast(err.message, true);
      }
    });

    els.btnNewPage.addEventListener("click", () => {
      els.newPageForm.classList.remove("hidden");
      els.btnNewPage.classList.add("hidden");
      els.newPageInput.value = "";
      els.newPageInput.focus();
    });

    els.btnCreatePageCancel.addEventListener("click", () => {
      els.newPageForm.classList.add("hidden");
      els.btnNewPage.classList.remove("hidden");
    });

    function createNewPage() {
      const name = els.newPageInput.value.trim().replace(/\s+/g, "-").replace(/[^a-zA-Z0-9_-]/g, "");
      if (!name) {
        showToast("Enter a page name (letters, numbers, - or _)", true);
        return;
      }
      if (state.config.pages[name]) {
        showToast("Page '" + name + "' already exists", true);
        return;
      }
      const rows = state.config.grid.rows;
      const cols = state.config.grid.columns;
      const lastCol = Math.max(0, cols - 1);
      const lastRow = Math.max(0, rows - 1);
      const initButtons = [
        {
          row: 0, col: lastCol, label: "Home", color: "#0F766E", symbol: "house.fill",
          action: { type: "page", page: state.config.default_page }
        }
      ];
      if (lastRow > 0) {
        initButtons.push({
          row: lastRow, col: lastCol, label: "Pages", color: "#7C3AED", symbol: "square.grid.2x2.fill",
          action: { type: "page", page: "__pages__" }
        });
      }
      state.config.pages[name] = initButtons;
      state.currentPage = name;
      state.selected = { row: 0, col: 0 };
      els.newPageForm.classList.add("hidden");
      els.btnNewPage.classList.remove("hidden");
      setDirty(true);
      renderAll();
    }

    els.btnCreatePageConfirm.addEventListener("click", createNewPage);
    els.newPageInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") createNewPage();
      if (ev.key === "Escape") els.btnCreatePageCancel.click();
    });

    els.btnDeletePage.addEventListener("click", () => {
      if (state.currentPage === state.config.default_page) return;
      const toDelete = state.currentPage;
      delete state.config.pages[toDelete];
      if (state.config.pageTriggers) delete state.config.pageTriggers[toDelete];
      for (const btns of Object.values(state.config.pages)) {
        for (let i = btns.length - 1; i >= 0; i--) {
          if (btns[i].action && btns[i].action.type === "page" && btns[i].action.page === toDelete) {
            btns.splice(i, 1);
          }
        }
      }
      state.currentPage = state.config.default_page;
      setDirty(true);
      renderAll();
      showToast("Removed page '" + toDelete + "' — click Save & Sync to apply");
    });

    els.btnSettings.addEventListener("click", openSettingsModal);
    els.btnCloseSettings.addEventListener("click", closeSettingsModal);
    els.btnCancelSettings.addEventListener("click", closeSettingsModal);
    els.settingsBackdrop.addEventListener("click", (ev) => {
      if (ev.target === els.settingsBackdrop) closeSettingsModal();
    });

    els.btnAbout.addEventListener("click", openAboutModal);
    els.btnFooterAbout.addEventListener("click", openAboutModal);
    els.btnCloseAbout.addEventListener("click", closeAboutModal);
    els.btnDismissAbout.addEventListener("click", closeAboutModal);
    els.aboutBackdrop.addEventListener("click", (ev) => {
      if (ev.target === els.aboutBackdrop) closeAboutModal();
    });
    els.btnVisitAsai.addEventListener("click", () => {
      api.openWebsite();
    });

    els.btnVoice.addEventListener("click", openVoiceModal);
    async function handleToggleVoicePause() {
      if (state.voiceSpeaking && api.voiceStopSpeaking) {
        try {
          await api.voiceStopSpeaking();
          showToast("Interrupted — listening now");
        } catch (err) {
          showToast(err.message || "Could not stop speaking", true);
        }
        return;
      }
      if (!api.voiceTogglePause) return;
      try {
        const res = await api.voiceTogglePause();
        showToast(res && res.paused ? "Echo microphone paused" : "Echo microphone resumed");
      } catch (err) {
        showToast(err.message || "Could not toggle microphone pause", true);
      }
    }
    window.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && state.voiceSpeaking && api.voiceStopSpeaking) {
        api.voiceStopSpeaking().catch(() => {});
        showToast("Interrupted — listening now");
      }
    });
    if (els.btnVoicePause) {
      els.btnVoicePause.addEventListener("click", handleToggleVoicePause);
    }
    if (els.btnVoiceModalPause) {
      els.btnVoiceModalPause.addEventListener("click", handleToggleVoicePause);
    }
    els.btnCloseVoice.addEventListener("click", closeVoiceModal);
    els.btnCancelVoice.addEventListener("click", closeVoiceModal);
    els.voiceBackdrop.addEventListener("click", (ev) => {
      if (ev.target === els.voiceBackdrop) closeVoiceModal();
    });
    els.btnOpenMicSettings.addEventListener("click", () => api.openMicSettings());
    els.btnOpenSpeechSettings.addEventListener("click", () => api.openSpeechSettings());

    els.voiceProviderSelect.addEventListener("change", syncVoiceProviderVisibility);
    if (els.voiceAiProviderSelect) {
      els.voiceAiProviderSelect.addEventListener("change", syncVoiceProviderVisibility);
    }
    els.voiceSpeedSlider.addEventListener("input", () => {
      updateVoiceSpeedReadout(els.voiceSpeedSlider.value);
    });

    function collectVoiceFormSettings() {
      return {
        enabled: els.voiceEnabledCheck.checked,
        wakePhrase: els.voiceWakeInput.value.trim() || "Hey Echo",
        conversationMode: els.voiceConversationSelect.value || "followup",
        aiProvider: els.voiceAiProviderSelect ? els.voiceAiProviderSelect.value : "off",
        aiWebSearchEnabled: els.voiceAiWebSearchCheck ? els.voiceAiWebSearchCheck.checked : true,
        geminiApiKey: els.voiceGeminiKeyInput ? els.voiceGeminiKeyInput.value.trim() : "",
        groqApiKey: els.voiceGroqKeyInput ? els.voiceGroqKeyInput.value.trim() : "",
        aiModel: els.voiceAiModelInput ? els.voiceAiModelInput.value.trim() : "",
        audioSource: els.voiceAudioSourceSelect.value,
        ttsProvider: els.voiceProviderSelect.value,
        piperVoice: els.voicePiperSelect.value,
        openaiVoice: els.voiceOpenAiSelect.value,
        openaiApiKey: els.voiceOpenAiKeyInput.value.trim(),
        elevenVoiceId: els.voiceElevenSelect.value,
        elevenApiKey: els.voiceElevenKeyInput.value.trim(),
        voiceName: els.voiceNameSelect.value,
        locale: els.voiceLocaleSelect.value,
        speakRate: Number.parseInt(els.voiceSpeedSlider.value, 10) || 188,
        replyEnabled: els.voiceReplyCheck.checked,
        chimeEnabled: els.voiceChimeCheck.checked
      };
    }

    els.btnSaveVoice.addEventListener("click", async () => {
      const cfg = collectVoiceFormSettings();
      try {
        await api.saveVoiceSettings(cfg);
        closeVoiceModal();
        showToast(cfg.enabled ? 'Voice Assistant listening for "' + cfg.wakePhrase + '"' : "Voice Assistant turned off");
      } catch (err) {
        showToast(err.message || "Could not save voice settings", true);
      }
    });

    els.btnVoiceListenNow.addEventListener("click", async () => {
      try {
        await api.voiceListenNow();
        els.voiceEnabledCheck.checked = true;
        showToast("Listening for your command now...");
      } catch (err) {
        showToast(err.message || "Could not start listening", true);
      }
    });

    els.btnVoiceTestSpeak.addEventListener("click", async () => {
      try {
        await api.saveVoiceSettings(collectVoiceFormSettings());
        await api.voiceTestSpeak();
      } catch (err) {
        showToast(err.message || "Could not speak test phrase", true);
      }
    });

    async function runVoiceTestText() {
      const txt = els.voiceTestCommandInput.value.trim();
      if (!txt) return;
      try {
        const res = await api.voiceRunText(txt);
        els.voiceTestCommandInput.value = "";
        showToast(res.reply || "Command executed");
      } catch (err) {
        showToast(err.message || "Command failed", true);
      }
    }

    els.btnVoiceRunText.addEventListener("click", runVoiceTestText);
    els.voiceTestCommandInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") runVoiceTestText();
    });

    els.btnSaveSettings.addEventListener("click", async () => {
      const ips = els.settingsAllowedIps.value.split(",").map((s) => s.trim()).filter(Boolean);
      const port = Number.parseInt(els.settingsPort.value, 10);
      const presetVal = String(els.settingsGridPreset.value || "");
      const gridMatch = /^(\d+)x(\d+)$/.exec(presetVal);
      try {
        let gridChanged = false;
        if (gridMatch) {
          gridChanged = applyGridResize(Number(gridMatch[1]), Number(gridMatch[2]));
        }
        await api.saveSettings({
          allowedIps: ips,
          allowPrivateLan: els.settingsAllowPrivateLan.checked,
          usbDirectMode: els.settingsUsbDirectMode.checked,
          deckTheme: els.settingsDeckTheme ? els.settingsDeckTheme.value : "obsidian",
          ambientTimeoutSec: els.settingsAmbientTimeout ? Number.parseInt(els.settingsAmbientTimeout.value, 10) : 300,
          weatherLocation: els.settingsWeatherLocation ? els.settingsWeatherLocation.value.trim() : "",
          port,
          openAtLogin: els.settingsOpenAtLogin.checked
        });
        if (els.settingsDeckTheme) applyDeckTheme(els.settingsDeckTheme.value);
        closeSettingsModal();
        if (gridChanged) {
          await saveAndSync();
          showToast("Settings saved & grid resized to " + state.config.grid.rows + "×" + state.config.grid.columns + "!");
        } else {
          showToast("Settings saved!");
        }
      } catch (err) {
        showToast(err.message || "Invalid settings", true);
      }
    });

    window.addEventListener("keydown", (ev) => {
      if (state.recordingHotkey) {
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.key === "Escape" && !ev.metaKey && !ev.ctrlKey && !ev.altKey && !ev.shiftKey) {
          stopHotkeyRecording();
          return;
        }
        if (["Meta", "Shift", "Alt", "Control"].includes(ev.key)) return;
        const mappedKey = mapKeyboardEventToKey(ev);
        if (!mappedKey) {
          showToast("Unsupported key — try A–Z, 0–9, F1–F12, Space, Return, or Arrows", true);
          return;
        }
        const mods = [];
        if (ev.ctrlKey) mods.push("control");
        if (ev.altKey) mods.push("option");
        if (ev.shiftKey) mods.push("shift");
        if (ev.metaKey) mods.push("command");
        const btn = ensureButtonForSelected("hotkey");
        delete btn.app;
        btn.action = { type: "hotkey", key: mappedKey, modifiers: mods };
        stopHotkeyRecording();
        setDirty(true);
        renderDeckGrid();
        renderInspector();
        return;
      }
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "s") {
        ev.preventDefault();
        saveAndSync();
        return;
      }
      const tag = ev.target && ev.target.tagName ? ev.target.tagName.toUpperCase() : "";
      const isTyping = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (ev.target && ev.target.isContentEditable);
      if (!isTyping && (ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "z") {
        if (state.undoStack.length > 0) {
          ev.preventDefault();
          undoLastRemoval();
        }
        return;
      }
      if (!isTyping && (ev.key === "Backspace" || ev.key === "Delete")) {
        const modalOpen =
          !els.settingsBackdrop.classList.contains("hidden") ||
          !els.aboutBackdrop.classList.contains("hidden") ||
          !els.voiceBackdrop.classList.contains("hidden") ||
          (els.aiBackdrop && !els.aiBackdrop.classList.contains("hidden"));
        if (!modalOpen && findButton(state.selected.row, state.selected.col)) {
          ev.preventDefault();
          removeTileAt(state.currentPage, state.selected.row, state.selected.col);
        }
        return;
      }
      if (ev.key === "Escape") {
        hideContextMenu();
        if (!els.settingsBackdrop.classList.contains("hidden")) closeSettingsModal();
        if (!els.aboutBackdrop.classList.contains("hidden")) closeAboutModal();
        if (!els.voiceBackdrop.classList.contains("hidden")) closeVoiceModal();
        if (els.aiBackdrop && !els.aiBackdrop.classList.contains("hidden")) closeAiModal();
      }
    });
  }

  let aiPollTimer = null;
  let editingMonitorId = null;
  let cachedMcpSnippet = "";

  function setAiTab(tabName) {
    if (!els.aiModalTabs) return;
    for (const btn of els.aiModalTabs.querySelectorAll(".ai-tab")) {
      btn.classList.toggle("active", btn.dataset.tab === tabName);
    }
    if (els.aiTabMonitors) els.aiTabMonitors.classList.toggle("hidden", tabName !== "monitors");
    if (els.aiTabMcp) els.aiTabMcp.classList.toggle("hidden", tabName !== "mcp");
    if (els.aiTabAssistant) els.aiTabAssistant.classList.toggle("hidden", tabName !== "assistant");
    if (tabName === "mcp") loadMcpBridgeSnippet();
    if (tabName === "assistant") refreshAiStatus();
  }

  function renderMonitorsList(monitors) {
    if (!els.monList) return;
    els.monList.replaceChildren();
    const list = Array.isArray(monitors) ? monitors : [];
    if (list.length === 0) {
      const empty = document.createElement("div");
      empty.className = "ai-pipeline-desc";
      empty.textContent = "No monitors configured yet. Click + Add Monitor above.";
      els.monList.appendChild(empty);
      return;
    }
    for (const m of list) {
      const row = document.createElement("div");
      row.className = "ai-pipeline-row";
      const res = m.lastResult;
      const stateCls = res && res.state ? res.state : "";

      const badge = document.createElement("span");
      badge.className = "ai-status-badge" + (stateCls ? " " + stateCls : "");
      badge.textContent = res ? (res.headline || res.state) : "READY";

      const meta = document.createElement("div");
      meta.className = "ai-pipeline-meta";
      const nameEl = document.createElement("div");
      nameEl.className = "ai-pipeline-name";
      nameEl.textContent = m.name;
      const descEl = document.createElement("div");
      descEl.className = "ai-pipeline-desc";
      const detailParts = [];
      if (res && res.summary) {
        detailParts.push(res.summary);
      } else {
        if (m.url) detailParts.push(m.url);
        if (m.port) detailParts.push((m.host || "127.0.0.1") + ":" + m.port);
        if (m.repoPath) detailParts.push("Git: " + m.repoPath);
        if (m.appName) detailParts.push("App: " + m.appName);
      }
      descEl.textContent = detailParts.join(" · ") || "Built-in system monitor";
      meta.appendChild(nameEl);
      meta.appendChild(descEl);

      const actions = document.createElement("div");
      actions.className = "ai-row-actions";

      const btnEcho = document.createElement("button");
      btnEcho.type = "button";
      btnEcho.className = "btn btn-primary btn-sm";
      btnEcho.textContent = "Show on Echo";
      btnEcho.addEventListener("click", async () => {
        try {
          const out = await api.showStatusDetail(m.id, true);
          if (out.monitors) renderMonitorsList(out.monitors);
          showToast("Showing " + m.name + " status on Echo Show 5");
        } catch (err) {
          showToast(err.message || "Could not check monitor", true);
        }
      });

      const btnEdit = document.createElement("button");
      btnEdit.type = "button";
      btnEdit.className = "btn btn-secondary btn-sm";
      btnEdit.textContent = "Edit";
      btnEdit.addEventListener("click", () => openMonitorForm(m));

      actions.appendChild(btnEcho);
      if (m.kind !== "system") {
        actions.appendChild(btnEdit);
        const btnDel = document.createElement("button");
        btnDel.type = "button";
        btnDel.className = "btn btn-danger-ghost btn-sm";
        btnDel.textContent = "Delete";
        btnDel.addEventListener("click", async () => {
          try {
            const out = await api.deleteMonitor(m.id);
            renderMonitorsList(out.monitors);
            showToast("Removed monitor: " + m.name);
          } catch (err) {
            showToast(err.message || "Could not delete monitor", true);
          }
        });
        actions.appendChild(btnDel);
      }

      row.appendChild(badge);
      row.appendChild(meta);
      row.appendChild(actions);
      els.monList.appendChild(row);
    }
  }

  function openMonitorForm(existing = null) {
    if (!els.monFormWrap) return;
    editingMonitorId = existing ? existing.id : null;
    els.monNameInput.value = existing ? (existing.name || "") : "";
    els.monAliasesInput.value = existing && Array.isArray(existing.aliases) ? existing.aliases.join(", ") : "";
    els.monUrlInput.value = existing ? (existing.url || "") : "";
    els.monHostInput.value = existing ? (existing.host || "") : "";
    els.monPortInput.value = existing && existing.port ? String(existing.port) : "";
    els.monRepoInput.value = existing ? (existing.repoPath || "") : "";
    els.monAppInput.value = existing ? (existing.appName || "") : "";
    els.monFormWrap.classList.remove("hidden");
    els.monNameInput.focus();
  }

  function closeMonitorForm() {
    editingMonitorId = null;
    if (els.monFormWrap) els.monFormWrap.classList.add("hidden");
  }

  async function loadMonitors(checkNow = false) {
    if (!api.getMonitors) return;
    try {
      const res = checkNow ? await api.checkAllMonitors() : await api.getMonitors();
      renderMonitorsList(res.monitors);
    } catch (_e) { /* ignore */ }
  }

  async function loadMcpBridgeSnippet() {
    if (!api.getMcpBridgeInfo || !els.mcpConfigSnippet) return;
    try {
      const info = await api.getMcpBridgeInfo();
      cachedMcpSnippet = info.snippet || "";
      els.mcpConfigSnippet.textContent = cachedMcpSnippet;
    } catch (_e) {
      els.mcpConfigSnippet.textContent = "Could not load MCP bridge info.";
    }
  }

  function renderAiModal(snap) {
    if (!els.aiDot || !els.aiBtnLabel) return;
    if (!snap || !snap.online) {
      els.aiDot.className = "ai-dot online";
      els.aiBtnLabel.textContent = "Status & AI";
      if (els.aiStatTps) els.aiStatTps.textContent = "OFF";
      if (els.aiStatModel) els.aiStatModel.textContent = "NONE";
      return;
    }
    const t = snap.telemetry || {};
    const run = t.activeRun;
    const isRunning = Boolean(run && ["capturing", "thinking", "tool_call", "streaming"].includes(run.status));
    els.aiDot.className = "ai-dot " + (isRunning ? "running" : "online");
    els.aiBtnLabel.textContent = isRunning && t.tps > 0 ? ("AI · " + Math.round(t.tps) + " t/s") : "Status & AI";

    if (!els.aiBackdrop || els.aiBackdrop.classList.contains("hidden")) return;

    els.aiStatTps.textContent = isRunning
      ? (t.tps > 0 ? t.tps.toFixed(1) + " t/s" : "...")
      : (t.lastTps > 0 ? t.lastTps.toFixed(1) + " t/s" : "IDLE");
    els.aiStatTpsSub.textContent = isRunning ? (run.activeTool || run.pipelineName || "Running") : (t.ollamaOnline ? "Ready" : "Ollama off");
    els.aiStatModel.textContent = t.activeModel || "NONE";
    els.aiStatModelSub.textContent = t.vramGb > 0 ? (t.vramGb.toFixed(1) + " GB VRAM") : "0 GB loaded";
    els.aiStatVram.textContent = (t.ramPct || 0) + "%";
    els.aiStatVramSub.textContent = (t.thermal && t.thermal.throttled)
      ? ("THERMAL " + t.thermal.speedLimitPct + "%")
      : ("Thermal " + (t.thermal ? t.thermal.label : "OK"));

    if (run && (run.output || run.error)) {
      els.aiLiveOutput.textContent = run.output || ("Error: " + run.error);
    }

    const pipelines = Array.isArray(snap.pipelines) ? snap.pipelines : [];
    els.aiPipelineList.replaceChildren();
    if (pipelines.length === 0) {
      const empty = document.createElement("div");
      empty.className = "ai-pipeline-desc";
      empty.textContent = "No desk helpers found.";
      els.aiPipelineList.appendChild(empty);
    } else {
      for (const p of pipelines) {
        const row = document.createElement("div");
        row.className = "ai-pipeline-row";
        const meta = document.createElement("div");
        meta.className = "ai-pipeline-meta";
        const nameEl = document.createElement("div");
        nameEl.className = "ai-pipeline-name";
        nameEl.textContent = p.name + " (" + p.model + ")";
        const descEl = document.createElement("div");
        descEl.className = "ai-pipeline-desc";
        descEl.textContent = p.description || p.id;
        meta.appendChild(nameEl);
        meta.appendChild(descEl);

        const runBtn = document.createElement("button");
        runBtn.type = "button";
        runBtn.className = "btn btn-primary btn-sm";
        runBtn.textContent = "Run";
        runBtn.addEventListener("click", async () => {
          try {
            const override = els.aiTestInput ? els.aiTestInput.value.trim() : "";
            await api.runnerRunPipeline(p.id, override);
            showToast("Started: " + p.name);
            refreshAiStatus();
          } catch (err) {
            showToast(err.message || "Could not run helper", true);
          }
        });
        row.appendChild(meta);
        row.appendChild(runBtn);
        els.aiPipelineList.appendChild(row);
      }
    }
  }

  async function refreshAiStatus() {
    if (!api.runnerSnapshot) return;
    try {
      const snap = await api.runnerSnapshot();
      renderAiModal(snap);
    } catch (_e) {
      renderAiModal({ online: false });
    }
  }

  function openAiModal() {
    if (!els.aiBackdrop) return;
    els.aiBackdrop.classList.remove("hidden");
    setAiTab("monitors");
    loadMonitors(true);
    refreshAiStatus();
    if (aiPollTimer) clearInterval(aiPollTimer);
    aiPollTimer = setInterval(refreshAiStatus, 1500);
  }

  function closeAiModal() {
    if (!els.aiBackdrop) return;
    els.aiBackdrop.classList.add("hidden");
    closeMonitorForm();
    if (aiPollTimer) {
      clearInterval(aiPollTimer);
      aiPollTimer = null;
    }
  }

  function wireAiMissionEvents() {
    if (!els.btnAiMission) return;
    els.btnAiMission.addEventListener("click", openAiModal);
    if (els.btnCloseAiModal) els.btnCloseAiModal.addEventListener("click", closeAiModal);
    if (els.btnDismissAiModal) els.btnDismissAiModal.addEventListener("click", closeAiModal);
    if (els.aiBackdrop) {
      els.aiBackdrop.addEventListener("click", (ev) => {
        if (ev.target === els.aiBackdrop) closeAiModal();
      });
    }
    if (els.aiModalTabs) {
      for (const tabBtn of els.aiModalTabs.querySelectorAll(".ai-tab")) {
        tabBtn.addEventListener("click", () => setAiTab(tabBtn.dataset.tab));
      }
    }
    if (els.btnMonShowOverview) {
      els.btnMonShowOverview.addEventListener("click", async () => {
        try {
          const out = await api.showStatusOverview(false);
          if (out.monitors) renderMonitorsList(out.monitors);
          showToast("Pushed Live Status Board to Echo Show 5!");
        } catch (err) {
          showToast(err.message || "Could not push Status Board", true);
        }
      });
    }
    if (els.btnMonSpeakOverview) {
      els.btnMonSpeakOverview.addEventListener("click", async () => {
        try {
          const out = await api.showStatusOverview(true);
          if (out.monitors) renderMonitorsList(out.monitors);
          showToast("Speaking Status Overview on Echo Show 5");
        } catch (err) {
          showToast(err.message || "Could not speak overview", true);
        }
      });
    }
    if (els.btnMonCheckAll) {
      els.btnMonCheckAll.addEventListener("click", async () => {
        await loadMonitors(true);
        showToast("Refreshed all status monitors");
      });
    }
    if (els.btnMonToggleForm) {
      els.btnMonToggleForm.addEventListener("click", () => {
        if (els.monFormWrap.classList.contains("hidden")) openMonitorForm(null);
        else closeMonitorForm();
      });
    }
    if (els.btnMonCancel) els.btnMonCancel.addEventListener("click", closeMonitorForm);
    if (els.btnMonPickFolder) {
      els.btnMonPickFolder.addEventListener("click", async () => {
        const res = await api.pickMonitorFolder();
        if (res && !res.canceled && res.path) {
          els.monRepoInput.value = res.path;
        }
      });
    }
    if (els.btnMonSave) {
      els.btnMonSave.addEventListener("click", async () => {
        try {
          const out = await api.saveMonitor({
            id: editingMonitorId || undefined,
            name: els.monNameInput.value.trim(),
            aliases: els.monAliasesInput.value.trim(),
            url: els.monUrlInput.value.trim(),
            host: els.monHostInput.value.trim(),
            port: Number.parseInt(els.monPortInput.value, 10) || 0,
            repoPath: els.monRepoInput.value.trim(),
            appName: els.monAppInput.value.trim()
          });
          closeMonitorForm();
          renderMonitorsList(out.monitors);
          showToast("Saved monitor: " + out.saved.name);
        } catch (err) {
          showToast(err.message || "Invalid monitor settings", true);
        }
      });
    }
    if (els.btnMcpTestPush) {
      els.btnMcpTestPush.addEventListener("click", async () => {
        try {
          await api.testMcpStatusPush();
          showToast("Sent test Agent Status Page to Echo Show 5!");
        } catch (err) {
          showToast(err.message || "Test push failed", true);
        }
      });
    }
    if (els.btnMcpCopyConfig) {
      els.btnMcpCopyConfig.addEventListener("click", async () => {
        if (!cachedMcpSnippet) await loadMcpBridgeSnippet();
        if (cachedMcpSnippet && navigator.clipboard) {
          await navigator.clipboard.writeText(cachedMcpSnippet);
          showToast("Copied MCP config JSON to clipboard!");
        }
      });
    }
    if (els.btnAiAddPage) {
      els.btnAiAddPage.addEventListener("click", async () => {
        try {
          const resp = await api.runnerAddMissionPage();
          state.config = resp.config;
          state.previews = resp.previews || {};
          state.currentPage = resp.pageName || "ai_mission";
          setDirty(false);
          renderAll();
          closeAiModal();
          showToast("Added 'ai_mission' page and synced to Echo Show 5!");
        } catch (err) {
          showToast(err.message || "Could not add Mission page", true);
        }
      });
    }
    if (els.btnAiFastModel) {
      els.btnAiFastModel.addEventListener("click", async () => {
        try {
          await api.runnerSwitchModel("fast");
          showToast("Loading Fast Ollama model...");
          setTimeout(refreshAiStatus, 800);
        } catch (err) {
          showToast(err.message || "Model switch failed", true);
        }
      });
    }
    if (els.btnAiHeavyModel) {
      els.btnAiHeavyModel.addEventListener("click", async () => {
        try {
          await api.runnerSwitchModel("heavy");
          showToast("Loading Heavy Ollama model...");
          setTimeout(refreshAiStatus, 800);
        } catch (err) {
          showToast(err.message || "Model switch failed", true);
        }
      });
    }
    if (els.btnAiUnloadRam) {
      els.btnAiUnloadRam.addEventListener("click", async () => {
        try {
          const res = await api.runnerUnloadModels();
          showToast("Unloaded " + ((res && res.unloaded ? res.unloaded.length : 0)) + " model(s) from RAM");
          refreshAiStatus();
        } catch (err) {
          showToast(err.message || "Unload failed", true);
        }
      });
    }
    if (els.btnAiOpenDash) {
      els.btnAiOpenDash.addEventListener("click", () => {
        if (api.runnerOpenDashboard) api.runnerOpenDashboard();
      });
    }
    if (els.btnAiAbort) {
      els.btnAiAbort.addEventListener("click", async () => {
        try {
          await api.runnerAbort();
          showToast("Aborted active run & stopped speech");
          refreshAiStatus();
        } catch (err) {
          showToast(err.message || "Abort failed", true);
        }
      });
    }
    setInterval(() => {
      if (!els.aiBackdrop || els.aiBackdrop.classList.contains("hidden")) {
        refreshAiStatus();
      }
    }, 4500);
  }

  function renderQrSvg(qr) {
    if (!els.qrSvgWrap) return;
    els.qrSvgWrap.replaceChildren();
    if (!qr || !Array.isArray(qr.modules) || !qr.size) return;
    const ns = "http://www.w3.org/2000/svg";
    const quiet = 2;
    const total = qr.size + quiet * 2;
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 " + total + " " + total);
    svg.setAttribute("shape-rendering", "crispEdges");
    const bg = document.createElementNS(ns, "rect");
    bg.setAttribute("width", String(total));
    bg.setAttribute("height", String(total));
    bg.setAttribute("fill", "#ffffff");
    svg.appendChild(bg);
    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (!qr.modules[r][c]) continue;
        const rect = document.createElementNS(ns, "rect");
        rect.setAttribute("x", String(c + quiet));
        rect.setAttribute("y", String(r + quiet));
        rect.setAttribute("width", "1");
        rect.setAttribute("height", "1");
        rect.setAttribute("fill", "#0b0f19");
        svg.appendChild(rect);
      }
    }
    els.qrSvgWrap.appendChild(svg);
  }

  function renderQrDevices() {
    if (!els.qrDevicesList) return;
    els.qrDevicesList.replaceChildren();
    const list = (state.lastStatus && state.lastStatus.connectedClients) || [];
    if (list.length === 0) {
      els.qrDevicesList.textContent = "No touch devices connected yet. Scan the QR code on your iPad or phone.";
      return;
    }
    for (const c of list) {
      const row = document.createElement("div");
      row.className = "qr-device-row";
      const left = document.createElement("strong");
      left.textContent = (c.name || "Touch Device") + " (" + (c.type || "client") + ")";
      const right = document.createElement("span");
      right.textContent = (c.via === "USB" ? "USB Direct" : c.ip) + " · " + (c.page === "__pages__" ? "Pages" : c.page);
      row.appendChild(left);
      row.appendChild(right);
      els.qrDevicesList.appendChild(row);
    }
  }

  async function openQrModal() {
    if (!els.qrBackdrop) return;
    try {
      const info = await api.getWebPairingInfo();
      state.webPairing = info;
      els.qrUrlText.textContent = info.url || "";
      els.qrPinText.textContent = info.pin || "------";
      renderQrSvg(info.qr);
      renderQrDevices();
      els.qrBackdrop.classList.remove("hidden");
    } catch (err) {
      showToast(err.message || "Could not load QR pairing info", true);
    }
  }

  function renderAddonsCatalog() {
    if (!els.addonsCatalogGrid) return;
    els.addonsCatalogGrid.replaceChildren();
    for (const addon of state.addons || []) {
      const card = document.createElement("div");
      card.className = "addon-card";

      const head = document.createElement("div");
      head.className = "addon-card-head";
      const title = document.createElement("span");
      title.className = "addon-card-title";
      title.textContent = addon.name;
      const pill = document.createElement("span");
      pill.className = "addon-cat-pill";
      pill.textContent = addon.category || "Pack";
      head.appendChild(title);
      head.appendChild(pill);

      const desc = document.createElement("div");
      desc.className = "addon-card-desc";
      desc.textContent = addon.description || "";

      const meta = document.createElement("div");
      meta.className = "addon-card-meta";
      const actCount = Array.isArray(addon.actions) ? addon.actions.length : 0;
      const autoApps = Array.isArray(addon.autoSwitchApps) && addon.autoSwitchApps.length
        ? " · Auto-switch: " + addon.autoSwitchApps[0]
        : "";
      meta.textContent = actCount + " action" + (actCount === 1 ? "" : "s") + " · by " + (addon.author || "ASAI") + autoApps;

      const actionsRow = document.createElement("div");
      actionsRow.className = "addon-card-actions";

      const btnInstall = document.createElement("button");
      btnInstall.type = "button";
      btnInstall.className = "btn btn-primary btn-sm";
      btnInstall.textContent = "+ Add Page Pack";
      btnInstall.addEventListener("click", async () => {
        try {
          const res = await api.installAddonPage(addon.id);
          state.config = res.config;
          state.previews = res.previews || {};
          state.currentPage = res.installedPage || state.currentPage;
          setDirty(false);
          renderAll();
          els.addonsBackdrop.classList.add("hidden");
          showToast("Installed '" + addon.name + "' onto page '" + state.currentPage + "'!");
        } catch (err) {
          showToast(err.message || "Could not install page pack", true);
        }
      });
      actionsRow.appendChild(btnInstall);

      const btnExport = document.createElement("button");
      btnExport.type = "button";
      btnExport.className = "btn btn-secondary btn-sm";
      btnExport.textContent = "Export";
      btnExport.addEventListener("click", async () => {
        try {
          const res = await api.exportAddonPack(addon.id);
          if (res && !res.canceled) showToast("Exported " + addon.id + ".addon.json");
        } catch (err) {
          showToast(err.message || "Export failed", true);
        }
      });
      actionsRow.appendChild(btnExport);

      if (!addon.builtIn) {
        const btnDel = document.createElement("button");
        btnDel.type = "button";
        btnDel.className = "btn btn-danger-ghost btn-sm";
        btnDel.textContent = "Remove";
        btnDel.addEventListener("click", async () => {
          try {
            const res = await api.deleteUserAddon(addon.id);
            state.addons = res.addons || state.addons;
            renderAddonsCatalog();
            renderInspector();
            showToast("Removed community addon " + addon.name);
          } catch (err) {
            showToast(err.message || "Delete failed", true);
          }
        });
        actionsRow.appendChild(btnDel);
      }

      card.appendChild(head);
      card.appendChild(desc);
      card.appendChild(meta);
      card.appendChild(actionsRow);
      els.addonsCatalogGrid.appendChild(card);
    }
  }

  let onlineCatalogData = { source: "", packs: [] };

  function renderOnlineCatalog() {
    if (!els.onlineCatalogGrid) return;
    els.onlineCatalogGrid.replaceChildren();
    const q = (els.onlineCatalogSearch ? els.onlineCatalogSearch.value : "").trim().toLowerCase();
    const packs = (onlineCatalogData.packs || []).filter((p) => {
      if (!q) return true;
      return (
        String(p.name || "").toLowerCase().includes(q) ||
        String(p.category || "").toLowerCase().includes(q) ||
        String(p.description || "").toLowerCase().includes(q)
      );
    });
    if (els.onlineCatalogStatus) {
      const srcLabel = onlineCatalogData.source === "github"
        ? "Live GitHub Pack Catalog (" + (onlineCatalogData.packs || []).length + " hosted packs)"
        : "Bundled Offline Pack Catalog (" + (onlineCatalogData.packs || []).length + " packs)";
      els.onlineCatalogStatus.textContent = srcLabel + " — verified declarative .addon.json, zero executable code.";
    }
    if (packs.length === 0) {
      els.onlineCatalogGrid.textContent = "No matching packs found.";
      return;
    }
    const installedIds = new Set((state.addons || []).map((a) => a.id));
    for (const pack of packs) {
      const card = document.createElement("div");
      card.className = "addon-card";

      const head = document.createElement("div");
      head.className = "addon-card-head";
      const title = document.createElement("span");
      title.className = "addon-card-title";
      title.textContent = pack.name;
      const pill = document.createElement("span");
      pill.className = "addon-cat-pill";
      pill.textContent = installedIds.has(pack.id) ? "Installed ✓" : (pack.category || "Pack");
      head.appendChild(title);
      head.appendChild(pill);

      const desc = document.createElement("div");
      desc.className = "addon-card-desc";
      desc.textContent = pack.description || "";

      const meta = document.createElement("div");
      meta.className = "addon-card-meta";
      const auto = Array.isArray(pack.autoSwitchApps) && pack.autoSwitchApps.length ? " · Auto: " + pack.autoSwitchApps[0] : "";
      meta.textContent = (pack.actionCount || 8) + " actions · by " + (pack.author || "ASAI") + auto;

      const actionsRow = document.createElement("div");
      actionsRow.className = "addon-card-actions";

      const btnInstPage = document.createElement("button");
      btnInstPage.type = "button";
      btnInstPage.className = "btn btn-primary btn-sm";
      btnInstPage.textContent = "+ Install & Add Page";
      btnInstPage.addEventListener("click", async () => {
        btnInstPage.disabled = true;
        try {
          const res = await api.installOnlinePack(pack.file, true);
          state.addons = res.addons || state.addons;
          if (res.pageResult && res.pageResult.config) {
            state.config = res.pageResult.config;
            state.previews = res.pageResult.previews || {};
            state.currentPage = res.pageResult.installedPage || state.currentPage;
            setDirty(false);
            renderAll();
          }
          renderAddonsCatalog();
          renderOnlineCatalog();
          els.addonsBackdrop.classList.add("hidden");
          showToast("Installed '" + pack.name + "' onto page '" + state.currentPage + "'!");
        } catch (err) {
          showToast(err.message || "Install failed", true);
        } finally {
          btnInstPage.disabled = false;
        }
      });

      const btnInstOnly = document.createElement("button");
      btnInstOnly.type = "button";
      btnInstOnly.className = "btn btn-secondary btn-sm";
      btnInstOnly.textContent = installedIds.has(pack.id) ? "Update" : "Install";
      btnInstOnly.addEventListener("click", async () => {
        btnInstOnly.disabled = true;
        try {
          const res = await api.installOnlinePack(pack.file, false);
          state.addons = res.addons || state.addons;
          renderAddonsCatalog();
          renderOnlineCatalog();
          renderInspector();
          showToast("Installed pack: " + pack.name);
        } catch (err) {
          showToast(err.message || "Install failed", true);
        } finally {
          btnInstOnly.disabled = false;
        }
      });

      actionsRow.appendChild(btnInstPage);
      actionsRow.appendChild(btnInstOnly);
      card.appendChild(head);
      card.appendChild(desc);
      card.appendChild(meta);
      card.appendChild(actionsRow);
      els.onlineCatalogGrid.appendChild(card);
    }
  }

  async function loadOnlineCatalog(forceRefresh = false) {
    if (els.onlineCatalogStatus) els.onlineCatalogStatus.textContent = "Loading hosted pack catalog...";
    try {
      onlineCatalogData = await api.fetchOnlineCatalog(forceRefresh);
      renderOnlineCatalog();
    } catch (err) {
      if (els.onlineCatalogStatus) els.onlineCatalogStatus.textContent = "Catalog error: " + err.message;
    }
  }

  async function openAddonsModal() {
    if (!els.addonsBackdrop) return;
    try {
      const [addons, settings] = await Promise.all([
        api.listAddons(),
        api.getAddonSettings()
      ]);
      state.addons = addons || [];
      state.addonSettings = settings;
      renderAddonsCatalog();
      if (settings && settings.obs) {
        els.obsEnabledInput.checked = Boolean(settings.obs.enabled);
        els.obsHostInput.value = settings.obs.host || "127.0.0.1";
        els.obsPortInput.value = settings.obs.port || 4455;
        els.obsPasswordInput.value = "";
        els.obsPasswordInput.placeholder = settings.obs.hasPassword ? "Saved (leave blank to keep)" : "Optional OBS WebSocket password";
      }
      if (settings && settings.homeAssistant) {
        els.haEnabledInput.checked = Boolean(settings.homeAssistant.enabled);
        els.haUrlInput.value = settings.homeAssistant.baseUrl || "";
        els.haTokenInput.value = "";
        els.haTokenInput.placeholder = settings.homeAssistant.hasToken ? "Saved (leave blank to keep)" : "Paste Home Assistant Long-Lived Access Token";
      }
      if (settings && settings.lights && els.elgatoHostInput) {
        els.elgatoHostInput.value = settings.lights.elgatoHost || "";
        els.elgatoPortInput.value = settings.lights.elgatoPort || 9123;
        els.wledHostInput.value = settings.lights.wledHost || "";
        els.hueHostInput.value = settings.lights.hueHost || "";
        els.hueUserInput.value = "";
        els.hueUserInput.placeholder = settings.lights.hasHueUser ? "Saved (leave blank to keep)" : "Hue Bridge local API username";
      }
      if (settings && settings.pomodoro && els.pomoAutoCaffeineInput) {
        els.pomoAutoCaffeineInput.checked = settings.pomodoro.autoCaffeine !== false;
        els.pomoAnnounceInput.checked = settings.pomodoro.announceOnEcho !== false;
      }
      if (settings && settings.midi && els.hardwareTestOutput) {
        els.hardwareTestOutput.textContent = settings.midi.available
          ? 'CoreMIDI virtual port READY: "' + settings.midi.portName + '" — select it in Logic Pro, Ableton, Lightroom MIDI2LR, or DaVinci.'
          : "CoreMIDI virtual port initializing (launch packaged app outside sandbox).";
      }
      els.addonsBackdrop.classList.remove("hidden");
      loadOnlineCatalog(false);
    } catch (err) {
      showToast(err.message || "Could not open Addons manager", true);
    }
  }

  function wireAddonsAndQrEvents() {
    if (els.btnAddons) els.btnAddons.addEventListener("click", openAddonsModal);
    if (els.btnOpenAddonsFromInspector) els.btnOpenAddonsFromInspector.addEventListener("click", openAddonsModal);
    if (els.btnCloseAddons) els.btnCloseAddons.addEventListener("click", () => els.addonsBackdrop.classList.add("hidden"));
    if (els.btnDismissAddons) els.btnDismissAddons.addEventListener("click", () => els.addonsBackdrop.classList.add("hidden"));

    if (els.addonsModalTabs) {
      for (const tab of els.addonsModalTabs.querySelectorAll(".ai-tab")) {
        tab.addEventListener("click", () => {
          const target = tab.dataset.tab;
          for (const t of els.addonsModalTabs.querySelectorAll(".ai-tab")) {
            t.classList.toggle("active", t === tab);
          }
          els.addonsTabCatalog.classList.toggle("hidden", target !== "catalog");
          if (els.addonsTabOnline) els.addonsTabOnline.classList.toggle("hidden", target !== "online");
          els.addonsTabObs.classList.toggle("hidden", target !== "obs");
          els.addonsTabHa.classList.toggle("hidden", target !== "ha");
          if (els.addonsTabHardware) els.addonsTabHardware.classList.toggle("hidden", target !== "hardware");
          if (target === "online") renderOnlineCatalog();
        });
      }
    }

    if (els.onlineCatalogSearch) {
      els.onlineCatalogSearch.addEventListener("input", renderOnlineCatalog);
    }
    if (els.btnRefreshOnlineCatalog) {
      els.btnRefreshOnlineCatalog.addEventListener("click", () => loadOnlineCatalog(true));
    }

    if (els.btnSaveHardware) {
      els.btnSaveHardware.addEventListener("click", async () => {
        try {
          const patch = {
            lights: {
              elgatoHost: els.elgatoHostInput.value.trim(),
              elgatoPort: Number.parseInt(els.elgatoPortInput.value, 10) || 9123,
              wledHost: els.wledHostInput.value.trim(),
              hueHost: els.hueHostInput.value.trim()
            },
            pomodoro: {
              autoCaffeine: els.pomoAutoCaffeineInput.checked,
              announceOnEcho: els.pomoAnnounceInput.checked
            }
          };
          if (els.hueUserInput.value.trim().length > 0) patch.lights.hueUser = els.hueUserInput.value.trim();
          state.addonSettings = await api.saveAddonSettings(patch);
          els.hueUserInput.value = "";
          showToast("Saved Studio Lights & Focus settings");
        } catch (err) {
          showToast(err.message || "Could not save settings", true);
        }
      });
    }

    if (els.btnTestElgato) {
      els.btnTestElgato.addEventListener("click", async () => {
        els.hardwareTestOutput.textContent = "Testing Elgato Key Light...";
        try {
          const res = await api.testElgato();
          els.hardwareTestOutput.textContent = res.ok
            ? "Elgato Key Light connected! Power: " + (res.state.on ? "ON" : "OFF") + " · Brightness: " + res.state.brightness + "% · Temp: " + res.state.kelvin + "K"
            : "Elgato Error: " + (res.error || "Not reachable");
        } catch (err) {
          els.hardwareTestOutput.textContent = "Elgato Error: " + err.message;
        }
      });
    }

    if (els.btnTestWled) {
      els.btnTestWled.addEventListener("click", async () => {
        els.hardwareTestOutput.textContent = "Toggling WLED Strip...";
        try {
          const res = await api.testWled();
          els.hardwareTestOutput.textContent = res.ok ? "WLED OK: " + res.label : "WLED Error: " + (res.error || "Not reachable");
        } catch (err) {
          els.hardwareTestOutput.textContent = "WLED Error: " + err.message;
        }
      });
    }

    if (els.btnTestMidi) {
      els.btnTestMidi.addEventListener("click", async () => {
        try {
          const res = await api.testMidi();
          els.hardwareTestOutput.textContent = res.ok
            ? "CoreMIDI Test Sent: " + res.label + ' on virtual port "' + res.status.portName + '"'
            : "CoreMIDI: " + (res.error || "Unavailable");
        } catch (err) {
          els.hardwareTestOutput.textContent = "CoreMIDI Error: " + err.message;
        }
      });
    }

    if (els.btnImportAddonPack) {
      els.btnImportAddonPack.addEventListener("click", async () => {
        try {
          const res = await api.importAddonPack();
          if (!res || res.canceled) return;
          state.addons = res.addons || state.addons;
          renderAddonsCatalog();
          renderInspector();
          showToast("Imported addon: " + (res.addon && res.addon.name ? res.addon.name : "OK"));
        } catch (err) {
          showToast(err.message || "Invalid addon pack", true);
        }
      });
    }

    if (els.btnSaveObs) {
      els.btnSaveObs.addEventListener("click", async () => {
        try {
          const patch = {
            obs: {
              enabled: els.obsEnabledInput.checked,
              host: els.obsHostInput.value.trim() || "127.0.0.1",
              port: Number.parseInt(els.obsPortInput.value, 10) || 4455
            }
          };
          if (els.obsPasswordInput.value.length > 0) patch.obs.password = els.obsPasswordInput.value;
          state.addonSettings = await api.saveAddonSettings(patch);
          els.obsPasswordInput.value = "";
          showToast("Saved OBS Studio settings");
        } catch (err) {
          showToast(err.message || "Could not save OBS settings", true);
        }
      });
    }

    if (els.btnTestObs) {
      els.btnTestObs.addEventListener("click", async () => {
        els.obsTestOutput.textContent = "Connecting to OBS WebSocket v5...";
        try {
          const res = await api.testObs();
          if (!res.ok) {
            els.obsTestOutput.textContent = "OBS Error: " + (res.error || "Connection failed");
          } else {
            els.obsTestOutput.textContent =
              "Connected to OBS Studio!\n" +
              "Current Scene: " + (res.currentScene || "(none)") + "\n" +
              "Streaming: " + (res.streaming ? "LIVE" : "Off") + " · Recording: " + (res.recording ? "REC" : "Off") + "\n" +
              "Scenes (" + (res.scenes || []).length + "): " + ((res.scenes || []).join(", ") || "none");
          }
        } catch (err) {
          els.obsTestOutput.textContent = "OBS Error: " + err.message;
        }
      });
    }

    if (els.btnSaveHa) {
      els.btnSaveHa.addEventListener("click", async () => {
        try {
          const patch = {
            homeAssistant: {
              enabled: els.haEnabledInput.checked,
              baseUrl: els.haUrlInput.value.trim()
            }
          };
          if (els.haTokenInput.value.trim().length > 0) patch.homeAssistant.token = els.haTokenInput.value.trim();
          state.addonSettings = await api.saveAddonSettings(patch);
          els.haTokenInput.value = "";
          showToast("Saved Home Assistant settings");
        } catch (err) {
          showToast(err.message || "Could not save Home Assistant settings", true);
        }
      });
    }

    if (els.btnTestHa) {
      els.btnTestHa.addEventListener("click", async () => {
        els.haTestOutput.textContent = "Connecting to Home Assistant...";
        try {
          const res = await api.testHomeAssistant();
          if (!res.ok) {
            els.haTestOutput.textContent = "Home Assistant Error: " + (res.error || "Connection failed");
          } else {
            const lines = (res.entities || []).slice(0, 20).map((e) => e.entityId + " (" + e.state + ") — " + e.friendlyName);
            els.haTestOutput.textContent =
              "Connected: " + (res.message || "OK") + "\n" +
              "Entities (" + (res.entities || []).length + "):\n" +
              (lines.join("\n") || "No controllable entities found");
          }
        } catch (err) {
          els.haTestOutput.textContent = "Home Assistant Error: " + err.message;
        }
      });
    }

    if (els.btnRefreshAudioDevices) {
      els.btnRefreshAudioDevices.addEventListener("click", async () => {
        els.haTestOutput.textContent = "Scanning macOS CoreAudio devices...";
        try {
          const res = await api.listAudioDevices();
          const outs = (res.outputs || []).map((d) => (d.isDefault ? "★ " : "• ") + d.name);
          els.haTestOutput.textContent =
            "Detected macOS Audio Outputs:\n" +
            (outs.join("\n") || "None detected") +
            "\n\nTip: Copy any device name into the 'macOS Pro Tricks -> Audio Output' addon tile.";
        } catch (err) {
          els.haTestOutput.textContent = "Audio scan failed: " + err.message;
        }
      });
    }

    if (els.addonSelect) {
      els.addonSelect.addEventListener("change", () => {
        const addon = (state.addons || []).find((a) => a.id === els.addonSelect.value);
        if (!addon || !addon.actions || !addon.actions.length) return;
        const firstAct = addon.actions[0];
        const btn = ensureButtonForSelected("addon");
        delete btn.app;
        btn.label = (firstAct.label || addon.name).slice(0, 24);
        btn.color = firstAct.color || addon.color || "#4F46E5";
        btn.symbol = firstAct.symbol || addon.symbol || "puzzlepiece.extension.fill";
        btn.action = { type: "addon", addonId: addon.id, actionId: firstAct.id, params: {} };
        setDirty(true);
        renderDeckGrid();
        renderInspector();
      });
    }

    if (els.addonActionSelect) {
      els.addonActionSelect.addEventListener("change", () => {
        const addon = (state.addons || []).find((a) => a.id === els.addonSelect.value);
        if (!addon) return;
        const act = (addon.actions || []).find((a) => a.id === els.addonActionSelect.value);
        if (!act) return;
        const btn = ensureButtonForSelected("addon");
        delete btn.app;
        btn.label = (act.label || addon.name).slice(0, 24);
        btn.color = act.color || addon.color || "#4F46E5";
        btn.symbol = act.symbol || addon.symbol || "puzzlepiece.extension.fill";
        btn.action = { type: "addon", addonId: addon.id, actionId: act.id, params: {} };
        setDirty(true);
        renderDeckGrid();
        renderInspector();
      });
    }

    if (els.sliderTargetSelect) {
      els.sliderTargetSelect.addEventListener("change", () => {
        const btn = ensureButtonForSelected("slider");
        const target = els.sliderTargetSelect.value;
        btn.action = { type: "slider", target, min: 0, max: 100 };
        if (target === "obs_volume") {
          btn.label = "OBS Mic";
          btn.action.inputName = "Mic/Aux";
        } else if (target === "ha_brightness") {
          btn.label = "Dimmer";
          btn.action.entityId = "";
        } else if (target === "elgato_brightness") {
          btn.label = "Key Light";
        } else if (target === "elgato_temp") {
          btn.label = "Key Temp";
        } else if (target === "wled_brightness") {
          btn.label = "WLED Bri";
        } else if (target === "midi_cc") {
          btn.label = "MIDI CC";
          btn.action.channel = 1;
          btn.action.cc = 7;
        } else {
          btn.label = "Volume";
        }
        setDirty(true);
        renderDeckGrid();
        renderInspector();
      });
    }

    if (els.sliderTargetExtraInput) {
      els.sliderTargetExtraInput.addEventListener("input", () => {
        const btn = findButton(state.selected.row, state.selected.col);
        if (!btn || !btn.action || btn.action.type !== "slider") return;
        if (btn.action.target === "obs_volume") {
          btn.action.inputName = els.sliderTargetExtraInput.value.trim();
        } else if (btn.action.target === "ha_brightness") {
          btn.action.entityId = els.sliderTargetExtraInput.value.trim().toLowerCase();
        } else if (btn.action.target === "midi_cc") {
          const parts = els.sliderTargetExtraInput.value.split(":");
          btn.action.channel = Math.max(1, Math.min(16, Number.parseInt(parts[0], 10) || 1));
          btn.action.cc = Math.max(0, Math.min(127, Number.parseInt(parts[1], 10) || 1));
        }
        setDirty(true);
      });
    }

    // QR Pairing Modal
    if (els.btnQrPair) els.btnQrPair.addEventListener("click", openQrModal);
    if (els.btnCloseQr) els.btnCloseQr.addEventListener("click", () => els.qrBackdrop.classList.add("hidden"));
    if (els.btnDismissQr) els.btnDismissQr.addEventListener("click", () => els.qrBackdrop.classList.add("hidden"));

    if (els.btnQrCopyUrl) {
      els.btnQrCopyUrl.addEventListener("click", async () => {
        const url = els.qrUrlText.textContent || "";
        if (!url) return;
        try {
          await navigator.clipboard.writeText(url);
          showToast("Copied Web Deck URL!");
        } catch (_e) {
          showToast("Copy URL manually: " + url);
        }
      });
    }

    if (els.btnQrRotatePin) {
      els.btnQrRotatePin.addEventListener("click", async () => {
        try {
          const info = await api.rotatePairingPin();
          state.webPairing = info;
          els.qrPinText.textContent = info.pin || "------";
          showToast("Generated new 6-digit Pairing PIN");
        } catch (err) {
          showToast(err.message || "Could not rotate PIN", true);
        }
      });
    }
  }

  async function init() {
    mountBrandSvg();
    renderUrlPresets();
    wireEvents();
    wireAiMissionEvents();
    wireAddonsAndQrEvents();
    api.onStatus(applyStatus);
    if (api.onVoiceStatus) api.onVoiceStatus(applyVoiceStatus);
    if (api.onOpenAbout) api.onOpenAbout(openAboutModal);
    try {
      const [cfgRes, appsRes, shortcutsRes, statusRes, voiceStatusRes] = await Promise.all([
        api.getConfig(),
        api.getApps(),
        api.getShortcuts ? api.getShortcuts() : Promise.resolve({ shortcuts: [] }),
        api.getStatus(),
        api.getVoiceStatus ? api.getVoiceStatus() : Promise.resolve(null)
      ]);
      state.config = cfgRes.config;
      state.previews = cfgRes.previews || {};
      state.mediaActions = cfgRes.mediaActions || [];
      state.hotkeyPresets = cfgRes.hotkeyPresets || [];
      state.liveWidgets = cfgRes.liveWidgets || [];
      state.symbols = cfgRes.symbols || [];
      state.addons = cfgRes.addons || [];
      state.addonSettings = cfgRes.addonSettings || null;
      state.webPairing = cfgRes.webPairing || null;
      state.apps = appsRes.apps || [];
      state.shortcuts = shortcutsRes.shortcuts || [];
      renderHotkeyPresets();
      state.currentPage = state.config.default_page || Object.keys(state.config.pages)[0];
      setDirty(false);
      renderAll();
      applyStatus(statusRes);
      applyVoiceStatus(voiceStatusRes);
      refreshAiStatus();
      if (api.checkUpdate) {
        api.checkUpdate().then((upd) => {
          if (upd && upd.hasUpdate && upd.latestVersion) {
            els.btnUpdateAvailable.textContent = "Update v" + upd.latestVersion;
            els.btnUpdateAvailable.classList.remove("hidden");
          }
        }).catch(() => {});
      }
    } catch (err) {
      showToast("Could not initialize Mac Deck Studio: " + err.message, true);
    }
  }

  init();
})();
