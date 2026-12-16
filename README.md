# tgvpn

Telegram-бот и Telegram Mini App на базе **Telegram Serverless (`tgcloud`)** и лёгкого **Rust-агента (`tgvpn-agent`)** для управления VPN VPS (Xray-core: VLESS REALITY Vision, VLESS REALITY XHTTP, Hysteria 2), мониторинга, проверки портов и быстрой выдачи клиентских ссылок и QR-кодов — без отдельного сервера под бота и без `cloudflared`.

## Требования
- Node.js 20+ (`npx @tgcloud/cli` для деплоя в облако Telegram и сборки `web/dist`)
- Rust (stable toolchain — для сборки `tgvpn-agent` под Linux VPS)
- Бот в `@BotFather` с включёнными **Serverless** (`CLI Access` -> токен) и **Inline Mode** (`/setinline`)
- Целевой Linux VPS (Ubuntu/Debian) с правами `root` для установки `tgvpn-agent`

## Деплой бота и Mini App на сервера Telegram (3 команды)
1. В `@BotFather` откройте своего бота -> **Serverless** -> **Enable** -> **CLI Access** и скопируйте CLI-токен.
2. Соберите Mini App, авторизуйте CLI и отправьте проект в облако Telegram:
```bash
cd /Users/a110110/Documents/tgvpn
(cd web && npm install && npm run build)
npx @tgcloud/cli login
npx @tgcloud/cli push && npx @tgcloud/cli migrate
```
3. Команда `push` выведет постоянный HTTPS-адрес вида `https://app<id>.tgcloud.ai/`. Укажите его кнопкой меню в `@BotFather` (или откройте Mini App один раз — бот сам сохранит адрес и привяжет кнопку меню «Панель»).
4. Первый аккаунт Telegram, отправивший `/start` или открывший Mini App, автоматически закрепляется владельцем бота (`admin_id` в `kv`); все остальные пользователи блокируются.

## Установка Rust-агента `tgvpn-agent` на VPN VPS
Соберите агент на целевом Linux VPS (или через кросс-компиляцию для `x86_64-unknown-linux-gnu`):
```bash
cargo build --release --bin tgvpn-agent
sudo bash deploy/install-agent.sh ./target/release/tgvpn-agent
```
Установщик настроит `systemd`-сервис на порту `9443` и создаст случайный токен в `/etc/tgvpn-agent/agent.token`. Прочитайте токен командой `sudo cat /etc/tgvpn-agent/agent.token` и добавьте сервер прямо в Mini App.

## Проверка и тесты
```bash
export PATH="$HOME/.cargo/bin:$PATH"
cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test && (cd web && npm run build)
```
