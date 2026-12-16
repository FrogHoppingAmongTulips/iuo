import { callServerless } from "./telegram";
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

export const api = {
  bootstrap: () =>
    callServerless<BootstrapData>("bootstrap", {
      origin: window.location.origin,
    }),

  saveUiState: (active_server_id: number | null, active_screen: string) =>
    callServerless<{ ok: boolean }>("saveUiState", {
      active_server_id,
      active_screen,
    }),

  createServer: (payload: CreateServerPayload) =>
    callServerless<ServerItem>("addServer", {
      name: payload.name,
      agent_url: payload.agent_url,
      agent_token: payload.agent_token,
    }),

  deleteServer: (id: number) =>
    callServerless<{ ok: boolean }>("deleteServer", { server_id: id }),

  getSummary: (id: number) =>
    callServerless<ServerSummary>("serverSummary", { server_id: id }),

  getPorts: (id: number) =>
    callServerless<PortsData>("serverPorts", { server_id: id }),

  restartXray: (id: number) =>
    callServerless<{ status: string }>("restartXray", { server_id: id }),

  listProtocols: (id: number) =>
    callServerless<ProtocolItem[]>("listProtocols", { server_id: id }),

  toggleProtocol: (id: number, kind: string) =>
    callServerless<{ enabled: boolean; protocols: ProtocolItem[] }>("toggleProtocol", {
      server_id: id,
      kind,
    }),

  listClients: (id: number) =>
    callServerless<ClientItem[]>("listClients", { server_id: id }),

  createClient: (id: number, name: string) =>
    callServerless<ClientItem>("createClient", { server_id: id, name }),

  deleteClient: (serverId: number, clientId: number) =>
    callServerless<{ ok: boolean }>("deleteClient", {
      server_id: serverId,
      client_id: clientId,
    }),

  getClientLinks: (serverId: number, clientId: number) =>
    callServerless<ClientLinksData>("clientLinks", {
      server_id: serverId,
      client_id: clientId,
    }),
};
