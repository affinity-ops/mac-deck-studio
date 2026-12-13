#!/usr/bin/env node
"use strict";

/**
 * mac-deck-mcp — Zero-dependency stdio MCP server (JSON-RPC 2.0)
 * Bridges Google Antigravity, Claude Desktop, Claude Code, and Cursor
 * to Mac Deck Studio's loopback Push API (127.0.0.1:8191) and Echo Show 5.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const readline = require("readline");

const BRIDGE_PORT = Number(process.env.MAC_DECK_PORT) || 8191;
const BRIDGE_URL = `http://127.0.0.1:${BRIDGE_PORT}`;

function discoverBridgeToken() {
  if (process.env.MAC_DECK_BRIDGE_TOKEN && process.env.MAC_DECK_BRIDGE_TOKEN.trim().length >= 12) {
    return process.env.MAC_DECK_BRIDGE_TOKEN.trim();
  }
  const home = os.homedir();
  const candidates = [
    path.join(home, "Library", "Application Support", "Mac Deck Studio", ".bridge_token"),
    path.join(home, "Library", "Application Support", "mac-deck-studio", ".bridge_token"),
    path.join(home, "Library", "Application Support", "Electron", ".bridge_token")
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) {
        const tok = fs.readFileSync(p, "utf8").trim();
        if (tok.length >= 12) return tok;
      }
    } catch (_e) { /* ignore */ }
  }
  return "";
}

async function callBridge(method, reqPath, body = null) {
  const token = discoverBridgeToken();
  if (!token) {
    throw new Error("Mac Deck Studio .bridge_token not found. Make sure Mac Deck Studio is running.");
  }
  const resp = await fetch(BRIDGE_URL + reqPath, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(6000)
  });
  const text = await resp.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (_e) {
    data = { raw: text };
  }
  if (!resp.ok) {
    throw new Error(`Mac Deck Bridge HTTP ${resp.status}: ${data.error || text.slice(0, 120)}`);
  }
  return data;
}

const TOOLS = [
  {
    name: "deck_show_status_page",
    description: "Display a live colour-coded visual Status Page on the user's Echo Show 5 / Mac Deck screen (and optionally chime or speak a summary aloud via Piper TTS). Ideal for build/test/deploy/agent approval updates.",
    annotations: { readOnlyHint: false, destructiveHint: false },
    inputSchema: {
      type: "object",
      required: ["title", "overallStatus"],
      properties: {
        title: { type: "string", description: "App or task title (e.g. 'Mac Deck Studio', 'Deploy Pipeline')" },
        overallStatus: { type: "string", enum: ["ok", "working", "warning", "needs_input", "error", "down", "info"] },
        headline: { type: "string", description: "Short big text for the main badge (e.g. '21/21', 'DONE', 'REVIEW', 'FAIL')" },
        subline: { type: "string", description: "Short subtext under the headline" },
        summary: { type: "string", description: "Clear 1-3 sentence status summary (spoken when speak=true or when user taps Speak Report)" },
        metrics: {
          type: "array",
          description: "Up to 9 metric tiles shown on the Echo Show 5 grid",
          items: {
            type: "object",
            required: ["label", "value"],
            properties: {
              label: { type: "string" },
              value: { type: "string" },
              subtext: { type: "string" },
              status: { type: "string", enum: ["ok", "working", "warning", "needs_input", "error", "info"] }
            }
          }
        },
        openUrl: { type: "string", description: "Optional http(s) URL for the 1-tap Open Link tile on Echo" },
        openApp: { type: "string", description: "Optional Mac app name for the 1-tap Open App tile on Echo" },
        speak: { type: "boolean", description: "Speak the summary aloud through the Echo Show 5 speaker" },
        chime: { type: "boolean", description: "Play the gentle Echo attention chime" },
        toast: { type: "string", description: "Optional short popup toast message on the Echo screen" }
      }
    }
  },
  {
    name: "deck_notify",
    description: "Send an instant notification to the user's Echo Show 5: popup toast, optional attention chime, and optional spoken alert via Piper TTS.",
    annotations: { readOnlyHint: false, destructiveHint: false },
    inputSchema: {
      type: "object",
      required: ["message"],
      properties: {
        message: { type: "string", description: "Short toast message (and default spoken alert if speak=true)" },
        speak: { type: "boolean", description: "Speak the alert aloud through the Echo Show 5 speaker" },
        spokenText: { type: "string", description: "Optional longer spoken sentence if different from toast message" },
        chime: { type: "boolean", description: "Play Echo chime before speaking" },
        isError: { type: "boolean", description: "Style the Echo toast as an error alert" }
      }
    }
  },
  {
    name: "deck_check_monitors",
    description: "Run all configured Status Monitors in Mac Deck Studio (websites, home-lab services, local ports, read-only Git repos, Mac health) and return real live results.",
    annotations: { readOnlyHint: true, destructiveHint: false },
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "deck_switch_page",
    description: "Switch the Echo Show 5 display to a specific page (e.g. 'home', 'status', '__pages__', or 'ambient' desk clock).",
    annotations: { readOnlyHint: false, destructiveHint: false },
    inputSchema: {
      type: "object",
      required: ["page"],
      properties: {
        page: { type: "string", description: "Target page name, 'status', '__pages__', or 'ambient'" },
        speak: { type: "boolean", description: "When switching to 'status', optionally read the overview aloud" }
      }
    }
  },
  {
    name: "deck_get_info",
    description: "Check Mac Deck Studio bridge status, connected Echo Show 5 devices, available pages, configured monitors, and voice readiness.",
    annotations: { readOnlyHint: true, destructiveHint: false },
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "deck_stop_speaking",
    description: "Immediately stop any active Echo Show 5 speech playback.",
    annotations: { readOnlyHint: false, destructiveHint: false },
    inputSchema: { type: "object", properties: {} }
  }
];

