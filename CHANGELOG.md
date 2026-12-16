# История изменений

Все значимые изменения проекта фиксируются в этом файле.

## [1.4.0] — 2026-12-16
### Fixed
- Replaced removed `"allowInsecure": true` in Hysteria 2 client TLS config with `"pinnedPeerCertSha256"` and `"verifyPeerCertByName"` for `Xray-core v26.11.9` compatibility.
- Added tunnel health verification (`tunnel_healthy`) and fixed sub-millisecond ping clamping (`>= 1 ms`).
- Removed native up/down spinner arrows from the `Port` input and stripped raw `root@ip:port` clutter from the workspace header.

### Changed
- Restored a matte dark obsidian palette (`#0B0B0D` / `#141417`) inspired by Amnezia minimalism across login, `VPN`, and `Servers`.
- Replaced pixel dithering on login with a pure dark canvas and added `AuraWaveCanvas` on `VPN` — an organic flowing wave when connected (Yandex Music style) and a pulsing blood-crimson wave on connection error or unhealthy tunnel.
- Organized `Servers` into clean flat divided sub-tabs: `Protocols`, `Clients`, and `Manage`.

## [1.3.0] — 2026-12-16
### Added
- Built-in 1-click desktop VPN client (`VpnView`, `core/vpn.rs`, `infra/sysproxy.rs`): automatic download of local `Xray-core`, System Proxy activation for macOS/Windows/Linux, automatic proxy cleanup on disconnect and app exit, live external IP lookup, real latency ping (`ms`), protocol switching (`VLESS REALITY Vision`, `VLESS REALITY XHTTP`, `Hysteria 2`), and `Global` / `Direct` routing modes.

### Changed
- Translated the entire user interface and backend messages to English.
- Split the workspace into two clean top tabs: **`VPN`** and **`Servers`**.
- Refined `DitherBackdrop` into a clean edge-only blue-and-white dither contour with a dark high-contrast center safe zone so `Name` and all form labels remain crisp and readable.

## [1.2.0] — 2026-12-16
### Исправлено
- Исправлена ошибка `core: Failed to get format of /usr/local/etc/xray/config.json.next`: временный файл переименован в `config.next.json` с явным флагом `-format json`.
- Добавлена настройка владельца и прав `hy2.key` под пользователя systemd-сервиса `xray`.
- Добавлен автовыбор свободного порта при конфликте с посторонним процессом на VPS (например, при занятом `UDP :443`).

### Изменено и добавлено
- Интерфейс переработан в строгий минимализм в сине-белой палитре (`Underleaf`): убраны руки, декоративные рамки, лишние подписи, мелкие значки и статистика CPU/RAM/Диска/Сети.
- Экран входа: деликатный сине-белый точечный градиент (`DitherBackdrop`), только `iuo`, 5 полей подключения и кнопка входа.
- Единый экран на сервер в стиле AmneziaVPN: вместо ползунков добавлены кнопки `Установить` и `Удалить протокол`, а также полная очистка VPS от `iuo` (`Xray-core`, конфиги, сертификаты и SSH-ключ приложения).

## [1.1.0] — 2026-12-16
### Изменено
- Полная переработка интерфейса под широкоформатный десктоп (`1280×820`, минимум `960×680`): убрана мобильная навигация, добавлен единый боковой сайдбар с разделами и узлами.
- Обновлён стартовый экран SSH-подключения: полноэкранная композиция с двумя halftone-руками, указывающими на форму, и плавной анимацией перехода в рабочую панель.
- Обновлена иконка приложения (`.icns`, `.ico`, PNG и значок внутри интерфейса) из пользовательского синего сетевого изображения.
- На вкладке «Обзор» добавлена интерактивная изометрическая 3D-стойка серверов (`IsometricRack`) с подсветкой активного узла и выноской телеметрии, а также 12-колоночная bento-сетка метрик и портов.
- Раздел «Протоколы» перестроен в 3-колоночную сетку индексированных карточек (`001`–`003`), а «Клиенты» — в двухпанельный split-view с живым предпросмотром QR-кода.

## [1.0.0] — 2026-12-16
### Добавлено
- Нативное кроссплатформенное десктопное приложение **`iuo`** на **Rust (`Tauri v2`) + React/TypeScript** для macOS, Windows и Linux.
- Прямой асинхронный SSH-движок (`russh`) с проверкой отпечатка сервера, автоустановкой `Ed25519`-ключа и локальным шифрованием `AES-256-GCM` в системном хранилище ОС.
- Интерфейс в тёмной теме с боковой панелью серверов (Termius), спектральной анимацией `ThermalCanvas`, мониторингом CPU/RAM/диска/сети/портов, перезапуском Xray, выборочным управлением протоколами (`VLESS REALITY Vision`, `VLESS REALITY XHTTP`, `Hysteria 2`), клиентами и полноэкранным QR-кодом.
- GitHub Actions CI (`ci.yml`) и автоматическая сборка релизных установщиков под macOS (`.dmg`), Windows (`.msi`/`.exe`) и Linux (`.deb`/`.AppImage`) (`release.yml`).
