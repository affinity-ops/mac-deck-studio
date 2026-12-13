#!/usr/bin/env node
"use strict";

/**
 * mac-deck-mcp — Zero-dependency stdio MCP server (JSON-RPC 2.0, MCP 2025-11-25)
 * Bridges Google Antigravity, Claude Desktop, Claude Code, and Cursor
 * to Mac Deck Studio's token-authenticated loopback Push API (127.0.0.1:8191).
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const readline = require("readline");

const BRIDGE_PORT = Number(process.env.MAC_DECK_PORT) || 8191;
const BRIDGE_URL = `http://127.0.0.1:${BRIDGE_PORT}`;

const SERVER_INSTRUCTIONS =
  "Mac Deck Studio Local Companion MCP Server (https://affinity-ops.github.io/mac-deck-studio/) — token-authenticated loopback bridge (127.0.0.1:8191) driving paired iPad/Browser Web PWA and Android/Echo Show 5 desk displays. " +
  "Requires the Mac Deck Studio macOS app running locally with an auto-generated .bridge_token (or MAC_DECK_BRIDGE_TOKEN). " +
  "Choose the narrowest tool for each workflow: " +
  "`deck_get_bridge_info` to inspect connected display count, configured page IDs, monitor definitions, and voice readiness before mutating display state; " +
  "`deck_check_monitors` to execute read-only health probes across configured web, TCP port, Git, and Mac system monitors and receive raw JSON results without changing the screen; " +
  "`deck_show_status_page` to render a persistent full-screen colour-coded KPI dashboard (up to 9 metric tiles) for multi-metric build, test, deploy, or approval milestones; " +
  "`deck_send_notification` for brief transient popup toast banners (<=120 chars) overlaid on the current page without replacing it; " +
  "`deck_speak_text` for standalone offline Piper neural TTS speech when you do not want to alter the visible page or show a toast; " +
  "`deck_stop_speech` to immediately halt active TTS playback; and " +
  "`deck_switch_page` to navigate connected screens to a configured deck page (e.g. 'home'), the built-in 'status' monitors board, or the 'ambient' weather clock—including dismissing an active `deck_show_status_page` view.";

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
    } catch (_e) {
      /* ignore unreadable candidate */
    }
  }
  return "";
}

