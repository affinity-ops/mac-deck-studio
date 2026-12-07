"use strict";

const http = require("http");
const https = require("https");
const { URL } = require("url");

const HA_ENTITY_RE = /^[a-z0-9_]{1,32}\.[a-z0-9_]{1,64}$/;
const HA_DOMAIN_RE = /^[a-z0-9_]{1,32}$/;
const HA_SERVICE_RE = /^[a-z0-9_]{1,48}$/;

function validateHaBaseUrl(raw) {
  try {
    const u = new URL(String(raw || "").trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (u.username || u.password) return null;
    const host = (u.hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
    if (!host) return null;
    // Block cloud metadata endpoints (SSRF guard)
    if (host === "169.254.169.254" || host === "metadata.google.internal" || host === "fd00:ec2::254") {
      return null;
    }
    return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, "")}`;
  } catch (_e) {
    return null;
  }
}

class HomeAssistantClient {
  constructor() {
    this.baseUrl = "";
    this.token = "";
    this.entityCache = new Map();
  }

  configure({ baseUrl, token } = {}) {
    const clean = baseUrl ? validateHaBaseUrl(baseUrl) : "";
    this.baseUrl = clean || "";
    this.token = typeof token === "string" ? token.trim().slice(0, 512) : "";
  }

  isConfigured() {
    return Boolean(this.baseUrl && this.token);
  }

  _request(method, apiPath, bodyObj = null, timeoutMs = 4500) {
    return new Promise((resolve) => {
      if (!this.isConfigured()) {
        resolve({ ok: false, status: 0, error: "Home Assistant URL or Access Token not configured" });
        return;
      }
      let target;
      try {
        target = new URL(this.baseUrl + apiPath);
      } catch (_e) {
        resolve({ ok: false, status: 0, error: "Invalid Home Assistant URL" });
        return;
      }
      const isHttps = target.protocol === "https:";
      const transport = isHttps ? https : http;
      const payload = bodyObj ? Buffer.from(JSON.stringify(bodyObj), "utf8") : null;
      const headers = {
        Authorization: `Bearer ${this.token}`,
        Accept: "application/json"
      };
      if (payload) {
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] = String(payload.length);
      }

      const req = transport.request(
        {
          protocol: target.protocol,
          hostname: target.hostname,
          port: target.port || (isHttps ? 443 : 80),
          path: target.pathname + target.search,
          method,
          headers,
          timeout: timeoutMs
        },
        (res) => {
          const chunks = [];
          let total = 0;
          res.on("data", (chunk) => {
            total += chunk.length;
            if (total <= 512 * 1024) chunks.push(chunk);
          });
          res.on("end", () => {
            const raw = Buffer.concat(chunks).toString("utf8");
            let data = null;
            try { data = raw ? JSON.parse(raw) : null; } catch (_e) { data = raw; }
            const ok = res.statusCode >= 200 && res.statusCode < 300;
            resolve({
              ok,
              status: res.statusCode || 0,
              data,
              error: ok ? null : `Home Assistant HTTP ${res.statusCode}`
            });
          });
        }
      );

      req.on("timeout", () => {
        req.destroy();
        resolve({ ok: false, status: 0, error: "Home Assistant request timed out" });
      });
      req.on("error", () => {
        resolve({ ok: false, status: 0, error: "Unable to reach Home Assistant" });
      });

      if (payload) req.write(payload);
      req.end();
    });
  }

  async testConnection() {
    const res = await this._request("GET", "/api/");
    if (!res.ok) return { ok: false, error: res.error || "Connection failed" };
    return { ok: true, message: (res.data && res.data.message) || "API running." };
  }

  async getState(entityId) {
    const clean = String(entityId || "").trim().toLowerCase();
    if (!HA_ENTITY_RE.test(clean)) {
      return { ok: false, error: "Invalid Home Assistant entity ID (e.g. light.desk_lamp)" };
    }
    const res = await this._request("GET", `/api/states/${encodeURIComponent(clean)}`);
    if (!res.ok || !res.data || typeof res.data !== "object") {
      return { ok: false, error: res.error || "Failed to read entity state" };
    }
    const stateObj = {
      entityId: clean,
      state: String(res.data.state || "unknown"),
      friendlyName: String((res.data.attributes && res.data.attributes.friendly_name) || clean),
      unit: String((res.data.attributes && res.data.attributes.unit_of_measurement) || ""),
      brightness: res.data.attributes && typeof res.data.attributes.brightness === "number"
        ? Math.round((res.data.attributes.brightness / 255) * 100)
        : null,
      updatedAt: Date.now()
    };
    this.entityCache.set(clean, stateObj);
    return { ok: true, entity: stateObj };
  }

  async listEntities(limit = 80) {
    const res = await this._request("GET", "/api/states", null, 6000);
    if (!res.ok || !Array.isArray(res.data)) {
      return { ok: false, entities: [], error: res.error || "Failed to list entities" };
    }
    const allowedDomains = new Set(["light", "switch", "scene", "script", "automation", "fan", "media_player", "sensor", "climate", "input_boolean"]);
    const entities = [];
    for (const item of res.data) {
      if (!item || typeof item.entity_id !== "string") continue;
      const domain = item.entity_id.split(".")[0];
      if (!allowedDomains.has(domain)) continue;
      entities.push({
        entityId: item.entity_id,
        domain,
        state: String(item.state || ""),
        friendlyName: String((item.attributes && item.attributes.friendly_name) || item.entity_id)
      });
      if (entities.length >= limit) break;
    }
    return { ok: true, entities };
  }

  async callService(domain, service, serviceData = {}) {
    const cleanDomain = String(domain || "").trim().toLowerCase();
    const cleanService = String(service || "").trim().toLowerCase();
    if (!HA_DOMAIN_RE.test(cleanDomain) || !HA_SERVICE_RE.test(cleanService)) {
      return { ok: false, error: "Invalid Home Assistant domain or service" };
    }
    const cleanBody = {};
    if (serviceData && typeof serviceData === "object") {
      if (typeof serviceData.entity_id === "string") {
        const eid = serviceData.entity_id.trim().toLowerCase();
        if (!HA_ENTITY_RE.test(eid)) {
          return { ok: false, error: "Invalid entity_id" };
        }
        cleanBody.entity_id = eid;
      }
      if (typeof serviceData.brightness_pct === "number" && Number.isFinite(serviceData.brightness_pct)) {
        cleanBody.brightness_pct = Math.max(0, Math.min(100, Math.round(serviceData.brightness_pct)));
      }
    }
    const res = await this._request(
      "POST",
      `/api/services/${encodeURIComponent(cleanDomain)}/${encodeURIComponent(cleanService)}`,
      cleanBody
    );
    if (!res.ok) return { ok: false, error: res.error || "Service call failed" };
    if (cleanBody.entity_id) {
      // Refresh cached state asynchronously
      this.getState(cleanBody.entity_id).catch(() => {});
    }
    return { ok: true, label: `HA ${cleanDomain}.${cleanService}` };
  }
}

module.exports = {
  HA_ENTITY_RE,
  HA_DOMAIN_RE,
  HA_SERVICE_RE,
  validateHaBaseUrl,
  HomeAssistantClient
};
