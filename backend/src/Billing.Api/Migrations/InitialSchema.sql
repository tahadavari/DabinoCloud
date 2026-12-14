CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE application_clock (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    simulated_at timestamptz NOT NULL
);

CREATE TABLE staff_users (
    username varchar(80) PRIMARY KEY CHECK (username = lower(username)),
    password_hash text NOT NULL,
    role text NOT NULL CHECK (role IN ('Owner', 'Support', 'Viewer'))
);

CREATE TABLE customers (
    id uuid PRIMARY KEY,
    name varchar(120) NOT NULL CHECK (length(name) > 0),
    email varchar(254) NOT NULL UNIQUE CHECK (email = lower(email)),
    created_at timestamptz NOT NULL
);
CREATE INDEX customers_name_id ON customers (name, id);

CREATE TABLE customer_status_assignments (
    customer_id uuid NOT NULL REFERENCES customers (id),
    status text NOT NULL CHECK (status IN ('active', 'verified', 'flagged', 'suspended')),
    PRIMARY KEY (customer_id, status)
);

CREATE TABLE ledger_entries (
    id uuid PRIMARY KEY,
    customer_id uuid NOT NULL REFERENCES customers (id),
    kind text NOT NULL CHECK (kind IN ('top_up', 'server_charge', 'ip_charge', 'refund')),
    amount bigint NOT NULL CHECK (
        (kind IN ('top_up', 'refund') AND amount > 0) OR
        (kind IN ('server_charge', 'ip_charge') AND amount < 0)),
    occurred_at timestamptz NOT NULL,
    idempotency_key varchar(120),
    resource_id uuid,
    original_entry_id uuid REFERENCES ledger_entries (id),
    actor varchar(80) REFERENCES staff_users (username),
    note varchar(300),
    CHECK ((kind = 'refund') = (original_entry_id IS NOT NULL)),
    CHECK ((kind IN ('top_up', 'refund')) = (idempotency_key IS NOT NULL)),
    CHECK ((kind IN ('server_charge', 'ip_charge')) = (resource_id IS NOT NULL)),
    CONSTRAINT ledger_request_identity UNIQUE (customer_id, kind, idempotency_key)
);
CREATE INDEX ledger_customer_time ON ledger_entries (customer_id, occurred_at DESC, id);
CREATE INDEX ledger_refund_original ON ledger_entries (original_entry_id) WHERE original_entry_id IS NOT NULL;

CREATE FUNCTION reject_ledger_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Financial history is immutable' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER ledger_no_update_delete BEFORE UPDATE OR DELETE ON ledger_entries
    FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER ledger_no_truncate BEFORE TRUNCATE ON ledger_entries
    FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();

CREATE TABLE servers (
    id uuid PRIMARY KEY,
    customer_id uuid NOT NULL REFERENCES customers (id),
    name varchar(120) NOT NULL CHECK (length(name) > 0),
    state text NOT NULL CHECK (state IN ('pending', 'provisioning', 'running', 'terminating', 'terminated', 'failed')),
    desired_state text NOT NULL CHECK (desired_state IN ('running', 'terminated')),
    created_at timestamptz NOT NULL,
    running_at timestamptz,
    stopped_at timestamptz,
    UNIQUE (id, customer_id),
    CHECK (running_at IS NULL OR running_at >= created_at),
    CHECK (stopped_at IS NULL OR stopped_at >= coalesce(running_at, created_at)),
    CHECK (state <> 'running' OR (running_at IS NOT NULL AND stopped_at IS NULL)),
    CHECK (state <> 'terminated' OR stopped_at IS NOT NULL)
);
CREATE INDEX servers_customer ON servers (customer_id, created_at DESC, id);
CREATE INDEX servers_state ON servers (state, created_at DESC, id);

CREATE TABLE infrastructure_operations (
    id uuid PRIMARY KEY,
    server_id uuid NOT NULL REFERENCES servers (id),
    action text NOT NULL CHECK (action IN ('create', 'delete')),
    status text NOT NULL CHECK (status IN ('pending', 'uncertain', 'done')),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    last_error text,
    UNIQUE (server_id, action)
);
CREATE INDEX infrastructure_pending ON infrastructure_operations (available_at, id) WHERE status <> 'done';

CREATE TABLE ip_addresses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    address inet NOT NULL UNIQUE,
    version bigint NOT NULL DEFAULT 0 CHECK (version >= 0)
);
INSERT INTO ip_addresses (address)
SELECT ('192.0.2.' || sequence)::inet FROM generate_series(10, 41) AS sequence;

CREATE TABLE ip_assignments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    ip_id uuid NOT NULL REFERENCES ip_addresses (id),
    server_id uuid NOT NULL,
    customer_id uuid NOT NULL,
    version bigint NOT NULL CHECK (version > 0),
    starts_at timestamptz NOT NULL,
    ends_at timestamptz,
    FOREIGN KEY (server_id, customer_id) REFERENCES servers (id, customer_id),
    UNIQUE (ip_id, version),
    CHECK (ends_at IS NULL OR ends_at >= starts_at),
    CONSTRAINT ip_assignment_no_overlap EXCLUDE USING gist (
        ip_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&
    )
);
CREATE UNIQUE INDEX ip_one_assignment ON ip_assignments (ip_id) WHERE ends_at IS NULL;
CREATE INDEX ip_assignments_server ON ip_assignments (server_id, starts_at);
CREATE INDEX ip_assignments_history ON ip_assignments (ip_id, starts_at);

CREATE TABLE billing_hours (
    resource_kind text NOT NULL CHECK (resource_kind IN ('server', 'ip')),
    resource_id uuid NOT NULL,
    hour_start timestamptz NOT NULL,
    hour_end timestamptz NOT NULL CHECK (hour_end = hour_start + interval '1 hour'),
    customer_id uuid NOT NULL REFERENCES customers (id),
    price bigint NOT NULL CHECK (price > 0),
    source_assignment_id uuid REFERENCES ip_assignments (id),
    ledger_entry_id uuid NOT NULL UNIQUE REFERENCES ledger_entries (id),
    PRIMARY KEY (resource_kind, resource_id, hour_start),
    CHECK ((resource_kind = 'ip') = (source_assignment_id IS NOT NULL)),
    CONSTRAINT billing_hour_no_overlap EXCLUDE USING gist (
        resource_kind WITH =, resource_id WITH =, tstzrange(hour_start, hour_end, '[)') WITH &&
    )
);

CREATE TABLE billing_failures (
    resource_kind text NOT NULL CHECK (resource_kind IN ('server', 'ip')),
    resource_id uuid NOT NULL,
    available_at timestamptz NOT NULL,
    reason text NOT NULL,
    PRIMARY KEY (resource_kind, resource_id)
);
