import type { AppLanguage } from "../types";

export interface Translations {
  tabs: {
    vpn: string;
    clients: string;
    servers: string;
    settings: string;
  };
  common: {
    addServer: string;
    close: string;
    done: string;
    cancel: string;
    add: string;
    added: string;
    remove: string;
    removing: string;
    delete: string;
    deleting: string;
    install: string;
    installing: string;
    installed: string;
    copy: string;
    copyConfig: string;
    copyLink: string;
    copied: string;
    fullscreen: string;
    on: string;
    off: string;
    enabled: string;
    disabled: string;
    clickToRevealIp: string;
    clickToHideIp: string;
    startupError: string;
    today: string;
  };
  connect: {
    title: string;
    name: string;
    ip: string;
    port: string;
    username: string;
    password: string;
    show: string;
    hide: string;
    connect: string;
    connecting: string;
    connected: string;
    fillFields: string;
    invalidPort: string;
  };
  vpn: {
    connect: string;
    connecting: string;
    connected: string;
    disconnecting: string;
    notWorking: string;
    setup: string;
    tapToDisconnect: string;
    tapToStop: string;
    tunActiveTap: string;
    tunnelBrokenHint: string;
    installProtocolCta: string;
    noProtocolInstalled: string;
    checkPing: string;
    testLatency: string;
    split: string;
    global: string;
    direct: string;
    addSecondServer: string;
    singleServer: string;
  };
  clients: {
    newClientPlaceholder: string;
    emptyList: string;
    selectClient: string;
    refreshStats: string;
    refreshing: string;
    trafficSpent: string;
    lastActive: string;
    noActivityYet: string;
    created: string;
    installProtocolFirst: string;
    openProtocols: string;
    noActiveProtocols: string;
  };
  protocols: {
    vlessTitle: string;
    vlessSubtitle: string;
    vlessFormatsCount: string;
    formatsBtn: string;
    hideFormatsBtn: string;
    installedCount: (count: number) => string;
    visionDesc: string;
    xhttpDesc: string;
    grpcDesc: string;
    wsDesc: string;
    hy2Desc: string;
    ss2022Desc: string;
    trojanDesc: string;
    vmessDesc: string;
    wgDesc: string;
  };
  split: {
    title: string;
    bypassLabel: string;
    onlyLabel: string;
    bypassHint: string;
    onlyHint: string;
    appsTab: string;
    sitesTab: string;
    searchAppsPlaceholder: string;
    scanningApps: string;
    noAppsFound: string;
    customSitePlaceholder: string;
    noSitesAdded: string;
    selectedCount: (count: number) => string;
    noneSelected: string;
    applying: string;
  };
  settings: {
    generalSection: string;
    languageTitle: string;
    languageDesc: string;
    maskIpsTitle: string;
    maskIpsDesc: string;
    serverSection: string;
    restartTitle: string;
    restartDesc: string;
    restartBtn: string;
    restarting: string;
    restartSuccess: string;
    removeTitle: string;
    removeDesc: string;
    removeBtn: string;
    removeConfirmTitle: string;
    removeConfirmBody: (name: string) => string;
    wipeTitle: string;
    wipeDesc: string;
    wipeBtn: string;
    wiping: string;
    wipeConfirmTitle: string;
    wipeConfirmBody: (name: string) => string;
  };
}

