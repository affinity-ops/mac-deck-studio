# Contributing to Mac Deck Studio

Thank you for contributing to **Mac Deck Studio**!

## Ways to Contribute

1. **Community Addon Packs (`.addon.json`):**
   - Share declarative app packs in [`packs/`](packs/) and register them in [`packs/catalog.json`](packs/catalog.json).
   - Addon manifests are strictly declarative (`hotkey`, `menu_click`, `url`, `app`, `shortcut`, `osc`, `midi`, `studio_light`, `obs`, `ha`, `mac_trick`, `pomodoro`) and validated by `validateUserAddonManifest`.
2. **Bug Fixes & Protocol Drivers:**
   - Keep runtime `npm` dependencies at **zero** (use Node.js built-ins and native macOS helpers where needed).
   - Enforce loopback / private RFC1918 LAN boundaries and cloud-metadata SSRF guards on all local network drivers.

## Running Tests Before Submitting a PR

```bash
npm ci
npm test
```

All syntax checks and unit/security tests in `test/*.test.js` must pass on `macos-latest` (`Node.js 22`).
