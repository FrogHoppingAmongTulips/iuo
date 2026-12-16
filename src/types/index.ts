export type ScreenTab = "vpn" | "servers";

export type RoutingMode = "global" | "direct";

export interface UiState {
  active_server_id: number | null;
  active_screen: string;
}

export interface ServerItem {
  id: number;
  name: string;
  host: string;
  port: number;
  username: string;
  host_fingerprint: string | null;
}

export interface BootstrapData {
  ui_state: UiState;
  servers: ServerItem[];
}

export interface AddServerPayload {
  name: string;
  host: string;
  port: number;
  username: string;
  password: string;
}

export interface ProtocolItem {
  id: string;
  title: string;
  transport: string;
  port: number;
  enabled: boolean;
}

export interface ClientItem {
  id: number;
  server_id: number;
  name: string;
}

export interface ClientLinkItem {
  protocol: string;
  title: string;
  label: string;
  uri: string;
}

export interface ClientLinksData {
  server_name: string;
  client_name: string;
  links: ClientLinkItem[];
}

export interface VpnStatus {
  connected: boolean;
  tunnel_healthy: boolean;
  server_id: number | null;
  server_name: string | null;
  protocol: string | null;
  protocol_title: string | null;
  routing_mode: RoutingMode;
  local_http_port: number;
  local_socks_port: number;
  public_ip: string | null;
  latency_ms: number | null;
}

export interface NetworkProbe {
  healthy: boolean;
  public_ip: string | null;
  latency_ms: number | null;
}
