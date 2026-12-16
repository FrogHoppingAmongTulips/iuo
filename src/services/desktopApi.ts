import { invoke } from "@tauri-apps/api/core";
import type {
  AddServerPayload,
  AppLanguage,
  AppSettings,
  BootstrapData,
  ClientItem,
  ClientLinksData,
  ClientStatItem,
  InstalledAppItem,
  NetworkProbe,
  ProtocolItem,
  RoutingMode,
  ServerItem,
  SplitRuleKind,
  SplitTunnelMode,
  SplitTunnelState,
  VpnStatus,
} from "../types";

function extractErrorMessage(err: unknown): string {
  if (typeof err === "string" && err.trim().length > 0) {
    return err;
  }
  if (err && typeof err === "object") {
    const obj = err as { message?: unknown };
    if (typeof obj.message === "string" && obj.message.trim().length > 0) {
      return obj.message;
    }
  }
  return "Unexpected error while executing command.";
}

async function callCommand<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (err) {
    throw new Error(extractErrorMessage(err));
  }
}

function getPreviewMode(): string | null {
  if (!import.meta.env.DEV) {
    return null;
  }
  const params = new URLSearchParams(window.location.search);
  if (!params.has("preview")) {
    return null;
  }
  return params.get("preview") ?? "1";
}

function isDevPreview(): boolean {
  return getPreviewMode() !== null;
}

function defaultPreviewProtocols(startFresh: boolean): ProtocolItem[] {
  return [
    {
      id: "vless_vision",
      title: "VLESS REALITY Vision",
      transport: "TCP",
      port: 443,
      enabled: !startFresh,
    },
    {
      id: "vless_xhttp",
      title: "VLESS REALITY XHTTP",
      transport: "TCP",
      port: 8443,
      enabled: false,
    },
    {
      id: "vless_grpc",
      title: "VLESS REALITY gRPC",
      transport: "TCP",
      port: 2053,
      enabled: false,
    },
    {
      id: "vless_ws",
      title: "VLESS WebSocket TLS",
      transport: "TCP",
      port: 2083,
      enabled: false,
    },
    {
      id: "hysteria2",
      title: "Hysteria 2",
      transport: "UDP",
      port: 8443,
      enabled: !startFresh,
    },
    {
      id: "shadowsocks_2022",
      title: "Shadowsocks 2022",
      transport: "TCP",
      port: 8388,
      enabled: false,
    },
    {
      id: "trojan",
      title: "Trojan TLS",
      transport: "TCP",
      port: 8444,
      enabled: false,
    },
    {
      id: "vmess_tls",
      title: "VMess WS TLS",
      transport: "TCP",
      port: 2087,
      enabled: false,
    },
    {
      id: "wireguard",
      title: "WireGuard",
      transport: "UDP",
      port: 51820,
      enabled: false,
    },
  ];
}

