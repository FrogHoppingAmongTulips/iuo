# Архитектура проекта

## Структура каталогов
```text
vps-vpn-bot/
├── Cargo.toml
├── .env.example
├── .gitignore
├── README.md
├── ARCHITECTURE.md
├── AGENT_RULES.md
├── CHANGELOG.md
├── migrations/
│   └── 0001_init.sql
└── src/
    ├── main.rs
    ├── config.rs
    ├── crypto.rs
    ├── db/
    │   └── mod.rs
    ├── ssh/
    │   └── mod.rs
    ├── core/
    │   ├── mod.rs
    │   ├── monitor.rs
    │   ├── xray.rs
    │   └── links.rs
    └── bot/
        ├── mod.rs
        ├── handlers.rs
        └── inline.rs
```

## Слои и ответственность
- `config` — загрузка и строгая валидация переменных окружения из `.env`.
- `crypto` — шифрование секретов серверов (`AES-256-GCM`) и генерация SSH-ключей `Ed25519`.
- `db` — хранение серверов, состояния включённых протоколов, клиентов VPN и последнего открытого экрана (`ui_state`).
- `ssh` — асинхронный SSH-клиент (`russh`): авторизация по паролю/ключу, автоматическая установка публичного ключа в `authorized_keys`, выполнение команд с таймаутом и безопасная запись файлов.
- `core` — бизнес-логика, полностью изолированная от Telegram:
  - `monitor` — сбор метрик CPU, RAM, диска, сети, uptime, проверка портов (`ss -tulnp`), статус и рестарт `xray`.
  - `xray` — детект и on-demand установка `Xray-core` (`v26.3.27+`), генерация ключей REALITY и самоподписанного TLS-сертификата для Hysteria 2, сборка `config.json` и проверка через `xray run -test`.
  - `links` — формирование URI (`vless://`, `hysteria2://`) и генерация PNG QR-кодов в памяти.
- `bot` — интерфейс Telegram (`teloxide`): whitelist по `ADMIN_TELEGRAM_ID`, навигация в стиле Termius, экраны управления и inline-отправка ключей.

## Поток данных
```text
Telegram User -> Bot (whitelist + ui_state) -> Core Service -> SSH (Ed25519) -> VPS (Xray-core / systemd)
                                                   |
                                            SQLite (AES-256-GCM)
```

## Задел на Этап 2 (Telegram Mini App)
Слой `core` не зависит от `teloxide`. На втором этапе поверх него подключается HTTP/WebSocket-сервер (`axum`) с проверкой подписи `initData` и веб-интерфейс Mini App без переписывания бизнес-логики.
