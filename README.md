# tgvpn

Лёгкий Telegram-бот и Telegram Mini App на Rust для управления VPS по SSH в логике Termius, выборочной установки протоколов Xray-core (VLESS REALITY Vision, VLESS REALITY XHTTP, Hysteria 2) и быстрой выдачи клиентских ссылок и QR-кодов.

## Требования
- Rust (stable toolchain, `cargo` и `rustc`)
- Node.js 20+ (для сборки фронтенда `web/`)
- `cloudflared` (для локального HTTPS-туннеля Mini App) или собственный домен с HTTPS на VPS
- Токен бота из `@BotFather` (включите Inline Mode командой `/setinline`) и ваш `ADMIN_TELEGRAM_ID`
- Удалённый Linux VPS (Ubuntu/Debian) с SSH-доступом

## Быстрая настройка (одна команда)
```bash
cp .env.example .env && openssl rand -hex 32 && (cd web && npm install && npm run build)
```
Запишите `BOT_TOKEN`, `ADMIN_TELEGRAM_ID` и сгенерированный `MASTER_KEY` в `.env`.

## Локальный запуск с Mini App
1. В первом окне терминала поднимите бесплатный HTTPS-туннель:
```bash
cloudflared tunnel --url http://127.0.0.1:8080
```
2. Скопируйте выданный адрес `https://....trycloudflare.com` в строку `WEBAPP_URL=` файла `.env`.
3. Во втором окне терминала запустите `tgvpn`:
```bash
export PATH="$HOME/.cargo/bin:$PATH" && cargo run --release
```
4. В Telegram откройте бота, отправьте `/start` и нажмите **«Открыть приложение»** (или кнопку меню **«Панель»**).

## Основные возможности
- Подключение VPS по SSH прямо внутри Mini App (пароль используется один раз для установки ключа `Ed25519` и не сохраняется).
- Переключатель серверов и сохранение последнего открытого экрана (логика Termius).
- Сводка сервера (CPU, RAM, диск, сеть, uptime, статус Xray), проверка открытых портов и перезапуск Xray.
- Выборочная установка и переключение протоколов: **VLESS REALITY Vision**, **VLESS REALITY XHTTP**, **Hysteria 2**.
- Клиенты с полноэкранным QR-кодом, копированием ссылок и отправкой ключей в чужие чаты через Inline Mode (`@имя_бота`).

## Проверка и тесты
```bash
cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test && (cd web && npm run build)
```
