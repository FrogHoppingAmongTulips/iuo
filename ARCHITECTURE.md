# Архитектура проекта

## Структура каталогов
```text
tgvpn/
├── Cargo.toml
├── tgcloud.jsonc
├── .env.example
├── .gitignore
├── README.md
├── ARCHITECTURE.md
├── AGENT_RULES.md
├── CHANGELOG.md
├── deploy/
│   └── install-agent.sh
├── migrations/
│   └── 0001_init.sql
├── tgcloud/
│   ├── schema.js
│   ├── lib/
│   │   ├── auth.js
│   │   └── agent.js
│   ├── handlers/
│   │   ├── message.js
│   │   └── inline_query.js
│   └── endpoints/
│       ├── bootstrap.js
│       ├── saveUiState.js
│       ├── addServer.js
│       ├── deleteServer.js
│       ├── serverSummary.js
│       ├── serverPorts.js
│       ├── restartXray.js
│       ├── listProtocols.js
│       ├── toggleProtocol.js
│       ├── listClients.js
│       ├── createClient.js
│       ├── deleteClient.js
│       └── clientLinks.js
├── src/
│   ├── main.rs
│   ├── bin/
│   │   └── tgvpn-agent.rs
│   ├── agent/
│   │   └── mod.rs
│   ├── api/
│   │   ├── mod.rs
│   │   └── auth.rs
│   ├── bot/
│   │   ├── mod.rs
│   │   ├── handlers.rs
│   │   └── inline.rs
│   ├── core/
│   │   ├── mod.rs
│   │   ├── monitor.rs
│   │   ├── xray.rs
│   │   └── links.rs
│   ├── config.rs
│   ├── crypto.rs
│   ├── db/
│   │   └── mod.rs
│   └── ssh/
│       └── mod.rs
└── web/
    ├── package.json
    ├── vite.config.ts
    └── src/
        ├── App.tsx
        ├── api.ts
        ├── telegram.ts
        ├── types.ts
        └── components/
            ├── ThermalCanvas.tsx
            ├── ConnectSheet.tsx
            ├── DashboardTab.tsx
            ├── ProtocolsTab.tsx
            ├── ClientsTab.tsx
            └── QrModal.tsx
```

## Поток данных (Telegram Serverless + Rust-агент)
```text
Telegram App (Mini App / @syilo_bot)
        │  Telegram.WebApp.Serverless.call / InlineQuery
        ▼
Telegram Serverless (tgcloud)
  ├── Static Mini App (web/dist -> https://app<id>.tgcloud.ai/)
  ├── Cloud SQLite (servers, ui_state, cached_links) + kv (admin_id, mini_app_url)
  └── endpoints/*.js ── HTTP/HTTPS + Bearer token ──▶ tgvpn-agent (Rust, systemd на VPS)
                                                           └── Xray-core (Vision / XHTTP / Hysteria 2)
```

## Слои и ответственность
- `tgcloud/` — серверлесс-бэкенд на серверах Telegram: атомарная привязка `admin_id` в `kv`, облачная SQLite (без FK), проксирование команд к `tgvpn-agent` через `sdk/fetch`, кеш ссылок для мгновенного `inline_query`.
- `web/` — Telegram Mini App (React + TypeScript + Vite + Tailwind + Framer Motion): вызывает `Telegram.WebApp.Serverless.call`, рендерит QR-коды в браузере, хранит выбранный сервер и вкладку в `ui_state`.
- `src/agent/` и `src/bin/tgvpn-agent.rs` — автономный Rust-агент на целевом VPS: `Bearer`-авторизация (constant-time сравнение), локальное исполнение команд через `LocalExecutor`, шифрование ключей протоколов (`AES-256-GCM`) и управление `Xray-core` через общее ядро `src/core/`.
- `src/core/` — переиспользуемая бизнес-логика (`monitor`, `xray`, `links`), общая для локального SSH-бота `tgvpn` и VPS-агента `tgvpn-agent`.
