export type ScreenTab = "vpn" | "clients" | "servers" | "settings";

export type AppLanguage = "en" | "ru";

export type RoutingMode = "global" | "direct";

export type SplitTunnelMode = "bypass" | "only";

export type SplitRuleKind = "app" | "domain";

export interface UiState {
  active_server_id: number | null;
  active_screen: string;
}

export interface AppSettings {
  language: AppLanguage;
  mask_ips: boolean;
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
  created_at: number;
}

export interface ClientStatItem {
  client_id: number;
  uplink_bytes: number;
  downlink_bytes: number;
  total_bytes: number;
  uplink_label: string;
  downlink_label: string;
  total_label: string;
  last_seen_at: number | null;
  created_at: number;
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

export interface SplitRuleItem {
  id: number;
  kind: SplitRuleKind;
  value: string;
  display_name: string;
}

export interface SplitTunnelState {
  enabled: boolean;
  mode: SplitTunnelMode;
  use_tun: boolean;
  rules: SplitRuleItem[];
}

export interface InstalledAppItem {
  name: string;
  value: string;
  icon_data_url: string | null;
}

export interface VpnStatus {
  connected: boolean;
  tunnel_healthy: boolean;
  tun_active: boolean;
  server_id: number | null;
  server_name: string | null;
  exit_server_id: number | null;
  exit_server_name: string | null;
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
