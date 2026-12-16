# iuo

Minimalist cross-platform desktop app built with Rust (`Tauri v2`) and React/TypeScript for managing Linux VPS nodes over direct SSH, deploying `Xray-core` protocols on demand, and connecting with 1-click desktop VPN protection.

## Features
- **Direct SSH onboarding:** Connect with `IP`, `Port`, `Username`, and `Password` — `iuo` installs an `Ed25519` key automatically, verifies host fingerprint (TOFU), and encrypts local credentials with `AES-256-GCM`.
- **1-Click Desktop VPN (`VPN` tab):** Runs a local `Xray-core` client with automatic OS System Proxy configuration (macOS, Windows, Linux), automatic proxy restoration on disconnect or exit, public IP check, real latency ping (`ms`), protocol switching, and `Global` / `Direct` routing.
- **On-Demand VPS Protocols (`Servers` tab):** Install or remove **VLESS REALITY Vision**, **VLESS REALITY XHTTP**, and **Hysteria 2** individually with automatic free-port selection and config validation (`xray run -test -format json`).
- **Clients & QR Codes:** Create clients once across all installed protocols, copy single/all URIs, scan inline or fullscreen QR codes (`v2RayTun`, `v2rayNG`, `Hiddify`), or cleanly wipe `iuo` (`Xray-core`, configs, certificates, and SSH key) from a VPS.

## Requirements
- Rust (stable toolchain)
- Node.js 20+

## Quick Start
Install dependencies:
```bash
npm install
```

Run in development mode:
```bash
npm run tauri:dev
```

Build native installer (`.dmg`, `.msi`/`.exe`, `.deb`/`.AppImage`):
```bash
npm run tauri:build
```

## Verification
```bash
npm run build && (cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
```
