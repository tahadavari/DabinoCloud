CREATE TABLE IF NOT EXISTS provider_servers (
    id uuid PRIMARY KEY,
    name varchar(120) NOT NULL,
    state text NOT NULL CHECK (state IN ('provisioning', 'running', 'stopped', 'deleted')),
    created_at timestamptz NOT NULL,
    ready_after timestamptz NOT NULL,
    running_at timestamptz,
    stopped_at timestamptz,
    CHECK (running_at IS NULL OR running_at >= created_at),
    CHECK (stopped_at IS NULL OR stopped_at >= COALESCE(running_at, created_at))
);

CREATE TABLE IF NOT EXISTS provider_operations (
    id uuid PRIMARY KEY,
    resource_id uuid NOT NULL,
    action text NOT NULL CHECK (action IN ('create', 'stop', 'delete')),
    request jsonb NOT NULL,
    created_at timestamptz NOT NULL,
    applied_at timestamptz
);

CREATE TABLE IF NOT EXISTS provider_faults (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    before_rate double precision NOT NULL CHECK (before_rate BETWEEN 0 AND 1),
    after_rate double precision NOT NULL CHECK (after_rate BETWEEN 0 AND 1),
    latency_seconds double precision NOT NULL CHECK (latency_seconds BETWEEN 0 AND 30),
    next_failure text CHECK (next_failure IN ('before', 'after'))
);
