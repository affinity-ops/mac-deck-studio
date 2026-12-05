"use strict";

const { execFile } = require("child_process");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const { URL } = require("url");

const MONITOR_ID_RE = /^[a-zA-Z0-9_-]{1,48}$/;
const HOST_RE = /^[a-zA-Z0-9._:-]{1,128}$/;
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

const STATUS_COLORS = {
  ok: "#16A34A",
  working: "#2563EB",
  warning: "#D97706",
  needs_input: "#D97706",
  error: "#DC2626",
  down: "#DC2626",
  info: "#1E293B"
};

const DEFAULT_MONITORS = [
  {
    id: "mac-health",
    name: "Mac Health",
    aliases: ["mac", "imac", "system", "computer", "health", "cpu", "ram", "disk"],
    kind: "system",
    url: "",
    host: "",
    port: 0,
    repoPath: "",
    appName: ""
  },
  {
    id: "ollama",
    name: "Ollama AI",
    aliases: ["ollama", "local ai", "llm", "models"],
    kind: "service",
    url: "http://127.0.0.1:11434/api/ps",
    host: "127.0.0.1",
    port: 11434,
    repoPath: "",
    appName: "Ollama"
  },
  {
    id: "mac-deck",
    name: "Mac Deck",
    aliases: ["mac deck", "mac deck studio", "deck", "studio", "bridge"],
    kind: "service",
    url: "http://127.0.0.1:8191/ping",
    host: "127.0.0.1",
    port: 8191,
    repoPath: "",
    appName: "Mac Deck Studio"
  }
];

function validateMonitorUrl(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  if (trimmed.length > 512) throw new Error("Monitor URL is too long");
  const u = new URL(trimmed);
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new Error("Monitor URL must start with http:// or https://");
  }
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  // Block cloud metadata SSRF targets; allow public sites, localhost, and private home-lab LAN IPs
  if (
    host === "0.0.0.0" ||
    host.startsWith("169.254.") ||
    host.startsWith("fe80:") ||
    host === "metadata.google.internal" ||
    host === "metadata"
  ) {
    throw new Error("Blocked metadata or wildcard host in URL");
  }
  return trimmed;
}

function validateMonitorEntry(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Monitor must be a JSON object");
  }
  const name = String(raw.name || "").replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 40);
  if (!name) throw new Error("Monitor name is required");

  let id = String(raw.id || "").trim();
  if (!id) {
    id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || ("mon-" + Date.now().toString(36));
  }
  if (!MONITOR_ID_RE.test(id)) {
    throw new Error("Invalid monitor ID: " + id);
  }

  const kind = raw.kind === "system" ? "system" : "service";
  const rawAliases = Array.isArray(raw.aliases)
    ? raw.aliases
    : String(raw.aliases || "").split(",");
  const aliases = Array.from(new Set(
    rawAliases
      .map((a) => String(a || "").toLowerCase().replace(/[^a-z0-9\s-]/g, " ").replace(/\s+/g, " ").trim())
      .filter((a) => a.length >= 2 && a.length <= 40)
  )).slice(0, 12);

  const url = validateMonitorUrl(raw.url || "");
  const hostRaw = String(raw.host || "").trim();
  const host = hostRaw && HOST_RE.test(hostRaw) ? hostRaw : "";
  const portNum = Number.parseInt(raw.port, 10);
  const port = Number.isFinite(portNum) && portNum >= 1 && portNum <= 65535 ? portNum : 0;

  let repoPath = String(raw.repoPath || "").trim();
  if (repoPath) {
    if (repoPath.length > 512 || /[\x00-\x1f\x7f]/.test(repoPath)) {
      throw new Error("Invalid project folder path");
    }
    repoPath = path.resolve(repoPath);
  }

  const appName = String(raw.appName || "").replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 64);

  if (kind !== "system" && !url && !port && !repoPath && !appName) {
    throw new Error("Provide at least one check: Website/URL, Port, Git Folder, or Mac App");
  }

  return { id, name, aliases, kind, url, host: host || (port ? "127.0.0.1" : ""), port, repoPath, appName };
}

