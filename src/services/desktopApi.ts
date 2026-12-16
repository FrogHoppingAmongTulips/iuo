import { invoke } from "@tauri-apps/api/core";
import type {
  AddServerPayload,
  BootstrapData,
  ClientItem,
  ClientLinksData,
  PortsData,
  ProtocolItem,
  ServerItem,
  ServerSummary,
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
  return "Непредвиденная ошибка при выполнении операции.";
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

function createPreviewApi() {
  let nextServerId = 3;
  let nextClientId = 3;
  const mode = getPreviewMode();
  const startHero = mode === "hero";
  const startEmptyProto = mode === "fresh";
  let activeServerId: number | null = startHero ? null : 1;
  let activeScreen = "dashboard";

  const servers: ServerItem[] = startHero
    ? []
    : [
        {
          id: 1,
          name: "DE-1",
          host: "198.51.100.42",
          port: 22,
          username: "root",
          host_fingerprint: "SHA256:demo1",
        },
        {
          id: 2,
          name: "FI-2",
          host: "203.0.113.18",
          port: 22,
          username: "root",
          host_fingerprint: "SHA256:demo2",
        },
      ];

  const protocolsByServer: Record<number, ProtocolItem[]> = {
    1: [
      {
        id: "vless_vision",
        title: "VLESS REALITY Vision",
        transport: "TCP",
        port: 443,
        enabled: !startEmptyProto,
      },
      {
        id: "vless_xhttp",
        title: "VLESS REALITY XHTTP",
        transport: "TCP",
        port: 8443,
        enabled: false,
      },
      {
        id: "hysteria2",
        title: "Hysteria 2",
        transport: "UDP",
        port: 443,
        enabled: !startEmptyProto,
      },
    ],
    2: [
      { id: "vless_vision", title: "VLESS REALITY Vision", transport: "TCP", port: 443, enabled: false },
      { id: "vless_xhttp", title: "VLESS REALITY XHTTP", transport: "TCP", port: 8443, enabled: false },
      { id: "hysteria2", title: "Hysteria 2", transport: "UDP", port: 443, enabled: false },
    ],
  };

  const clientsByServer: Record<number, ClientItem[]> = {
    1: startEmptyProto
      ? []
      : [
          { id: 1, server_id: 1, name: "Максим" },
          { id: 2, server_id: 1, name: "iPhone" },
        ],
    2: [],
  };

  const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  return {
    bootstrap: async (): Promise<BootstrapData> => {
      await delay(120);
      return {
        ui_state: { active_server_id: activeServerId, active_screen: activeScreen },
        servers: [...servers],
      };
    },
    saveUiState: async (srvId: number | null, screen: string) => {
      activeServerId = srvId;
      activeScreen = screen;
    },
    addServer: async (payload: AddServerPayload): Promise<ServerItem> => {
      await delay(350);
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
      protocolsByServer[id] = [
        { id: "vless_vision", title: "VLESS REALITY Vision", transport: "TCP", port: 443, enabled: false },
        { id: "vless_xhttp", title: "VLESS REALITY XHTTP", transport: "TCP", port: 8443, enabled: false },
        { id: "hysteria2", title: "Hysteria 2", transport: "UDP", port: 443, enabled: false },
      ];
      clientsByServer[id] = [];
      return created;
    },
    deleteServer: async (id: number) => {
      const idx = servers.findIndex((s) => s.id === id);
      if (idx >= 0) {
        servers.splice(idx, 1);
      }
    },
    wipeServer: async (id: number) => {
      await delay(400);
      const idx = servers.findIndex((s) => s.id === id);
      if (idx >= 0) {
        servers.splice(idx, 1);
      }
    },
    getSummary: async (id: number): Promise<ServerSummary> => {
      const srv = servers.find((s) => s.id === id) ?? servers[0];
      const activeProtos = (protocolsByServer[id] ?? []).filter((p) => p.enabled).length;
      const clientsCount = (clientsByServer[id] ?? []).length;
      return {
        server: srv,
        hostname: srv.name,
        uptime_seconds: 0,
        uptime_label: "—",
        load_avg: [0, 0, 0],
        cpu_cores: 1,
        cpu_usage_percent: 0,
        ram_used_mb: 0,
        ram_total_mb: 0,
        ram_usage_percent: 0,
        disk_used_gb: 0,
        disk_total_gb: 0,
        disk_usage_percent: 0,
        net_rx_label: "0 Б",
        net_tx_label: "0 Б",
        xray_status: activeProtos > 0 ? "работает" : "остановлен",
        xray_version: "v26.11.9",
        active_protocols: activeProtos,
        clients_count: clientsCount,
      };
    },
    getPorts: async (_id: number): Promise<PortsData> => ({ checks: [], ports: [] }),
    restartXray: async () => {
      await delay(300);
      return { status: "работает" };
    },
    listProtocols: async (id: number): Promise<ProtocolItem[]> => [
      ...(protocolsByServer[id] ?? []),
    ],
    installProtocol: async (id: number, kind: string): Promise<ProtocolItem[]> => {
      await delay(450);
      const list = protocolsByServer[id] ?? [];
      protocolsByServer[id] = list.map((item) =>
        item.id === kind ? { ...item, enabled: true } : item,
      );
      return [...protocolsByServer[id]];
    },
    removeProtocol: async (id: number, kind: string): Promise<ProtocolItem[]> => {
      await delay(350);
      const list = protocolsByServer[id] ?? [];
      protocolsByServer[id] = list.map((item) =>
        item.id === kind ? { ...item, enabled: false } : item,
      );
      return [...protocolsByServer[id]];
    },
    toggleProtocol: async (id: number, kind: string) => {
      await delay(350);
      const list = protocolsByServer[id] ?? [];
      let enabled = false;
      protocolsByServer[id] = list.map((item) => {
        if (item.id === kind) {
          enabled = !item.enabled;
          return { ...item, enabled };
        }
        return item;
      });
      return { enabled, protocols: [...protocolsByServer[id]] };
    },
    listClients: async (id: number): Promise<ClientItem[]> => [
      ...(clientsByServer[id] ?? []),
    ],
    createClient: async (id: number, name: string): Promise<ClientItem> => {
      await delay(220);
      const item: ClientItem = { id: nextClientId++, server_id: id, name };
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
          const uri =
            p.id === "hysteria2"
              ? `hysteria2://demo-pass@${srv.host}:${p.port}?insecure=1&sni=cloudflare-dns.com&alpn=h3#${encodeURIComponent(`${srv.name} | ${clientName} | Hysteria2`)}`
              : `vless://550e8400-e29b-41d4-a716-446655440000@${srv.host}:${p.port}?encryption=none&security=reality&sni=www.microsoft.com&fp=chrome&type=${p.id === "vless_xhttp" ? "xhttp&path=%2Fray_demo" : "tcp&flow=xtls-rprx-vision"}#${encodeURIComponent(`${srv.name} | ${clientName} | ${p.id === "vless_xhttp" ? "XHTTP" : "Vision"}`)}`;
          return {
            protocol: p.id,
            title: p.title,
            label: `${srv.name} | ${clientName} | ${p.title}`,
            uri,
          };
        }),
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

  getSummary: (serverId: number) =>
    isDevPreview() && previewApi
      ? previewApi.getSummary(serverId)
      : callCommand<ServerSummary>("get_server_summary", { serverId }),

  getPorts: (serverId: number) =>
    isDevPreview() && previewApi
      ? previewApi.getPorts(serverId)
      : callCommand<PortsData>("get_server_ports", { serverId }),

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

  toggleProtocol: (serverId: number, kind: string) =>
    isDevPreview() && previewApi
      ? previewApi.toggleProtocol(serverId, kind)
      : callCommand<{ enabled: boolean; protocols: ProtocolItem[] }>("toggle_server_protocol", {
          serverId,
          kind,
        }),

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
};
