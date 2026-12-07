"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const { encodeQrMatrix } = require("../src/qr-svg");
const { computeObsAuth, isAllowedObsHost, encodeClientTextFrame } = require("../src/obs-client");
const { validateHaBaseUrl } = require("../src/home-assistant-client");

describe("Zero-Dependency ISO QR Matrix Encoder", () => {
  it("generates a valid Version 2 QR matrix for a LAN URL with intact finder patterns", () => {
    const qr = encodeQrMatrix("http://192.168.1.50:8191/");
    assert.equal(qr.version, 2);
    assert.equal(qr.size, 25);
    assert.equal(qr.modules.length, 25);
    assert.equal(qr.modules[0].length, 25);
    // Top-left 7x7 finder center (3,3) must be dark, outer corners (0,0) dark, ring (1,1) light
    assert.equal(qr.modules[0][0], true);
    assert.equal(qr.modules[1][1], false);
    assert.equal(qr.modules[3][3], true);
    // Top-right finder center (3, size-4) dark
    assert.equal(qr.modules[3][qr.size - 4], true);
    // Bottom-left finder center (size-4, 3) dark
    assert.equal(qr.modules[qr.size - 4][3], true);
  });

  it("rejects payloads larger than Version 6 EC-M capacity", () => {
    assert.throws(() => encodeQrMatrix("a".repeat(200)));
  });
});

describe("OBS Studio v5 & Home Assistant Security Guards", () => {
  it("computes deterministic OBS WebSocket v5 SHA-256 auth string", () => {
    const auth = computeObsAuth("supersecret", "testsalt", "testchallenge");
    assert.equal(typeof auth, "string");
    assert.equal(Buffer.from(auth, "base64").length, 32);
  });

  it("restricts OBS host to loopback, .local, or private RFC1918 LAN", () => {
    assert.equal(isAllowedObsHost("127.0.0.1"), true);
    assert.equal(isAllowedObsHost("192.168.0.22"), true);
    assert.equal(isAllowedObsHost("studio-mac.local"), true);
    assert.equal(isAllowedObsHost("1.1.1.1"), false);
  });

  it("masks client WebSocket frames per RFC 6455", () => {
    const frame = encodeClientTextFrame('{"op":1}');
    assert.equal(frame[0], 0x81);
    assert.equal((frame[1] & 0x80) !== 0, true);
  });

  it("blocks cloud metadata SSRF targets in Home Assistant Base URL", () => {
    assert.equal(validateHaBaseUrl("http://homeassistant.local:8123/"), "http://homeassistant.local:8123");
    assert.equal(validateHaBaseUrl("http://169.254.169.254/latest/meta-data"), null);
    assert.equal(validateHaBaseUrl("http://metadata.google.internal/"), null);
    assert.equal(validateHaBaseUrl("ftp://192.168.1.10"), null);
  });
});
