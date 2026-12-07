"use strict";

(function () {
  const els = {
    connDot: document.getElementById("connDot"),
    macTitle: document.getElementById("macTitle"),
    pageBadge: document.getElementById("pageBadge"),
    deckGrid: document.getElementById("deckGrid"),
    deckStage: document.getElementById("deckStage"),
    pageDots: document.getElementById("pageDots"),
    btnAllPages: document.getElementById("btnAllPages"),
    btnAmbient: document.getElementById("btnAmbient"),
    btnFullscreen: document.getElementById("btnFullscreen"),
    btnSignOut: document.getElementById("btnSignOut"),
    voiceGlowBar: document.getElementById("voiceGlowBar"),
    voiceStatePill: document.getElementById("voiceStatePill"),
    voiceCaption: document.getElementById("voiceCaption"),
    btnVoiceStop: document.getElementById("btnVoiceStop"),
    pairOverlay: document.getElementById("pairOverlay"),
    pairForm: document.getElementById("pairForm"),
    pairDeviceName: document.getElementById("pairDeviceName"),
    pairPinInput: document.getElementById("pairPinInput"),
    pairError: document.getElementById("pairError"),
    ambientOverlay: document.getElementById("ambientOverlay"),
    ambientDate: document.getElementById("ambientDate"),
    ambientClock: document.getElementById("ambientClock"),
    ambientWeatherPill: document.getElementById("ambientWeatherPill"),
    ambientTrackPill: document.getElementById("ambientTrackPill"),
    ambientStatsPill: document.getElementById("ambientStatsPill"),
    confirmOverlay: document.getElementById("confirmOverlay"),
    confirmTitle: document.getElementById("confirmTitle"),
    confirmMessage: document.getElementById("confirmMessage"),
    btnConfirmCancel: document.getElementById("btnConfirmCancel"),
    btnConfirmOk: document.getElementById("btnConfirmOk"),
    toastBanner: document.getElementById("toastBanner")
  };

  let ws = null;
  let reconnectTimer = null;
  let toastTimer = null;
  let csrfToken = "";
  let deviceName = "Web / iPad";
  let gridRows = 3;
  let gridCols = 5;
  let currentButtons = [];
  let pageNames = [];
  let currentPage = "__pages__";
  let pendingConfirmAction = null;
  let ambientClockTimer = null;

  function showToast(msg) {
    els.toastBanner.textContent = String(msg || "");
    els.toastBanner.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toastBanner.classList.add("hidden"), 2400);
  }

  function setConnState(state, label) {
    els.connDot.classList.remove("online", "offline");
    if (state === "online") els.connDot.classList.add("online");
    else if (state === "offline") els.connDot.classList.add("offline");
    if (label) els.macTitle.textContent = label;
  }

  function applyTheme(theme) {
    const valid = ["obsidian", "midnight", "carbon", "aurora"];
    const t = valid.includes(theme) ? theme : "obsidian";
    document.body.classList.remove("theme-obsidian", "theme-midnight", "theme-carbon", "theme-aurora");
    document.body.classList.add("theme-" + t);
  }

  function sendWs(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  function openConfirm(title, message, onOk) {
    pendingConfirmAction = onOk;
    els.confirmTitle.textContent = title || "Confirm Action";
    els.confirmMessage.textContent = message || "Run this action on your Mac?";
    els.confirmOverlay.classList.remove("hidden");
  }

  function closeConfirm() {
    pendingConfirmAction = null;
    els.confirmOverlay.classList.add("hidden");
  }

  els.btnConfirmCancel.addEventListener("click", closeConfirm);
  els.btnConfirmOk.addEventListener("click", () => {
    const fn = pendingConfirmAction;
    closeConfirm();
    if (typeof fn === "function") fn();
  });

  function renderPageDots() {
    els.pageDots.replaceChildren();
    if (!Array.isArray(pageNames) || pageNames.length <= 1) return;
    for (const name of pageNames) {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = "page-dot" + (name === currentPage ? " active" : "");
      dot.setAttribute("aria-label", "Page " + name);
      dot.addEventListener("click", () => {
        sendWs({ Method: "SET_PAGE", Page: name });
      });
      els.pageDots.appendChild(dot);
    }
  }

  function triggerTile(btn, isLongPress) {
    const msg = {
      Method: isLongPress ? "BUTTON_LONG_PRESS" : "BUTTON_PRESS",
      Message: btn.Position_Y + "_" + btn.Position_X
    };
    if (!isLongPress && btn.Confirm) {
      openConfirm(
        "Confirm: " + (btn.Label || "Action"),
        "Tap Confirm to trigger this protected action on your Mac.",
        () => sendWs(msg)
      );
      return;
    }
    sendWs(msg);
  }

  function buildSliderTile(btn) {
    const el = document.createElement("div");
    el.className = "deck-tile slider-tile" + (btn.ColSpan === 2 ? " span-2" : "");
    el.style.backgroundColor = btn.Color || "#1E293B";

    const head = document.createElement("div");
    head.className = "slider-head";

    const title = document.createElement("span");
    title.className = "slider-title";
    title.textContent = btn.Label || "Slider";

    const val = document.createElement("span");
    val.className = "slider-val";
    const curVal = typeof btn.SliderValue === "number" ? btn.SliderValue : 50;
    val.textContent = Math.round(curVal) + "%";

    head.appendChild(title);
    head.appendChild(val);

    const input = document.createElement("input");
    input.type = "range";
    input.className = "slider-range";
    input.min = String(typeof btn.SliderMin === "number" ? btn.SliderMin : 0);
    input.max = String(typeof btn.SliderMax === "number" ? btn.SliderMax : 100);
    input.value = String(Math.round(curVal));

    let throttleTimer = null;
    const emitSlider = () => {
      const num = Number(input.value);
      val.textContent = Math.round(num) + "%";
      if (throttleTimer) return;
      throttleTimer = setTimeout(() => {
        throttleTimer = null;
        sendWs({
          Method: "SLIDER_SET",
          Row: btn.Position_Y,
          Col: btn.Position_X,
          Value: Number(input.value)
        });
      }, 65);
    };

    input.addEventListener("input", emitSlider);
    input.addEventListener("change", () => {
      sendWs({
        Method: "SLIDER_SET",
        Row: btn.Position_Y,
        Col: btn.Position_X,
        Value: Number(input.value)
      });
    });

    el.appendChild(head);
    el.appendChild(input);
    return el;
  }

  function buildButtonTile(btn) {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "deck-tile" + (btn.ColSpan === 2 ? " span-2" : "");
    tile.style.backgroundColor = btn.Color || "#1E293B";
    tile.setAttribute("aria-label", btn.Label || "Deck button");

    if (btn.IconBase64) {
      const img = document.createElement("img");
      img.className = "tile-art";
      img.alt = btn.Label || "";
      img.src = "data:image/jpeg;base64," + btn.IconBase64;
      tile.appendChild(img);
    } else {
      const lbl = document.createElement("span");
      lbl.className = "tile-fallback-label";
      lbl.textContent = btn.Label || "Tile";
      tile.appendChild(lbl);
    }

    if (btn.Confirm) {
      const badge = document.createElement("span");
      badge.className = "tile-badge";
      badge.textContent = "CONFIRM";
      tile.appendChild(badge);
    }

    let holdTimer = null;
    let longFired = false;

    const clearHold = () => {
      if (holdTimer) {
        clearTimeout(holdTimer);
        holdTimer = null;
      }
    };

    tile.addEventListener("pointerdown", () => {
      longFired = false;
      tile.classList.add("pressed");
      clearHold();
      holdTimer = setTimeout(() => {
        longFired = true;
        tile.classList.remove("pressed");
        triggerTile(btn, true);
      }, 520);
    });

    const release = () => {
      tile.classList.remove("pressed");
      clearHold();
    };

    tile.addEventListener("pointerup", () => {
      release();
      if (!longFired) triggerTile(btn, false);
    });
    tile.addEventListener("pointercancel", release);
    tile.addEventListener("pointerleave", release);

    return tile;
  }

  function renderGrid() {
    els.deckGrid.style.gridTemplateColumns = "repeat(" + gridCols + ", minmax(0, 1fr))";
    els.deckGrid.style.gridTemplateRows = "repeat(" + gridRows + ", minmax(0, 1fr))";
    els.deckGrid.replaceChildren();

    const byPos = new Map();
    const covered = new Set();

    for (const btn of currentButtons) {
      const key = btn.Position_Y + ":" + btn.Position_X;
      byPos.set(key, btn);
      if (btn.ColSpan === 2 && btn.Position_X + 1 < gridCols) {
        covered.add(btn.Position_Y + ":" + (btn.Position_X + 1));
      }
    }

    for (let r = 0; r < gridRows; r++) {
      for (let c = 0; c < gridCols; c++) {
        const key = r + ":" + c;
        if (covered.has(key)) continue;
        const btn = byPos.get(key);
        if (!btn) {
          const empty = document.createElement("div");
          empty.className = "deck-tile empty";
          els.deckGrid.appendChild(empty);
        } else if (btn.TileKind === "slider") {
          els.deckGrid.appendChild(buildSliderTile(btn));
        } else {
          els.deckGrid.appendChild(buildButtonTile(btn));
        }
      }
    }
  }

  function updateAmbientClock() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    els.ambientClock.textContent = hh + ":" + mm;
    els.ambientDate.textContent = now.toLocaleDateString(undefined, {
      weekday: "long",
      month: "short",
      day: "numeric"
    }).toUpperCase();
  }

  function showAmbient() {
    updateAmbientClock();
    clearInterval(ambientClockTimer);
    ambientClockTimer = setInterval(updateAmbientClock, 10000);
    els.ambientOverlay.classList.remove("hidden");
  }

  function hideAmbient() {
    clearInterval(ambientClockTimer);
    els.ambientOverlay.classList.add("hidden");
  }

  function handleServerMessage(msg) {
    if (!msg || typeof msg !== "object") return;
    const method = msg.Method;

    if (method === "GET_CONFIG") {
      gridRows = Number(msg.Rows) || 3;
      gridCols = Number(msg.Columns) || 5;
      if (msg.Theme) applyTheme(msg.Theme);
      if (Array.isArray(msg.Pages)) pageNames = msg.Pages;
      if (msg.MachineName) els.macTitle.textContent = msg.MachineName;
      renderGrid();
      sendWs({ Method: "GET_BUTTONS" });
      return;
    }

    if (method === "GET_BUTTONS") {
      currentButtons = Array.isArray(msg.Buttons) ? msg.Buttons : [];
      const resolvedPage = msg.CurrentPage || msg.PageName;
      if (resolvedPage) {
        currentPage = resolvedPage;
        els.pageBadge.textContent = currentPage === "__pages__"
          ? "All Pages"
          : (currentPage === "__status__" ? "Status Board" : currentPage);
      }
      if (Array.isArray(msg.Pages)) pageNames = msg.Pages;
      if (msg.Theme) applyTheme(msg.Theme);
      renderGrid();
      renderPageDots();
      return;
    }

    if (method === "UPDATE_BUTTON") {
      const updated = Array.isArray(msg.Buttons) ? msg.Buttons : [];
      for (const item of updated) {
        const idx = currentButtons.findIndex(
          (b) => b.Position_Y === item.Position_Y && b.Position_X === item.Position_X
        );
        if (idx >= 0) currentButtons[idx] = item;
        else currentButtons.push(item);
      }
      renderGrid();
      return;
    }

    if (method === "VOICE_STATE") {
      const active = msg.State === "listening" || msg.State === "thinking" || msg.State === "speaking";
      if (!active) {
        els.voiceGlowBar.classList.add("hidden");
      } else {
        els.voiceGlowBar.classList.remove("hidden");
        els.voiceStatePill.textContent = String(msg.State || "").toUpperCase();
        els.voiceCaption.textContent = msg.Reply || msg.LastReply || msg.Heard || msg.LastHeard || "";
      }
      return;
    }

    if (method === "AMBIENT_STATE") {
      if (msg.WeatherTemp) {
        els.ambientWeatherPill.textContent = msg.WeatherTemp + " · " + (msg.WeatherDesc || msg.WeatherCond || "");
      }
      if (msg.Track) {
        els.ambientTrackPill.textContent = msg.Track;
      }
      if (typeof msg.CpuPct === "number") {
        els.ambientStatsPill.textContent = "CPU " + msg.CpuPct + "% · RAM " + (msg.RamPct ?? "--") + "%";
      }
      return;
    }

    if (method === "ENTER_AMBIENT") {
      showAmbient();
      return;
    }

    if (method === "TOAST" && (msg.Message || msg.Text)) {
      showToast(msg.Message || msg.Text);
    }
  }

  function connectWebSocket() {
    clearTimeout(reconnectTimer);
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const url = proto + "//" + window.location.host + "/ws";
    setConnState("connecting", "Connecting...");

    try {
      ws = new WebSocket(url);
    } catch (_e) {
      setConnState("offline", "Disconnected");
      return;
    }

    ws.addEventListener("open", () => {
      els.pairOverlay.classList.add("hidden");
      els.btnSignOut.hidden = false;
      setConnState("online", "Mac Deck");
      ws.send(JSON.stringify({
        Method: "CONNECTED",
        "Client-Id": "web-" + deviceName.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 20),
        DeviceName: deviceName,
        DeviceType: "web_pwa",
        API: 20
      }));
    });

    ws.addEventListener("message", (ev) => {
      try {
        handleServerMessage(JSON.parse(ev.data));
      } catch (_e) {}
    });

    ws.addEventListener("close", (ev) => {
      setConnState("offline", "Reconnecting...");
      if (ev.code === 4401 || ev.code === 4403) {
        els.pairOverlay.classList.remove("hidden");
        els.btnSignOut.hidden = true;
        return;
      }
      reconnectTimer = setTimeout(connectWebSocket, 2500);
    });

    ws.addEventListener("error", () => {
      setConnState("offline", "Connection Error");
    });
  }

  async function checkSessionAndStart() {
    try {
      const res = await fetch("/auth/session", { credentials: "same-origin", cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data.machineName) els.macTitle.textContent = data.machineName;
        if (data.authenticated) {
          csrfToken = data.csrfToken || "";
          deviceName = data.deviceName || "Web / iPad";
          els.pairOverlay.classList.add("hidden");
          connectWebSocket();
          return;
        }
      }
    } catch (_e) {}
    els.pairOverlay.classList.remove("hidden");
    els.pairPinInput.focus();
  }

  els.pairForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    els.pairError.classList.add("hidden");
    const pin = String(els.pairPinInput.value || "").replace(/\D/g, "").slice(0, 6);
    const name = String(els.pairDeviceName.value || "Web / iPad").trim().slice(0, 32) || "Web / iPad";
    if (pin.length !== 6) {
      els.pairError.textContent = "Please enter the 6-digit PIN from Mac Deck Studio.";
      els.pairError.classList.remove("hidden");
      return;
    }
    try {
      const res = await fetch("/auth/pair", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin, deviceName: name })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        els.pairError.textContent = data.error || "Invalid pairing PIN";
        els.pairError.classList.remove("hidden");
        return;
      }
      csrfToken = data.csrfToken || "";
      deviceName = name;
      els.pairPinInput.value = "";
      els.pairOverlay.classList.add("hidden");
      connectWebSocket();
    } catch (_e) {
      els.pairError.textContent = "Could not reach Mac Deck Bridge.";
      els.pairError.classList.remove("hidden");
    }
  });

  els.btnAllPages.addEventListener("click", () => sendWs({ Method: "SET_PAGE", Page: "__pages__" }));
  els.btnAmbient.addEventListener("click", showAmbient);
  els.ambientOverlay.addEventListener("click", hideAmbient);
  els.btnVoiceStop.addEventListener("click", () => sendWs({ Method: "VOICE_STOP" }));

  els.btnFullscreen.addEventListener("click", () => {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  });

  els.btnSignOut.addEventListener("click", async () => {
    try {
      await fetch("/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: { "X-CSRF-Token": csrfToken }
      });
    } catch (_e) {}
    if (ws) {
      try { ws.close(); } catch (_e) {}
      ws = null;
    }
    csrfToken = "";
    currentButtons = [];
    window.location.reload();
  });

  // Swipe Left/Right page navigation on touchscreens
  let swipeStartX = 0;
  let swipeStartY = 0;
  els.deckStage.addEventListener("touchstart", (ev) => {
    if (ev.touches.length !== 1) return;
    swipeStartX = ev.touches[0].clientX;
    swipeStartY = ev.touches[0].clientY;
  }, { passive: true });

  els.deckStage.addEventListener("touchend", (ev) => {
    if (!ev.changedTouches.length) return;
    const dx = ev.changedTouches[0].clientX - swipeStartX;
    const dy = ev.changedTouches[0].clientY - swipeStartY;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      sendWs({ Method: dx < 0 ? "PAGE_NEXT" : "PAGE_PREV" });
    }
  }, { passive: true });

  checkSessionAndStart();
})();