function normalizeText(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = new Array(b.length + 1);
  const curr = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function similarity(a, b) {
  const s = normalizeText(a).replace(/\s+/g, "");
  const t = normalizeText(b).replace(/\s+/g, "");
  if (!s || !t) return 0;
  if (s === t) return 1;
  if (s.includes(t) || t.includes(s)) return 0.88;
  const maxLen = Math.max(s.length, t.length);
  return 1 - levenshtein(s, t) / maxLen;
}

function probeTcpPort(host, port, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const started = Date.now();
    const sock = net.createConnection({ host, port });
    let done = false;
    const finish = (up) => {
      if (done) return;
      done = true;
      sock.destroy();
      resolve({ up, latencyMs: Date.now() - started });
    };
    sock.setTimeout(timeoutMs);
    sock.once("connect", () => finish(true));
    sock.once("timeout", () => finish(false));
    sock.once("error", () => finish(false));
  });
}

async function probeHttpUrl(url, timeoutMs = 4500) {
  const started = Date.now();
  try {
    const resp = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: { "User-Agent": "MacDeckStudio-Monitor/2.1" },
      signal: AbortSignal.timeout(timeoutMs)
    });
    const latencyMs = Date.now() - started;
    const ok = resp.status >= 200 && resp.status < 400;
    let ollamaModels = null;
    if (ok && url.includes(":11434/api/ps")) {
      try {
        const data = await resp.json();
        if (data && Array.isArray(data.models)) {
          ollamaModels = data.models.map((m) => String(m.name || m.model || "")).filter(Boolean);
        }
      } catch (_e) { /* ignore */ }
    }
    return { ok, status: resp.status, latencyMs, error: null, ollamaModels };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - started,
      error: err && err.message ? err.message.slice(0, 80) : "Unreachable",
      ollamaModels: null
    };
  }
}

function probeRunningApp(appName) {
  return new Promise((resolve) => {
    if (!appName) {
      resolve(null);
      return;
    }
    const jxa =
      'ObjC.import("AppKit"); ' +
      "function run(argv) { " +
      "  var target = String(argv[0] || '').toLowerCase(); " +
      "  var apps = $.NSWorkspace.sharedWorkspace.runningApplications; " +
      "  for (var i = 0; i < apps.count; i++) { " +
      "    var a = apps.objectAtIndex(i); " +
      "    var nm = a.localizedName && !a.localizedName.isNil() ? ObjC.unwrap(a.localizedName).toLowerCase() : ''; " +
      "    if (nm === target || nm.indexOf(target) !== -1) return '1'; " +
      "  } " +
      "  return '0'; " +
      "}";
    execFile("/usr/bin/osascript", ["-l", "JavaScript", "-e", jxa, appName], { timeout: 2500 }, (err, stdout) => {
      if (err) {
        resolve(false);
        return;
      }
      resolve(String(stdout || "").trim() === "1");
    });
  });
}

function runGitReadOnly(repoDir, args) {
  return new Promise((resolve) => {
    execFile("/usr/bin/git", ["-C", repoDir, ...args], { timeout: 3000, maxBuffer: 256 * 1024 }, (err, stdout) => {
      resolve(err ? null : String(stdout || "").trim());
    });
  });
}

async function probeGitRepo(repoPath) {
  if (!repoPath) return null;
  try {
    const real = fs.realpathSync(repoPath);
    if (!fs.statSync(real).isDirectory()) return { valid: false, error: "Not a folder" };
    const [branch, porcelain, lastLog] = await Promise.all([
      runGitReadOnly(real, ["rev-parse", "--abbrev-ref", "HEAD"]),
      runGitReadOnly(real, ["status", "--porcelain"]),
      runGitReadOnly(real, ["log", "-1", "--format=%ar|%s"])
    ]);
    if (branch === null) return { valid: false, error: "Not a git repo" };
    const changedFiles = porcelain ? porcelain.split(/\r?\n/).filter(Boolean).length : 0;
    const [lastCommitAge = "", lastCommitMsg = ""] = (lastLog || "").split("|");
    return {
      valid: true,
      branch,
      changedFiles,
      lastCommitAge: lastCommitAge.trim(),
      lastCommitMsg: lastCommitMsg.trim().slice(0, 80)
    };
  } catch (_e) {
    return { valid: false, error: "Folder not found" };
  }
}

