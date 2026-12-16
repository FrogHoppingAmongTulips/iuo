# Архитектура проекта

## Структура каталогов
```text
tgvpn/
├── Cargo.toml
├── .env.example
├── .gitignore
├── README.md
├── ARCHITECTURE.md
├── AGENT_RULES.md
├── CHANGELOG.md
├── migrations/
│   └── 0001_init.sql
├── src/
│   ├── main.rs
│   ├── config.rs
│   ├── crypto.rs
│   ├── db/
│   │   └── mod.rs
│   ├── ssh/
│   │   └── mod.rs
│   ├── core/
│   │   ├── mod.rs
│   │   ├── monitor.rs
│   │   ├── xray.rs
│   │   └── links.rs
│   ├── api/
│   │   ├── mod.rs
│   │   └── auth.rs
│   └── bot/
│       ├── mod.rs
│       ├── handlers.rs
│       └── inline.rs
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

## Слои и ответственность
- `config` — загрузка и валидация `.env` (`BOT_TOKEN`, `ADMIN_TELEGRAM_ID`, `MASTER_KEY`, `DATABASE_URL`, `API_BIND`, `WEBAPP_URL`).
- `crypto` — шифрование секретов серверов (`AES-256-GCM`) и генерация SSH-ключей `Ed25519`.
- `db` — SQLite-хранилище серверов, протоколов, клиентов и последнего открытого экрана (`ui_state`).
- `ssh` — асинхронный SSH-клиент (`russh`): авторизация по паролю/ключу, автоустановка публичного ключа в `authorized_keys`, выполнение команд с таймаутом и атомарная запись файлов.
- `core` — бизнес-логика, полностью изолированная от интерфейсов:
  - `monitor` — сбор метрик CPU, RAM, диска, сети, uptime, проверка портов (`ss -tulnp`), статус и рестарт `xray`.
  - `xray` — детект и on-demand установка `Xray-core` (`v26.3.27+`), генерация ключей REALITY и самоподписанного TLS-сертификата для Hysteria 2, сборка `config.json` и проверка через `xray run -test`.
  - `links` — формирование URI (`vless://`, `hysteria2://`) и генерация PNG QR-кодов в памяти.
- `api` — встроенный `axum` HTTP-сервер: проверка подписи Telegram `initData` (`HMAC-SHA256` + `ADMIN_TELEGRAM_ID`), REST API поверх `AppCore` и раздача собранного фронтенда `web/dist`.
- `bot` — интерфейс Telegram (`teloxide`): кнопка запуска Mini App (`MenuButtonWebApp` + inline-кнопка), текстовые экраны управления и inline-отправка ключей.
- `web` — Telegram Mini App на React, TypeScript, Vite и Tailwind CSS.

## Контракт REST API
Все `/api/*` маршруты (кроме `/api/health`) требуют заголовок `X-Telegram-Init-Data` с валидной подписью администратора:
- `GET /api/bootstrap` — пользователь, `ui_state` и список серверов.
- `PUT /api/ui-state` — сохранение активного сервера и вкладки.
- `GET /api/servers`, `POST /api/servers`, `DELETE /api/servers/{id}` — управление серверами.
- `GET /api/servers/{id}/summary`, `GET /api/servers/{id}/ports`, `POST /api/servers/{id}/restart` — мониторинг, порты и перезапуск Xray.
- `GET /api/servers/{id}/protocols`, `POST /api/servers/{id}/protocols/{kind}/toggle` — состояние и переключение протоколов.
- `GET /api/servers/{id}/clients`, `POST /api/servers/{id}/clients`, `DELETE /api/servers/{id}/clients/{cid}` — управление клиентами.
- `GET /api/servers/{id}/clients/{cid}/links` — ссылки и QR-коды (PNG Data URL) клиента.
