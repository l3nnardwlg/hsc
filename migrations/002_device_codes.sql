-- Device authorization grant (RFC 8628 style) used by `hsc connect`.
-- A client requests a code pair, a signed-in user approves the short user code
-- in the web console, and the client then exchanges its device code for a client token.
CREATE TABLE IF NOT EXISTS device_codes (
    id TEXT PRIMARY KEY,
    device_code_hash TEXT NOT NULL UNIQUE,
    user_code TEXT NOT NULL UNIQUE,
    client_name TEXT NOT NULL DEFAULT '',
    os TEXT NOT NULL DEFAULT '',
    arch TEXT NOT NULL DEFAULT '',
    client_version TEXT NOT NULL DEFAULT '',
    requested_from TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending', -- pending | approved | denied | consumed
    approved_by_user_id TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_polled_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_device_codes_expires ON device_codes(expires_at);