function probeSystemHealth() {
  return new Promise((resolve) => {
    const totalMem = os.totalmem() || 1;
    const cpus = os.cpus() || [];
    const load1 = (os.loadavg && os.loadavg()[0]) || 0;
    const cpuApprox = Math.max(0, Math.min(100, Math.round((load1 / Math.max(1, cpus.length)) * 100)));

    const runCmd = (bin, args) => new Promise((r) => {
      execFile(bin, args, { timeout: 2000 }, (err, stdout) => r(err ? "" : String(stdout || "")));
    });

    Promise.all([
      runCmd("/usr/bin/vm_stat", []),
      runCmd("/bin/df", ["-k", "/"]),
      runCmd("/usr/bin/pmset", ["-g", "therm"])
    ]).then(([vmOut, dfOut, thermOut]) => {
      let ramPct = Math.round(((totalMem - os.freemem()) / totalMem) * 100);
      if (vmOut) {
        const psMatch = /page size of (\d+) bytes/i.exec(vmOut);
        const pageSize = psMatch ? Number(psMatch[1]) : 16384;
        const grab = (lbl) => {
          const m = new RegExp(lbl + ":\\s+(\\d+)\\.", "i").exec(vmOut);
          return m ? Number(m[1]) : 0;
        };
        const usedBytes = (grab("Pages active") + grab("Pages wired down") + grab("Pages occupied by compressor")) * pageSize;
        if (usedBytes > 0) ramPct = Math.max(0, Math.min(100, Math.round((usedBytes / totalMem) * 100)));
      }

      let diskFreeGb = null;
      let diskUsedPct = null;
      const dfLines = dfOut.trim().split(/\r?\n/);
      if (dfLines.length >= 2) {
        const cols = dfLines[1].trim().split(/\s+/);
        const availKb = Number(cols[3]);
        const pctStr = String(cols[4] || "").replace("%", "");
        if (Number.isFinite(availKb)) diskFreeGb = Math.round(availKb / (1024 * 1024));
        if (/^\d+$/.test(pctStr)) diskUsedPct = Number(pctStr);
      }

      const thermMatch = /CPU_Speed_Limit\s*=\s*(\d+)/i.exec(thermOut);
      const speedLimit = thermMatch ? Number(thermMatch[1]) : 100;
      const thermalLabel = speedLimit < 75 ? "HOT" : (speedLimit < 92 ? "WARM" : "OK");

      resolve({
        cpuPct: cpuApprox,
        ramPct,
        ramTotalGb: Math.round(totalMem / (1024 ** 3)),
        diskFreeGb,
        diskUsedPct,
        speedLimit,
        thermalLabel
      });
    });
  });
}

class StatusMonitorService {
  constructor(dataDir) {
    this.dataDir = dataDir;
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.monitorsPath = path.join(this.dataDir, "status_monitors.json");
    this.monitors = this._loadMonitors();
    this.lastResults = new Map();
    this.activePage = null; // { mode: "overview"|"detail"|"external", title, summary, buttons, monitorId, updatedAt }
  }