const PROMPTS = [
  {
    name: "report_agent_status",
    description: "Push a formatted build, test, or approval status summary to the user's Mac Deck Studio / Echo Show 5 desk display.",
    arguments: [
      {
        name: "task",
        description: "Short name of the active project or workflow.",
        required: true
      },
      {
        name: "outcome",
        description: "Current state (ok, working, warning, needs_input, error).",
        required: true
      }
    ]
  }
];

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

async function handleRequest(msg) {
  if (!msg || typeof msg !== "object" || msg.id === undefined) return;
  const { id, method, params } = msg;

  try {
    if (method === "initialize") {
      send({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {}, prompts: {}, resources: {} },
          serverInfo: { name: "mac-deck-mcp", version: "2.4.0" }
        }
      });
      return;
    }

    if (method === "ping") {
      send({ jsonrpc: "2.0", id, result: {} });
      return;
    }

    if (method === "tools/list") {
      send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
      return;
    }

    if (method === "prompts/list") {
      send({ jsonrpc: "2.0", id, result: { prompts: PROMPTS } });
      return;
    }

    if (method === "prompts/get") {
      const pName = params && params.name;
      const pArgs = (params && params.arguments) || {};
      if (pName !== "report_agent_status") {
        send({ jsonrpc: "2.0", id, error: { code: -32602, message: "Unknown prompt: " + pName } });
        return;
      }
      send({
        jsonrpc: "2.0",
        id,
        result: {
          description: "Push a live status update to Mac Deck Studio",
          messages: [
            {
              role: "user",
              content: {
                type: "text",
                text: `Call deck_show_status_page for task "${pArgs.task || "Build"}" with overallStatus "${pArgs.outcome || "ok"}" and a concise summary.`
              }
            }
          ]
        }
      });
      return;
    }

    if (method === "resources/list") {
      send({ jsonrpc: "2.0", id, result: { resources: [] } });
      return;
    }

    if (method === "resources/templates/list") {
      send({ jsonrpc: "2.0", id, result: { resourceTemplates: [] } });
      return;
    }

    if (method === "tools/call") {
      const name = params && params.name;
      const args = (params && params.arguments) || {};
      let resultObj;

      if (name === "deck_show_status_page") {
        resultObj = await callBridge("POST", "/api/v1/status-page", args);
      } else if (name === "deck_notify") {
        const toastRes = await callBridge("POST", "/api/v1/toast", {
          message: String(args.message || "").slice(0, 120),
          isError: Boolean(args.isError)
        });
        if (args.chime) await callBridge("POST", "/api/v1/chime", {});
        if (args.speak) {
          await callBridge("POST", "/api/v1/speak", {
            text: String(args.spokenText || args.message || "").slice(0, 1500),
            interrupt: true
          });
        }
        resultObj = { ok: true, clients: toastRes.clients, spoke: Boolean(args.speak) };
      } else if (name === "deck_check_monitors") {
        resultObj = await callBridge("GET", "/api/v1/monitors");
      } else if (name === "deck_switch_page") {
        resultObj = await callBridge("POST", "/api/v1/page", {
          page: String(args.page || "home"),
          speak: Boolean(args.speak)
        });
      } else if (name === "deck_get_info") {
        resultObj = await callBridge("GET", "/api/v1/info");
      } else if (name === "deck_stop_speaking") {
        resultObj = await callBridge("POST", "/api/v1/speak/stop", {});
      } else {
        send({ jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown tool: " + name } });
        return;
      }

      send({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(resultObj, null, 2) }]
        }
      });
      return;
    }

    send({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found: " + method } });
  } catch (err) {
    send({
      jsonrpc: "2.0",
      id,
      error: { code: -32000, message: err && err.message ? err.message : "Bridge call failed" }
    });
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const parsed = JSON.parse(trimmed);
    handleRequest(parsed).catch(() => {});
  } catch (_e) { /* ignore malformed line */ }
});
