# iuo

Нативное десктопное приложение на Rust (`Tauri v2`) для macOS, Windows и Linux для управления VPS по SSH в стиле Termius, выборочной установки протоколов `Xray-core` (VLESS REALITY Vision, VLESS REALITY XHTTP, Hysteria 2), мониторинга ресурсов и быстрой выдачи клиентских ссылок и QR-кодов.

## Возможности
- Прямое подключение к VPS по SSH (`IP:порт`, пользователь, пароль -> автоматическая установка `Ed25519`-ключа и локальное шифрование `AES-256-GCM`).
- Список серверов с запоминанием последнего открытого сервера и раздела (логика Termius).
- Сводка сервера: CPU, RAM, диск, сеть, uptime, статус Xray, проверка открытых портов (`ss -tulnp`) и перезапуск Xray с предварительной валидацией (`xray run -test`).
- Выборочная установка и переключение протоколов: **VLESS REALITY Vision**, **VLESS REALITY XHTTP**, **Hysteria 2** (самоподписанный TLS с `pinSHA256`).
- Управление клиентами (одно имя сразу на все активные протоколы сервера), копирование ссылок и полноэкранный QR-код для сканирования с телефона.

## Установка готового пакета
Скачайте установщик из раздела **Releases** на GitHub:
- **macOS (Apple Silicon / Intel):** `iuo_*.dmg`
- **Windows:** `iuo_*_x64-setup.exe` или `iuo_*_x64_en-US.msi`
- **Linux:** `iuo_*.AppImage` или `iuo_*.deb`

## Сборка из исходников
Требования: Rust (stable toolchain) и Node.js 20+.

Установка зависимостей (одна команда):
```bash
npm install
```

Запуск в режиме разработки (одна команда):
```bash
npm run tauri:dev
```

Сборка установочного пакета под текущую ОС:
```bash
npm run tauri:build
```

## Проверка и тесты
```bash
npm run build && (cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
```
