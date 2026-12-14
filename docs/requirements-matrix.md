# Requirements matrix

Status values are `Open`, `Implemented`, `Verified`, and `Blocked`. Link implementation and executed verification evidence as they become available. The work breakdown and detailed exit criteria are in [TODO.md](../TODO.md).

| Requirement | Task | Status | Source / database protection | Test / result | Limitation |
| --- | --- | --- | --- | --- | --- |
| One-command local startup, relational storage, prescribed stack | F1–F3, V1 | Open | — | — | — |
| Separate slow, unreliable, dishonest simulator and recoverable outcomes | C3, O1 | Open | — | — | — |
| Customers, independent statuses, and read views | C2, U3 | Open | — | — | — |
| Immutable wallet, retry-safe top-ups, and refunds | C2 | Open | — | — | — |
| Server creation and termination, historical records, billing only for real uptime | C4 | Open | — | — | — |
| Fixed IP pool, primary/additional IPs, transfers and releases, history | C5 | Open | — | — | — |
| Integer hourly charging, one charge per started hour, concurrent workers and recovery | R1 | Open | — | — | — |
| One payer per IP hour, concurrent moves and SQL overlap protection | R2 | Open | — | — | — |
| UTC and testable forward-only business time | C6 | Open | — | — | — |
| Backend Owner/Support/Viewer authorization | C1 | Open | — | — | — |
| Strict list and search parameters, standardized errors | C7 | Open | — | — | — |
| Shareable URL state, stale search prevention, distinct list states | U2, R3 | Open | — | — | — |
| Customer, server, IP and operations staff pages | U1–U4 | Open | — | — | — |
| Downtime billing recovery and poison item isolation | O2–O3 | Open | — | — | Optional challenges |
| Versioned pricing, server restore, and negative balance lifecycle | O4–O6 | Open | — | — | Optional challenges |
| Automated suites and observed regression failure before fix | R4, V1 | Open | — | — | — |
| Meaningful unsquashed source history and startup/test/demo README | F1, V3, V5 | Open | — | — | — |
| Editable component, data, lifecycle and flow diagrams; 10–15 slide PDF | V4 | Open | — | — | — |
| Decision trade-offs, interview guide, limitations and billing-dispute procedure | V3 | Open | — | — | — |
| Public deployment, TLS, VM runbook, backups and reviewer access | V2 | Blocked | — | — | Public verification requires authorized VM access. Deployment preparation remains open. |
