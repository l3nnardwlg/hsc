-- 001_init.sql: HSC Core Phase 2 Transactional HSCI & Brain Sync Schema

CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS instance_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- Authentication & Identity
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    handle TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member', 'auditor')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    last_authenticated_at TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS group_members (
    group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (group_id, user_id)
);

CREATE TABLE IF NOT EXISTS web_sessions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ip_address TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS service_accounts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    principal TEXT NOT NULL UNIQUE,
    purpose TEXT NOT NULL DEFAULT '',
    token_hash TEXT NOT NULL UNIQUE,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_used_at TEXT,
    active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS registration_keys (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    key_preview TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    reusable INTEGER NOT NULL DEFAULT 0,
    ephemeral INTEGER NOT NULL DEFAULT 0,
    scopes_json TEXT NOT NULL DEFAULT '[]',
    used_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS api_tokens (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    token_prefix TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    owner_handle TEXT NOT NULL,
    scopes_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    last_used_at TEXT,
    expires_at TEXT,
    revoked INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS agent_identity_policies (
    id TEXT PRIMARY KEY,
    identity_prefix TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    require_parent_client_auth INTEGER NOT NULL DEFAULT 1,
    default_permission_mode TEXT NOT NULL DEFAULT 'propose-write',
    requires_human_approval INTEGER NOT NULL DEFAULT 1,
    allowed_houses_json TEXT NOT NULL DEFAULT '["*"]'
);

CREATE TABLE IF NOT EXISTS acl_rules (
    id TEXT PRIMARY KEY,
    target_type TEXT NOT NULL CHECK (target_type IN ('house', 'stack')),
    house_alias TEXT NOT NULL,
    stack_alias TEXT NOT NULL DEFAULT '',
    hsci_pattern TEXT NOT NULL,
    subject_type TEXT NOT NULL CHECK (subject_type IN ('user', 'group', 'service-account', 'agent-role')),
    subject_name TEXT NOT NULL,
    access TEXT NOT NULL CHECK (access IN ('read', 'write-proposal', 'read-write', 'admin')),
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_acl_house_stack ON acl_rules(house_alias, stack_alias);

-- HSCI Storage Engine (Houses, Stacks, Chips, Revisions, Conflicts)
CREATE TABLE IF NOT EXISTS houses (
    alias TEXT PRIMARY KEY,
    description TEXT NOT NULL DEFAULT '',
    default_stack TEXT NOT NULL DEFAULT 'Core.v1',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stacks (
    house_alias TEXT NOT NULL REFERENCES houses(alias) ON DELETE CASCADE,
    alias TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    parent_stack_alias TEXT,
    head_revision_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (house_alias, alias)
);

CREATE TABLE IF NOT EXISTS chips (
    house_alias TEXT NOT NULL,
    stack_alias TEXT NOT NULL,
    alias TEXT NOT NULL,
    canonical_address TEXT NOT NULL,
    cli_reference TEXT NOT NULL,
    index_content TEXT NOT NULL,
    content_type TEXT NOT NULL DEFAULT 'markdown',
    content_hash TEXT NOT NULL,
    current_revision_id TEXT NOT NULL,
    parent_revision_id TEXT,
    author_json TEXT NOT NULL,
    approval_state TEXT NOT NULL DEFAULT 'human-approved',
    tags_json TEXT NOT NULL DEFAULT '[]',
    related_addresses_json TEXT NOT NULL DEFAULT '[]',
    conflict_status TEXT NOT NULL DEFAULT 'clean' CHECK (conflict_status IN ('clean', 'conflicted')),
    size_bytes INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (house_alias, stack_alias, alias),
    FOREIGN KEY (house_alias, stack_alias) REFERENCES stacks(house_alias, alias) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_chips_conflict ON chips(conflict_status);

CREATE TABLE IF NOT EXISTS revisions (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    house_alias TEXT NOT NULL,
    stack_alias TEXT NOT NULL,
    chip_alias TEXT NOT NULL,
    hsci_address TEXT NOT NULL,
    parent_revision_id TEXT,
    author_json TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    summary TEXT NOT NULL,
    previous_content TEXT,
    content TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    approval_state TEXT NOT NULL DEFAULT 'human-approved',
    is_conflict_variant INTEGER NOT NULL DEFAULT 0,
    conflict_client_hash TEXT,
    restored_from_revision_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_revisions_chip ON revisions(house_alias, stack_alias, chip_alias, seq DESC);

CREATE TABLE IF NOT EXISTS conflict_variants (
    id TEXT PRIMARY KEY,
    house_alias TEXT NOT NULL,
    stack_alias TEXT NOT NULL,
    chip_alias TEXT NOT NULL,
    client_hash TEXT NOT NULL,
    client_name TEXT NOT NULL,
    variant_address TEXT NOT NULL,
    base_revision_id TEXT NOT NULL,
    revision_id TEXT NOT NULL UNIQUE,
    index_content TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    author_json TEXT NOT NULL,
    summary TEXT NOT NULL,
    detected_at TEXT NOT NULL,
    resolved INTEGER NOT NULL DEFAULT 0,
    resolved_in_revision_id TEXT,
    FOREIGN KEY (house_alias, stack_alias, chip_alias) REFERENCES chips(house_alias, stack_alias, alias) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_conflicts_open ON conflict_variants(house_alias, stack_alias, chip_alias, resolved);

-- Clients & Agent Sessions
CREATE TABLE IF NOT EXISTS clients (
    id TEXT PRIMARY KEY,
    client_hash TEXT NOT NULL UNIQUE,
    token_hash TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'cli',
    os TEXT NOT NULL DEFAULT 'unknown',
    arch TEXT NOT NULL DEFAULT 'unknown',
    client_version TEXT NOT NULL DEFAULT '0.2.0',
    identity TEXT NOT NULL,
    endpoint_address TEXT NOT NULL DEFAULT '',
    connection_state TEXT NOT NULL DEFAULT 'disconnected',
    sync_state TEXT NOT NULL DEFAULT 'idle',
    active_house TEXT,
    active_stack TEXT,
    queued_offline_changes INTEGER NOT NULL DEFAULT 0,
    last_sync_latency_ms INTEGER,
    last_synced_revision_id TEXT,
    last_seen_at TEXT NOT NULL,
    registered_at TEXT NOT NULL,
    key_expires_at TEXT,
    ephemeral INTEGER NOT NULL DEFAULT 0,
    permissions_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS agent_sessions (
    id TEXT PRIMARY KEY,
    agent_name TEXT NOT NULL,
    runtime_role TEXT NOT NULL DEFAULT 'Knowledge Agent',
    provider TEXT,
    model TEXT,
    parent_client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    parent_client_name TEXT NOT NULL,
    parent_client_hash TEXT NOT NULL,
    current_house TEXT,
    current_stack TEXT,
    connection_state TEXT NOT NULL DEFAULT 'active',
    last_activity_at TEXT NOT NULL,
    started_at TEXT NOT NULL,
    reads_delivered INTEGER NOT NULL DEFAULT 0,
    writes_committed INTEGER NOT NULL DEFAULT 0,
    conflicts_triggered INTEGER NOT NULL DEFAULT 0,
    last_accessed_address TEXT,
    subscriptions_json TEXT NOT NULL DEFAULT '[]',
    last_synced_revision_id TEXT,
    revision_lag INTEGER NOT NULL DEFAULT 0,
    permission_mode TEXT NOT NULL DEFAULT 'propose-write',
    assigned_scopes_json TEXT NOT NULL DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_agents_client ON agent_sessions(parent_client_id);
CREATE INDEX IF NOT EXISTS idx_agents_context ON agent_sessions(current_house, current_stack);

-- Activity Stream, Monotonic Brain Sync Journal & Security Audit Log
CREATE TABLE IF NOT EXISTS activity_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    actor_json TEXT NOT NULL,
    house_alias TEXT,
    stack_alias TEXT,
    chip_alias TEXT,
    hsci_address TEXT,
    revision_id TEXT,
    summary TEXT NOT NULL,
    metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_activity_house_type ON activity_events(house_alias, type, seq DESC);

CREATE TABLE IF NOT EXISTS sync_journal (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    house_alias TEXT NOT NULL,
    stack_alias TEXT NOT NULL,
    chip_alias TEXT NOT NULL DEFAULT '',
    hsci_address TEXT NOT NULL,
    revision_id TEXT NOT NULL DEFAULT '',
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sync_journal_ctx ON sync_journal(house_alias, stack_alias, seq);

CREATE TABLE IF NOT EXISTS audit_logs (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    timestamp TEXT NOT NULL,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT NOT NULL,
    ip_address TEXT NOT NULL,
    outcome TEXT NOT NULL CHECK (outcome IN ('allowed', 'denied')),
    detail TEXT NOT NULL
);
