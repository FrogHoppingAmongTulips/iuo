# История изменений

Все значимые изменения проекта фиксируются в этом файле.

## [1.8.3] — 2026-12-16
### Removed
- Deleted unused legacy components `ServerWorkspace.tsx` and `AuraWaveCanvas.tsx`.
- Removed unused `lucide-react` npm dependency, 9 unused translation keys, and unused `input[type="number"]` CSS rules.
- Removed unused Rust server CPU/RAM telemetry code and legacy IPC commands (`get_server_summary`, `get_server_ports`, `toggle_server_protocol`).

## [1.8.2] — 2026-12-16
### Added
- Clicking the client `Created` date in `Clients` toggles between the short creation date and the exact creation time (`HH:MM:SS`).

## [1.8.1] — 2026-12-16
### Fixed
- Fixed React 19 batched state updater bug in `hydrateServer` that skipped fetching client protocol keys on load and falsely displayed "No active protocols on this server" in `Clients` when protocols were installed.

## [1.8.0] — 2026-12-16
### Added
- **2-Server Multi-Hop Chaining (Double VPN):** When 2+ servers are added, a clean `+ 2nd server` / `→ <Server>` upward dropdown appears in the VPN dock; Xray automatically chains traffic through Server 1 → Server 2 via `sockopt.dialerProxy` with automatic best-protocol selection on the exit server and live route display (`Server 1 → Server 2`).
- **Additional Protocols:** Added **Shadowsocks 2022** (`2022-blake3-aes-256-gcm` with deterministic per-client 32-byte PSKs), **VMess WS TLS**, and **VLESS WebSocket TLS** (4th option inside grouped `VLESS`), all verified on `Xray-core v26.11.9` with full traffic stats, click-to-copy URIs, QR codes, and built-in desktop VPN support.
- **App Icon Update:** Replaced all macOS (`.icns`), Windows (`.ico`), PNG, and bundle icons with the user's crisp pixel-art Earth on black icon.

## [1.7.0] — 2026-12-16
### Changed
- Removed the background animation canvas behind the VPN `Connect` button, keeping a clean matte `#0B0B0D` screen with only the circular ring's smooth dark-gray / dark-green / crimson glow.
- Redesigned Split Tunneling into a simple, jargon-free dialog: removed manual `Enabled` and `TUN` switches, file paths, custom process input, and `sing-box`/`Xray` technical copy; added automatic TUN activation whenever apps are selected, filtered out macOS `/System/Applications/Utilities` clutter so real user apps appear first with native icons and checkmarks, renamed `Domains` to `Sites` with friendly presets, and auto-apply rules on `Done`.

## [1.6.3] — 2026-12-16
### Changed
- Set VPN idle/disconnected halo & ring back to calm dark charcoal-gray, reserving crimson red strictly for connection errors/unhealthy tunnel and muted dark green for connected/connecting, with slow smooth transitions across all 3 states.
- Removed secondary "Tap to disconnect" subtitle inside the VPN circular button.
- Replaced green highlight on copied client protocol rows with a subtle white sweep sheen + soft white border pulse.
- Converted "Hide server IPs by default" in `Settings` into a 2-option segmented pill (`Off | On` / `Выкл | Вкл`) with `Off` on the left.

## [1.6.2] — 2026-12-16
### Changed
- Switched VPN halo and ring strictly to muted standard dark green (connected) and crimson red (disconnected/error) with zero white glow and a slow, velvety green-to-red disconnect transition.
- Updated latency ping button to keep displaying the current `ms` value while refreshing and update cleanly in place once the probe completes (no `...` replacement).
- Simplified `Clients` protocol rows: removed visible raw URI strings (click a protocol row to copy immediately) and added a `QR` button that opens `QrModal` with a smooth spring/ease-out animation.

## [1.6.1] — 2026-12-16
### Changed
- Confined `AuraWaveCanvas` on `VPN` to a compact ~2–3 cm halo centered tightly around the Connect circle over matte `#0B0B0D` (no full-screen glare): emerald green glow when connecting/connected and crimson red on error.
- Removed the `Copy all` button from `Clients`.
- Removed port numbers from the upward VPN protocol selector menu.

## [1.6.0] — 2026-12-16
### Added
- **4-Tab Top Navigation (`VPN` | `Clients` | `Servers` | `Settings`):** Promoted `Clients` to a dedicated top-level tab and added `Settings` with live **English / Русский** language switching, default IP masking toggle, and server management (`Restart`, `Remove`, `Wipe`).
- **Native Desktop App Icons:** Pure-Rust `.icns` PNG chunk extraction displays real macOS icons (`Discord`, `Telegram`, `Firefox`, `Safari`, `Termius`, etc.) inside Split Tunneling app picker and chips.
- **WebGL Fluid Ribbon Background (`AuraWaveCanvas`):** Domain-warped organic fluid shader with luminous contour filaments — monochrome black & silver-white when connected and healthy, crimson-black on error, plus gradual hover brightness ramp (`duration-700` + shader hover response).
- **Upward Protocol Dropdown:** Replaced inline protocol buttons in the VPN dock with a compact upward-opening dropdown selector.

### Fixed
- Eliminated visual tearing and layout jumps when adding/deleting clients, protocols, or split rules by moving notices to floating toasts, preloading client links atomically before switching selection, fixing Split Tunnel modal height, removing inline `Cancel` button swaps, and using a calm `ConfirmModal` for destructive server actions.
- Eliminated `Last active` disappearing/flashing when jumping between `VPN` and `Clients` by caching per-server protocols, clients, links, and stats in `App.tsx`.
- Replaced relative `"Just now"` in `Last active` with exact local time/date (`Today, HH:MM` / `MMM D, HH:MM`).
- Removed IP display from the bottom VPN dock (keeping only latency `ms`) and added matching rounded pill outlines to `Remove`, `Wipe`, and `Delete` buttons.

## [1.5.0] — 2026-12-16
### Added
- **Expanded Protocols & Grouped VLESS:** Grouped `VLESS` row expanding into `REALITY Vision`, `REALITY XHTTP`, and `REALITY gRPC`, plus **Trojan TLS** (`pinnedPeerCertSha256`) and native **WireGuard** (`wg-quick@wg0` on VPS, `.conf`/QR export, and userspace `noKernelTun` desktop client support).
- **Per-Client Traffic & Activity Stats:** Live per-client `Upload`, `Download`, `Total`, `Last active`, and `Created` inspection via Xray Stats API (`127.0.0.1:10085`) and WireGuard `wg show wg0 dump`, accumulated monotonically in SQLite across service restarts.
- **Per-App & Domain Split Tunneling:** `SplitTunnelModal` with desktop app scanner (macOS `.app`, Windows `.exe`, Linux `.desktop`), quick domain presets (`.ru`, `.рф`, `discord.com`, `youtube.com`, etc.), `Bypass selected` / `Only selected via VPN` modes, Xray domain routing in System Proxy mode, and optional local `sing-box v1.11.15` TUN chained into Xray SOCKS5 for per-app split tunneling across all protocols.
- **IP Privacy Masking:** Masked all server IPs in the sidebar and Public IP in `VPN` behind `•••.•••.•••.•••` by default with click-to-reveal toggling.

### Fixed
- Eliminated the layout jump when switching from `Servers` to `VPN` by keeping `<main>` geometry constant across tabs.
- Fixed the macOS WKWebView 1px white vertical bar repaint artifact on switched client rows by removing stark white pills and fractional column widths.
- Changed default `Servers` sub-tab to **`Clients`** and widened the client workspace to full window width without cramped outer boxes.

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
