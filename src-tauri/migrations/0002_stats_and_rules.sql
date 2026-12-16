CREATE TABLE IF NOT EXISTS client_stats (
    client_id INTEGER PRIMARY KEY REFERENCES vpn_clients(id) ON DELETE CASCADE,
    uplink_bytes INTEGER NOT NULL DEFAULT 0,
    downlink_bytes INTEGER NOT NULL DEFAULT 0,
    last_xray_up INTEGER NOT NULL DEFAULT 0,
    last_xray_down INTEGER NOT NULL DEFAULT 0,
    last_seen_at INTEGER,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS client_wg_keys (
    client_id INTEGER PRIMARY KEY REFERENCES vpn_clients(id) ON DELETE CASCADE,
    encrypted_private_key TEXT NOT NULL,
    public_key TEXT NOT NULL,
    ip_address TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS split_tunnel_config (
    profile_key TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0,
    mode TEXT NOT NULL DEFAULT 'bypass',
    use_tun INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS split_tunnel_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    value TEXT NOT NULL,
    display_name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(kind, value)
);
