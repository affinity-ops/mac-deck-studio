"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("events");
const fs = require("fs");
const os = require("os");
const path = require("path");

const {
  MacDeckBridgeServer,
  validateAndNormalizeConfig,
  extractJsonPath
} = require("../src/bridge-server");

function invokeHttp(bridge, { method = "GET", reqPath = "/", headers = {}, body = null, remoteAddress = "127.0.0.1" }) {
  return new Promise((resolve) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = reqPath;
    req.headers = {};
    for (const [k, v] of Object.entries(headers)) {
      req.headers[k.toLowerCase()] = v;
    }
    req.socket = { remoteAddress, encrypted: false };
    req.destroy = () => {};

    const resHeaders = {};
    let statusCode = 200;
    const chunks = [];
    const res = {
      headersSent: false,
      writeHead(code, hdrs = {}) {
        statusCode = code;
        res.headersSent = true;
        for (const [k, v] of Object.entries(hdrs)) {
          resHeaders[k.toLowerCase()] = v;
        }
      },
      end(chunk) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), "utf8"));
        resolve({
          status: statusCode,
          headers: resHeaders,
          body: Buffer.concat(chunks).toString("utf8")
        });
      }
    };

    bridge._handleHttpRequest(req, res);
    process.nextTick(() => {
      if (body !== null && body !== undefined) {
        req.emit("data", Buffer.isBuffer(body) ? body : Buffer.from(String(body), "utf8"));
      }
      req.emit("end");
    });
  });
}

function invokeUpgrade(bridge, { reqPath = "/ws", headers = {}, remoteAddress = "127.0.0.1" }) {
  const req = {
    url: reqPath,
    headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]))
  };
  const writes = [];
  let destroyed = false;
  const sock = new EventEmitter();
  sock.remoteAddress = remoteAddress;
  sock.write = (d) => writes.push(Buffer.isBuffer(d) ? d.toString("utf8") : String(d));
  sock.end = () => { destroyed = true; };
  sock.destroy = () => { destroyed = true; };

  bridge._handleUpgrade(req, sock);
  return { response: writes.join(""), destroyed };
}

describe("Config Validation, Wide Tiles, Sliders & Smart Webhooks", () => {
  it("validates colSpan: 2 wide tiles, sliders, addons, confirm flag, and bidirectional webhooks", () => {
    const cfg = validateAndNormalizeConfig({
      grid: { rows: 3, columns: 5, button_spacing: 12, button_radius: 22, button_background: true },
      default_page: "home",
      pages: {
        home: [
          {
            row: 0, col: 0, colSpan: 2, label: "Master Vol", color: "#16A34A",
            action: { type: "slider", target: "mac_volume", min: 0, max: 100 }
          },
          {
            row: 0, col: 2, label: "OBS Stream", color: "#DC2626", confirm: true,
            action: { type: "addon", addonId: "obs-studio", actionId: "toggle_stream", params: {} }
          },
          {
            row: 1, col: 0, label: "Check API", color: "#0F766E",
            action: {
              type: "webhook",
              method: "GET",
              url: "https://api.example.com/status",
              jsonPath: "data.state",
              targetSlotId: "api_state"
            }
          }
        ]
      }
    });
    assert.equal(cfg.pages.home[0].colSpan, 2);
    assert.equal(cfg.pages.home[0].action.type, "slider");
    assert.equal(cfg.pages.home[1].confirm, true);
    assert.equal(cfg.pages.home[1].action.type, "addon");
    assert.equal(cfg.pages.home[2].action.jsonPath, "data.state");
    assert.equal(cfg.pages.home[2].action.targetSlotId, "api_state");
  });

  it("rejects overlapping tiles when a 2x1 wide tile collides with the adjacent slot", () => {
    assert.throws(() => validateAndNormalizeConfig({
      grid: { rows: 3, columns: 5 },
      default_page: "home",
      pages: {
        home: [
          { row: 0, col: 0, colSpan: 2, label: "Wide", color: "#16A34A", action: { type: "page", page: "home" } },
          { row: 0, col: 1, label: "Overlap", color: "#16A34A", action: { type: "page", page: "home" } }
        ]
      }
    }));
  });

  it("safely extracts nested JSONPath values and blocks prototype pollution keys", () => {
    const sample = { data: { metrics: [{ temp: 22.5 }] } };
    assert.equal(extractJsonPath(sample, "data.metrics[0].temp"), 22.5);
    assert.equal(extractJsonPath(sample, "__proto__.polluted"), undefined);
    assert.equal(extractJsonPath(sample, "constructor.prototype"), undefined);
  });
});

