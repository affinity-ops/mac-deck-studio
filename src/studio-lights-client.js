"use strict";

const http = require("http");
const net = require("net");

const HUE_USER_RE = /^[a-zA-Z0-9_-]{8,128}$/;

function isPrivateLanHost(host) {
  const h = String(host || "").trim().toLowerCase();
  if (!h || h.length > 128) return false;
  if (h === "localhost" || h === "127.0.0.1") return true;
  if (h.endsWith(".local") && /^[a-z0-9.-]+$/.test(h)) return true;
  if (net.isIPv4(h)) {
    const p = h.split(".").map((n) => Number.parseInt(n, 10));
    if (p[0] === 10 || p[0] === 127) return true;
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
    if (p[0] === 192 && p[1] === 168) return true;
  }
  return false;
}

function lanJsonRequest({ host, port = 80, method = "GET", reqPath = "/", body = null, timeoutMs = 3500 }) {
  return new Promise((resolve) => {
    const cleanHost = String(host || "").trim();
    if (!isPrivateLanHost(cleanHost)) {
      resolve({ ok: false, status: 0, error: "Studio light host must be a private LAN IP or .local hostname" });
      return;
    }
    const cleanPort = Number.parseInt(port, 10) || 80;
    if (!(cleanPort >= 1 && cleanPort <= 65535)) {
      resolve({ ok: false, status: 0, error: "Invalid port" });
      return;
    }
    const payload = body !== null ? Buffer.from(JSON.stringify(body), "utf8") : null;
    const headers = { Accept: "application/json" };
    if (payload) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = String(payload.length);
    }

    const req = http.request(
      { hostname: cleanHost, port: cleanPort, path: reqPath, method, headers, timeout: timeoutMs },
      (res) => {
        const chunks = [];
        let total = 0;
        res.on("data", (c) => {
          total += c.length;
          if (total <= 128 * 1024) chunks.push(c);
        });
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let data = null;
          try { data = text ? JSON.parse(text) : null; } catch (_e) { data = text; }
          const ok = res.statusCode >= 200 && res.statusCode < 300;
          resolve({ ok, status: res.statusCode || 0, data, error: ok ? null : `HTTP ${res.statusCode}` });
        });
      }
    );
    req.on("timeout", () => {
      req.destroy();
      resolve({ ok: false, status: 0, error: `Timed out connecting to ${cleanHost}:${cleanPort}` });
    });
    req.on("error", () => {
      resolve({ ok: false, status: 0, error: `Cannot reach ${cleanHost}:${cleanPort}` });
    });
    if (payload) req.write(payload);
    req.end();
  });
}

function kelvinToElgatoMired(kelvin) {
  const k = Math.max(2900, Math.min(7000, Number(kelvin) || 4500));
  return Math.max(143, Math.min(344, Math.round(1000000 / k)));
}

function elgatoMiredToKelvin(mired) {
  const m = Math.max(143, Math.min(344, Number(mired) || 222));
  return Math.round(1000000 / m / 50) * 50;
}

class StudioLightsClient {
  constructor() {
    this.elgatoHost = "";
    this.elgatoPort = 9123;
    this.wledHost = "";
    this.hueHost = "";
    this.hueUser = "";
    this.elgatoState = { online: false, on: false, brightness: 50, temperature: 222 };
    this.wledState = { online: false, on: false, brightness: 128 };
  }

  configure({ elgatoHost = "", elgatoPort = 9123, wledHost = "", hueHost = "", hueUser = "" } = {}) {
    this.elgatoHost = String(elgatoHost || "").trim();
    this.elgatoPort = Number.parseInt(elgatoPort, 10) || 9123;
    this.wledHost = String(wledHost || "").trim();
    this.hueHost = String(hueHost || "").trim();
    this.hueUser = String(hueUser || "").trim();
  }

  // --- Elgato Key Light / Key Light Air / Ring Light ---
  async getElgatoState(overrideHost = "") {
    const host = String(overrideHost || this.elgatoHost).trim();
    if (!host) return { ok: false, error: "Set Elgato Key Light IP in Addons -> Lights, MIDI & Focus" };
    const res = await lanJsonRequest({ host, port: this.elgatoPort, method: "GET", reqPath: "/elgato/lights" });
    if (!res.ok || !res.data || !Array.isArray(res.data.lights) || !res.data.lights[0]) {
      this.elgatoState.online = false;
      return { ok: false, error: res.error || "Invalid Elgato response" };
    }
    const l = res.data.lights[0];
    this.elgatoState = {
      online: true,
      on: Boolean(l.on),
      brightness: Number(l.brightness) || 0,
      temperature: Number(l.temperature) || 222
    };
    return { ok: true, state: { ...this.elgatoState, kelvin: elgatoMiredToKelvin(this.elgatoState.temperature) } };
  }

