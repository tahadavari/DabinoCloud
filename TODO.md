# Dabino Billing Desk — implementation checklist

[task.txt](task.txt) contains the original assignment. [The implementation brief](docs/implementation-brief.md) adds stack, verification, and handover details. Use the numbered sections in this checklist to trace the expanded brief and capture new work here before implementing it.

Keep a task open until its exit criteria have recorded evidence. Add the command or artifact next to completed work. Record the exact error and the prerequisite for work that is blocked. Use [the requirements matrix](docs/requirements-matrix.md) for requirement-level evidence and [DESIGN.md](DESIGN.md) for design decisions.

## Foundation (§§1–4, 14, 17, 28)

- [x] **F1 — Workspace and tooling.** Initialized Git and preserved `task.txt`. Installed .NET SDK 10.0.405 and verified Docker 25.0.3 with Compose 2.24.5. Initialized and indexed CodeGraph with locally installed Node.js 22.14.0.
- [x] **F2 — Service skeletons and persistence.** Established .NET 10, FastAPI, and strict TypeScript/Next.js projects. Added pinned dependencies and NuGet/npm lockfiles, separate PostgreSQL credentials and databases, EF Core migration, health probes, and Compose startup.
- [x] **F3 — PostgreSQL constraints and test harness.** Added foreign keys, prices and status checks, ledger immutability and uniqueness, usage identities, IP versions and overlap exclusion. Ran Testcontainers integration tests using PostgreSQL and independent connections.

## Core workflows (§§5–6, 8–10, 26–27)

- [x] **C1 — Staff access.** Implemented session cookies, hashed passwords, CSRF protection, demo accounts, role policies, and reviewer provisioning. The API authorization and clock tests passed locally.
- [x] **C2 — Customers and wallet.** Added customer reads and writes, independent status memberships, wallet and server history, retry-safe top-ups, and compensating refunds. Verified concurrent top-ups and refunds, payload conflicts, and database ledger immutability.
- [x] **C3 — Infrastructure simulator.** Implemented persisted resources and operation records, lifecycle endpoints, slow provisioning, configurable failures, and operation lookup. Pytest verified restart persistence, conflicts, and deterministic injections.
- [x] **C4 — Server lifecycle.** Added durable intent, desired and observed state, authoritative usage timestamps, retained history, and billing and provider detail. Playwright exercised provisioning, reconciliation, and termination.
- [x] **C5 — IP pool.** Added documentation IPs, automatic reservation, additional allocation, release, versioned transfer, and current and historical views. PostgreSQL and Playwright covered concurrent movement, payer selection, and closed ranges.
- [x] **C6 — Clock and owner controls.** Added real and persistent simulated UTC time, private provider clock lookup, owner controls, and deployment switches. Verified forward-only clock changes and role denial.
- [x] **C7 — API contracts and diagnostics.** Added strict query and request validation, Problem Details, OpenAPI, correlation IDs, operational logs, readiness, timeouts, retry delays, and cancellation. Verified unknown and duplicate query parameters return `400`.

## Required correctness (§§7, 11, 15–16)

- [x] **R1 — Exactly-once billing effects.** Verified resource-hour uniqueness, payer, price, exact ledger balance, overlapping workers, interrupted batches, before-commit rollback, and after-commit acknowledgement loss in PostgreSQL.
- [x] **R2 — One IP, one payer.** Verified one success and one `409` for competing versions, direct SQL overlap rejection, and historical cross-customer payer selection.
- [x] **R3 — Stale search.** Restored search, filters, sort, and pagination from the URL. The Vitest race test completed B first and A later while ignoring cancellation, and B remained visible.
- [x] **R4 — Regression evidence.** Captured the failing baseline and passing fixed run in [regression-evidence.md](docs/regression-evidence.md).

## Resilience and optional challenges (§12)

- [x] **O1 — Dishonest provider.** Reconciled persisted create/delete intents and retried unapplied operations by stable ID. Verified the provider's create/stop/delete faults and the browser workflow after a false create failure.
  - [ ] Extend reconciliation to detect inventory drift outside an outstanding operation.
- [x] **O2 — Downtime recovery.** Verified that delayed and interrupted runs recover eligible elapsed hours exactly once.
- [x] **O3 — Failed billing item isolation.** Verified that one item’s PostgreSQL failure leaves other resources billable and the affected item retryable.
- [ ] **O4 — Effective-dated prices (deferred).** Introduce separately auditable price versions. The applied price is already stored per charge.
- [ ] **O5 — Restore (deferred).** Restore within a defined window and reclaim a previous IP only if available.
- [ ] **O6 — Negative balance lifecycle (deferred).** Add notice, suspension, termination and corresponding tests.

## Admin dashboard (§13)