function createPreviewApi() {
  let nextServerId = 3;
  let nextClientId = 3;
  let nextRuleId = 3;
  const mode = getPreviewMode();
  const startHero = mode === "hero";
  const startFresh = mode === "fresh";
  let activeServerId: number | null = startHero ? null : 1;
  let activeScreen =
    mode === "servers" || mode === "clients" || mode === "settings" ? mode : "vpn";
  const nowSec = Math.floor(Date.now() / 1000);

  let appSettings: AppSettings = {
    language: "en",
    mask_ips: true,
  };

  let vpnStatus: VpnStatus = {
    connected: false,
    tunnel_healthy: false,
    tun_active: false,
    server_id: null,
    server_name: null,
    exit_server_id: null,
    exit_server_name: null,
    protocol: null,
    protocol_title: null,
    routing_mode: "global",
    local_http_port: 10809,
    local_socks_port: 10808,
    public_ip: "203.0.113.9",
    latency_ms: 42,
  };

  let splitTunnel: SplitTunnelState = {
    enabled: false,
    mode: "bypass",
    use_tun: false,
    rules: [
      { id: 1, kind: "domain", value: "ru", display_name: ".ru" },
      { id: 2, kind: "app", value: "/Applications/Discord.app", display_name: "Discord" },
    ],
  };

  const previewApps: InstalledAppItem[] = [
    { name: "Discord", value: "/Applications/Discord.app", icon_data_url: null },
    { name: "Google Chrome", value: "/Applications/Google Chrome.app", icon_data_url: null },
    { name: "Safari", value: "/Applications/Safari.app", icon_data_url: null },
    { name: "Spotify", value: "/Applications/Spotify.app", icon_data_url: null },
    { name: "Steam", value: "/Applications/Steam.app", icon_data_url: null },
    { name: "Telegram", value: "/Applications/Telegram.app", icon_data_url: null },
  ];

  const servers: ServerItem[] = startHero
    ? []
    : [
        {
          id: 1,
          name: "Server 1",
          host: "198.51.100.42",
          port: 22,
          username: "root",
          host_fingerprint: "SHA256:demo1",
        },
        {
          id: 2,
          name: "Finland",
          host: "203.0.113.18",
          port: 22,
          username: "root",
          host_fingerprint: "SHA256:demo2",
        },
      ];

  const protocolsByServer: Record<number, ProtocolItem[]> = {
    1: defaultPreviewProtocols(startFresh),
    2: defaultPreviewProtocols(true),
  };

  const clientsByServer: Record<number, ClientItem[]> = {
    1: startFresh
      ? []
      : [
          { id: 1, server_id: 1, name: "iuo-desktop", created_at: nowSec - 86400 * 5 },
          { id: 2, server_id: 1, name: "iPhone", created_at: nowSec - 86400 * 2 },
        ],
    2: [],
  };

  const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  return {
    bootstrap: async (): Promise<BootstrapData> => {
      await delay(100);
      return {
        ui_state: { active_server_id: activeServerId, active_screen: activeScreen },
        servers: [...servers],
      };
    },
    saveUiState: async (srvId: number | null, screen: string) => {
      activeServerId = srvId;
      activeScreen = screen;
    },
    getAppSettings: async (): Promise<AppSettings> => ({ ...appSettings }),
    updateAppSettings: async (
      language: AppLanguage,
      maskIps: boolean,
    ): Promise<AppSettings> => {
      appSettings = { language, mask_ips: maskIps };
      return { ...appSettings };
    },
    addServer: async (payload: AddServerPayload): Promise<ServerItem> => {
      await delay(300);
      const id = nextServerId++;
      const created: ServerItem = {
        id,
        name: payload.name,
        host: payload.host,
        port: payload.port,
        username: payload.username,
        host_fingerprint: `SHA256:demo${id}`,
      };
      servers.push(created);
      protocolsByServer[id] = defaultPreviewProtocols(true);
      clientsByServer[id] = [];
      return created;
    },
    deleteServer: async (id: number) => {
      if (vpnStatus.server_id === id) {
        vpnStatus = {
          ...vpnStatus,
          connected: false,
          tunnel_healthy: false,
          tun_active: false,
          server_id: null,
          server_name: null,
        };
      }
      const idx = servers.findIndex((s) => s.id === id);
      if (idx >= 0) {
        servers.splice(idx, 1);
      }
    },
    wipeServer: async (id: number) => {
      await delay(350);
      if (vpnStatus.server_id === id) {
        vpnStatus = {
          ...vpnStatus,
          connected: false,
          tunnel_healthy: false,
          tun_active: false,
          server_id: null,
          server_name: null,
        };
      }
      const idx = servers.findIndex((s) => s.id === id);
      if (idx >= 0) {
        servers.splice(idx, 1);
      }
    },
    restartXray: async () => {
      await delay(300);
      return { status: "active" };
    },
    listProtocols: async (id: number): Promise<ProtocolItem[]> => [
      ...(protocolsByServer[id] ?? []),
    ],
    installProtocol: async (id: number, kind: string): Promise<ProtocolItem[]> => {
      await delay(400);
      const list = protocolsByServer[id] ?? [];
      protocolsByServer[id] = list.map((item) =>
        item.id === kind ? { ...item, enabled: true } : item,
      );
      return [...protocolsByServer[id]];
    },
    removeProtocol: async (id: number, kind: string): Promise<ProtocolItem[]> => {
      await delay(300);
      const list = protocolsByServer[id] ?? [];
      protocolsByServer[id] = list.map((item) =>
        item.id === kind ? { ...item, enabled: false } : item,
      );
      if (vpnStatus.server_id === id && vpnStatus.protocol === kind) {
        vpnStatus = {
          ...vpnStatus,
          connected: false,
          tunnel_healthy: false,
          tun_active: false,
          protocol: null,
          protocol_title: null,
        };
      }
      return [...protocolsByServer[id]];
    },
    listClients: async (id: number): Promise<ClientItem[]> => [
      ...(clientsByServer[id] ?? []),
    ],
    createClient: async (id: number, name: string): Promise<ClientItem> => {
      await delay(200);
      const item: ClientItem = {
        id: nextClientId++,
        server_id: id,
        name,
        created_at: Math.floor(Date.now() / 1000),
      };
      clientsByServer[id] = [...(clientsByServer[id] ?? []), item];
      return item;
    },
    deleteClient: async (serverId: number, clientId: number) => {
      clientsByServer[serverId] = (clientsByServer[serverId] ?? []).filter(
        (c) => c.id !== clientId,
      );
    },
    getClientLinks: async (serverId: number, clientId: number): Promise<ClientLinksData> => {
      const srv = servers.find((s) => s.id === serverId) ?? servers[0];
      const cli = (clientsByServer[serverId] ?? []).find((c) => c.id === clientId);
      const protos = (protocolsByServer[serverId] ?? []).filter((p) => p.enabled);
      const clientName = cli?.name ?? "Client";
      return {
        server_name: srv.name,
        client_name: clientName,
        links: protos.map((p) => {
          let uri = "";
          if (p.id === "hysteria2") {
            uri = `hysteria2://demo-pass@${srv.host}:${p.port}?insecure=1&sni=cloudflare-dns.com&alpn=h3#${encodeURIComponent(`${srv.name} | ${clientName} | Hysteria2`)}`;
          } else if (p.id === "trojan") {
            uri = `trojan://demo-pass@${srv.host}:${p.port}?security=tls&sni=www.cloudflare.com&allowInsecure=1#${encodeURIComponent(`${srv.name} | ${clientName} | Trojan`)}`;
          } else if (p.id === "wireguard") {
            uri = `[Interface]\nPrivateKey = demoPrivateKey=\nAddress = 10.66.66.2/32\nDNS = 1.1.1.1, 8.8.8.8\n\n[Peer]\nPublicKey = demoServerPubKey=\nEndpoint = ${srv.host}:${p.port}\nAllowedIPs = 0.0.0.0/0\nPersistentKeepalive = 25`;
          } else if (p.id === "vless_grpc") {
            uri = `vless://550e8400-e29b-41d4-a716-446655440000@${srv.host}:${p.port}?encryption=none&security=reality&sni=www.microsoft.com&fp=chrome&type=grpc&serviceName=grpc_demo#${encodeURIComponent(`${srv.name} | ${clientName} | gRPC`)}`;
          } else {
            uri = `vless://550e8400-e29b-41d4-a716-446655440000@${srv.host}:${p.port}?encryption=none&security=reality&sni=www.microsoft.com&fp=chrome&type=${p.id === "vless_xhttp" ? "xhttp&path=%2Fray_demo" : "tcp&flow=xtls-rprx-vision"}#${encodeURIComponent(`${srv.name} | ${clientName} | ${p.id === "vless_xhttp" ? "XHTTP" : "Vision"}`)}`;
          }
          return {
            protocol: p.id,
            title: p.title,
            label: `${srv.name} | ${clientName} | ${p.title}`,
            uri,
          };
        }),
      };
    },
    getServerClientStats: async (serverId: number): Promise<ClientStatItem[]> => {
      await delay(150);
      const list = clientsByServer[serverId] ?? [];
      return list.map((c, idx) => ({
        client_id: c.id,
        uplink_bytes: idx === 0 ? 412_000_000 : 128_000_000,
        downlink_bytes: idx === 0 ? 2_480_000_000 : 640_000_000,
        total_bytes: idx === 0 ? 2_892_000_000 : 768_000_000,
        uplink_label: idx === 0 ? "392.9 MiB" : "122.1 MiB",
        downlink_label: idx === 0 ? "2.31 GiB" : "610.4 MiB",
        total_label: idx === 0 ? "2.69 GiB" : "732.4 MiB",
        last_seen_at: idx === 0 ? Math.floor(Date.now() / 1000) - 180 : null,
        created_at: c.created_at,
      }));
    },
    getSplitTunnel: async (): Promise<SplitTunnelState> => ({
      ...splitTunnel,
      rules: [...splitTunnel.rules],
    }),
    updateSplitTunnelConfig: async (
      enabled: boolean,
      modeVal: SplitTunnelMode,
      useTun: boolean,
    ): Promise<SplitTunnelState> => {
      splitTunnel = {
        ...splitTunnel,
        enabled,
        mode: modeVal,
        use_tun: useTun,
      };
      return { ...splitTunnel, rules: [...splitTunnel.rules] };
    },
    addSplitTunnelRule: async (
      kind: SplitRuleKind,
      value: string,
      displayName: string,
    ): Promise<SplitTunnelState> => {
      const exists = splitTunnel.rules.some((r) => r.kind === kind && r.value === value);
      if (!exists) {
        splitTunnel = {
          ...splitTunnel,
          rules: [
            ...splitTunnel.rules,
            { id: nextRuleId++, kind, value, display_name: displayName || value },
          ],
        };
      }
      return { ...splitTunnel, rules: [...splitTunnel.rules] };
    },
    deleteSplitTunnelRule: async (ruleId: number): Promise<SplitTunnelState> => {
      splitTunnel = {
        ...splitTunnel,
        rules: splitTunnel.rules.filter((r) => r.id !== ruleId),
      };
      return { ...splitTunnel, rules: [...splitTunnel.rules] };
    },
    listDesktopApps: async (): Promise<InstalledAppItem[]> => [...previewApps],
    getVpnStatus: async (): Promise<VpnStatus> => ({ ...vpnStatus }),
    connectVpn: async (
      serverId: number,
      protocol?: string,
      routingMode: RoutingMode = "global",
      exitServerId?: number | null,
    ): Promise<VpnStatus> => {
      await delay(500);
      const srv = servers.find((s) => s.id === serverId);
      const exitSrv = exitServerId ? servers.find((s) => s.id === exitServerId) : undefined;
      const protos = (protocolsByServer[serverId] ?? []).filter((p) => p.enabled);
      const chosen = protos.find((p) => p.id === protocol) ?? protos[0];
      if (!srv || !chosen) {
        throw new Error("Install at least one protocol on this server first.");
      }
      vpnStatus = {
        connected: true,
        tunnel_healthy: true,
        tun_active: routingMode === "global" && splitTunnel.enabled && splitTunnel.use_tun,
        server_id: srv.id,
        server_name: srv.name,
        exit_server_id: exitSrv?.id ?? null,
        exit_server_name: exitSrv?.name ?? null,
        protocol: chosen.id,
        protocol_title: chosen.title,
        routing_mode: routingMode,
        local_http_port: 10809,
        local_socks_port: 10808,
        public_ip: exitSrv?.host ?? srv.host,
        latency_ms: exitSrv ? 68 : 34,
      };
      return { ...vpnStatus };
    },
    disconnectVpn: async (): Promise<VpnStatus> => {
      await delay(200);
      vpnStatus = {
        ...vpnStatus,
        connected: false,
        tunnel_healthy: false,
        tun_active: false,
        server_id: null,
        server_name: null,
        exit_server_id: null,
        exit_server_name: null,
        protocol: null,
        protocol_title: null,
        public_ip: "203.0.113.9",
        latency_ms: 42,
      };
      return { ...vpnStatus };
    },
    probeVpnNetwork: async (): Promise<NetworkProbe> => {
      await delay(220);
      return {
        healthy: true,
        public_ip: vpnStatus.public_ip,
        latency_ms: vpnStatus.connected ? 32 : 44,
      };
    },
  };
}

