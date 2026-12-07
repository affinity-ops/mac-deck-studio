"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { AddonManager, BUILTIN_ADDONS, validateUserAddonManifest } = require("../src/addon-manager");
const { encodeOscPacket, isAllowedOscHost, parseOscArgString } = require("../src/osc-sender");

describe("AddonManager & Built-in Packs", () => {
  it("exposes all 9 built-in Adobe, OBS, HA, macOS Tricks, Comms & OSC packs", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mds-addon-test-"));
    try {
      const mgr = new AddonManager(tmp);
      const list = mgr.listAddons();
      assert.ok(list.length >= 9);
      const ids = new Set(list.map((a) => a.id));
      for (const expected of [
        "adobe-photoshop",
        "adobe-premiere",
        "adobe-illustrator",
        "adobe-lightroom",
        "obs-studio",
        "home-assistant",
        "mac-pro-tricks",
        "comms-meetings",
        "osc-audio"
      ]) {
        assert.ok(ids.has(expected), `missing built-in addon: ${expected}`);
      }
      mgr.stop();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("builds a valid auto-switching Photoshop Page Pack for 3x5 grid", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mds-pack-test-"));
    try {
      const mgr = new AddonManager(tmp);
      const pack = mgr.buildPagePack("adobe-photoshop", { rows: 3, columns: 5 });
      assert.equal(pack.pageName, "photoshop");
      assert.ok(pack.autoSwitchApps.some((a) => a.includes("Photoshop")));
      assert.equal(pack.buttons.length, 15);
      // Last two slots are Home and Pages
      const last = pack.buttons[pack.buttons.length - 1];
      assert.equal(last.action.type, "page");
      assert.equal(last.action.page, "__pages__");
      mgr.stop();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("imports, persists, exports, and deletes safe community .addon.json packs", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mds-community-test-"));
    try {
      const mgr = new AddonManager(tmp);
      const imported = mgr.importUserAddon({
        id: "figma-custom",
        name: "Figma Pro Pack",
        author: "Patrick Matthews",
        category: "Design",
        autoSwitchApps: ["Figma"],
        actions: [
          { id: "frame", label: "Frame Tool", driver: "hotkey", key: "f", modifiers: [] },
          { id: "export_menu", label: "Export All", driver: "menu_click", appName: "Figma", menuPath: ["File", "Export..."] }
        ]
      });
      assert.equal(imported.id, "figma-custom");
      assert.equal(imported.builtIn, false);
      assert.ok(mgr.getAddon("figma-custom"));

      // Reload from disk to verify persistence
      const mgr2 = new AddonManager(tmp);
      assert.ok(mgr2.getAddon("figma-custom"));
      const exported = mgr2.exportAddon("figma-custom");
      assert.equal(exported.schemaVersion, 1);
      assert.equal(exported.actions.length, 2);

      assert.equal(mgr2.deleteUserAddon("figma-custom"), true);
      assert.equal(mgr2.getAddon("figma-custom"), null);
      mgr.stop();
      mgr2.stop();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("rejects unsafe drivers, path traversal IDs, and overwriting built-in addons", () => {
    assert.throws(() => validateUserAddonManifest({
      id: "../evil",
      name: "Bad",
      actions: [{ id: "a1", label: "A", driver: "hotkey", key: "a", modifiers: [] }]
    }));
    assert.throws(() => validateUserAddonManifest({
      id: "adobe-photoshop",
      name: "Spoof",
      actions: [{ id: "a1", label: "A", driver: "hotkey", key: "a", modifiers: [] }]
    }));
    assert.throws(() => validateUserAddonManifest({
      id: "shell-attempt",
      name: "Shell",
      actions: [{ id: "a1", label: "Run", driver: "exec_shell", command: "rm -rf /" }]
    }));
  });
});

describe("OSC 1.0 Binary Packet Encoder", () => {
  it("encodes 4-byte aligned OSC address, type tags, int32, float32, and string", () => {
    const pkt = encodeOscPacket("/live/play", [1, { type: "f", value: 0.5 }, "go"]);
    assert.equal(pkt.length % 4, 0);
    assert.ok(pkt.subarray(0, 10).toString("utf8") === "/live/play");
    assert.ok(pkt.includes(Buffer.from(",ifs\0")));
  });

  it("parses comma-separated OSC arguments and blocks public internet hosts", () => {
    const args = parseOscArgString("1, 0.75, true, sceneA");
    assert.equal(args[0], 1);
    assert.deepEqual(args[1], { type: "f", value: 0.75 });
    assert.equal(args[2], true);
    assert.equal(args[3], "sceneA");

    assert.equal(isAllowedOscHost("127.0.0.1"), true);
    assert.equal(isAllowedOscHost("192.168.1.44"), true);
    assert.equal(isAllowedOscHost("mixer.local"), true);
    assert.equal(isAllowedOscHost("8.8.8.8"), false);
  });
});