const EN: Translations = {
  tabs: {
    vpn: "VPN",
    clients: "Clients",
    servers: "Servers",
    settings: "Settings",
  },
  common: {
    addServer: "Add server",
    close: "Close",
    done: "Done",
    cancel: "Cancel",
    add: "Add",
    added: "Added",
    remove: "Remove",
    removing: "Removing...",
    delete: "Delete",
    deleting: "Deleting...",
    install: "Install",
    installing: "Installing...",
    installed: "Installed",
    copy: "Copy",
    copyConfig: "Copy config",
    copyLink: "Copy link",
    copied: "Copied",
    fullscreen: "Fullscreen",
    on: "On",
    off: "Off",
    enabled: "Enabled",
    disabled: "Disabled",
    clickToRevealIp: "Click to reveal IP",
    clickToHideIp: "Click to hide IP",
    startupError: "Startup error",
    today: "Today",
  },
  connect: {
    title: "Add Server",
    name: "Name",
    ip: "IP",
    port: "Port",
    username: "Username",
    password: "Password",
    show: "show",
    hide: "hide",
    connect: "Connect",
    connecting: "Connecting...",
    connected: "Connected",
    fillFields: "Fill in name, IP, username, and password.",
    invalidPort: "Port must be between 1 and 65535.",
  },
  vpn: {
    connect: "Connect",
    connecting: "Connecting",
    connected: "Connected",
    disconnecting: "Disconnecting",
    notWorking: "Not working",
    setup: "Setup",
    tapToDisconnect: "Tap to disconnect",
    tapToStop: "Tap to stop",
    tunActiveTap: "TUN active · Tap to stop",
    tunnelBrokenHint: "No traffic through VPN — check server firewall/port or switch protocol.",
    installProtocolCta: "Install a protocol",
    noProtocolInstalled: "No protocol",
    checkPing: "Check",
    testLatency: "Test latency",
    split: "Split",
    global: "Global",
    direct: "Direct",
    addSecondServer: "+ 2nd server",
    singleServer: "Single server",
  },
  clients: {
    newClientPlaceholder: "New client",
    emptyList: "Add a client to generate keys and track usage.",
    selectClient: "Select a client on the left or create a new one.",
    refreshStats: "Refresh stats",
    refreshing: "Refreshing...",
    trafficSpent: "Traffic spent",
    lastActive: "Last active",
    noActivityYet: "No activity yet",
    created: "Created",
    installProtocolFirst: "Install a protocol first to generate access keys.",
    openProtocols: "Open Servers",
    noActiveProtocols: "No active protocols on this server.",
  },
  protocols: {
    vlessTitle: "VLESS",
    vlessSubtitle:
      "Modern XTLS protocol with REALITY and TLS transports. Click to choose Vision, XHTTP, gRPC, or WebSocket.",
    vlessFormatsCount: "4 formats",
    formatsBtn: "Formats",
    hideFormatsBtn: "Hide",
    installedCount: (count) => `${count} installed`,
    visionDesc: "Stable TCP tunnel with XTLS Vision flow and maximum client compatibility.",
    xhttpDesc: "Modern HTTP/2–3 stream transport engineered for strict DPI filtering.",
    grpcDesc: "Multiplexed gRPC framing over REALITY for steady persistent connections.",
    wsDesc: "WebSocket over pinned TLS — reliable fallback for CDN and restricted networks.",
    hy2Desc:
      "High-speed UDP/QUIC protocol with TLS certificate pinning, ideal for unstable mobile links.",
    ss2022Desc:
      "Modern AEAD-2022 Shadowsocks cipher with minimal overhead and broad client support.",
    trojanDesc:
      "Lightweight TLS-encrypted TCP tunnel with pinned certificate verification and broad support.",
    vmessDesc: "Classic encrypted VMess over WebSocket + TLS for broad app compatibility.",
    wgDesc:
      "Fast kernel-level UDP VPN tunnel on the VPS with native .conf files and scannable QR codes.",
  },
  split: {
    title: "Split Tunneling",
    bypassLabel: "Without VPN",
    onlyLabel: "Only via VPN",
    bypassHint: "Everything goes through VPN; selected items below connect directly.",
    onlyHint: "Only selected items below go through VPN; everything else connects directly.",
    appsTab: "Apps",
    sitesTab: "Sites",
    searchAppsPlaceholder: "Search apps...",
    scanningApps: "Loading apps...",
    noAppsFound: "No apps found.",
    customSitePlaceholder: "Add site (e.g. ozon.ru)",
    noSitesAdded: "Pick a preset above or type any site.",
    selectedCount: (count) => `${count} selected`,
    noneSelected: "No rules active",
    applying: "Applying...",
  },
  settings: {
    generalSection: "General",
    languageTitle: "Language",
    languageDesc: "Choose the interface language for iuo.",
    maskIpsTitle: "Hide server IPs by default",
    maskIpsDesc: "Mask server IP addresses in the sidebar until clicked.",
    serverSection: "Server management",
    restartTitle: "Restart Xray service",
    restartDesc: "Validate configuration and restart Xray-core on this VPS.",
    restartBtn: "Restart",
    restarting: "Restarting...",
    restartSuccess: "Xray service restarted.",
    removeTitle: "Remove server from app",
    removeDesc: "Delete this entry locally without touching files or protocols on the VPS.",
    removeBtn: "Remove",
    removeConfirmTitle: "Remove server from app?",
    removeConfirmBody: (name) =>
      `Server "${name}" will be removed from iuo locally. All VPN protocols on the VPS will remain untouched.`,
    wipeTitle: "Wipe server from iuo",
    wipeDesc:
      "Uninstall Xray-core, WireGuard (wg0), configs, certificates, and iuo's SSH key from the VPS, then remove from app.",
    wipeBtn: "Wipe",
    wiping: "Wiping...",
    wipeConfirmTitle: "Wipe server completely?",
    wipeConfirmBody: (name) =>
      `This will uninstall Xray-core, WireGuard (wg0), configs, certificates, and iuo's SSH key from "${name}", then remove it from the app.`,
  },
};

