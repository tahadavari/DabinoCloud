# Requirements matrix

`Verified` identifies an executed check. `Implemented` identifies source or configuration without direct verification for that row. `Deferred` identifies a scoped-out optional feature. [TODO.md](../TODO.md) tracks remaining work and [verification evidence](verification.md) records commands and outcomes.

| Requirement | Task | Status | Source / database protection | Test / result | Limitation |
| --- | --- | --- | --- | --- | --- |
| One-command local startup and service health | F1–F3, V1 | Verified | [Compose], Nginx and private service networks | Compose rebuilt the .NET, FastAPI and Next.js images and `/healthz` returned ready | Local port 8088 |
| PostgreSQL, EF migrations, .NET, Python and TypeScript | F2–F3 | Verified | [Schema], provider schema, and pinned package versions | Testcontainers applied the migration, build and typecheck passed | Provider migrations use an idempotent SQL bootstrap |
| Slow, separate provider with create, stop, delete and query | C3 | Verified | [Provider], stable operation and server primary keys | `test_before_failure_creates_no_server_and_after_failure_survives_restart` | Date calls depend on the private clock endpoint |
| Configurable latency and before/after failure | C3 | Verified | [Provider], persisted settings and one-shot behavior | `test_fault_configuration_rejects_invalid_values` and `test_fault_probability_precedes_after_and_one_shot_overrides_it` | PostgreSQL retains initial settings and subsequent demo edits |
| Customer creation, listing, filtering, statuses, detail | C2, U3 | Implemented | [Customers], `customer_status_assignments` | Playwright created customers and viewed the ledger. .NET tested role rejection and ledger access | Status CRUD has no isolated end-to-end case |
| Balances derive from immutable ledger entries | C2 | Verified | [Customers], [Schema], mutation rejection triggers | `StrictQueriesRolesAndConcurrentTopupsAreEnforcedAtApi` | History API returns up to 200 entries per request |
| Financial idempotency, conflicts, compensating refunds | C2 | Verified | `ledger_request_identity`, customer row lock | `StrictQueriesRolesAndConcurrentTopupsAreEnforcedAtApi`, `ConcurrentRefundsCannotOvercompensateAndRetriesReturnTheCommittedCredit` | Keys are scoped to customer and movement type |
| Server lifecycle and authoritative confirmed usage | C4 | Verified | [Servers], [Reconciler], recorded running and stopped timestamps | `BillsOnlyPositiveConfirmedUsageAndRoundsStartedHours` checks boundaries and the Playwright workflow exercises provisioning and termination | Historic lifecycle supports one running episode per server |
| Fixed IP pool, primary and extra IPs, release and history | C5 | Verified | [Ips], [Schema], version, one open row and half-open ranges | `CompetingTransfersKeepOneHistoryAndOnePayerPerHour` and the Playwright workflow exercise the pool and transfers | Pool contains 32 documentation addresses |
| Exactly-once financial effects with concurrent workers | R1 | Verified | [Engine], [Schema], per-resource lock, unique identity and exclusion | `ConcurrentWorkersRecoverEveryHourAfterInterruptedBilling` | Delivery can repeat |
| Rollback, lost acknowledgement, partial-batch recovery | R1 | Verified | [Engine], debit and hour in one transaction | `ConcurrentWorkersRecoverEveryHourAfterInterruptedBilling` has three interruption cases | Failure points simulate process interruption |
| Started-hour rounding, integer prices, historical payer | R1, R2 | Verified | [Engine], [ADR], persisted minor-unit debit and price | `BillsOnlyPositiveConfirmedUsageAndRoundsStartedHours`, `CompetingTransfersKeepOneHistoryAndOnePayerPerHour` | Rates are fixed |
| Concurrent IP moves and PostgreSQL enforced overlap | R2 | Verified | [Ips], `ip_assignment_no_overlap`, `ip_one_assignment` | `CompetingTransfersKeepOneHistoryAndOnePayerPerHour` asserts `204`, `409` and SQLSTATE `23P01` | Last-IP policy is checked under the inventory lock |
| UTC application clock and owner-only advance | C6 | Verified | [Clock], persistent singleton, [Provider] | `ClockCanAdvanceOnlyForwardAndOnlyWithOwnerPermission` | Production uses real UTC |
| Owner, Support and Viewer permissions | C1 | Verified | [Staff], route policies and anti-CSRF middleware | `StrictQueriesRolesAndConcurrentTopupsAreEnforcedAtApi` and clock test | Staff roles are assigned at account creation |
| Strict list and search inputs, bounded pagination and errors | C7 | Verified | [Inputs], allowlists and Problem Details | `InputTests`, `StrictQueriesRolesAndConcurrentTopupsAreEnforcedAtApi` | No special search indexes for substring queries |
| Stale response prevention and real red/green evidence | R3–R4 | Verified | [Server search], canonical query key and abort signal | `keeps results B when older results A complete after B and ignore cancellation` | [Regression evidence](regression-evidence.md) |
| Shareable URL filters and distinct result states | U2, R3 | Verified | [Server search], Next.js navigation | Vitest canonicalization, Playwright URL reload and `server search distinguishes loading, empty results, and API failure` | Search uses explicit Apply |
| Admin routes, role-aware actions and dashboard | U1–U4 | Implemented | [Desk], [Admin records] | Next.js production build and lint | Wallet and server history views are bounded |
| Operational logging, health and diagnostics | C7, U4 | Implemented | [Engine], [Reconciler], [Compose] | Local readiness observed | No external alerting |
| Ambiguous provider responses and durable recovery | O1 | Verified | [Provider], [Reconciler], leased operation records | Provider restart and the Playwright workflow verifying a dishonest create passed | A broad drift scan across unrelated resources is deferred |
| Downtime recovery and failing-item isolation | O2–O3 | Verified | [Engine], derived progress and `billing_failures` | `ConcurrentWorkersRecoverEveryHourAfterInterruptedBilling`, `FailingResourceRemainsEligibleWhileOtherResourcesAreBilled` | A run posts up to 16 hours per resource |
| Versioned prices | O4 | Deferred | Applied price persists per charge | — | No effective-dated pricing workflow |
| Restore with previous IP if free | O5 | Deferred | Terminated records are retained | — | No restoration workflow |
| Balance notice, suspension and termination workflow | O6 | Deferred | Wallet supports a negative balance | — | No automatic notice or suspension |
| Meaningful source history and local startup/test/demo instructions | F1, V3, V5 | Implemented | Git history, [README], [live demo](demo/live-demo.md) | Milestone commits and documented commands | — |
| Editable architecture, ER, lifecycle and sequence diagrams | V4 | Verified | [Eight Mermaid sources and SVGs](diagrams/README.md) | Mermaid CLI rendered all eight | — |
| Editable 10–15 slide technical PDF | V4 | Verified | [Editable source](presentation/showcase/story.mjs), [PDF](presentation/mini-cloud-billing-desk.pdf) | `pdfinfo` reported 15 slides and every page rendered for visual inspection | — |
| Trade-offs, interview guide, investigation and deployment documentation | V3 | Implemented | [ADRs](adr), [interview guide](interview-guide.md), [dispute SQL](billing-dispute.md), [deployment runbook](deployment.md) | File and schema inspection | — |
| Environment templates, persistent volumes, deployment runbook, backups and reviewers | V2 | Implemented | [Production Compose](../docker-compose.production.yml), [deployment runbook](deployment.md) | `docker compose … config --quiet` passed | Linux VM smoke test and actual backup recovery remain pending |
| Public HTTPS deployment and external verification | V2 | Verified | [Deployment runbook](deployment.md) | Public HTTPS readiness, sign-in page and authenticated owner access passed | — |

[README]: ../README.md
[Compose]: ../docker-compose.yml
[Schema]: ../backend/src/Billing.Api/Migrations/InitialSchema.sql
[Customers]: ../backend/src/Billing.Api/Customers.cs
[Servers]: ../backend/src/Billing.Api/Servers.cs
[Ips]: ../backend/src/Billing.Api/Ips.cs
[Clock]: ../backend/src/Billing.Api/BusinessClock.cs
[Staff]: ../backend/src/Billing.Api/Staff.cs
[Inputs]: ../backend/src/Billing.Api/Inputs.cs
[Engine]: ../backend/src/Billing.Api/BillingEngine.cs
[Reconciler]: ../backend/src/Billing.Api/Reconciler.cs
[Provider]: ../infrastructure-service/app/main.py
[ADR]: adr/002-resource-hour-and-ledger.md
[Server search]: ../frontend/features/server-search.tsx
[Desk]: ../frontend/features/desk.tsx
[Admin records]: ../frontend/features/records.tsx
