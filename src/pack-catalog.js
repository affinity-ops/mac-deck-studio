"use strict";

const fs = require("fs");
const path = require("path");

// Strictly allow-listed first-party hosted pack repository (never loads arbitrary untrusted URLs)
const CATALOG_BASE_URL = "https://raw.githubusercontent.com/affinity-ops/mac-deck-studio/main/packs/";
const PACK_FILE_RE = /^[a-z0-9][a-z0-9_-]{1,47}\.addon\.json$/;

function isValidCatalogEntry(entry) {
  if (!entry || typeof entry !== "object") return false;
  if (typeof entry.id !== "string" || !/^[a-z0-9][a-z0-9_-]{1,39}$/.test(entry.id)) return false;
  if (typeof entry.file !== "string" || !PACK_FILE_RE.test(entry.file)) return false;
  if (typeof entry.name !== "string" || !entry.name.trim()) return false;
  return true;
}

class PackCatalogService {
  constructor(bundledPacksDir = null) {
    this.bundledPacksDir = bundledPacksDir || path.join(__dirname, "..", "packs");
    this.cachedCatalog = null;
    this.cachedAt = 0;
  }

  _readLocalCatalog() {
    const localPath = path.join(this.bundledPacksDir, "catalog.json");
    if (!fs.existsSync(localPath)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(localPath, "utf8"));
      if (parsed && Array.isArray(parsed.packs)) {
        return {
          source: "bundled",
          updatedAt: parsed.updatedAt || "",
          packs: parsed.packs.filter(isValidCatalogEntry)
        };
      }
    } catch (_e) {
      // Ignore malformed local catalog
    }
    return null;
  }

  async fetchCatalog({ forceRefresh = false } = {}) {
    if (!forceRefresh && this.cachedCatalog && (Date.now() - this.cachedAt) < 5 * 60 * 1000) {
      return this.cachedCatalog;
    }
    try {
      const resp = await fetch(`${CATALOG_BASE_URL}catalog.json`, {
        headers: { Accept: "application/json", "User-Agent": "Mac-Deck-Studio/2.4.0" },
        redirect: "error",
        signal: AbortSignal.timeout(5000)
      });
      if (resp.ok) {
        const text = (await resp.text()).slice(0, 256 * 1024);
        const parsed = JSON.parse(text);
        if (parsed && Array.isArray(parsed.packs)) {
          const catalog = {
            source: "github",
            updatedAt: parsed.updatedAt || "",
            packs: parsed.packs.filter(isValidCatalogEntry)
          };
          this.cachedCatalog = catalog;
          this.cachedAt = Date.now();
          return catalog;
        }
      }
    } catch (_e) {
      // Fall back cleanly to bundled catalog when offline
    }
    const local = this._readLocalCatalog();
    if (local) {
      this.cachedCatalog = local;
      this.cachedAt = Date.now();
      return local;
    }
    return { source: "offline", updatedAt: "", packs: [] };
  }

  async fetchPackManifest(packFile) {
    const cleanFile = path.basename(String(packFile || "").trim());
    if (!PACK_FILE_RE.test(cleanFile)) {
      throw new Error("Invalid pack filename");
    }

    // Try live GitHub hosted pack first so users always get the latest pack definitions
    try {
      const resp = await fetch(`${CATALOG_BASE_URL}${encodeURIComponent(cleanFile)}`, {
        headers: { Accept: "application/json", "User-Agent": "Mac-Deck-Studio/2.4.0" },
        redirect: "error",
        signal: AbortSignal.timeout(6000)
      });
      if (resp.ok) {
        const text = (await resp.text()).slice(0, 256 * 1024);
        return JSON.parse(text);
      }
    } catch (_e) {
      // Fallback to bundled pack file if offline
    }

    const resolved = path.resolve(this.bundledPacksDir, cleanFile);
    const rootWithSep = path.resolve(this.bundledPacksDir) + path.sep;
    if (!resolved.startsWith(rootWithSep) || !fs.existsSync(resolved)) {
      throw new Error("Pack not found online or locally: " + cleanFile);
    }
    return JSON.parse(fs.readFileSync(resolved, "utf8"));
  }
}

module.exports = {
  CATALOG_BASE_URL,
  PACK_FILE_RE,
  isValidCatalogEntry,
  PackCatalogService
};
