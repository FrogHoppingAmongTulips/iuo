<div align="center">

<img src="src/assets/app-icon.png" width="112" alt="iuo" />

# iuo

**Your VPS and VPN in one minimalist desktop app.**

Connect to a server over SSH, deploy VPN protocols in one click, hand out keys, and go online.

![Rust](https://img.shields.io/badge/Rust-000000?style=flat-square&logo=rust&logoColor=white)
![Tauri](https://img.shields.io/badge/Tauri_v2-24C8DB?style=flat-square&logo=tauri&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232A?style=flat-square&logo=react&logoColor=61DAFB)
![Platforms](https://img.shields.io/badge/macOS%20·%20Windows%20·%20Linux-111111?style=flat-square)
![Version](https://img.shields.io/badge/version-1.0.0-111111?style=flat-square)

</div>

---

## Download

| Platform | Architecture | File |
| :-- | :-- | :-- |
| **macOS** | Apple Silicon (M1–M4) | [`iuo_1.0.0_aarch64.dmg`](https://github.com/FrogHoppingAmongTulips/iuo/releases/download/v1.0.0/iuo_1.0.0_aarch64.dmg) |
| **macOS** | Intel | [`iuo_1.0.0_x64.dmg`](https://github.com/FrogHoppingAmongTulips/iuo/releases/download/v1.0.0/iuo_1.0.0_x64.dmg) |
| **Windows** | 64-bit installer | [`iuo_1.0.0_x64-setup.exe`](https://github.com/FrogHoppingAmongTulips/iuo/releases/download/v1.0.0/iuo_1.0.0_x64-setup.exe) |
| **Windows** | 64-bit MSI | [`iuo_1.0.0_x64_en-US.msi`](https://github.com/FrogHoppingAmongTulips/iuo/releases/download/v1.0.0/iuo_1.0.0_x64_en-US.msi) |
| **Linux** | Debian / Ubuntu | [`iuo_1.0.0_amd64.deb`](https://github.com/FrogHoppingAmongTulips/iuo/releases/download/v1.0.0/iuo_1.0.0_amd64.deb) |
| **Linux** | Fedora / RHEL | [`iuo-1.0.0-1.x86_64.rpm`](https://github.com/FrogHoppingAmongTulips/iuo/releases/download/v1.0.0/iuo-1.0.0-1.x86_64.rpm) |
| **Linux** | Any distro | [`iuo_1.0.0_amd64.AppImage`](https://github.com/FrogHoppingAmongTulips/iuo/releases/download/v1.0.0/iuo_1.0.0_amd64.AppImage) |

All builds: [Releases](https://github.com/FrogHoppingAmongTulips/iuo/releases)

> [!NOTE]
> The macOS build is not notarized. If macOS says the app is damaged, run once:
> ```bash
> xattr -cr /Applications/iuo.app
> ```

## Features

- **One-click VPN** — connect with a single button, global or direct mode.
- **Multi-hop chain** — route traffic through two servers in a row.
- **Split tunneling** — pick apps and sites that go with or without the VPN.
- **Protocols on demand** — install or remove any protocol on the server in one click.
- **Clients** — per-client traffic, last activity, one-tap key copy, and QR codes.
- **Secure by default** — SSH Ed25519 keys, host fingerprint check, AES-256-GCM local storage, hidden IPs.
- **Full cleanup** — wipe everything iuo installed from the server.
- **English and Russian** interface.

## Protocols

| Protocol | Transport |
| :-- | :-- |
| VLESS REALITY Vision | TCP |
| VLESS REALITY XHTTP | XHTTP |
| VLESS REALITY gRPC | gRPC |
| VLESS WebSocket TLS | WebSocket |
| Hysteria 2 | QUIC |
| Shadowsocks 2022 | TCP / UDP |
| Trojan TLS | TCP |
| VMess WebSocket TLS | WebSocket |
| WireGuard | UDP |

## Build from Source

Requirements: Rust (stable), Node.js 20+.

```bash
npm install
npm run tauri:dev
npm run tauri:build
```

## Verification

```bash
npm run build && (cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
```