- [x] **U1 — Login, navigation, and dashboard.** Built responsive screens with role-aware navigation, session handling, and operational summaries. Playwright verified login and logout.
- [x] **U2 — Server workflows.** Added creation, details, lifecycle, billing and termination actions, and shareable search, filter and pagination state. Vitest and Playwright checked search behavior.
- [x] **U3 — Customer and IP workflows.** Added wallet and status management, servers, top-ups and refunds, IP pool, versioned transfers, and assignment history.
- [x] **U4 — Demo operations.** Added logical time, manual jobs, failure controls, and views for pending provider operations and billing failures.

## Admin redesign

- [x] **UX1 — Workspace and responsive system.** Redesigned navigation, login, overview, and shared primitives. Checked all main routes from 320 px through 1920 px and the short landscape dialog layout.
- [x] **UX2 — Page-specific workflows.** Redesigned fleet and customer lists, customer and server detail, IP assignment, and operations. Four Playwright cases passed, including customer and server creation, USD top-up, IP transfer, termination confirmation, asynchronous list states, and keyboard navigation.
- [x] **UX3 — Design handover.** Updated [DESIGN.md](DESIGN.md) with per-screen design, responsive behavior, and the proposed Billing Replay feature. The production frontend build, static checks, and automated accessibility samples passed.

## Billing Replay

- [x] **BR1 — Historical evidence.** Read the selected ledger entry, recorded payer and rate, related IP intervals, and confirmed server timestamps. The PostgreSQL test covers usage, refunds, and wallet credits.
- [x] **BR2 — Interactive replay.** Linked the desk’s billing views to a shareable, responsive UTC timeline with selectable hours, IP history, and payer explanations. Pending provider termination is shown explicitly.
- [x] **BR3 — Verify and document.** Exercised the cross-customer transfer, refund context, keyboard hour selection, and narrow viewport. Updated [DESIGN.md](DESIGN.md) and [the verification record](docs/verification.md).

## Localization and production release

- [x] **L1 — English and Persian.** Localized the staff interface and Billing Replay, added a persistent language switch, and mirrored the layout in Persian. Playwright verified the 320 px layout, both directions, persistent language, and the selected billing replay hour across reloads.
- [x] **L2 — Dabino branding.** Applied Dabino and دابینو to the sign-in and workspace brand and the page title. Playwright verified both languages across a reload and the in-place language switch.
- [ ] **P1 — Production DNS cutover.** The requested production hostname is `dabino.ir`. Public DNS at `1.1.1.1` returned `185.204.169.136` for the apex on 2026-12-15. The previously created `billing.dabino.ir` record resolves to the production VM at `37.152.177.254`. Switch the apex after verifying the application behind the shared edge and confirm public HTTPS.
- [x] **P2 — GitHub and remote CI.** Pushed the changes to `main` and verified all CI steps on Ubuntu 24.04. [GitHub Actions run](https://github.com/tahadavari/DabinoCloud/actions/runs/49503347759)
- [ ] **P3 — Enable production releases.** Validated the shared-edge Compose configuration locally through containerized Caddy, including readiness, production auth settings, and Persian SSR. Created the GitHub `production` environment with a `main` branch policy and host/user variables. Add the deployment SSH key and verified host key after server setup, then enable production releases.

## Verification and handover (§§15–27, 29–31)

- [x] **V1 — Local verification.** Ran .NET unit and real PostgreSQL integration tests, Pytest, Vitest/Testing Library, Playwright, TypeScript, lint, and production image builds. Verified the EF migration, Compose readiness, and browser workflows. See [the verification record](docs/verification.md).
- [ ] **V2 — Public deployment (blocked).** SSH to `37.152.177.254:22` timed out from this workspace on 2026-12-15. The ArvanCloud console reaches the operating system login prompt on `karbejoorsimin`. An authorized OS login is required to install the shared ingress and activate the production workflow. Verify public HTTPS and staff access after release. [Deployment runbook](docs/deployment.md)
- [x] **V3 — Documentation.** Added startup and test instructions, ADRs, billing-dispute SQL and UI procedure, live demo, and interview guide with 26 questions and six change scenarios.
- [x] **V4 — Diagrams and slides.** Rendered eight editable Mermaid architecture, data, lifecycle, and sequence diagrams and verified the [13-slide PDF](docs/presentation/mini-cloud-billing-desk.pdf) with its editable HTML source.
- [x] **V5 — Audit.** Updated [the requirements matrix](docs/requirements-matrix.md) and [the verification record](docs/verification.md), reviewed the checked-in files, and kept unsquashed milestone history. The remaining public and optional work is tracked above.

## External prerequisites

- Production still needs reachable authorized SSH access, the shared Caddy route, and the GitHub `production` environment SSH secrets.
