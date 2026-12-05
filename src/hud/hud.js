"use strict";

(() => {
  const api = window.deckHud;
  const hudDot = document.getElementById("hudDot");
  const hudTitle = document.getElementById("hudTitle");
  const hudModel = document.getElementById("hudModel");
  const hudTps = document.getElementById("hudTps");
  const hudToolRow = document.getElementById("hudToolRow");
  const hudToolChip = document.getElementById("hudToolChip");
  const hudOutput = document.getElementById("hudOutput");
  const hudStatusText = document.getElementById("hudStatusText");
  const btnCopy = document.getElementById("btnCopy");
  const btnSpeak = document.getElementById("btnSpeak");
  const btnAbort = document.getElementById("btnAbort");
  const btnClose = document.getElementById("btnClose");

  let latestText = "";

  function applyUpdate(data) {
    if (!data || typeof data !== "object") return;
    hudTitle.textContent = data.title || "AI Mission Control";
    hudModel.textContent = data.model || "Ollama";
    const tpsNum = Number(data.tps) || 0;
    hudTps.textContent = tpsNum > 0 ? tpsNum.toFixed(1) + " t/s" : "0 t/s";

    const st = String(data.status || "idle").toLowerCase();
    const isRunning = st === "running" || st === "capturing" || st === "thinking" || st === "streaming" || st === "tool_call";
    hudDot.className = "status-dot" + (isRunning ? " running" : (st === "error" || st === "aborted" ? " " + st : ""));
    btnAbort.classList.toggle("hidden", !isRunning);

    if (data.tool) {
      hudToolChip.textContent = "MCP Tool: " + data.tool;
      hudToolRow.classList.remove("hidden");
    } else {
      hudToolRow.classList.add("hidden");
    }

    latestText = typeof data.text === "string" ? data.text : "";
    hudOutput.textContent = latestText || (isRunning ? "Running local model..." : "Ready");
    const bodyEl = hudOutput.parentElement;
    if (bodyEl) bodyEl.scrollTop = bodyEl.scrollHeight;

    const statusLabels = {
      capturing: "Reading macOS context...",
      thinking: "Thinking...",
      tool_call: "Calling local MCP tool...",
      streaming: "Streaming from Ollama...",
      done: "Done",
      aborted: "Aborted",
      error: "Error"
    };
    hudStatusText.textContent = statusLabels[st] || st;
  }

  btnCopy.addEventListener("click", async () => {
    if (!latestText) return;
    await api.copyText(latestText);
    hudStatusText.textContent = "Copied to clipboard";
  });

  btnSpeak.addEventListener("click", async () => {
    if (!latestText) return;
    await api.speakText(latestText.slice(0, 1200));
    hudStatusText.textContent = "Sent to Echo speaker";
  });

  btnAbort.addEventListener("click", async () => {
    hudStatusText.textContent = "Aborting...";
    await api.abortRun();
  });

  btnClose.addEventListener("click", () => {
    api.dismiss();
  });

  api.onUpdate(applyUpdate);
})();