describe("Built-in Web / PWA Client & Session Security", () => {
  let tmpDir;
  let bridge;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mds-web-sec-"));
    bridge = new MacDeckBridgeServer({
      dataDir: tmpDir,
      renderScriptPath: path.join(__dirname, "..", "assets", "render_tiles.js"),
      defaultConfigPath: null
    });
  });

  after(async () => {
    if (bridge) await bridge.stop();
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("serves Web PWA client with strict CSP, X-Frame-Options: DENY, nosniff, and no-store", async () => {
    const res = await invokeHttp(bridge, { reqPath: "/" });
    assert.equal(res.status, 200);
    assert.ok(res.body.includes("Mac Deck"));
    assert.equal(res.headers["x-frame-options"], "DENY");
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.equal(res.headers["cache-control"], "no-store");
    assert.ok(String(res.headers["content-security-policy"] || "").includes("frame-ancestors 'none'"));

    const manifest = await invokeHttp(bridge, { reqPath: "/manifest.webmanifest" });
    assert.equal(manifest.status, 200);
    assert.ok(manifest.body.includes("standalone"));
  });

  it("enforces 6-digit PIN pairing, HttpOnly cookie sessions, CSRF logout, and fails closed on unauthenticated /ws", async () => {
    // 1. Wrong PIN -> 401
    const badPair = await invokeHttp(bridge, {
      method: "POST",
      reqPath: "/auth/pair",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: "000000", deviceName: "Test iPad" })
    });
    assert.equal(badPair.status, 401);

    // 2. Unauthenticated /ws upgrade -> 401 fail-closed
    const wsReject = invokeUpgrade(bridge, {
      reqPath: "/ws",
      headers: { "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==" }
    });
    assert.ok(wsReject.response.includes("401 Unauthorized"));
    assert.equal(wsReject.destroyed, true);

    // 3. Correct PIN -> 200 + HttpOnly; SameSite=Strict cookie + CSRF token
    const info = bridge.getWebPairingInfo();
    const okPair = await invokeHttp(bridge, {
      method: "POST",
      reqPath: "/auth/pair",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: info.pin, deviceName: "Test iPad" })
    });
    assert.equal(okPair.status, 200);
    const setCookie = okPair.headers["set-cookie"];
    assert.ok(setCookie && setCookie.includes("HttpOnly") && setCookie.includes("SameSite=Strict"));
    const cookiePair = setCookie.split(";")[0];
    const pairJson = JSON.parse(okPair.body);
    assert.ok(pairJson.csrfToken && pairJson.csrfToken.length >= 32);

    // 4. Authenticated /ws upgrade -> 101 Switching Protocols
    const wsOk = invokeUpgrade(bridge, {
      reqPath: "/ws",
      headers: {
        Cookie: cookiePair,
        "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ=="
      }
    });
    assert.ok(wsOk.response.includes("101 Switching Protocols"));

    // 5. Logout without CSRF token -> 403
    const badLogout = await invokeHttp(bridge, {
      method: "POST",
      reqPath: "/auth/logout",
      headers: { Cookie: cookiePair }
    });
    assert.equal(badLogout.status, 403);

    // 6. Logout with valid CSRF token -> 200
    const okLogout = await invokeHttp(bridge, {
      method: "POST",
      reqPath: "/auth/logout",
      headers: { Cookie: cookiePair, "X-CSRF-Token": pairJson.csrfToken }
    });
    assert.equal(okLogout.status, 200);

    // 7. Session is now invalidated
    const postLogout = await invokeHttp(bridge, {
      reqPath: "/auth/session",
      headers: { Cookie: cookiePair }
    });
    assert.equal(JSON.parse(postLogout.body).authenticated, false);
  });
});
