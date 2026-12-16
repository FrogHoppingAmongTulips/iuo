# История изменений

Все значимые изменения проекта фиксируются в этом файле.

## [0.3.0] — 2026-12-16
### Добавлено
- Полноценная поддержка **Telegram Serverless (`tgcloud`)**: `tgcloud.jsonc`, облачная схема SQLite (`tgcloud/schema.js`), атомарная авторизация владельца в `kv` (`tgcloud/lib/auth.js`), обработчики `message` и `inline_query`, 13 Mini App endpoints и хостинг статики `web/dist` на инфраструктуре Telegram.
- Автономный Rust-агент `tgvpn-agent` (`src/agent/mod.rs`, `src/bin/tgvpn-agent.rs`) с `Bearer`-авторизацией (constant-time), локальным `LocalExecutor` и скриптом `systemd`-установки `deploy/install-agent.sh`.
- Клиентская генерация QR-кодов в Mini App (`qrcode`) и интеграция `web/src/api.ts` с официальным мостом `Telegram.WebApp.Serverless.call`.

## [0.2.0] — 2026-12-16
### Добавлено
- Встроенный HTTP-сервер на `axum` с проверкой Telegram `initData` (`HMAC-SHA256`, свежесть `auth_date`, whitelist `ADMIN_TELEGRAM_ID`) и раздачей статики Mini App (`web/dist`).
- Telegram Mini App (`web/` на React + TypeScript + Vite + Tailwind CSS + Framer Motion) с тёмной темой, спектральной Canvas-анимацией, обзором метрик/портов, тумблерами протоколов Xray, клиентами, полноэкранным QR-кодом и inline-отправкой.

## [0.1.0] — 2026-12-16
### Изменено
- Проект перенесён в `/Users/a110110/Documents/tgvpn` и переименован в `tgvpn`.

### Добавлено
- Каркас проекта на Rust, конфигурация, шифрование `AES-256-GCM`, генерация SSH-ключей `Ed25519`, хранилище SQLite, асинхронный SSH-клиент (`russh`), мониторинг VPS, менеджер `Xray-core` (VLESS REALITY Vision/XHTTP, Hysteria 2), генерация ссылок и QR-кодов, интерфейс Telegram-бота (`teloxide`).
