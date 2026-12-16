# Архитектура проекта iuo

## Структура каталогов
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
│   └── components/
│       ├── AuraWaveCanvas.tsx
│       ├── ConnectSheet.tsx
│       ├── VpnView.tsx
│       ├── ServerWorkspace.tsx
│       └── QrModal.tsx
└── src-tauri/
    ├── Cargo.toml
    ├── build.rs
    ├── tauri.conf.json
    ├── capabilities/
    │   └── default.json
    ├── icons/
    ├── migrations/
    │   └── 0001_init.sql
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
        │   └── vpn.rs
        ├── core/
        │   ├── mod.rs
        │   ├── monitor.rs
        │   ├── vpn.rs
        │   ├── xray.rs
        │   └── links.rs
        └── infra/
            ├── mod.rs
            ├── crypto.rs
            ├── db.rs
            ├── ssh.rs
            └── sysproxy.rs
```

## Слои и ответственность
- `src/` (Frontend — React 19, TypeScript, Tailwind CSS, Framer Motion):
  - `types/` — единые контракты данных IPC.
  - `services/desktopApi.ts` — типизированная обёртка над `invoke()` из `@tauri-apps/api/core`.
  - `assets/` — синяя иконка приложения.
  - `components/` — matte dark login (`ConnectSheet`), 1-click desktop VPN view with reactive organic aura wave (`AuraWaveCanvas`, `VpnView`), Amnezia-style server tabs (`ServerWorkspace`: `Protocols` / `Clients` / `Manage`), and QR modal (`QrModal`).
- `src-tauri/src/` (Backend — Rust + Tauri v2):
  - `commands/` — thin IPC layer (`servers`, `protocols`, `clients`, `vpn`, `monitor`).
  - `core/` — domain logic (`vpn` local Xray lifecycle/ping/IP probe, `xray`, `links`, `monitor`, `AppCore`).
  - `infra/` — infrastructure adapters (`crypto` AES-256-GCM/Ed25519, `db` SQLite, `ssh` russh, `sysproxy` macOS/Windows/Linux system proxy).

## Поток данных
```text
React UI (WebView) ── Tauri IPC invoke() ──▶ commands/ ──▶ core/AppCore ──▶ infra/ssh ──▶ VPS (Xray-core / systemd)
                                                                │
                                                        infra/db + crypto
                                                    (SQLite + AES-256-GCM)
```
