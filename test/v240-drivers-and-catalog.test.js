"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { AddonManager, validateUserAddonManifest } = require("../src/addon-manager");
const { isPrivateLanHost, kelvinToElgatoMired, elgatoMiredToKelvin } = require("../src/studio-lights-client");
const { clampMidi } = require("../src/midi-sender");
const { PomodoroEngine } = require("../src/pomodoro-engine");
const { PackCatalogService, PACK_FILE_RE } = require("../src/pack-catalog");
const { validateAndNormalizeConfig } = require("../src/bridge-server");

describe("Hosted Pack Library (packs/catalog.json & 12 .addon.json Packs)", () => {
  it("validates every single hosted pack in packs/catalog.json through validateUserAddonManifest", () => {
    const packsDir = path.join(__dirname, "..", "packs");
    const catalog = JSON.parse(fs.readFileSync(path.join(packsDir, "catalog.json"), "utf8"));
    assert.ok(Array.isArray(catalog.packs));
    assert.equal(catalog.packs.length, 12);

    for (const entry of catalog.packs) {
      assert.ok(PACK_FILE_RE.test(entry.file), `Invalid pack filename: ${entry.file}`);
      const fullPath = path.join(packsDir, entry.file);
      assert.ok(fs.existsSync(fullPath), `Missing pack file: ${entry.file}`);
      const raw = JSON.parse(fs.readFileSync(fullPath, "utf8"));
      const clean = validateUserAddonManifest(raw);
      assert.equal(clean.id, entry.id);
      assert.ok(clean.actions.length >= 8, `Expected >=8 actions in ${entry.id}`);
    }
  });

  it("loads bundled catalog offline and blocks path traversal pack filenames", async () => {
    const svc = new PackCatalogService(path.join(__dirname, "..", "packs"));
    const local = svc._readLocalCatalog();
    assert.ok(local && local.packs.length === 12);
    await assert.rejects(() => svc.fetchPackManifest("../../etc/passwd"));
    await assert.rejects(() => svc.fetchPackManifest("evil.js"));
  });

  it("exposes all 12 built-in packs including Studio Lights, CoreMIDI & Pomodoro", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mds-v240-"));
    try {
      const mgr = new AddonManager(tmp);
      const ids = new Set(mgr.listAddons().map((a) => a.id));
      assert.ok(ids.has("studio-lights"));
      assert.ok(ids.has("core-midi"));
      assert.ok(ids.has("pomodoro-focus"));
      assert.ok(mgr.listAddons().length >= 12);
      mgr.stop();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("Studio Lights, CoreMIDI & Pomodoro Drivers", () => {
  it("enforces private LAN hosts for Studio Lights and converts Kelvin <-> Elgato mireds", () => {
    assert.equal(isPrivateLanHost("192.168.1.40"), true);
    assert.equal(isPrivateLanHost("wled.local"), true);
    assert.equal(isPrivateLanHost("10.0.0.12"), true);
    assert.equal(isPrivateLanHost("8.8.8.8"), false);
    assert.equal(isPrivateLanHost("169.254.169.254"), false);

    const warm = kelvinToElgatoMired(2900);
    const cool = kelvinToElgatoMired(7000);
    assert.ok(warm >= 330 && warm <= 344);
    assert.ok(cool >= 143 && cool <= 150);
    assert.equal(elgatoMiredToKelvin(200), 5000);
  });

  it("clamps MIDI values safely and validates new slider targets in deck config", () => {
    assert.equal(clampMidi(999, 0, 127, 0), 127);
    assert.equal(clampMidi(-5, 1, 16, 1), 1);

    const cfg = validateAndNormalizeConfig({
      grid: { rows: 3, columns: 5 },
      default_page: "home",
      pages: {
        home: [
          { row: 0, col: 0, colSpan: 2, label: "Key Light", color: "#D97706", action: { type: "slider", target: "elgato_brightness", min: 0, max: 100 } },
          { row: 0, col: 2, label: "MIDI Fader", color: "#5B4CE2", action: { type: "slider", target: "midi_cc", channel: 2, cc: 74, min: 0, max: 100 } },
          { row: 1, col: 0, label: "Focus", color: "#DC2626", action: { type: "live", widget: "pomodoro_status" } }
        ]
      }
    });
    assert.equal(cfg.pages.home[0].action.target, "elgato_brightness");
    assert.equal(cfg.pages.home[1].action.channel, 2);
    assert.equal(cfg.pages.home[1].action.cc, 74);
    assert.equal(cfg.pages.home[2].action.widget, "pomodoro_status");
  });

  it("manages Pomodoro focus/pause/reset and auto-Caffeine hooks cleanly", () => {
    const caffeineCalls = [];
    const announces = [];
    const pomo = new PomodoroEngine({
      onCaffeine: (v) => caffeineCalls.push(v),
      onAnnounce: (m) => announces.push(m)
    });
    pomo.start("focus", 25);
    assert.equal(pomo.getState().mode, "focus");
    assert.equal(pomo.getState().running, true);
    assert.equal(pomo.getState().formatted, "25:00");
    assert.deepEqual(caffeineCalls, [true]);
    assert.equal(announces.length, 1);

    pomo.togglePause();
    assert.equal(pomo.getState().running, false);

    pomo.reset();
    assert.equal(pomo.getState().mode, "idle");
    assert.deepEqual(caffeineCalls, [true, false]);
    pomo.stop();
  });
});
