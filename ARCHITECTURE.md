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
│   │   ├── app-icon.png
│   │   ├── hand-robot-left.png
│   │   └── hand-human-right.png
│   ├── types/
│   │   └── index.ts
│   ├── services/
│   │   └── desktopApi.ts
│   └── components/
│       ├── ConnectSheet.tsx
│       ├── IsometricRack.tsx
│       ├── DashboardTab.tsx
│       ├── ProtocolsTab.tsx
│       ├── ClientsTab.tsx
│       ├── QrModal.tsx
│       └── ThermalCanvas.tsx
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
        │   └── clients.rs
        ├── core/
        │   ├── mod.rs
        │   ├── monitor.rs
        │   ├── xray.rs
        │   └── links.rs
        └── infra/
            ├── mod.rs
            ├── crypto.rs
            ├── db.rs
            └── ssh.rs
```

## Слои и ответственность
- `src/` (Frontend — React 19, TypeScript, Tailwind CSS, Framer Motion):
  - `types/` — единые контракты данных IPC.
  - `services/desktopApi.ts` — типизированная обёртка над `invoke()` из `@tauri-apps/api/core`.
  - `assets/` — иконка приложения и высокочёткая halftone-графика экрана входа.
  - `components/` — широкоформатные десктопные экраны и визуальные модули (`ConnectSheet`, `IsometricRack`, `DashboardTab`, `ProtocolsTab`, `ClientsTab`, `QrModal`).
- `src-tauri/src/` (Backend — Rust + Tauri v2):
  - `commands/` — тонкий IPC-слой, принимающий вызовы интерфейса и преобразующий результаты `AppCore` в DTO.
  - `core/` — предметная логика без привязки к Tauri (`monitor`, `xray`, `links`, `AppCore`).
  - `infra/` — инфраструктурные адаптеры:
    - `crypto` — шифрование `AES-256-GCM`, генерация SSH-ключей `Ed25519`, автоинициализация локального `master.key` в системной папке приложения ОС.
    - `db` — локальная SQLite (`servers`, `server_protocols`, `vpn_clients`, `ui_state`) с миграциями.
    - `ssh` — асинхронный SSH-клиент (`russh`): авторизация, проверка отпечатка сервера (TOFU), автоустановка публичного ключа и атомарная запись файлов.

## Поток данных
```text
React UI (WebView) ── Tauri IPC invoke() ──▶ commands/ ──▶ core/AppCore ──▶ infra/ssh ──▶ VPS (Xray-core / systemd)
                                                                │
                                                        infra/db + crypto
                                                    (SQLite + AES-256-GCM)
```
