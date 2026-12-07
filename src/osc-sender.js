"use strict";

const dgram = require("dgram");
const net = require("net");

const OSC_ADDR_RE = /^\/[a-zA-Z0-9._/:*?\-[\]{}#,-]{1,127}$/;

function pad4(buf) {
  const rem = buf.length % 4;
  if (rem === 0) return buf;
  return Buffer.concat([buf, Buffer.alloc(4 - rem, 0)]);
}

function encodeOscString(str) {
  const clean = String(str || "").replace(/\0/g, "");
  const raw = Buffer.from(clean + "\0", "utf8");
  return pad4(raw);
}

/**
 * Encodes a single OSC 1.0 message packet.
 * Supports number (float32 or int32), string, and boolean arguments.
 */
function encodeOscPacket(address, args = []) {
  const addr = String(address || "").trim();
  if (!OSC_ADDR_RE.test(addr)) {
    throw new Error("Invalid OSC address (must start with /)");
  }
  const list = Array.isArray(args) ? args.slice(0, 16) : [];
  let typeTags = ",";
  const argBuffers = [];

  for (const item of list) {
    if (typeof item === "boolean") {
      typeTags += item ? "T" : "F";
    } else if (typeof item === "number" && Number.isFinite(item)) {
      if (Number.isInteger(item) && item >= -2147483648 && item <= 2147483647 && !Object.is(item, -0)) {
        typeTags += "i";
        const b = Buffer.alloc(4);
        b.writeInt32BE(item, 0);
        argBuffers.push(b);
      } else {
        typeTags += "f";
        const b = Buffer.alloc(4);
        b.writeFloatBE(item, 0);
        argBuffers.push(b);
      }
    } else if (typeof item === "string") {
      typeTags += "s";
      argBuffers.push(encodeOscString(item.slice(0, 256)));
    } else if (item && typeof item === "object" && item.type === "f" && Number.isFinite(Number(item.value))) {
      typeTags += "f";
      const b = Buffer.alloc(4);
      b.writeFloatBE(Number(item.value), 0);
      argBuffers.push(b);
    } else if (item && typeof item === "object" && item.type === "i" && Number.isFinite(Number(item.value))) {
      typeTags += "i";
      const b = Buffer.alloc(4);
      b.writeInt32BE(Math.trunc(Number(item.value)), 0);
      argBuffers.push(b);
    }
  }

  return Buffer.concat([encodeOscString(addr), encodeOscString(typeTags), ...argBuffers]);
}

function isAllowedOscHost(host) {
  const h = String(host || "").trim().toLowerCase();
  if (!h || h.length > 128) return false;
  if (h === "localhost" || h === "127.0.0.1" || h === "::1") return true;
  if (h.endsWith(".local") && /^[a-z0-9.-]+$/.test(h)) return true;
  if (net.isIPv4(h)) {
    // Allow private LAN ranges only (block public Internet UDP amplification)
    const parts = h.split(".").map((n) => Number.parseInt(n, 10));
    if (parts[0] === 10) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 127) return true;
    return false;
  }
  return false;
}

function parseOscArgString(raw) {
  const text = String(raw || "").trim();
  if (!text) return [];
  const parts = text.split(",").map((s) => s.trim()).filter((s) => s.length > 0);
  return parts.map((p) => {
    if (p === "true") return true;
    if (p === "false") return false;
    if (/^-?\d+$/.test(p)) return Number.parseInt(p, 10);
    if (/^-?\d+\.\d+$/.test(p)) return { type: "f", value: Number.parseFloat(p) };
    return p;
  });
}

function sendOscMessage({ host = "127.0.0.1", port = 8000, address, args = [] }) {
  return new Promise((resolve) => {
    const cleanHost = String(host || "127.0.0.1").trim();
    const cleanPort = Number.parseInt(port, 10);
    if (!isAllowedOscHost(cleanHost)) {
      resolve({ ok: false, warning: "OSC host must be localhost, .local, or a private LAN IP" });
      return;
    }
    if (!(cleanPort >= 1 && cleanPort <= 65535)) {
      resolve({ ok: false, warning: "OSC port must be between 1 and 65535" });
      return;
    }
    let packet;
    try {
      packet = encodeOscPacket(address, args);
    } catch (err) {
      resolve({ ok: false, warning: err.message || "Invalid OSC packet" });
      return;
    }

    const sock = dgram.createSocket("udp4");
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      try { sock.close(); } catch (_e) {}
      resolve(result);
    };

    sock.on("error", () => finish({ ok: false, warning: `OSC UDP send failed to ${cleanHost}:${cleanPort}` }));
    sock.send(packet, 0, packet.length, cleanPort, cleanHost, (err) => {
      if (err) {
        finish({ ok: false, warning: `OSC send error: ${err.code || err.message}` });
      } else {
        finish({ ok: true, bytes: packet.length, label: `OSC ${address} -> ${cleanHost}:${cleanPort}` });
      }
    });
  });
}

module.exports = {
  OSC_ADDR_RE,
  encodeOscString,
  encodeOscPacket,
  isAllowedOscHost,
  parseOscArgString,
  sendOscMessage
};