async function callBridge(method, reqPath, body = null) {
  const token = discoverBridgeToken();
  if (!token) {
    throw new Error(
      "Mac Deck Studio .bridge_token not found. Launch Mac Deck Studio on macOS or set MAC_DECK_BRIDGE_TOKEN."
    );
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
    title: "Show Full-Screen Agent Status Dashboard",
    description:
      "Render a full-screen, colour-coded KPI status dashboard (headline badge, summary, up to 9 metric tiles, and an optional 1-tap action tile) across all paired iPad/Browser Web PWA and Android/Echo Show 5 displays via `POST /api/v1/status-page`. " +
      "Use this for structured build, test, deployment, or human-in-the-loop approval milestones where multiple metrics should remain visible on the desk screen. " +
      "Do NOT use for brief one-line alerts that should leave the current button grid untouched (use `deck_send_notification`), for voice-only announcements without changing the screen (use `deck_speak_text`), or to switch to the user's pre-configured system monitors board (use `deck_switch_page` with `page: \"status\"`, or `deck_check_monitors` for raw monitor JSON). " +
      "Replaces any previously displayed external status page in-place and persists on connected screens until the user taps Back/Home or an agent calls `deck_switch_page` (e.g. `page: \"home\"` or `\"ambient\"`). " +
      "Requires Mac Deck Studio running locally on `127.0.0.1:8191` (`6000 ms` timeout). If zero display clients are currently connected, caches the status page in bridge state and succeeds with `clients: 0`. Returns JSON-RPC error `-32000` if the bridge is unreachable, unauthorized (`401`), or rate-limited (`429`).",
    annotations: {
      title: "Show Full-Screen Agent Status Dashboard",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["title", "overallStatus"],
      properties: {
        title: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          description: "Dashboard header title displayed at the top of the status screen (e.g. 'CI Pipeline', 'Release v2.4.0'). Control characters are stripped and values longer than 80 characters are truncated."
        },
        overallStatus: {
          type: "string",
          enum: ["ok", "working", "warning", "needs_input", "error", "down", "info"],
          description: "Primary semantic state controlling the screen's colour theme and status pill (`ok`=green, `working`=blue pulse, `warning`=amber, `needs_input`=purple attention state, `error`/`down`=red, `info`=neutral slate)."
        },
        headline: {
          type: "string",
          maxLength: 32,
          description: "Short hero badge value rendered in large typography (e.g. '27/27 PASS', 'READY', 'APPROVAL', 'FAILED'). Defaults to an uppercase label derived from `overallStatus` when omitted."
        },
        subline: {
          type: "string",
          maxLength: 120,
          description: "Secondary caption rendered directly beneath `headline` (e.g. 'macos-latest • 587 ms', 'Waiting on production deploy')."
        },
        summary: {
          type: "string",
          maxLength: 1500,
          description: "1–3 sentence plain-text explanation rendered on the status card and spoken aloud via offline Piper TTS whenever `speak: true` (or when the user taps the on-screen 'Speak Report' tile)."
        },
        metrics: {
          type: "array",
          maxItems: 9,
          description: "Up to 9 structured KPI cards arranged in a 3x3 grid below the headline. Excess items beyond 9 are truncated by the bridge.",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["label", "value"],
            properties: {
              label: {
                type: "string",
                minLength: 1,
                maxLength: 40,
                description: "Short metric name shown at the top of the tile (e.g. 'Unit Tests', 'Bundle Size', 'Latency')."
              },
              value: {
                type: "string",
                minLength: 1,
                maxLength: 40,
                description: "Primary metric reading (e.g. '27 / 27', '1.2 MB', '<1 ms')."
              },
              subtext: {
                type: "string",
                maxLength: 60,
                description: "Optional context line under `value` (e.g. '0 regressions', 'arm64 + x64')."
              },
              status: {
                type: "string",
                enum: ["ok", "working", "warning", "needs_input", "error", "info"],
                description: "Per-tile accent colour override; defaults to `info` when omitted."
              }
            }
          }
        },
        openUrl: {
          type: "string",
          maxLength: 512,
          description: "Optional `http://` or `https://` URL bound to a 1-tap 'Open Link' action tile on the display (opens in the Mac's default browser when tapped). Non-HTTP(S) schemes are ignored."
        },
        openApp: {
          type: "string",
          maxLength: 80,
          description: "Optional installed macOS application name (e.g. 'Terminal', 'Xcode', 'Cursor') bound to a 1-tap 'Open App' tile on the display."
        },
        speak: {
          type: "boolean",
          default: false,
          description: "When `true`, immediately speaks `summary` (or `title` + `headline` if `summary` is omitted) through the configured offline Piper TTS voice output, interrupting prior speech."
        },
        chime: {
          type: "boolean",
          default: false,
          description: "When `true`, plays the gentle attention chime before rendering/speaking—recommended for `needs_input`, `error`, or completed long-running builds."
        },
        toast: {
          type: "string",
          maxLength: 120,
          description: "Optional companion popup banner (<=120 chars) flashed across connected screens as the status page opens."
        }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["ok", "clients", "title"],
      properties: {
        ok: { type: "boolean", description: "Always `true` when the bridge accepted and cached the status page." },
        clients: { type: "integer", minimum: 0, description: "Number of currently connected Web PWA / Android / Echo Show displays that received the live push immediately (`0` if cached while screens are offline)." },
        title: { type: "string", description: "Sanitized status page title stored by the bridge." }
      }
    }
  },
  {
    name: "deck_send_notification",
    title: "Send Transient Toast Notification",
    description:
      "Flash a non-disruptive transient popup toast banner (`<=120` chars) across all paired iPad/Browser Web PWA and Android/Echo Show 5 screens via `POST /api/v1/toast`, with an optional attention chime and optional offline Piper TTS spoken alert. " +
      "Use this for lightweight, single-line progress pings or quick alerts that must NOT navigate away from the user's currently active button page. " +
      "Do NOT use for multi-metric build/test/approval dashboards that should stay on screen (use `deck_show_status_page`) or for voice-only speech when no visual popup banner should appear (use `deck_speak_text`). " +
      "Overlays the active page briefly and auto-dismisses without altering deck page state. Control characters are stripped and `message` is truncated to 120 characters (`spokenText` up to 1,500 characters). " +
      "If zero display clients are connected, `clients: 0` is returned while chime/TTS still execute locally if enabled. Fails with JSON-RPC `-32000` if Mac Deck Studio is offline, `.bridge_token` is missing, or `speak: true` is requested when the voice engine is disabled (`HTTP 503 voice_unavailable`).",
    annotations: {
      title: "Send Transient Toast Notification",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["message"],
      properties: {
        message: {
          type: "string",
          minLength: 1,
          maxLength: 120,
          description: "Single-line popup banner text shown on connected displays (stripped of control characters and truncated to 120 chars). Also used as the spoken phrase when `speak: true` and `spokenText` is omitted."
        },
        isError: {
          type: "boolean",
          default: false,
          description: "When `true`, styles the popup toast with high-contrast red error chrome instead of standard informational styling."
        },
        chime: {
          type: "boolean",
          default: false,
          description: "When `true`, triggers the attention chime via `POST /api/v1/chime` immediately after broadcasting the toast."
        },
        speak: {
          type: "boolean",
          default: false,
          description: "When `true`, queues offline Piper TTS speech via `POST /api/v1/speak`, interrupting any currently playing utterance."
        },
        spokenText: {
          type: "string",
          maxLength: 1500,
          description: "Optional fuller natural-language sentence (<=1,500 chars) spoken aloud when `speak: true`, allowing a concise visual `message` on screen and richer spoken context."
        }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["ok", "clients", "chimed", "spoke"],
      properties: {
        ok: { type: "boolean", description: "`true` when the toast (and any requested chime/speech) succeeded." },
        clients: { type: "integer", minimum: 0, description: "Number of connected displays that received the toast broadcast." },
        chimed: { type: "boolean", description: "Whether an attention chime was triggered." },
        spoke: { type: "boolean", description: "Whether TTS speech was queued on the voice engine." }
      }
    }
  },
  {
    name: "deck_speak_text",
    title: "Speak Text via Offline Piper TTS",
    description:
      "Queue standalone spoken audio output (up to `2000` characters) through Mac Deck Studio's offline Piper ONNX neural TTS engine and paired Echo Show 5 / Mac audio output via `POST /api/v1/speak`, without displaying a popup toast or changing the active deck page. " +
      "Use this when an agent wants purely hands-free vocal feedback while leaving the visual display completely untouched. " +
      "Do NOT use when you also want a visual banner on screen (use `deck_send_notification` with `speak: true`), when pushing a visual KPI dashboard (use `deck_show_status_page` with `speak: true`), or to silence ongoing speech (use `deck_stop_speech`). " +
      "Asynchronous playback (`HTTP 202 Accepted`): returns immediately once queued so agent execution is not blocked by audio duration. When `interrupt` is `true` (the default), any in-progress utterance is halted before the new phrase begins. " +
      "Check `voiceReady` via `deck_get_bridge_info` if unsure whether TTS is enabled; returns JSON-RPC error `-32000` (`HTTP 503 voice_unavailable`) when the voice subsystem is disabled.",
    annotations: {
      title: "Speak Text via Offline Piper TTS",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["text"],
      properties: {
        text: {
          type: "string",
          minLength: 1,
          maxLength: 2000,
          description: "Plain-text utterance to synthesize via Piper neural TTS (control characters stripped; truncated at 2,000 characters). Avoid raw Markdown symbols or code fences for natural prosody."
        },
        interrupt: {
          type: "boolean",
          default: true,
          description: "When `true` (default), immediately stops any currently playing TTS audio before speaking `text`; set to `false` to enqueue after current playback."
        }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["ok", "accepted"],
      properties: {
        ok: { type: "boolean", description: "`true` when the bridge accepted the utterance." },
        accepted: { type: "boolean", description: "`true` confirming asynchronous TTS synthesis was queued (`HTTP 202`)." }
      }
    }
  },
  {
    name: "deck_stop_speech",
    title: "Stop Active TTS Speech Playback",
    description:
      "Immediately halt any active or queued Piper TTS speech playback on Mac Deck Studio and paired Echo Show 5 speakers via `POST /api/v1/speak/stop`. " +
      "Use this to silence a long spoken report or cancel audio feedback on user/agent interruption. " +
      "Do NOT use to replace current speech with a new phrase (call `deck_speak_text` with `interrupt: true` instead, which atomically replaces the utterance in one call) or to dismiss visual status screens (use `deck_switch_page`). " +
      "Safe and idempotent: succeeds with `{ ok: true }` even when no audio is currently playing, and never alters visual deck pages or monitor state.",
    annotations: {
      title: "Stop Active TTS Speech Playback",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {}
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["ok"],
      properties: {
        ok: { type: "boolean", description: "`true` confirming active or queued speech playback is stopped." }
      }
    }
  },
  {
    name: "deck_switch_page",
    title: "Switch Active Deck Page or Dismiss Status View",
    description:
      "Navigate all connected iPad/Browser Web PWA and Android/Echo Show 5 displays to a configured button page (e.g. `'home'`), the `'__pages__'` page directory, the `'ambient'` animated weather desk clock, or the built-in `'status'` system-monitors board via `POST /api/v1/page`. " +
      "Use this to switch workspace pages, enter ambient clock mode, open the pre-configured monitors board, or **dismiss/clear** an active `deck_show_status_page` dashboard by returning displays to `'home'` or `'ambient'`. " +
      "Do NOT use to render custom agent-authored build/test metrics (use `deck_show_status_page`) or to inspect monitor health without changing what is on the user's screen (use `deck_check_monitors` for silent JSON or `deck_get_bridge_info` to list valid `pages[]` IDs first). " +
      "Replaces the active view across all connected screens immediately (`clients` reports how many live displays switched). Passing an unknown `page` ID fails closed with JSON-RPC error `-32000` (`HTTP 404 unknown_page`); call `deck_get_bridge_info` first to discover valid custom page names.",
    annotations: {
      title: "Switch Active Deck Page or Dismiss Status View",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["page"],
      properties: {
        page: {
          type: "string",
          minLength: 1,
          maxLength: 64,
          description: "Target destination: `'home'` (default main deck), any custom page ID returned in `deck_get_bridge_info.pages`, `'__pages__'` (visual page selector), `'status'` (built-in live system/LAN monitors board), or `'ambient'` (full-screen weather clock)."
        },
        speak: {
          type: "boolean",
          default: false,
          description: "Only applies when `page` is `'status'`: when `true`, runs a fresh monitor sweep and speaks the resulting health overview aloud via Piper TTS. Ignored for other target pages."
        }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["ok", "page", "clients"],
      properties: {
        ok: { type: "boolean", description: "`true` when the page switch succeeded." },
        page: { type: "string", description: "Canonical page identifier activated on the bridge (e.g. `'home'`, `'ambient'`, `'__status__'`)." },
        clients: { type: "integer", minimum: 0, description: "Number of connected displays updated in real time." }
      }
    }
  },
  {
    name: "deck_check_monitors",
    title: "Run Read-Only Health Monitors Sweep",
    description:
      "Execute an immediate, read-only live probe across all user-configured Status Monitors in Mac Deck Studio (HTTPS/HTTP endpoints, LAN TCP ports, read-only local Git repository status, running macOS apps, and Mac CPU/RAM/disk/thermal health) via `GET /api/v1/monitors` and return the structured `results[]` array. " +
      "Use this when an agent needs programmatic health/uptime telemetry in memory without altering what is currently shown on the user's desk display. " +
      "Do NOT use if you want to visually switch the user's screen to the monitors board (use `deck_switch_page` with `page: \"status\"`), to push custom agent build metrics to the screen (use `deck_show_status_page`), or simply to list configured monitor names without running live probes (use `deck_get_bridge_info`). " +
      "Strictly read-only with zero screen mutations, zero audio output, and zero disk writes. Returns `results: []` if the user has no monitors configured; completes within the `6000 ms` loopback request budget.",
    annotations: {
      title: "Run Read-Only Health Monitors Sweep",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {}
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["ok", "results"],
      properties: {
        ok: { type: "boolean", description: "`true` when the monitor sweep completed." },
        results: {
          type: "array",
          description: "Per-monitor live probe results (empty array if no monitors are configured).",
          items: {
            type: "object",
            additionalProperties: true,
            properties: {
              id: { type: "string", description: "Unique monitor identifier." },
              name: { type: "string", description: "Human-readable monitor label." },
              kind: { type: "string", description: "Monitor probe type (e.g. `http`, `tcp`, `git`, `app`, `mac_health`)." },
              status: { type: "string", description: "Normalized health verdict (`ok`, `warning`, `down`, `error`, `info`)." },
              summary: { type: "string", description: "Concise human-readable probe reading or latency/error detail." }
            }
          }
        }
      }
    }
  },
  {
    name: "deck_get_bridge_info",
    title: "Get Bridge Status, Pages & Device Info",
    description:
      "Retrieve a fast, read-only diagnostic snapshot of the local Mac Deck Studio bridge via `GET /api/v1/info`: host `machineName`, bridge `version` and loopback `port`, `connectedClients` count, valid deck `pages[]` IDs, configured `monitors[]` metadata (without running network probes), `voiceReady` TTS availability, and cached local `weather` state. " +
      "Use this as a lightweight discovery preflight before calling `deck_switch_page` (to verify valid page IDs), `deck_speak_text` (to confirm `voiceReady: true`), or `deck_show_status_page` (to check whether any displays are currently connected). " +
      "Do NOT use to run live health checks against monitored services/ports (use `deck_check_monitors`, which actively probes each target) or to mutate display/audio state. " +
      "Strictly read-only, instant in-memory lookup with zero network probes, zero disk writes, and zero side effects on connected screens.",
    annotations: {
      title: "Get Bridge Status, Pages & Device Info",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {}
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["ok", "machineName", "version", "port", "connectedClients", "pages", "monitors", "voiceReady", "weather"],
      properties: {
        ok: { type: "boolean", description: "`true` when the local bridge responded." },
        machineName: { type: "string", description: "Local Mac hostname." },
        version: { type: "string", description: "Running Mac Deck Studio bridge version." },
        port: { type: "integer", description: "Loopback/LAN TCP port served by Mac Deck Studio (default `8191`)." },
        connectedClients: { type: "integer", minimum: 0, description: "Count of currently connected Web PWA and Android/Echo Show WebSocket clients." },
        pages: {
          type: "array",
          items: { type: "string" },
          description: "Configured deck page IDs valid for `deck_switch_page`."
        },
        monitors: {
          type: "array",
          description: "Configured monitor definitions (`id`, `name`, `kind`) without executing live probes.",
          items: {
            type: "object",
            additionalProperties: true,
            properties: {
              id: { type: "string" },
              name: { type: "string" },
              kind: { type: "string" }
            }
          }
        },
        voiceReady: { type: "boolean", description: "`true` when offline Piper TTS is enabled and ready for `deck_speak_text`." },
        weather: {
          type: "object",
          additionalProperties: true,
          description: "Cached ambient desk-clock weather metadata (`city`, `temp`, `desc`, `source`, `permission`)."
        }
      }
    }
  }
];

const PROMPTS = [
  {
    name: "report_agent_status",
    title: "Mac Deck • Push Build or Approval Status Dashboard",
    description: "Render a structured build, test, or approval KPI dashboard on the user's Mac Deck Studio / Echo Show 5 desk display.",
    arguments: [
      {
        name: "task",
        description: "Short name of the active project, build, or workflow.",
        required: true
      },
      {
        name: "outcome",
        description: "Current state (`ok`, `working`, `warning`, `needs_input`, `error`).",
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
          protocolVersion: "2025-11-25",
          capabilities: { tools: {}, prompts: {}, resources: {} },
          serverInfo: { name: "mac-deck-mcp", version: "2.4.0" },
          instructions: SERVER_INSTRUCTIONS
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
          description: "Push a live status dashboard to Mac Deck Studio",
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
      } else if (name === "deck_send_notification" || name === "deck_notify") {
        const toastRes = await callBridge("POST", "/api/v1/toast", {
          message: String(args.message || "").slice(0, 120),
          isError: Boolean(args.isError)
        });
        const chimed = Boolean(args.chime);
        const spoke = Boolean(args.speak);
        if (chimed) await callBridge("POST", "/api/v1/chime", {});
        if (spoke) {
          await callBridge("POST", "/api/v1/speak", {
            text: String(args.spokenText || args.message || "").slice(0, 1500),
            interrupt: true
          });
        }
        resultObj = { ok: true, clients: toastRes.clients, chimed, spoke };
      } else if (name === "deck_speak_text") {
        const speakRes = await callBridge("POST", "/api/v1/speak", {
          text: String(args.text || "").slice(0, 2000),
          interrupt: args.interrupt !== false
        });
        resultObj = { ok: true, accepted: Boolean(speakRes.accepted ?? true) };
      } else if (name === "deck_stop_speech" || name === "deck_stop_speaking") {
        await callBridge("POST", "/api/v1/speak/stop", {});
        resultObj = { ok: true };
      } else if (name === "deck_switch_page") {
        resultObj = await callBridge("POST", "/api/v1/page", {
          page: String(args.page || "home"),
          speak: Boolean(args.speak)
        });
      } else if (name === "deck_check_monitors") {
        resultObj = await callBridge("GET", "/api/v1/monitors");
      } else if (name === "deck_get_bridge_info" || name === "deck_get_info") {
        resultObj = await callBridge("GET", "/api/v1/info");
      } else {
        send({ jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown tool: " + name } });
        return;
      }

      send({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(resultObj, null, 2) }],
          structuredContent: resultObj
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
  } catch (_e) {
    /* ignore malformed JSON-RPC line */
  }
});
