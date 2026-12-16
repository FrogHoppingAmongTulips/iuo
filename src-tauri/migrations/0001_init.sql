CREATE TABLE IF NOT EXISTS servers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    host TEXT NOT NULL,
    port INTEGER NOT NULL DEFAULT 22,
    username TEXT NOT NULL DEFAULT 'root',
    encrypted_private_key TEXT NOT NULL,
    public_key TEXT NOT NULL,
    host_fingerprint TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS server_protocols (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    protocol TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    port INTEGER NOT NULL,
    encrypted_settings TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(server_id, protocol)
);

CREATE TABLE IF NOT EXISTS vpn_clients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    uuid TEXT NOT NULL,
    hy2_password TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    UNIQUE(server_id, name)
);

CREATE TABLE IF NOT EXISTS ui_state (
    profile_key TEXT PRIMARY KEY,
    active_server_id INTEGER REFERENCES servers(id) ON DELETE SET NULL,
    active_screen TEXT NOT NULL DEFAULT 'dashboard',
    updated_at INTEGER NOT NULL
);
