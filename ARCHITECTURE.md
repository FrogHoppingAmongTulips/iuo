# Architecture — iuo

## Directory Structure
```text
iuo/
├── .github/
│   └── workflows/
│       ├── ci.yml
│       └── release.yml
├── .env.example
├── .gitignore
├── README.md
├── ARCHITECTURE.md
├── AGENT_RULES.md
├── CHANGELOG.md
├── package.json
├── tsconfig.json
├── vite.config.ts
├── index.html
├── src/
│   ├── main.tsx
│   ├── index.css
│   ├── App.tsx
│   ├── assets/
│   │   └── app-icon.png
│   ├── types/
│   │   └── index.ts
│   ├── services/
│   │   └── desktopApi.ts
│   ├── i18n/
│   │   └── translations.ts
│   └── components/
│       ├── AuraWaveCanvas.tsx
│       ├── ClientsView.tsx
│       ├── ConfirmModal.tsx
│       ├── ConnectSheet.tsx
│       ├── ProtocolsView.tsx
│       ├── QrModal.tsx
│       ├── SettingsView.tsx
│       ├── SplitTunnelModal.tsx
│       └── VpnView.tsx
└── src-tauri/
    ├── Cargo.toml
    ├── build.rs
    ├── tauri.conf.json
    ├── capabilities/
    │   └── default.json
    ├── icons/
    ├── migrations/
    │   ├── 0001_init.sql
    │   ├── 0002_stats_and_rules.sql
    │   └── 0003_app_settings.sql
    └── src/
        ├── main.rs
        ├── lib.rs
        ├── error.rs
        ├── commands/
        │   ├── mod.rs
        │   ├── servers.rs
        │   ├── monitor.rs
        │   ├── protocols.rs
        │   ├── clients.rs
        │   ├── routing.rs
        │   └── vpn.rs
        ├── core/
        │   ├── mod.rs
        │   ├── monitor.rs
        │   ├── vpn.rs
        │   ├── singbox.rs
        │   ├── wireguard.rs
        │   ├── xray.rs
        │   └── links.rs
        └── infra/
            ├── mod.rs
            ├── apps.rs
            ├── crypto.rs
            ├── db.rs
            ├── ssh.rs
            └── sysproxy.rs
```

## Layers & Responsibilities
- `src/` (Frontend — React 19, TypeScript, Tailwind CSS, Framer Motion):
  - `types/` — IPC data contracts (`ServerItem`, `ProtocolItem`, `ClientItem`, `ClientStatItem`, `SplitTunnelState`, `InstalledAppItem`, `VpnStatus`).
  - `services/desktopApi.ts` — typed wrapper around Tauri `invoke()` with dev preview fallback.
  - `components/` — matte dark login (`ConnectSheet`), 1-click VPN view with organic wave (`AuraWaveCanvas`, `VpnView`), per-app + domain split tunneling modal (`SplitTunnelModal`), full-width `Clients`-first workspace with traffic stats and grouped `VLESS` + `Hysteria 2` + `Trojan TLS` + `WireGuard` (`ServerWorkspace`), and fullscreen QR modal (`QrModal`).
- `src-tauri/src/` (Backend — Rust + Tauri v2):
  - `commands/` — thin IPC layer (`servers`, `protocols`, `clients`, `routing`, `vpn`, `monitor`).
  - `core/` — domain logic (`xray` server/stats config + `StatsService` API, `wireguard` `wg0` lifecycle & peer dump parser, `links` URI & `.conf` builder, `vpn` local Xray lifecycle/ping/IP probe, `singbox` TUN engine chained into Xray SOCKS5, `AppCore`).
  - `infra/` — infrastructure adapters (`apps` macOS/Windows/Linux installed app scanner, `crypto` AES-256-GCM/Ed25519, `db` SQLite with monotonic stats & split rules, `ssh` russh, `sysproxy` OS system proxy).

## Data Flow
```text
React UI (WebView) ── Tauri IPC invoke() ──▶ commands/ ──▶ core/AppCore ──▶ infra/ssh ──▶ VPS (Xray-core + WireGuard)
                                                  │              │
                                         core/vpn + singbox   infra/db + crypto
                                      (System Proxy / TUN)   (SQLite + AES-256-GCM)
```
