# iuo

Minimalist cross-platform desktop app built with Rust (`Tauri v2`) and React/TypeScript for managing Linux VPS nodes over direct SSH, deploying VPN protocols on demand, inspecting per-client traffic, and connecting with 1-click desktop VPN + Split Tunneling.

## Features
- **Direct SSH onboarding:** Connect with `IP`, `Port`, `Username`, and `Password` — `iuo` installs an `Ed25519` key automatically, verifies host fingerprint (TOFU), masks server and public IPs by default (click to reveal), and encrypts local credentials with `AES-256-GCM`.
- **1-Click Desktop VPN, 2-Server Chain & Split Tunneling (`VPN` tab):** Runs a local `Xray-core` client with optional 2-server Multi-Hop chaining (`Server 1 → Server 2` via `dialerProxy`), automatic OS System Proxy configuration (macOS, Windows, Linux) or automatic per-app **`sing-box` TUN** when apps are selected, and jargon-free `Without VPN` / `Only via VPN` split tunneling.
- **On-Demand VPS Protocols (`Servers` tab):** Grouped **VLESS** (`REALITY Vision`, `REALITY XHTTP`, `REALITY gRPC`, `WebSocket TLS`), plus **Hysteria 2**, **Shadowsocks 2022** (`2022-blake3-aes-256-gcm`), **Trojan TLS**, **VMess WS TLS**, and native **WireGuard** (`wg-quick@wg0`) with automatic free-port selection, config validation, and full server wipe.
- **Clients, Traffic Stats & QR Codes (`Servers` → `Clients`):** Full-width client workspace showing real per-client traffic (`Upload` / `Download` / `Total` via Xray Stats API + WireGuard `wg show wg0 dump`, persisted across restarts), last-seen activity, created date, single/all copy, and inline/fullscreen QR codes (including native WireGuard `.conf`).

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
