export type ScreenTab = "dashboard" | "protocols" | "clients";

export interface UserInfo {
  id: number;
  first_name: string | null;
  username: string | null;
}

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
  user: UserInfo;
  ui_state: UiState;
  servers: ServerItem[];
}

export interface CreateServerPayload {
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

export interface ServerSummary {
  server: ServerItem;
  hostname: string;
  uptime_seconds: number;
  uptime_label: string;
  load_avg: [number, number, number];
  cpu_cores: number;
  cpu_usage_percent: number;
  ram_used_mb: number;
  ram_total_mb: number;
  ram_usage_percent: number;
  disk_used_gb: number;
  disk_total_gb: number;
  disk_usage_percent: number;
  net_rx_label: string;
  net_tx_label: string;
  xray_status: string;
  xray_version: string | null;
  active_protocols: number;
  clients_count: number;
}

export interface ProtocolPortCheck {
  id: string;
  title: string;
  transport: string;
  port: number;
  listening: boolean;
}

export interface PortItem {
  protocol: string;
  address: string;
  port: number;
  process: string;
}

export interface PortsData {
  checks: ProtocolPortCheck[];
  ports: PortItem[];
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
  qr_data_url: string;
}

export interface ClientLinksData {
  server_name: string;
  client_name: string;
  links: ClientLinkItem[];
}
