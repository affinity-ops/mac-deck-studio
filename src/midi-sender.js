"use strict";

const fs = require("fs");
const path = require("path");

function clampMidi(val, min, max, fallback) {
  const n = Number.parseInt(val, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

class CoreMidiController {
  constructor(addonPath = null) {
    this.addonPath = addonPath;
    this.addon = null;
    this._loadAttempted = false;
  }

  _ensureAddon() {
    if (this._loadAttempted) return this.addon;
    this._loadAttempted = true;
    const candidates = [];
    if (this.addonPath) candidates.push(this.addonPath);
    candidates.push(path.join(__dirname, "..", "assets", "mac-deck-midi.node"));
    for (const p of candidates) {
      if (p && fs.existsSync(p)) {
        try {
          this.addon = require(p);
          return this.addon;
        } catch (_e) {
          this.addon = null;
        }
      }
    }
    return null;
  }

  getStatus() {
    const addon = this._ensureAddon();
    if (!addon || typeof addon.getStatus !== "function") {
      return { available: false, portName: "Mac Deck Studio" };
    }
    try {
      return addon.getStatus();
    } catch (_e) {
      return { available: false, portName: "Mac Deck Studio" };
    }
  }

  sendCC({ channel = 1, cc = 1, value = 64 } = {}) {
    const addon = this._ensureAddon();
    const ch = clampMidi(channel, 1, 16, 1);
    const num = clampMidi(cc, 0, 127, 1);
    const val = clampMidi(value, 0, 127, 64);
    if (!addon || typeof addon.sendCC !== "function") {
      return { ok: false, warning: "CoreMIDI native helper not available on this platform" };
    }
    const ok = Boolean(addon.sendCC(ch, num, val));
    return ok
      ? { ok: true, label: `MIDI Ch${ch} CC${num} = ${val}` }
      : { ok: false, warning: "CoreMIDI sendCC failed" };
  }

  sendCCPercent({ channel = 1, cc = 1, percent = 50 } = {}) {
    const pct = Math.max(0, Math.min(100, Number(percent) || 0));
    const value = Math.round((pct / 100) * 127);
    return this.sendCC({ channel, cc, value });
  }

  sendNotePulse({ channel = 1, note = 60, velocity = 100, durationMs = 120 } = {}) {
    const addon = this._ensureAddon();
    const ch = clampMidi(channel, 1, 16, 1);
    const n = clampMidi(note, 0, 127, 60);
    const vel = clampMidi(velocity, 1, 127, 100);
    if (!addon || typeof addon.sendNote !== "function") {
      return { ok: false, warning: "CoreMIDI native helper not available on this platform" };
    }
    const ok = Boolean(addon.sendNote(ch, n, vel, true));
    if (ok) {
      const ms = Math.max(30, Math.min(1000, Number.parseInt(durationMs, 10) || 120));
      setTimeout(() => {
        try { addon.sendNote(ch, n, 0, false); } catch (_e) {}
      }, ms);
    }
    return ok
      ? { ok: true, label: `MIDI Ch${ch} Note ${n}` }
      : { ok: false, warning: "CoreMIDI sendNote failed" };
  }

  sendProgram({ channel = 1, program = 0 } = {}) {
    const addon = this._ensureAddon();
    const ch = clampMidi(channel, 1, 16, 1);
    const prog = clampMidi(program, 0, 127, 0);
    if (!addon || typeof addon.sendProgram !== "function") {
      return { ok: false, warning: "CoreMIDI native helper not available on this platform" };
    }
    const ok = Boolean(addon.sendProgram(ch, prog));
    return ok
      ? { ok: true, label: `MIDI Ch${ch} Program ${prog}` }
      : { ok: false, warning: "CoreMIDI sendProgram failed" };
  }
}

module.exports = {
  clampMidi,
  CoreMidiController
};
