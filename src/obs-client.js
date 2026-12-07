"use strict";

const crypto = require("crypto");
const net = require("net");

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function isAllowedObsHost(host) {
  const h = String(host || "").trim().toLowerCase();
  if (!h || h.length > 128) return false;
  if (h === "localhost" || h === "127.0.0.1" || h === "::1") return true;
  if (h.endsWith(".local") && /^[a-z0-9.-]+$/.test(h)) return true;
  if (net.isIPv4(h)) {
    const p = h.split(".").map((n) => Number.parseInt(n, 10));
    if (p[0] === 10 || p[0] === 127) return true;
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
    if (p[0] === 192 && p[1] === 168) return true;
  }
  return false;
}

function encodeClientTextFrame(text) {
  const payload = Buffer.from(String(text), "utf8");
  const mask = crypto.randomBytes(4);
  let header;
  if (payload.length < 126) {
    header = Buffer.alloc(6);
    header[0] = 0x81; // FIN + text
    header[1] = 0x80 | payload.length;
    mask.copy(header, 2);
  } else if (payload.length < 65536) {
    header = Buffer.alloc(8);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(payload.length, 2);
    mask.copy(header, 4);
  } else {
    header = Buffer.alloc(14);
    header[0] = 0x81;
    header[1] = 0x80 | 127;
    header.writeUInt32BE(0, 2);
    header.writeUInt32BE(payload.length, 6);
    mask.copy(header, 10);
  }
  const masked = Buffer.alloc(payload.length);
  for (let i = 0; i < payload.length; i++) {
    masked[i] = payload[i] ^ mask[i & 3];
  }
  return Buffer.concat([header, masked]);
}

function encodeClientControlFrame(opcode, payload = Buffer.alloc(0)) {
  const mask = crypto.randomBytes(4);
  const len = Math.min(125, payload.length);
  const header = Buffer.alloc(6);
  header[0] = 0x80 | (opcode & 0x0f);
  header[1] = 0x80 | len;
  mask.copy(header, 2);
  const masked = Buffer.alloc(len);
  for (let i = 0; i < len; i++) {
    masked[i] = payload[i] ^ mask[i & 3];
  }
  return Buffer.concat([header, masked]);
}

function computeObsAuth(password, salt, challenge) {
  const secretHash = crypto.createHash("sha256").update(String(password || "") + String(salt || ""), "utf8").digest("base64");
  return crypto.createHash("sha256").update(secretHash + String(challenge || ""), "utf8").digest("base64");
}

/**
 * Zero-dependency OBS WebSocket v5.x client (RFC 6455 over raw TCP).
 */
class ObsWebSocketClient {
  constructor() {
    this.host = "127.0.0.1";
    this.port = 4455;
    this.password = "";
    this.enabled = false;

    this.socket = null;
    this.handshakeDone = false;
    this.identified = false;
    this.rxBuf = Buffer.alloc(0);
    this.pendingRequests = new Map();
    this.reqSeq = 1;
    this.connectPromise = null;

    this.state = {
      connected: false,
      streaming: false,
      recording: false,
      recordingPaused: false,
      studioMode: false,
      currentScene: "",
      scenes: [],
      lastError: ""
    };
  }

  configure({ host = "127.0.0.1", port = 4455, password = "", enabled = false } = {}) {
    const cleanHost = String(host || "127.0.0.1").trim();
    const cleanPort = Number.parseInt(port, 10) || 4455;
    const changed = this.host !== cleanHost || this.port !== cleanPort || this.password !== String(password || "");
    this.host = cleanHost;
    this.port = cleanPort;
    this.password = String(password || "");
    this.enabled = Boolean(enabled);
    if (changed || !this.enabled) {
      this.disconnect();
    }
  }

