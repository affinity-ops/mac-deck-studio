"use strict";

const { execFile, spawn } = require("child_process");

const WINDOW_MODES = new Set([
  "left",
  "right",
  "top",
  "bottom",
  "maximize",
  "center",
  "left_third",
  "right_third",
  "next_display"
]);

const MENU_SEGMENT_RE = /^[^\x00-\x1f\x7f]{1,80}$/;

// Hardcoded JXA script that clicks a macOS Menu Bar item via argv — ZERO user string interpolation.
const JXA_CLICK_MENU_SCRIPT = `
ObjC.import("stdlib");
function run(argv) {
  var targetApp = String(argv[0] || "").trim();
  var pathParts = argv.slice(1).filter(function (s) { return s && s.length > 0; });
  if (pathParts.length < 2) {
    throw new Error("Menu path needs at least Menu + Item");
  }
  var se = Application("System Events");
  var proc = null;
  if (targetApp) {
    var matches = se.applicationProcesses.whose({ name: { _contains: targetApp } });
    if (matches.length > 0) proc = matches[0];
  }
  if (!proc) {
    var front = se.applicationProcesses.whose({ frontmost: true });
    if (front.length > 0) proc = front[0];
  }
  if (!proc) throw new Error("No target application found");
  proc.frontmost = true;
  delay(0.06);
  var menuBar = proc.menuBars[0];
  var curMenu = menuBar.menuBarItems.byName(pathParts[0]).menus[0];
  for (var i = 1; i < pathParts.length - 1; i++) {
    var subItem = curMenu.menuItems.byName(pathParts[i]);
    curMenu = subItem.menus[0];
  }
  var finalName = pathParts[pathParts.length - 1];
  var finalItem = curMenu.menuItems.byName(finalName);
  finalItem.click();
  return "ok:" + proc.name() + ":" + finalName;
}
`;

// Hardcoded JXA script for BetterTouchTool-style window snapping via argv — ZERO user string interpolation.
const JXA_WINDOW_SNAP_SCRIPT = `
ObjC.import("AppKit");
function run(argv) {
  var mode = String(argv[0] || "maximize");
  var screens = $.NSScreen.screens;
  if (!screens || screens.count === 0) throw new Error("No display found");

  var mainFrame = screens.objectAtIndex(0).frame;
  var mainHeight = mainFrame.size.height;

  function toAxRect(nsScreen) {
    var vf = nsScreen.visibleFrame;
    return {
      x: Math.round(vf.origin.x),
      y: Math.round(mainHeight - (vf.origin.y + vf.size.height)),
      w: Math.round(vf.size.width),
      h: Math.round(vf.size.height)
    };
  }

  var se = Application("System Events");
  var front = se.applicationProcesses.whose({ frontmost: true });
  if (front.length === 0) throw new Error("No active app");
  var proc = front[0];
  if (proc.windows.length === 0) throw new Error("No active window");
  var win = proc.windows[0];
  var pos = win.position();
  var sz = win.size();
  var cx = pos[0] + sz[0] / 2;
  var cy = pos[1] + sz[1] / 2;

  var screenRects = [];
  var activeIdx = 0;
  for (var i = 0; i < screens.count; i++) {
    var r = toAxRect(screens.objectAtIndex(i));
    screenRects.push(r);
    if (cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h) {
      activeIdx = i;
    }
  }

  var area = screenRects[activeIdx];
  var nx = area.x, ny = area.y, nw = area.w, nh = area.h;

  if (mode === "left") {
    nw = Math.round(area.w / 2);
  } else if (mode === "right") {
    nw = Math.round(area.w / 2);
    nx = area.x + area.w - nw;
  } else if (mode === "top") {
    nh = Math.round(area.h / 2);
  } else if (mode === "bottom") {
    nh = Math.round(area.h / 2);
    ny = area.y + area.h - nh;
  } else if (mode === "center") {
    nw = Math.round(area.w * 0.72);
    nh = Math.round(area.h * 0.78);
    nx = area.x + Math.round((area.w - nw) / 2);
    ny = area.y + Math.round((area.h - nh) / 2);
  } else if (mode === "left_third") {
    nw = Math.round(area.w / 3);
  } else if (mode === "right_third") {
    nw = Math.round(area.w / 3);
    nx = area.x + area.w - nw;
  } else if (mode === "next_display") {
    if (screenRects.length > 1) {
      var next = screenRects[(activeIdx + 1) % screenRects.length];
      nx = next.x + Math.round((next.w - Math.min(sz[0], next.w)) / 2);
      ny = next.y + Math.round((next.h - Math.min(sz[1], next.h)) / 2);
      nw = Math.min(sz[0], next.w);
      nh = Math.min(sz[1], next.h);
    }
  }

  win.position = [nx, ny];
  win.size = [nw, nh];
  return "ok:" + mode;
}
`;

