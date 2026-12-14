# 003 — Versioned IP changes and PostgreSQL exclusion

**Context.** An available IP must be assigned at most once and concurrent requests using the same version cannot both succeed.

**Decision.** Serialize inventory changes with a transaction-level PostgreSQL advisory lock. Reject a stale expected version and retain history as `[starts_at, ends_at)`. Use `ip_assignment_no_overlap` plus `ip_one_assignment`. Reject release or transfer of a running server’s last IP.

**Alternatives.** Per-server and per-IP lock ordering could allow more parallel writes at the cost of managing multiple locks during termination and allocation. A partial unique index by itself protects current assignment only.

**Trade-offs and consequences.** A 32-IP pool can tolerate serialized writes. Resource billing takes a shared inventory lock and an individual resource-row lock. Direct overlapping writes fail even outside the application workflow.