const previewApi = import.meta.env.DEV ? createPreviewApi() : null;

export const desktopApi = {
  bootstrap: () =>
    isDevPreview() && previewApi
      ? previewApi.bootstrap()
      : callCommand<BootstrapData>("bootstrap"),

  saveUiState: (activeServerId: number | null, activeScreen: string) =>
    isDevPreview() && previewApi
      ? previewApi.saveUiState(activeServerId, activeScreen)
      : callCommand<void>("save_ui_state", { activeServerId, activeScreen }),

  getAppSettings: () =>
    isDevPreview() && previewApi
      ? previewApi.getAppSettings()
      : callCommand<AppSettings>("get_app_settings"),

  updateAppSettings: (language: AppLanguage, maskIps: boolean) =>
    isDevPreview() && previewApi
      ? previewApi.updateAppSettings(language, maskIps)
      : callCommand<AppSettings>("update_app_settings", { language, maskIps }),

  addServer: (input: AddServerPayload) =>
    isDevPreview() && previewApi
      ? previewApi.addServer(input)
      : callCommand<ServerItem>("add_server", { input }),

  deleteServer: (serverId: number) =>
    isDevPreview() && previewApi
      ? previewApi.deleteServer(serverId)
      : callCommand<void>("delete_server", { serverId }),

  wipeServer: (serverId: number) =>
    isDevPreview() && previewApi
      ? previewApi.wipeServer(serverId)
      : callCommand<void>("wipe_server", { serverId }),

  restartXray: (serverId: number) =>
    isDevPreview() && previewApi
      ? previewApi.restartXray()
      : callCommand<{ status: string }>("restart_server_xray", { serverId }),

  listProtocols: (serverId: number) =>
    isDevPreview() && previewApi
      ? previewApi.listProtocols(serverId)
      : callCommand<ProtocolItem[]>("list_server_protocols", { serverId }),

  installProtocol: (serverId: number, kind: string) =>
    isDevPreview() && previewApi
      ? previewApi.installProtocol(serverId, kind)
      : callCommand<ProtocolItem[]>("install_server_protocol", { serverId, kind }),

  removeProtocol: (serverId: number, kind: string) =>
    isDevPreview() && previewApi
      ? previewApi.removeProtocol(serverId, kind)
      : callCommand<ProtocolItem[]>("remove_server_protocol", { serverId, kind }),

  listClients: (serverId: number) =>
    isDevPreview() && previewApi
      ? previewApi.listClients(serverId)
      : callCommand<ClientItem[]>("list_server_clients", { serverId }),

  createClient: (serverId: number, name: string) =>
    isDevPreview() && previewApi
      ? previewApi.createClient(serverId, name)
      : callCommand<ClientItem>("create_server_client", { serverId, name }),

  deleteClient: (serverId: number, clientId: number) =>
    isDevPreview() && previewApi
      ? previewApi.deleteClient(serverId, clientId)
      : callCommand<void>("delete_server_client", { serverId, clientId }),

  getClientLinks: (serverId: number, clientId: number) =>
    isDevPreview() && previewApi
      ? previewApi.getClientLinks(serverId, clientId)
      : callCommand<ClientLinksData>("get_client_links", { serverId, clientId }),

  getServerClientStats: (serverId: number) =>
    isDevPreview() && previewApi
      ? previewApi.getServerClientStats(serverId)
      : callCommand<ClientStatItem[]>("get_server_client_stats", { serverId }),

  getSplitTunnel: () =>
    isDevPreview() && previewApi
      ? previewApi.getSplitTunnel()
      : callCommand<SplitTunnelState>("get_split_tunnel"),

  updateSplitTunnelConfig: (enabled: boolean, mode: SplitTunnelMode, useTun: boolean) =>
    isDevPreview() && previewApi
      ? previewApi.updateSplitTunnelConfig(enabled, mode, useTun)
      : callCommand<SplitTunnelState>("update_split_tunnel_config", {
          enabled,
          mode,
          useTun,
        }),

  addSplitTunnelRule: (kind: SplitRuleKind, value: string, displayName: string) =>
    isDevPreview() && previewApi
      ? previewApi.addSplitTunnelRule(kind, value, displayName)
      : callCommand<SplitTunnelState>("add_split_tunnel_rule", {
          kind,
          value,
          displayName,
        }),

  deleteSplitTunnelRule: (ruleId: number) =>
    isDevPreview() && previewApi
      ? previewApi.deleteSplitTunnelRule(ruleId)
      : callCommand<SplitTunnelState>("delete_split_tunnel_rule", { ruleId }),

  listDesktopApps: () =>
    isDevPreview() && previewApi
      ? previewApi.listDesktopApps()
      : callCommand<InstalledAppItem[]>("list_desktop_apps"),

  getVpnStatus: () =>
    isDevPreview() && previewApi
      ? previewApi.getVpnStatus()
      : callCommand<VpnStatus>("get_vpn_status"),

  connectVpn: (
    serverId: number,
    protocol?: string,
    routingMode: RoutingMode = "global",
    exitServerId?: number | null,
  ) =>
    isDevPreview() && previewApi
      ? previewApi.connectVpn(serverId, protocol, routingMode, exitServerId)
      : callCommand<VpnStatus>("connect_vpn", {
          serverId,
          protocol: protocol ?? null,
          routingMode,
          exitServerId: exitServerId ?? null,
        }),

  disconnectVpn: () =>
    isDevPreview() && previewApi
      ? previewApi.disconnectVpn()
      : callCommand<VpnStatus>("disconnect_vpn"),

  probeVpnNetwork: (serverId?: number) =>
    isDevPreview() && previewApi
      ? previewApi.probeVpnNetwork()
      : callCommand<NetworkProbe>("probe_vpn_network", {
          serverId: serverId ?? null,
        }),
};