const RU: Translations = {
  tabs: {
    vpn: "VPN",
    clients: "Клиенты",
    servers: "Серверы",
    settings: "Настройки",
  },
  common: {
    addServer: "Добавить сервер",
    close: "Закрыть",
    done: "Готово",
    cancel: "Отмена",
    add: "Добавить",
    added: "Добавлено",
    remove: "Удалить",
    removing: "Удаление...",
    delete: "Удалить",
    deleting: "Удаление...",
    install: "Установить",
    installing: "Установка...",
    installed: "Установлен",
    copy: "Копировать",
    copyConfig: "Копировать конфиг",
    copyLink: "Копировать ссылку",
    copied: "Скопировано",
    fullscreen: "На весь экран",
    on: "Вкл",
    off: "Выкл",
    enabled: "Включено",
    disabled: "Выключено",
    clickToRevealIp: "Нажмите, чтобы показать IP",
    clickToHideIp: "Нажмите, чтобы скрыть IP",
    startupError: "Ошибка запуска",
    today: "Сегодня",
  },
  connect: {
    title: "Новый сервер",
    name: "Название",
    ip: "IP или домен",
    port: "Порт",
    username: "Пользователь",
    password: "Пароль",
    show: "показать",
    hide: "скрыть",
    connect: "Подключить",
    connecting: "Подключение...",
    connected: "Подключено",
    fillFields: "Заполните название, IP, пользователя и пароль.",
    invalidPort: "Порт должен быть от 1 до 65535.",
  },
  vpn: {
    connect: "Подключить",
    connecting: "Подключение",
    connected: "Подключено",
    disconnecting: "Отключение",
    notWorking: "Не работает",
    setup: "Настроить",
    tapToDisconnect: "Нажмите, чтобы отключить",
    tapToStop: "Нажмите, чтобы остановить",
    tunActiveTap: "TUN активен · Нажмите, чтобы остановить",
    tunnelBrokenHint:
      "Трафик не проходит через VPN — проверьте порт/фаервол сервера или смените протокол.",
    installProtocolCta: "Установить протокол",
    noProtocolInstalled: "Нет протоколов",
    checkPing: "Пинг",
    testLatency: "Проверить задержку",
    split: "Туннель",
    global: "Весь трафик",
    direct: "Напрямую",
    addSecondServer: "+ 2-й сервер",
    singleServer: "Без 2-го сервера",
  },
  clients: {
    newClientPlaceholder: "Новый клиент",
    emptyList: "Добавьте клиента, чтобы выдать ключи и видеть трафик.",
    selectClient: "Выберите клиента слева или создайте нового.",
    refreshStats: "Обновить данные",
    refreshing: "Обновление...",
    trafficSpent: "Потрачено трафика",
    lastActive: "Последняя активность",
    noActivityYet: "Активности пока не было",
    created: "Создан",
    installProtocolFirst: "Сначала установите протокол во вкладке «Серверы».",
    openProtocols: "Открыть серверы",
    noActiveProtocols: "На сервере нет активных протоколов.",
  },
  protocols: {
    vlessTitle: "VLESS",
    vlessSubtitle:
      "Современный XTLS-протокол с REALITY и TLS. Нажмите, чтобы выбрать Vision, XHTTP, gRPC или WebSocket.",
    vlessFormatsCount: "4 формата",
    formatsBtn: "Форматы",
    hideFormatsBtn: "Скрыть",
    installedCount: (count) => `Установлено: ${count}`,
    visionDesc: "Стабильный TCP-туннель с потоком XTLS Vision и максимальной совместимостью.",
    xhttpDesc: "Современный транспорт HTTP/2–3 для обхода жёсткого DPI.",
    grpcDesc: "Мультиплексированный gRPC-поток поверх REALITY для стабильных соединений.",
    wsDesc: "WebSocket поверх TLS — надёжный запасной вариант для строгих сетей.",
    hy2Desc:
      "Скоростной UDP/QUIC-протокол с проверкой сертификата, отлично работает на мобильной сети.",
    ss2022Desc:
      "Современный Shadowsocks 2022 с минимальной нагрузкой на сервер и широкой поддержкой.",
    trojanDesc:
      "Лёгкий TCP-туннель с TLS-шифрованием, пиннингом сертификата и широкой поддержкой.",
    vmessDesc: "Классический зашифрованный VMess поверх WebSocket + TLS для совместимости.",
    wgDesc:
      "Быстрый ядерный UDP VPN-туннель на VPS с нативными .conf файлами и QR-кодами.",
  },
  split: {
    title: "Раздельное туннелирование",
    bypassLabel: "Без VPN",
    onlyLabel: "Только через VPN",
    bypassHint: "Всё работает через VPN, а выбранные ниже — напрямую.",
    onlyHint: "Через VPN работают только выбранные ниже, всё остальное — напрямую.",
    appsTab: "Приложения",
    sitesTab: "Сайты",
    searchAppsPlaceholder: "Поиск приложения...",
    scanningApps: "Загрузка списка...",
    noAppsFound: "Ничего не найдено.",
    customSitePlaceholder: "Добавить сайт (например, ozon.ru)",
    noSitesAdded: "Выберите сайт выше или введите свой.",
    selectedCount: (count) => `Выбрано: ${count}`,
    noneSelected: "Правила не выбраны",
    applying: "Применение...",
  },
  settings: {
    generalSection: "Основные",
    languageTitle: "Язык интерфейса",
    languageDesc: "Выберите язык приложения iuo.",
    maskIpsTitle: "Скрывать IP серверов по умолчанию",
    maskIpsDesc: "Маскировать адреса серверов в боковой панели до клика.",
    serverSection: "Управление сервером",
    restartTitle: "Перезапустить Xray",
    restartDesc: "Проверить конфигурацию и перезапустить Xray-core на этом VPS.",
    restartBtn: "Перезапустить",
    restarting: "Перезапуск...",
    restartSuccess: "Сервис Xray перезапущен.",
    removeTitle: "Убрать сервер из приложения",
    removeDesc: "Удалить запись локально, не затрагивая файлы и протоколы на VPS.",
    removeBtn: "Удалить",
    removeConfirmTitle: "Убрать сервер из приложения?",
    removeConfirmBody: (name) =>
      `Сервер «${name}» будет удалён только из приложения iuo. Протоколы на VPS продолжат работать.`,
    wipeTitle: "Полностью очистить сервер",
    wipeDesc:
      "Удалить Xray-core, WireGuard (wg0), конфиги, сертификаты и SSH-ключ iuo с VPS, затем убрать сервер.",
    wipeBtn: "Очистить",
    wiping: "Очистка...",
    wipeConfirmTitle: "Очистить сервер полностью?",
    wipeConfirmBody: (name) =>
      `С сервера «${name}» будут удалены Xray-core, WireGuard (wg0), конфиги, сертификаты и SSH-ключ iuo, после чего он исчезнет из приложения.`,
  },
};

export function getTranslations(lang: AppLanguage): Translations {
  return lang === "ru" ? RU : EN;
}
