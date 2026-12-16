import { getInitData } from "./telegram";
import type {
  BootstrapData,
  ClientItem,
  ClientLinksData,
  CreateServerPayload,
  PortsData,
  ProtocolItem,
  ServerItem,
  ServerSummary,
} from "./types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Accept", "application/json");
  headers.set("X-Telegram-Init-Data", getInitData());
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(path, {
    ...init,
    headers,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof data?.error === "string" && data.error.trim().length > 0
        ? data.error
        : `Ошибка запроса (${response.status})`;
    throw new Error(message);
  }

  return data as T;
}

export const api = {
  bootstrap: () => request<BootstrapData>("/api/bootstrap"),

  saveUiState: (active_server_id: number | null, active_screen: string) =>
    request<void>("/api/ui-state", {
      method: "PUT",
      body: JSON.stringify({ active_server_id, active_screen }),
    }),

  createServer: (payload: CreateServerPayload) =>
    request<ServerItem>("/api/servers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deleteServer: (id: number) =>
    request<void>(`/api/servers/${id}`, {
      method: "DELETE",
    }),

  getSummary: (id: number) => request<ServerSummary>(`/api/servers/${id}/summary`),

  getPorts: (id: number) => request<PortsData>(`/api/servers/${id}/ports`),

  restartXray: (id: number) =>
    request<{ status: string }>(`/api/servers/${id}/restart`, {
      method: "POST",
    }),

  listProtocols: (id: number) =>
    request<ProtocolItem[]>(`/api/servers/${id}/protocols`),

  toggleProtocol: (id: number, kind: string) =>
    request<{ enabled: boolean; protocols: ProtocolItem[] }>(
      `/api/servers/${id}/protocols/${kind}/toggle`,
      { method: "POST" },
    ),

  listClients: (id: number) => request<ClientItem[]>(`/api/servers/${id}/clients`),

  createClient: (id: number, name: string) =>
    request<ClientItem>(`/api/servers/${id}/clients`, {
      method: "POST",
      body: JSON.stringify({ name }),
    }),

  deleteClient: (serverId: number, clientId: number) =>
    request<void>(`/api/servers/${serverId}/clients/${clientId}`, {
      method: "DELETE",
    }),

  getClientLinks: (serverId: number, clientId: number) =>
    request<ClientLinksData>(`/api/servers/${serverId}/clients/${clientId}/links`),
};