function clickAppMenu(appName, menuPath) {
  return new Promise((resolve) => {
    const cleanApp = typeof appName === "string" ? appName.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 64) : "";
    if (!Array.isArray(menuPath) || menuPath.length < 2 || menuPath.length > 5) {
      resolve({ ok: false, warning: "Menu path must have 2 to 5 items (e.g. File > Export > Export As...)" });
      return;
    }
    const cleanParts = [];
    for (const part of menuPath) {
      const s = String(part || "").trim();
      if (!MENU_SEGMENT_RE.test(s)) {
        resolve({ ok: false, warning: "Invalid menu item name" });
        return;
      }
      cleanParts.push(s);
    }

    execFile(
      "/usr/bin/osascript",
      ["-l", "JavaScript", "-e", JXA_CLICK_MENU_SCRIPT, cleanApp, ...cleanParts],
      { timeout: 6000 },
      (err, stdout) => {
        if (err) {
          resolve({
            ok: false,
            warning: `Menu click failed (check Accessibility permission & menu path: ${cleanParts.join(" > ")})`
          });
          return;
        }
        resolve({ ok: true, label: `Clicked ${cleanParts[cleanParts.length - 1]}`, detail: String(stdout || "").trim() });
      }
    );
  });
}

function runWindowAction(mode) {
  return new Promise((resolve) => {
    const cleanMode = String(mode || "").trim().toLowerCase();
    if (!WINDOW_MODES.has(cleanMode)) {
      resolve({ ok: false, warning: `Unsupported window action: ${cleanMode}` });
      return;
    }
    execFile(
      "/usr/bin/osascript",
      ["-l", "JavaScript", "-e", JXA_WINDOW_SNAP_SCRIPT, cleanMode],
      { timeout: 5000 },
      (err) => {
        if (err) {
          resolve({ ok: false, warning: "Window snap needs Accessibility permission in macOS Settings" });
          return;
        }
        resolve({ ok: true, label: `Window: ${cleanMode.replace("_", " ")}` });
      }
    );
  });
}

function listAudioDevices() {
  return new Promise((resolve) => {
    execFile("/usr/sbin/system_profiler", ["SPAudioDataType", "-json"], { timeout: 5000 }, (err, stdout) => {
      if (err || !stdout) {
        resolve({ ok: false, outputs: [], inputs: [] });
        return;
      }
      try {
        const parsed = JSON.parse(stdout);
        const groups = Array.isArray(parsed.SPAudioDataType) ? parsed.SPAudioDataType : [];
        const outputs = [];
        const inputs = [];
        for (const group of groups) {
          const items = Array.isArray(group._items) ? group._items : [];
          for (const dev of items) {
            const name = String(dev._name || "").trim();
            if (!name) continue;
            if (Number(dev.coreaudio_device_output) > 0) {
              outputs.push({
                name,
                isDefault: dev.coreaudio_default_audio_output_device === "spaudio_yes"
              });
            }
            if (Number(dev.coreaudio_device_input) > 0) {
              inputs.push({
                name,
                isDefault: dev.coreaudio_default_audio_input_device === "spaudio_yes"
              });
            }
          }
        }
        resolve({ ok: true, outputs, inputs });
      } catch (_e) {
        resolve({ ok: false, outputs: [], inputs: [] });
      }
    });
  });
}

function setAudioDevice(deviceName, direction = "output") {
  return new Promise((resolve) => {
    const cleanName = String(deviceName || "").replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 96);
    const cleanDir = direction === "input" ? "input" : "output";
    if (!cleanName) {
      resolve({ ok: false, warning: "Audio device name is required" });
      return;
    }

    const candidates = [
      "/opt/homebrew/bin/SwitchAudioSource",
      "/usr/local/bin/SwitchAudioSource"
    ];

    const tryCandidate = (idx) => {
      if (idx >= candidates.length) {
        resolve({
          ok: false,
          warning: "Install SwitchAudioSource (`brew install switchaudio-osx`) for instant audio device switching"
        });
        return;
      }
      execFile(candidates[idx], ["-t", cleanDir, "-s", cleanName], { timeout: 4000 }, (err) => {
        if (!err) {
          resolve({ ok: true, label: `Audio ${cleanDir}: ${cleanName}` });
          return;
        }
        if (err.code === "ENOENT") {
          tryCandidate(idx + 1);
          return;
        }
        resolve({ ok: false, warning: `Audio device not found: ${cleanName}` });
      });
    };

    tryCandidate(0);
  });
}

class CaffeineController {
  constructor() {
    this.proc = null;
    this.startedAt = 0;
  }

  isActive() {
    return Boolean(this.proc && !this.proc.killed && this.proc.exitCode === null);
  }

  toggle() {
    if (this.isActive()) {
      this.stop();
      return { active: false, label: "Caffeine Off" };
    }
    try {
      this.proc = spawn("/usr/bin/caffeinate", ["-di"], { stdio: "ignore" });
      this.startedAt = Date.now();
      this.proc.on("exit", () => {
        this.proc = null;
        this.startedAt = 0;
      });
      return { active: true, label: "Caffeine On (Awake)" };
    } catch (_e) {
      this.proc = null;
      return { active: false, warning: "Failed to start caffeinate" };
    }
  }

  stop() {
    if (this.proc) {
      try { this.proc.kill("SIGTERM"); } catch (_e) {}
      this.proc = null;
      this.startedAt = 0;
    }
  }
}

module.exports = {
  WINDOW_MODES,
  clickAppMenu,
  runWindowAction,
  listAudioDevices,
  setAudioDevice,
  CaffeineController
};
