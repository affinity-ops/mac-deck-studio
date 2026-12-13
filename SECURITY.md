# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `2.4.x` | Yes |
| `< 2.4.0` | Upgrade to latest `2.4.x` release |

## Security Architecture

- **Zero Runtime `npm` Dependencies:** All HTTP, WebSocket (RFC 6455), UDP OSC 1.0, ISO QR matrix, and JSON-RPC 2.0 MCP (`mcp/mac-deck-mcp.js`) logic uses Node.js built-ins plus audited first-party macOS helpers.
- **Hardened Electron Desktop Sandbox:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict Content Security Policy (CSP), and minimal typed IPC preload (`src/preload.js`).
- **PIN-Paired Web PWA:** 6-digit pairing PIN, `HttpOnly; SameSite=Strict` session cookies, CSRF-verified logout, fail-closed `/ws` upgrade checks, strict CSP, and zero `innerHTML`.
- **Declarative Addon Packs & SSRF Guards:** `.addon.json` packs cannot execute arbitrary shell scripts; OBS, OSC, and Studio Lighting drivers enforce loopback or private RFC1918 LAN boundaries; Home Assistant and Webhook drivers block cloud metadata IPs.
- **Loopback Token Auth for MCP:** `mac-deck-mcp.js` authenticates strictly over `127.0.0.1` using a per-install `.bridge_token`.

## Reporting a Vulnerability

Please report security vulnerabilities **privately** (do not open a public GitHub issue):

- **Email:** [security@affinitysmartai.co.uk](mailto:security@affinitysmartai.co.uk)
- **GitHub Private Vulnerability Reporting:** Use the **Report a vulnerability** button under the repository's **Security** tab (`https://github.com/affinity-ops/mac-deck-studio/security/advisories/new`).

We aim to acknowledge reports within **48 hours** and publish a coordinated fix and release note promptly.
