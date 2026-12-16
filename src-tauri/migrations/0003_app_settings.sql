CREATE TABLE IF NOT EXISTS app_settings (
    profile_key TEXT PRIMARY KEY,
    language TEXT NOT NULL DEFAULT 'en',
    mask_ips INTEGER NOT NULL DEFAULT 1,
    updated_at INTEGER NOT NULL
);