  disconnect() {
    if (this.socket) {
      try { this.socket.destroy(); } catch (_e) {}
      this.socket = null;
    }
    this.handshakeDone = false;
    this.identified = false;
    this.connectPromise = null;
    this.rxBuf = Buffer.alloc(0);
    this.state.connected = false;
    for (const [, p] of this.pendingRequests) {
      clearTimeout(p.timer);
      p.resolve({ ok: false, error: "OBS disconnected" });
    }
    this.pendingRequests.clear();
  }

  getState() {
    return { ...this.state, scenes: [...this.state.scenes] };
  }

  async ensureConnected(timeoutMs = 3500) {
    if (this.identified && this.socket && !this.socket.destroyed) {
      return { ok: true };
    }
    if (this.connectPromise) return this.connectPromise;

    if (!isAllowedObsHost(this.host)) {
      this.state.lastError = "OBS host must be localhost, .local, or private LAN IP";
      return { ok: false, error: this.state.lastError };
    }
    if (!(this.port >= 1 && this.port <= 65535)) {
      this.state.lastError = "Invalid OBS port";
      return { ok: false, error: this.state.lastError };
    }

    this.disconnect();
    this.connectPromise = new Promise((resolve) => {
      let settled = false;
      const done = (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.connectPromise = null;
        resolve(result);
      };

      const timer = setTimeout(() => {
        this.state.lastError = `OBS timed out on ${this.host}:${this.port}`;
        this.disconnect();
        done({ ok: false, error: this.state.lastError });
      }, timeoutMs);

      const wsKey = crypto.randomBytes(16).toString("base64");
      const expectedAccept = crypto.createHash("sha1").update(wsKey + WS_GUID).digest("base64");
      const sock = net.createConnection({ host: this.host, port: this.port });
      this.socket = sock;
      this.rxBuf = Buffer.alloc(0);
      this.handshakeDone = false;
      this.identified = false;

      sock.on("connect", () => {
        const req = [
          "GET / HTTP/1.1",
          `Host: ${this.host}:${this.port}`,
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Key: ${wsKey}`,
          "Sec-WebSocket-Version: 13",
          "Sec-WebSocket-Protocol: obswebsocket.json",
          "",
          ""
        ].join("\r\n");
        sock.write(req);
      });

      sock.on("data", (chunk) => {
        if (this.rxBuf.length + chunk.length > 2 * 1024 * 1024) {
          this.disconnect();
          done({ ok: false, error: "OBS frame buffer exceeded" });
          return;
        }
        this.rxBuf = Buffer.concat([this.rxBuf, chunk]);

        if (!this.handshakeDone) {
          const idx = this.rxBuf.indexOf("\r\n\r\n");
          if (idx === -1) return;
          const headerText = this.rxBuf.slice(0, idx).toString("utf8");
          this.rxBuf = this.rxBuf.slice(idx + 4);
          if (!headerText.startsWith("HTTP/1.1 101")) {
            this.state.lastError = "OBS WebSocket upgrade rejected";
            this.disconnect();
            done({ ok: false, error: this.state.lastError });
            return;
          }
          const acceptMatch = headerText.match(/sec-websocket-accept:\s*([^\r\n]+)/i);
          if (!acceptMatch || acceptMatch[1].trim() !== expectedAccept) {
            this.state.lastError = "OBS WebSocket handshake verification failed";
            this.disconnect();
            done({ ok: false, error: this.state.lastError });
            return;
          }
          this.handshakeDone = true;
        }

        this._drainFrames(done);
      });

      sock.on("error", () => {
        this.state.lastError = `Cannot connect to OBS at ${this.host}:${this.port}`;
        this.disconnect();
        done({ ok: false, error: this.state.lastError });
      });

      sock.on("close", () => {
        this.state.connected = false;
        this.identified = false;
        done({ ok: false, error: this.state.lastError || "OBS connection closed" });
      });
    });

    return this.connectPromise;
  }

  _drainFrames(connectDone) {
    while (this.rxBuf.length >= 2) {
      const b0 = this.rxBuf[0];
      const b1 = this.rxBuf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;

      if (len === 126) {
        if (this.rxBuf.length < 4) return;
        len = this.rxBuf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this.rxBuf.length < 10) return;
        const hi = this.rxBuf.readUInt32BE(2);
        const lo = this.rxBuf.readUInt32BE(6);
        if (hi > 0 || lo > 1024 * 1024) {
          this.disconnect();
          return;
        }
        len = lo;
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (this.rxBuf.length < offset + maskLen + len) return;

      let payload = this.rxBuf.slice(offset + maskLen, offset + maskLen + len);
      if (masked) {
        const maskKey = this.rxBuf.slice(offset, offset + 4);
        const unmasked = Buffer.alloc(len);
        for (let i = 0; i < len; i++) unmasked[i] = payload[i] ^ maskKey[i & 3];
        payload = unmasked;
      }
      this.rxBuf = this.rxBuf.slice(offset + maskLen + len);

      if (opcode === 0x09) {
        // Ping -> Pong
        try { this.socket.write(encodeClientControlFrame(0x0a, payload)); } catch (_e) {}
      } else if (opcode === 0x08) {
        // Close
        this.disconnect();
        return;
      } else if (opcode === 0x01) {
        this._handleObsMessage(payload.toString("utf8"), connectDone);
      }
    }
  }

  _sendJson(obj) {
    if (!this.socket || this.socket.destroyed) return false;
    try {
      this.socket.write(encodeClientTextFrame(JSON.stringify(obj)));
      return true;
    } catch (_e) {
      return false;
    }
  }

  _handleObsMessage(rawText, connectDone) {
    let msg;
    try { msg = JSON.parse(rawText); } catch (_e) { return; }
    const op = msg.op;
    const d = msg.d || {};

    if (op === 0) {
      // Hello -> send Identify (op 1)
      const identify = { rpcVersion: 1, eventSubscriptions: 33 }; // General + Scenes + Outputs
      if (d.authentication && d.authentication.challenge && d.authentication.salt) {
        identify.authentication = computeObsAuth(
          this.password,
          d.authentication.salt,
          d.authentication.challenge
        );
      }
      this._sendJson({ op: 1, d: identify });
      return;
    }

    if (op === 2) {
      // Identified!
      this.identified = true;
      this.state.connected = true;
      this.state.lastError = "";
      if (connectDone) connectDone({ ok: true });
      this.refreshStatus().catch(() => {});
      return;
    }

    if (op === 5) {
      // Event
      const evType = d.eventType;
      const evData = d.eventData || {};
      if (evType === "CurrentProgramSceneChanged" && evData.sceneName) {
        this.state.currentScene = String(evData.sceneName);
      } else if (evType === "StreamStateChanged") {
        this.state.streaming = Boolean(evData.outputActive);
      } else if (evType === "RecordStateChanged") {
        this.state.recording = Boolean(evData.outputActive);
      }
      return;
    }

    if (op === 7) {
      // RequestResponse
      const reqId = String(d.requestId || "");
      const pending = this.pendingRequests.get(reqId);
      if (pending) {
        clearTimeout(pending.timer);
        this.pendingRequests.delete(reqId);
        const ok = Boolean(d.requestStatus && d.requestStatus.result);
        pending.resolve({
          ok,
          data: d.responseData || {},
          error: ok ? null : ((d.requestStatus && d.requestStatus.comment) || "OBS request failed")
        });
      }
    }
  }

  async request(requestType, requestData = {}, timeoutMs = 4000) {
    const conn = await this.ensureConnected();
    if (!conn.ok) return { ok: false, error: conn.error };

    return new Promise((resolve) => {
      const requestId = `mds_${this.reqSeq++}`;
      const timer = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        resolve({ ok: false, error: `OBS request timed out (${requestType})` });
      }, timeoutMs);

      this.pendingRequests.set(requestId, { resolve, timer });
      const sent = this._sendJson({
        op: 6,
        d: { requestType, requestId, requestData }
      });
      if (!sent) {
        clearTimeout(timer);
        this.pendingRequests.delete(requestId);
        resolve({ ok: false, error: "OBS socket not writable" });
      }
    });
  }

  async refreshStatus() {
    const [sceneRes, streamRes, recRes] = await Promise.all([
      this.request("GetSceneList"),
      this.request("GetStreamStatus"),
      this.request("GetRecordStatus")
    ]);
    if (sceneRes.ok && sceneRes.data) {
      this.state.currentScene = String(sceneRes.data.currentProgramSceneName || "");
      const list = Array.isArray(sceneRes.data.scenes) ? sceneRes.data.scenes : [];
      this.state.scenes = list.map((s) => String(s.sceneName || "")).filter(Boolean);
    }
    if (streamRes.ok && streamRes.data) {
      this.state.streaming = Boolean(streamRes.data.outputActive);
    }
    if (recRes.ok && recRes.data) {
      this.state.recording = Boolean(recRes.data.outputActive);
      this.state.recordingPaused = Boolean(recRes.data.outputPaused);
    }
    return this.getState();
  }

  async testConnection() {
    const conn = await this.ensureConnected(3500);
    if (!conn.ok) return { ok: false, error: conn.error };
    const status = await this.refreshStatus();
    return {
      ok: true,
      currentScene: status.currentScene,
      scenes: status.scenes,
      streaming: status.streaming,
      recording: status.recording
    };
  }

  async setScene(sceneName) {
    const clean = String(sceneName || "").trim();
    if (!clean) return { ok: false, error: "OBS Scene name is required" };
    const res = await this.request("SetCurrentProgramScene", { sceneName: clean });
    if (res.ok) this.state.currentScene = clean;
    return res.ok ? { ok: true, label: `OBS Scene: ${clean}` } : res;
  }

  async toggleRecord() {
    const res = await this.request("ToggleRecord");
    if (res.ok && res.data && typeof res.data.outputActive === "boolean") {
      this.state.recording = res.data.outputActive;
    }
    return res.ok ? { ok: true, label: this.state.recording ? "OBS Recording ON" : "OBS Recording OFF" } : res;
  }

  async toggleStream() {
    const res = await this.request("ToggleStream");
    if (res.ok && res.data && typeof res.data.outputActive === "boolean") {
      this.state.streaming = res.data.outputActive;
    }
    return res.ok ? { ok: true, label: this.state.streaming ? "OBS Stream LIVE" : "OBS Stream Stopped" } : res;
  }

  async toggleInputMute(inputName) {
    const clean = String(inputName || "").trim();
    if (!clean) return { ok: false, error: "OBS Audio Input name is required" };
    const res = await this.request("ToggleInputMute", { inputName: clean });
    return res.ok ? { ok: true, label: `OBS Mute toggled: ${clean}` } : res;
  }

  async setInputVolumePercent(inputName, pct) {
    const clean = String(inputName || "").trim();
    if (!clean) return { ok: false, error: "OBS Audio Input name is required" };
    const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
    const inputVolumeMul = clamped / 100;
    const res = await this.request("SetInputVolume", { inputName: clean, inputVolumeMul });
    return res.ok ? { ok: true, label: `OBS ${clean}: ${Math.round(clamped)}%` } : res;
  }

  async saveReplayBuffer() {
    const res = await this.request("SaveReplayBuffer");
    return res.ok ? { ok: true, label: "OBS Replay Saved" } : res;
  }

  async toggleStudioMode() {
    const cur = await this.request("GetStudioModeEnabled");
    const next = !(cur.ok && cur.data && cur.data.studioModeEnabled);
    const res = await this.request("SetStudioModeEnabled", { studioModeEnabled: next });
    if (res.ok) this.state.studioMode = next;
    return res.ok ? { ok: true, label: next ? "OBS Studio Mode ON" : "OBS Studio Mode OFF" } : res;
  }
}

module.exports = {
  isAllowedObsHost,
  computeObsAuth,
  encodeClientTextFrame,
  ObsWebSocketClient
};
