# Mini-Cloud Billing Desk — implementation checklist

[task.txt](task.txt) contains the original assignment. [The implementation brief](docs/implementation-brief.md) adds stack, verification, and handover details. Use the numbered sections in this checklist to trace the expanded brief and capture new work here before implementing it.

Keep a task open until its exit criteria have recorded evidence. Add the command or artifact next to completed work. Record the exact error and the prerequisite for work that is blocked. Use [the requirements matrix](docs/requirements-matrix.md) for requirement-level evidence and [DESIGN.md](DESIGN.md) for design decisions.

## Foundation (§§1–4, 14, 17, 28)

- [ ] **F1 — Workspace and tooling.** Initialize Git, preserve `task.txt`, and record SDK, package manager, Compose, PostgreSQL, and CodeGraph checks.
  - Workspace inspection found .NET SDK 9.0.305, Python 3.12.2, and Node.js 26.5.0. CodeGraph initialized with the locally installed Node.js 22.14.0. Docker responded with server version 25.0.3 after Docker Desktop started. .NET 10 and Compose verification remain part of this task.
- [ ] **F2 — Service skeletons and persistence.** Establish .NET 10, FastAPI, and strict TypeScript/Next.js projects. Pin dependencies and commit lockfiles. Provide separate PostgreSQL credentials and databases, initial EF Core migrations, health probes, and a local Compose startup path.
- [ ] **F3 — PostgreSQL constraints and test harness.** Validate foreign keys, nonnegative prices, valid statuses, ledger immutability and uniqueness, usage identities, IP assignment versioning, overlap exclusion, and independent database connections for integration tests.

## Core workflows (§§5–6, 8–10, 26–27)

- [ ] **C1 — Staff access.** Secure session cookies, hashed passwords, CSRF protection, demo accounts, Owner/Support/Viewer authorization, reviewer account provisioning, and policy tests.
- [ ] **C2 — Customers and wallet.** Create, list, search, and inspect customers. Model independent statuses. Expose wallet and server history. Implement concurrent retry-safe top-ups, payload mismatch conflicts, compensating refunds, and append-only ledger evidence.
- [ ] **C3 — Infrastructure simulator.** Persist resources and operation records, implement create/get/list/stop/delete and operation lookup, simulate slow provisioning, and validate configurable before/after failures and delays. Verify restart idempotency, conflicting payloads, and deterministic fault injection.
- [ ] **C4 — Server lifecycle.** Persist durable intent and desired/observed state. Create, list, filter, inspect, and terminate servers. Capture authoritative usage timestamps, retain terminated resources, and expose infrastructure and billing history.
- [ ] **C5 — IP pool.** Seed documentation-safe IPs, reserve one for every provisioned server, allocate extras, release and move including across customers, and expose current and historical assignments. Protect the running server’s last IP. Test eventual reuse and time interval boundaries.
- [ ] **C6 — Clock and owner controls.** Implement real and persistent forward-only simulated UTC time, shared business timestamp semantics across services, owner-only clock, billing, reconciliation, and failure controls, and explicit deployment switches.
- [ ] **C7 — API contracts and diagnostics.** Reject unknown and duplicated scalar query parameters, invalid filters, dates, identifiers, amounts, overflows, and malformed bodies. Use Problem Details, OpenAPI, correlation IDs, structured operational logs, readiness and liveness, timeouts, bounded retries, and cancellation.

## Required correctness (§§7, 11, 15–16)

- [ ] **R1 — Exactly-once billing effects.** Persist resource hours, payer, price, and progress atomically with ledger entries. Exercise simultaneous workers, rollback before commit, lost acknowledgment after commit, partial batches, downtime, and replay. Verify exact hours and balances using real PostgreSQL.
- [ ] **R2 — One IP, one payer.** Prove the expected-version race produces one success and one `409`, PostgreSQL rejects direct overlap, both histories and the old payer survive, and a cross-customer move inside an already purchased hour creates no extra debit.
- [ ] **R3 — Stale search.** Restore search, filters, sort, and pagination from the URL. Prove that delayed A arriving after B cannot replace B, including when cancellation is ineffective. Verify distinct loading, empty, error, and result states.
- [ ] **R4 — Regression evidence.** Capture an actual failing run without the fix, then a passing run with it. Record commands, test output, and milestone commits in `docs/regression-evidence.md`.

## Resilience and optional challenges (§12)

- [ ] **O1 — Dishonest provider.** Reconcile lost responses, separately handle confirmed no-effect outcomes, retry the stable operation ID, repair state drift, and test the create/stop/delete failure paths.
- [ ] **O2 — Downtime recovery.** Advance the shared clock during worker downtime and verify missed eligible hours are recovered on restart.
- [ ] **O3 — Failed billing item isolation.** Isolate poison items, record the failure, continue billing unrelated resources, and verify retry eligibility.
- [ ] **O4 — Effective-dated prices.** Apply changed rates to newly started hours, preserving price audit history, if time permits.
- [ ] **O5 — Restore.** Restore within a defined window and reclaim a previous IP only if available, if time permits.
- [ ] **O6 — Negative balance lifecycle.** If implemented, persist notice before suspension and test retries and time thresholds.

## Admin dashboard (§13)

- [ ] **U1 — Login, navigation, and dashboard.** Build accessible responsive pages, session handling, role-aware actions, and operational summaries.
- [ ] **U2 — Server workflows.** Create, search, filter, and page servers. Show details, lifecycle, IP assignments, billing, and termination actions.
- [ ] **U3 — Customer and IP workflows.** Show wallet and ledger, status management, customer servers, top-ups/refunds, IP pool, versioned transfers, and assignment history.
- [ ] **U4 — Demo operations.** Show the logical time, control failure injection, run billing/reconciliation, and inspect pending or failed operations.

## Verification and handover (§§15–27, 29–31)

- [ ] **V1 — Local verification.** Run backend units and PostgreSQL integration tests, Pytest, Vitest/Testing Library, Playwright, types, lint, production builds, and `docker compose up --build`. Verify migrations, health, and the full workflow. Record exact unexecuted commands and blockers.
- [ ] **V2 — Deployment.** Prepare production Compose, Nginx, internal network isolation, persistent volumes, HTTPS, restart/health, migrations, firewall, backup/restore, reviewer accounts, and deployment instructions. Verify the public URL and end-to-end health once authorized VM access is available.
- [ ] **V3 — Documentation.** Deliver accurate startup/test/demo README, decision records, SQL and UI billing-dispute walkthrough, live demo, and interview guide with at least 20 code-based questions and change scenarios.
- [ ] **V4 — Diagrams and slides.** Deliver editable component, ER, server/IP state, and create/bill/move/search sequence diagrams. Build and inspect the editable 10–15 slide PDF at `docs/presentation/mini-cloud-billing-desk.pdf`.
- [ ] **V5 — Audit.** Reconcile all tasks with `docs/requirements-matrix.md`. Inspect Git history, dirty state, and included files for secrets. Report actual test results, optional challenge outcomes, artifact locations, local operation, public deployment, and outstanding work.

## External prerequisites

- Public verification needs authorized Linux VM access and its hostname or public IP. HTTPS requires a configured domain and certificate workflow. Installation and local verification can proceed independently.
