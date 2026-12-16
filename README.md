# VPS VPN Bot

Лёгкий Telegram-бот на Rust для управления VPS по SSH в логике Termius, выборочной установки протоколов Xray-core (VLESS REALITY Vision, VLESS REALITY XHTTP, Hysteria 2) и быстрой выдачи клиентских ссылок и QR-кодов.

## Требования
- Rust (stable toolchain, `cargo` и `rustc`)
- Токен бота из `@BotFather` (для отправки ключей в чужие чаты включите Inline Mode командой `/setinline`)
- Ваш числовой `ADMIN_TELEGRAM_ID`
- Удалённый Linux VPS (Ubuntu/Debian) с SSH-доступом

## Быстрая настройка (одна команда)
```bash
cp .env.example .env && openssl rand -hex 32
```
Запишите `BOT_TOKEN`, `ADMIN_TELEGRAM_ID` и сгенерированный `MASTER_KEY` в `.env`.

## Запуск (одна команда)
```bash
cargo run --release
```

## Примеры использования
- `/start` — открыть последний активный сервер и экран или меню выбора серверов.
- «Добавить сервер» — ввести `IP:порт`, пользователя и пароль (сообщение с паролем сразу удаляется из чата, бот устанавливает SSH-ключ `Ed25519`).
- «Протоколы» — выборочно установить и включить на сервере VLESS REALITY Vision, VLESS REALITY XHTTP и/или Hysteria 2.
- «Клиенты» — добавить клиента, показать крупный QR-код на экране или отправить ключи в другой чат через `@имя_бота`.
- «Сервер» — посмотреть CPU, RAM, диск, сеть, uptime, проверить порты и перезапустить Xray.

## Проверка и тесты
```bash
cargo clippy --all-targets -- -D warnings && cargo test
```