  _saveMonitors() {
    const tmp = this.monitorsPath + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify({ monitors: this.monitors }, null, 2) + "\n", { mode: 0o600, encoding: "utf8" });
    fs.renameSync(tmp, this.monitorsPath);
  }

  _loadMonitors() {
    if (!fs.existsSync(this.monitorsPath)) {
      this.monitors = DEFAULT_MONITORS.map((m) => validateMonitorEntry(m));
      this._saveMonitors();
      return this.monitors;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.monitorsPath, "utf8"));
      const rawList = Array.isArray(parsed && parsed.monitors) ? parsed.monitors : [];
      const clean = [];
      const seen = new Set();
      for (const item of rawList) {
        try {
          const valid = validateMonitorEntry(item);
          if (!seen.has(valid.id)) {
            seen.add(valid.id);
            clean.push(valid);
          }
        } catch (_e) { /* skip invalid */ }
      }
      return clean.length > 0 ? clean : DEFAULT_MONITORS.map((m) => validateMonitorEntry(m));
    } catch (_e) {
      return DEFAULT_MONITORS.map((m) => validateMonitorEntry(m));
    }
  }

  listMonitors() {
    return this.monitors.map((m) => ({
      ...m,
      lastResult: this.lastResults.get(m.id) || null
    }));
  }

  upsertMonitor(raw) {
    const valid = validateMonitorEntry(raw);
    const idx = this.monitors.findIndex((m) => m.id === valid.id);
    if (idx >= 0) {
      this.monitors[idx] = valid;
    } else {
      if (this.monitors.length >= 32) throw new Error("Maximum 32 status monitors allowed");
      this.monitors.push(valid);
    }
    this._saveMonitors();
    return valid;
  }

  deleteMonitor(id) {
    const next = this.monitors.filter((m) => m.id !== id);
    if (next.length === 0) throw new Error("At least one monitor must remain");
    this.monitors = next;
    this.lastResults.delete(id);
    this._saveMonitors();
    return this.listMonitors();
  }

  findMonitorByQuery(rawQuery) {
    const q = normalizeText(rawQuery);
    if (!q) return null;
    let best = null;
    let bestScore = 0;
    for (const m of this.monitors) {
      const candidates = [m.name, m.id, ...(m.aliases || [])];
      for (const cand of candidates) {
        const score = similarity(q, cand);
        if (score > bestScore) {
          bestScore = score;
          best = m;
        }
      }
    }
    return bestScore >= 0.64 ? best : null;
  }

  async checkMonitor(monitorId) {
    const mon = this.monitors.find((m) => m.id === monitorId);
    if (!mon) throw new Error("Monitor not found: " + monitorId);

    const checkedAt = Date.now();
    if (mon.kind === "system") {
      const sys = await probeSystemHealth();
      let state = "ok";
      if (sys.ramPct >= 92 || sys.speedLimit < 75 || (sys.diskUsedPct !== null && sys.diskUsedPct >= 95)) {
        state = "error";
      } else if (sys.ramPct >= 82 || sys.speedLimit < 92 || (sys.diskUsedPct !== null && sys.diskUsedPct >= 88)) {
        state = "warning";
      }
      const metrics = [
        { label: "CPU Load", value: `${sys.cpuPct}%`, subtext: "Processor", status: sys.cpuPct >= 85 ? "warning" : "ok" },
        { label: "Memory", value: `${sys.ramPct}%`, subtext: `of ${sys.ramTotalGb} GB`, status: sys.ramPct >= 85 ? "warning" : "ok" },
        { label: "Free Disk", value: sys.diskFreeGb !== null ? `${sys.diskFreeGb}G` : "--", subtext: sys.diskUsedPct !== null ? `${sys.diskUsedPct}% used` : "Macintosh HD", status: (sys.diskUsedPct !== null && sys.diskUsedPct >= 90) ? "warning" : "ok" },
        { label: "Thermal", value: sys.thermalLabel, subtext: `${sys.speedLimit}% speed`, status: sys.speedLimit < 90 ? "warning" : "ok" }
      ];
      const summary = `Your Mac is ${state === "ok" ? "running smoothly" : "under heavy load"}. CPU is at ${sys.cpuPct} percent, memory is at ${sys.ramPct} percent` +
        (sys.diskFreeGb !== null ? `, with ${sys.diskFreeGb} gigabytes of free disk space.` : ".");
      const res = {
        id: mon.id,
        name: mon.name,
        kind: mon.kind,
        state,
        headline: state === "ok" ? "HEALTHY" : (state === "warning" ? "BUSY" : "HIGH LOAD"),
        subline: `CPU ${sys.cpuPct}% · RAM ${sys.ramPct}%`,
        metrics,
        summary,
        openUrl: "",
        openApp: "Activity Monitor",
        checkedAt
      };
      this.lastResults.set(mon.id, res);
      return res;
    }

    const [httpRes, tcpRes, appRunning, gitRes] = await Promise.all([
      mon.url ? probeHttpUrl(mon.url) : Promise.resolve(null),
      mon.port ? probeTcpPort(mon.host || "127.0.0.1", mon.port) : Promise.resolve(null),
      mon.appName ? probeRunningApp(mon.appName) : Promise.resolve(null),
      mon.repoPath ? probeGitRepo(mon.repoPath) : Promise.resolve(null)
    ]);

    const metrics = [];
    const speechParts = [];
    let hasError = false;
    let hasWarn = false;

    if (httpRes) {
      if (httpRes.ok) {
        metrics.push({
          label: "HTTP",
          value: String(httpRes.status),
          subtext: `${httpRes.latencyMs} ms`,
          status: httpRes.latencyMs > 2000 ? "warning" : "ok"
        });
        speechParts.push(`online with HTTP ${httpRes.status} in ${httpRes.latencyMs} milliseconds`);
        if (httpRes.ollamaModels) {
          const loaded = httpRes.ollamaModels.length > 0 ? httpRes.ollamaModels[0] : "None";
          metrics.push({
            label: "Loaded AI",
            value: httpRes.ollamaModels.length > 0 ? String(httpRes.ollamaModels.length) : "NONE",
            subtext: loaded.slice(0, 18),
            status: httpRes.ollamaModels.length > 0 ? "ok" : "info"
          });
          if (httpRes.ollamaModels.length > 0) {
            speechParts.push(`with ${httpRes.ollamaModels[0]} loaded in memory`);
          }
        }
      } else {
        hasError = true;
        metrics.push({
          label: "HTTP",
          value: httpRes.status ? String(httpRes.status) : "DOWN",
          subtext: httpRes.error ? httpRes.error.slice(0, 18) : "Unreachable",
          status: "error"
        });
        speechParts.push(httpRes.status ? `returning HTTP error ${httpRes.status}` : "unreachable right now");
      }
    }

    if (tcpRes) {
      if (tcpRes.up) {
        metrics.push({
          label: `Port ${mon.port}`,
          value: "OPEN",
          subtext: `${tcpRes.latencyMs} ms`,
          status: "ok"
        });
        if (!httpRes) speechParts.push(`port ${mon.port} is open`);
      } else {
        hasError = true;
        metrics.push({
          label: `Port ${mon.port}`,
          value: "CLOSED",
          subtext: mon.host || "127.0.0.1",
          status: "error"
        });
        speechParts.push(`port ${mon.port} is closed`);
      }
    }

    if (appRunning !== null) {
      if (!appRunning) hasWarn = true;
      metrics.push({
        label: "Mac App",
        value: appRunning ? "OPEN" : "STOPPED",
        subtext: mon.appName.slice(0, 18),
        status: appRunning ? "ok" : "warning"
      });
      if (!httpRes && !tcpRes) {
        speechParts.push(appRunning ? "running on your Mac" : "not currently running");
      }
    }

    if (gitRes) {
      if (gitRes.valid) {
        metrics.push({
          label: "Git Branch",
          value: gitRes.branch.slice(0, 9),
          subtext: gitRes.lastCommitAge || "Git repo",
          status: "info"
        });
        if (gitRes.changedFiles > 0) hasWarn = true;
        metrics.push({
          label: "Git Files",
          value: gitRes.changedFiles === 0 ? "CLEAN" : `${gitRes.changedFiles} MOD`,
          subtext: gitRes.changedFiles === 0 ? "No changes" : "Uncommitted",
          status: gitRes.changedFiles === 0 ? "ok" : "warning"
        });
        speechParts.push(
          `on branch ${gitRes.branch} with ` +
          (gitRes.changedFiles === 0 ? "a clean working tree" : `${gitRes.changedFiles} uncommitted change${gitRes.changedFiles === 1 ? "" : "s"}`)
        );
      } else {
        hasWarn = true;
        metrics.push({ label: "Git Repo", value: "ERR", subtext: gitRes.error || "Invalid", status: "warning" });
      }
    }

    const state = hasError ? "error" : (hasWarn ? "warning" : "ok");
    const headline = state === "ok"
      ? (httpRes ? `${httpRes.status} OK` : (tcpRes ? "UP" : "OK"))
      : (state === "warning" ? "WARN" : "DOWN");
    const subline = httpRes && httpRes.ok
      ? `${httpRes.latencyMs} ms`
      : (gitRes && gitRes.valid ? `${gitRes.branch} · ${gitRes.changedFiles} mod` : (state === "error" ? "Offline" : "Ready"));

    const summary = `${mon.name} is ${speechParts.length ? speechParts.join(", ") : state}.`;
    const res = {
      id: mon.id,
      name: mon.name,
      kind: mon.kind,
      state,
      headline,
      subline,
      metrics,
      summary,
      openUrl: mon.url && !mon.url.includes("/api/") && !mon.url.includes("/ping") ? mon.url : "",
      openApp: mon.appName || "",
      checkedAt
    };
    this.lastResults.set(mon.id, res);
    return res;
  }

  async checkAllMonitors() {
    const results = await Promise.all(this.monitors.map((m) => this.checkMonitor(m.id)));
    return results;
  }

  buildOverviewPage(results) {
    const buttons = [];
    const gridSlots = [
      [0, 0], [0, 1], [0, 2], [0, 3], [0, 4],
      [1, 0], [1, 1], [1, 2], [1, 3], [1, 4]
    ];

    results.slice(0, gridSlots.length).forEach((r, idx) => {
      const [row, col] = gridSlots[idx];
      buttons.push({
        row,
        col,
        label: r.name.slice(0, 14),
        color: STATUS_COLORS[r.state] || "#1E293B",
        bigText: String(r.headline || "OK").slice(0, 9),
        subText: String(r.subline || "").slice(0, 18),
        action: { type: "status_cmd", cmd: "detail", monitorId: r.id }
      });
    });

    const healthyCount = results.filter((r) => r.state === "ok").length;
    const issues = results.filter((r) => r.state !== "ok");
    const summary = issues.length === 0
      ? `All ${results.length} monitored services are healthy.`
      : `${healthyCount} of ${results.length} services are healthy. Attention needed on: ${issues.map((i) => `${i.name} (${i.headline})`).join(", ")}.`;

    buttons.push(
      { row: 2, col: 0, label: "Refresh All", color: "#0284C7", symbol: "arrow.uturn.backward", action: { type: "status_cmd", cmd: "refresh_overview" } },
      { row: 2, col: 1, label: "Speak Report", color: "#7C3AED", symbol: "speaker.wave.3.fill", action: { type: "status_cmd", cmd: "speak" } },
      { row: 2, col: 2, label: "Stop Voice", color: "#B91C1C", symbol: "speaker.slash.fill", action: { type: "media", cmd: "voice_stop" } },
      { row: 2, col: 3, label: "Home", color: "#334155", symbol: "house.fill", action: { type: "page", page: "home" } },
      { row: 2, col: 4, label: "Pages", color: "#4F46E5", symbol: "square.grid.2x2.fill", action: { type: "page", page: "__pages__" } }
    );

    this.activePage = {
      mode: "overview",
      title: "Live Status Board",
      summary,
      monitorId: null,
      buttons,
      updatedAt: Date.now()
    };
    return this.activePage;
  }

  buildDetailPage(result) {
    const buttons = [
      {
        row: 0,
        col: 0,
        label: result.name.slice(0, 14),
        color: STATUS_COLORS[result.state] || "#1E293B",
        bigText: String(result.headline || "OK").slice(0, 9),
        subText: result.state.toUpperCase(),
        action: { type: "status_cmd", cmd: "refresh_detail", monitorId: result.id }
      }
    ];

    const metricSlots = [
      [0, 1], [0, 2], [0, 3], [0, 4],
      [1, 0], [1, 1], [1, 2], [1, 3], [1, 4]
    ];
    (result.metrics || []).slice(0, metricSlots.length).forEach((m, idx) => {
      const [row, col] = metricSlots[idx];
      buttons.push({
        row,
        col,
        label: String(m.label || "Metric").slice(0, 14),
        color: STATUS_COLORS[m.status] || "#1E293B",
        bigText: String(m.value || "--").slice(0, 9),
        subText: String(m.subtext || "").slice(0, 18),
        action: { type: "status_cmd", cmd: "refresh_detail", monitorId: result.id }
      });
    });

    buttons.push(
      { row: 2, col: 0, label: "Refresh", color: "#0284C7", symbol: "arrow.uturn.backward", action: { type: "status_cmd", cmd: "refresh_detail", monitorId: result.id } },
      { row: 2, col: 1, label: "Speak Again", color: "#7C3AED", symbol: "speaker.wave.3.fill", action: { type: "status_cmd", cmd: "speak" } }
    );

    if (result.openUrl) {
      buttons.push({ row: 2, col: 2, label: "Open Site", color: "#16A34A", symbol: "globe", action: { type: "open_url", url: result.openUrl } });
    } else if (result.openApp) {
      buttons.push({ row: 2, col: 2, label: "Open App", color: "#16A34A", symbol: "sparkles", action: { type: "open_app", app: result.openApp } });
    } else {
      buttons.push({ row: 2, col: 2, label: "Stop Voice", color: "#B91C1C", symbol: "speaker.slash.fill", action: { type: "media", cmd: "voice_stop" } });
    }

    buttons.push(
      { row: 2, col: 3, label: "All Status", color: "#1E293B", symbol: "cpu", action: { type: "status_cmd", cmd: "refresh_overview" } },
      { row: 2, col: 4, label: "Home", color: "#334155", symbol: "house.fill", action: { type: "page", page: "home" } }
    );

    this.activePage = {
      mode: "detail",
      title: result.name,
      summary: result.summary,
      monitorId: result.id,
      buttons,
      updatedAt: Date.now()
    };
    return this.activePage;
  }

  buildExternalStatusPage(payload) {
    const title = String(payload.title || "Agent Status").replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 32) || "Agent Status";
    const overallStatus = STATUS_COLORS[payload.overallStatus] ? payload.overallStatus : "info";
    const headlineMap = { ok: "OK", working: "WORKING", warning: "WARN", needs_input: "REVIEW", error: "ERROR", down: "DOWN", info: "INFO" };
    const summary = String(payload.summary || `${title} status updated.`).replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 1500);

    const buttons = [
      {
        row: 0,
        col: 0,
        label: title.slice(0, 14),
        color: STATUS_COLORS[overallStatus],
        bigText: String(payload.headline || headlineMap[overallStatus] || "STATUS").slice(0, 9),
        subText: String(payload.subline || overallStatus.replace("_", " ")).slice(0, 18),
        action: { type: "status_cmd", cmd: "speak" }
      }
    ];

    const metricSlots = [
      [0, 1], [0, 2], [0, 3], [0, 4],
      [1, 0], [1, 1], [1, 2], [1, 3], [1, 4]
    ];
    const metrics = Array.isArray(payload.metrics) ? payload.metrics.slice(0, metricSlots.length) : [];
    metrics.forEach((m, idx) => {
      if (!m || typeof m !== "object") return;
      const [row, col] = metricSlots[idx];
      const colHex = typeof m.color === "string" && HEX_COLOR_RE.test(m.color.trim())
        ? m.color.trim()
        : (STATUS_COLORS[m.status] || "#1E293B");
      buttons.push({
        row,
        col,
        label: String(m.label || "Metric").replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 14),
        color: colHex,
        bigText: String(m.value || "--").replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 9),
        subText: String(m.subtext || "").replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 18),
        action: { type: "status_cmd", cmd: "speak" }
      });
    });

    buttons.push(
      { row: 2, col: 0, label: "All Status", color: "#0284C7", symbol: "cpu", action: { type: "status_cmd", cmd: "refresh_overview" } },
      { row: 2, col: 1, label: "Speak Report", color: "#7C3AED", symbol: "speaker.wave.3.fill", action: { type: "status_cmd", cmd: "speak" } }
    );

    let openBtnAdded = false;
    if (typeof payload.openUrl === "string" && payload.openUrl.trim()) {
      try {
        const safeUrl = validateMonitorUrl(payload.openUrl.trim());
        if (safeUrl) {
          buttons.push({ row: 2, col: 2, label: "Open Link", color: "#16A34A", symbol: "globe", action: { type: "open_url", url: safeUrl } });
          openBtnAdded = true;
        }
      } catch (_e) { /* skip invalid url */ }
    }
    if (!openBtnAdded && typeof payload.openApp === "string" && payload.openApp.trim()) {
      buttons.push({ row: 2, col: 2, label: "Open App", color: "#16A34A", symbol: "sparkles", action: { type: "open_app", app: payload.openApp.trim().slice(0, 64) } });
      openBtnAdded = true;
    }
    if (!openBtnAdded) {
      buttons.push({ row: 2, col: 2, label: "Stop Voice", color: "#B91C1C", symbol: "speaker.slash.fill", action: { type: "media", cmd: "voice_stop" } });
    }

    buttons.push(
      { row: 2, col: 3, label: "Home", color: "#334155", symbol: "house.fill", action: { type: "page", page: "home" } },
      { row: 2, col: 4, label: "Pages", color: "#4F46E5", symbol: "square.grid.2x2.fill", action: { type: "page", page: "__pages__" } }
    );

    this.activePage = {
      mode: "external",
      title,
      summary,
      monitorId: null,
      buttons,
      updatedAt: Date.now()
    };
    return this.activePage;
  }

  getActiveButtons() {
    if (!this.activePage || !Array.isArray(this.activePage.buttons)) {
      return [
        { row: 0, col: 0, label: "Status Board", color: "#1E293B", bigText: "READY", subText: "Tap Refresh", action: { type: "status_cmd", cmd: "refresh_overview" } },
        { row: 2, col: 0, label: "Refresh All", color: "#0284C7", symbol: "arrow.uturn.backward", action: { type: "status_cmd", cmd: "refresh_overview" } },
        { row: 2, col: 4, label: "Home", color: "#334155", symbol: "house.fill", action: { type: "page", page: "home" } }
      ];
    }
    return this.activePage.buttons;
  }
}

module.exports = {
  StatusMonitorService,
  validateMonitorEntry,
  validateMonitorUrl,
  DEFAULT_MONITORS
};