  async setElgato({ on, brightness, kelvin, host: overrideHost = "" } = {}) {
    const host = String(overrideHost || this.elgatoHost).trim();
    if (!host) return { ok: false, error: "Set Elgato Key Light IP in Addons -> Lights, MIDI & Focus" };
    const patch = {};
    if (typeof on === "boolean") patch.on = on ? 1 : 0;
    if (brightness !== undefined) patch.brightness = Math.max(0, Math.min(100, Math.round(Number(brightness))));
    if (kelvin !== undefined) patch.temperature = kelvinToElgatoMired(kelvin);
    const res = await lanJsonRequest({
      host,
      port: this.elgatoPort,
      method: "PUT",
      reqPath: "/elgato/lights",
      body: { numberOfLights: 1, lights: [patch] }
    });
    if (!res.ok) return { ok: false, error: res.error || "Elgato update failed" };
    const l = res.data && Array.isArray(res.data.lights) && res.data.lights[0] ? res.data.lights[0] : patch;
    this.elgatoState = {
      online: true,
      on: l.on !== undefined ? Boolean(l.on) : this.elgatoState.on,
      brightness: l.brightness !== undefined ? Number(l.brightness) : this.elgatoState.brightness,
      temperature: l.temperature !== undefined ? Number(l.temperature) : this.elgatoState.temperature
    };
    return { ok: true, label: `Key Light ${this.elgatoState.on ? `${this.elgatoState.brightness}%` : "OFF"}` };
  }

  async toggleElgato(overrideHost = "") {
    const cur = await this.getElgatoState(overrideHost);
    if (!cur.ok) return cur;
    return this.setElgato({ on: !cur.state.on, host: overrideHost });
  }

  // --- WLED LED Strips ---
  async setWled({ on, brightnessPct, preset, hexColor, host: overrideHost = "" } = {}) {
    const host = String(overrideHost || this.wledHost).trim();
    if (!host) return { ok: false, error: "Set WLED Strip IP in Addons -> Lights, MIDI & Focus" };
    const body = {};
    if (typeof on === "boolean") body.on = on;
    if (brightnessPct !== undefined) {
      const pct = Math.max(0, Math.min(100, Number(brightnessPct) || 0));
      body.bri = Math.round((pct / 100) * 255);
      if (pct > 0 && body.on === undefined) body.on = true;
    }
    if (preset !== undefined && preset !== "") {
      const ps = Number.parseInt(preset, 10);
      if (ps >= 1 && ps <= 250) body.ps = ps;
    }
    if (typeof hexColor === "string" && /^#?[0-9A-Fa-f]{6}$/.test(hexColor.trim())) {
      const clean = hexColor.trim().replace(/^#/, "");
      const r = Number.parseInt(clean.slice(0, 2), 16);
      const g = Number.parseInt(clean.slice(2, 4), 16);
      const b = Number.parseInt(clean.slice(4, 6), 16);
      body.seg = [{ col: [[r, g, b]] }];
      if (body.on === undefined) body.on = true;
    }
    const res = await lanJsonRequest({ host, port: 80, method: "POST", reqPath: "/json/state", body });
    if (!res.ok) return { ok: false, error: res.error || "WLED update failed" };
    this.wledState.online = true;
    if (typeof body.on === "boolean") this.wledState.on = body.on;
    return { ok: true, label: preset ? `WLED Preset ${preset}` : (body.on === false ? "WLED OFF" : "WLED Updated") };
  }

  async toggleWled(overrideHost = "") {
    const host = String(overrideHost || this.wledHost).trim();
    if (!host) return { ok: false, error: "Set WLED Strip IP in Addons -> Lights, MIDI & Focus" };
    const res = await lanJsonRequest({ host, port: 80, method: "POST", reqPath: "/json/state", body: { on: "t" } });
    if (!res.ok) return { ok: false, error: res.error || "WLED toggle failed" };
    this.wledState.online = true;
    return { ok: true, label: "WLED Toggled" };
  }

  // --- Philips Hue Local Bridge ---
  async setHueLight({ lightId = 1, on, brightnessPct, host: overrideHost = "", user: overrideUser = "" } = {}) {
    const host = String(overrideHost || this.hueHost).trim();
    const user = String(overrideUser || this.hueUser).trim();
    const id = Number.parseInt(lightId, 10);
    if (!host || !user) return { ok: false, error: "Set Philips Hue Bridge IP & API username in Addons" };
    if (!HUE_USER_RE.test(user)) return { ok: false, error: "Invalid Philips Hue API username format" };
    if (!(id >= 1 && id <= 99)) return { ok: false, error: "Hue light ID must be 1..99" };

    let targetOn = on;
    if (targetOn === undefined) {
      const getRes = await lanJsonRequest({ host, port: 80, method: "GET", reqPath: `/api/${encodeURIComponent(user)}/lights/${id}` });
      if (!getRes.ok || !getRes.data || !getRes.data.state) {
        return { ok: false, error: getRes.error || "Could not read Hue light state" };
      }
      targetOn = !Boolean(getRes.data.state.on);
    }
    const body = { on: Boolean(targetOn) };
    if (brightnessPct !== undefined) {
      body.bri = Math.max(1, Math.min(254, Math.round((Math.max(0, Math.min(100, Number(brightnessPct))) / 100) * 254)));
    }
    const putRes = await lanJsonRequest({
      host,
      port: 80,
      method: "PUT",
      reqPath: `/api/${encodeURIComponent(user)}/lights/${id}/state`,
      body
    });
    if (!putRes.ok) return { ok: false, error: putRes.error || "Hue update failed" };
    return { ok: true, label: `Hue Light ${id}: ${body.on ? "ON" : "OFF"}` };
  }
}

module.exports = {
  isPrivateLanHost,
  kelvinToElgatoMired,
  elgatoMiredToKelvin,
  StudioLightsClient
};
