# Dabino Billing Desk — technical design

**Status:** Current implementation. [TODO.md](TODO.md) tracks delivery and [the requirements matrix](docs/requirements-matrix.md) records verification.

## Boundaries

| Component | Responsibility |
| --- | --- |
| Next.js admin panel | Staff workflows, shareable list URL state, and role-aware navigation. |
| ASP.NET Core modular monolith | Authorization, customers, wallet ledger, server and IP lifecycle, billing, reconciliation, and the application clock. |
| Billing PostgreSQL database | Customer, wallet, assignment, usage, idempotency, and reconciliation history. |
| FastAPI infrastructure simulator | Provider operations and authoritative running/stopped timestamps. It owns its PostgreSQL database and exposes a private HTTP API. |
| Nginx | Same-origin forwarding for the UI and `/api/`, with TLS in the public environment. |

The API hosts .NET background services for billing and reconciliation. Their work survives a process restart through durable records. One PostgreSQL instance can host the two databases with separate users and grants. An external HTTP request starts after the relevant local transaction commits.

## Ledger and request idempotency

Use signed 64-bit integer minor units and UTC `timestamptz`. A wallet is the sum of append-only entries. Assert money bounds at the API and use checked arithmetic at language boundaries. A refund appends a credit referencing the original debit and locks the customer when validating the refundable total. Ledger constraints and update, delete, and truncate triggers protect stored effects. The desk uses USD, fixed positive rates, and allows negative balances to represent outstanding usage.

Store the normalized request data on each retryable ledger entry and scope its unique key to customer and movement type. A matching retry returns the committed result. A mismatched payload returns `409`. For billing, use the resource type, resource ID, and hour start as the unique identity. The payer is committed data on the hour and excluded from the unique key. A conflicting duplicate surfaces as an error.

## Provider workflow and usage time

1. Persist the server intent, stable provider resource and operation IDs, and primary IP reservation in one local transaction. Report pool exhaustion before starting provider work.
2. Dispatch the stable operation after commit. The provider validates reuse of the operation ID and reports its persisted state. It can provision slowly, fail before applying, or persist success and then return an error.
3. Reconcile using the operation ID and provider resource. Keep a retryable state for uncertain results and recover on worker restart. The provider commits its authoritative running and stopped timestamps. The billing API derives the usage interval from those values.
4. When termination is requested, defer charge calculation through the uncertain interval until the stop outcome is known. Reconciliation closes usage and releases IPs while retaining their history. Retries reuse the same workflow identities.

Observe normal deadlines with real elapsed time. The simulator queries the private backend clock endpoint for business timestamps and fails retryably when the clock is unavailable. The API reads the same clock through an injectable application service. A persistent, owner-controlled UTC simulated clock moves only forward. Its controls are scoped to explicitly enabled environments.

## IP assignments and moves

Every active allocation has one IP, server, liable customer, and monotonic assignment version. PostgreSQL applies an exclusion constraint to the IP ID and a half-open `tstzrange`, plus a partial unique index for open assignments. A move checks the version against the locked IP before closing the old assignment and opening the new one. Two moves from the same version produce one success and one conflict. A transaction-level advisory lock serializes inventory and lifecycle changes. Releasing or moving the last IP of a running server returns a conflict. Staff can allocate a replacement first. Reservations protect inventory while a server provisions. IP billable usage is the intersection of assignment history and confirmed server running time.

## Started resource hours

Use rolling, 60-minute resource windows. The first eligible instant starts a window. At its end, continuous usage starts the next window. After a gap, the first eligible instant outside the previous window starts a new one. Billing uses `[start, end)` intervals, so ending exactly at a window boundary creates no charge at that boundary. Usage that starts and ends inside a purchased window creates one full charge.

The payer when the window starts pays its full price. Transferring, releasing, and reallocating the same IP inside that window preserves its payer and price through the end of the window. For example, a window starting at `10:17Z` remains charged to A after an IP moves to B at `10:35Z`. If B still uses it at `11:17Z`, B pays for the next window. If the IP is idle at `11:17Z` and used again at `11:50Z`, the new window begins at `11:50Z`.

Serialize processing by resource with a PostgreSQL row lock and a shared inventory lock. Select the earliest eligible usage at or after the resource’s last purchased window end. Commit the hour and debit together, with progress derived from the latest committed hour. An unsettled range for that resource defers later windows until its chronology is safe. A crash before commit leaves the window eligible. A crash after commit leaves a durable effect. Separate transactions and retry metadata let other resources continue when one fails. Persist the historical payer, applied price, and source usage record for audit.

## API and admin UI

- Owner manages financial actions, demo controls, and all records. Support manages permitted customers, servers, and IPs. Viewer reads. The API enforces role policies regardless of visible UI controls.
- Use a secure HttpOnly authentication cookie with appropriate SameSite and Secure settings, anti-CSRF protection on mutations, and server-side authorization. Seed accounts only under explicit local demo configuration.
- Validate allowlisted query parameters and disallow duplicate scalars. Use bounded pagination, validated sort/filter/date values, and RFC 9457 Problem Details for caller errors.
- Canonicalize list state into the URL, key TanStack Query by the full canonical state, forward cancellation to the transport, and render only the active key. Test with an older request that completes after the new one and ignores cancellation.

## Admin experience

The desk shows Dabino in English and دابینو in Persian. The same localized brand applies to sign-in, workspace navigation, and the HTML title. The desk uses Geist for English, self-hosted Vazirmatn for Persian, tabular figures for billing, and monospaced IP addresses and identifiers. White work surfaces sit on a cool neutral canvas. Cobalt marks primary actions and the current navigation location. Green, amber, and red communicate outcomes alongside text labels. A dark server-fleet panel gives Overview a focal point and shows counts from the API. The IP gauge uses the assigned share of the real pool.

| Screen | Information and actions |
| --- | --- |
| Sign in | Place credentials first in a short form with a reveal control. Demo environments offer explicit role presets that fill the form. |
| Overview | Elevate running servers and IP capacity. Show customer count, operational queues, then the latest wallet movements. The role determines whether operational metrics navigate to job controls. |
| Servers | Put server creation above the inventory. Keep search, filters, sort, and pagination in the URL. Give loading, failure, empty, and results distinct treatments. |
| Server detail | Put the observed status next to the server name. Keep lifecycle times, assignments, billing, and provider operations in separate sections. Confirm termination before submitting. |
| Customers | Provide a searchable directory and independent status chips. Place wallet balance and actions next to current status on the detail page, then show the ledger and associated servers. |
| IP pool | Use assignment counts and address search to narrow the list. Keep assignment history linkable. Present destination and release choices in a dialog and explain the billing consequence where staff make the change. |
| Operations | Separate the clock and manual jobs from queue and failure data. Place fault injection after operational records and show it in demo mode. |

Desktop navigation stays visible at the sides of the workspace. At 960 px and below, routes use a five-item bottom bar with safe-area padding and the content uses a compact top bar. At 660 px and below, inventory tables reflow into labeled records and split panels stack. Wide content uses a maximum width while search and action rows wrap without horizontal page scrolling. Controls retain a minimum 44 px height, visible focus, explicit labels, and reduced-motion behavior. Native dialogs keep focus inside, support Escape, and restore focus to the opener. Pending mutations keep their form open and show action-specific feedback. Wallet forms accept USD and convert decimal input to integer cents using `BigInt` before submission.

The language switch sits in the sign-in header and workspace top bar. English is the default. The preference cookie supplies the initial HTML `lang` and `dir`, and changing the language preserves the active route, query, and selected records. Logical CSS positions sidebar navigation, table cells, and timeline tracks from inline start. Directional navigation icons follow the reading direction. Amounts use USD and times use UTC in both languages. Account names, server names, and technical provider diagnostics are original record content.

## Billing Replay

**Replay** links in the activity feed, customer ledger, and server billing history open `/billing/replay/{entryId}`. The authenticated read-only endpoint `GET /api/ledger/{entryId}/replay` reads a repeatable snapshot of ledger entries, purchased hours, source IP intervals, and confirmed server runtime from PostgreSQL. Refunds resolve to the original debit while showing the refund amount and its own ledger time. A wallet top-up shows its credit evidence.

The initial timeline spans six hours, beginning two hours before the anchored charge. Earlier and later views move in six-hour increments. Server replays include addresses assigned to that server during the range, along with each address’s recorded hours and ownership transitions. IP replays follow the selected address across customers and show the servers in its assignment history. A six-hour window uses `[start, end)` bounds, including the preceding assignment when it ends exactly at the start so the UI can describe the ownership change. Simultaneous release and reallocation are presented as a change of assignment based on the matching timestamp. Open strips extend to the observed business clock time. A distinct, labeled pattern identifies runtime with a pending termination confirmation.

The payer, applied price, and source assignment come from `billing_hours`. A purchased IP hour keeps its recorded payer through a transfer, and the next eligible hour can name the receiving customer. The replay presents the stored lifecycle and assignment evidence. The URL preserves the range, selected hour, and address. The tracks reflow on phones, and native controls support selection and paging with the keyboard. Replay uses the existing schema, indexes, and ownership records in a read-only transaction.

## Production edge and release automation

`dabino.ir` is the production hostname at the shared Caddy edge. Caddy terminates TLS and forwards to Nginx over a dedicated internal Docker network. Nginx forwards the trusted scheme to the billing API, and Compose publishes the application's services only on private networks. The production VM polls for successful GitHub Actions runs on the current main-branch revision, releases the verified commit and confirms HTTPS readiness. [Production setup and recovery](docs/deployment.md)

## Public demo data

The role presets link to `demo.dabino.ir`, which has its own simulated clock, databases, and signing keys. The public demo seed builds a fleet and wallet history through the normal application API. Provider confirmations, hourly ledger charges, and versioned IP assignments come from the same workflows visitors can exercise in the desk. A linked refund in recent activity lets visitors open a cross-customer IP handoff and inspect both payers. The seeded fleet leaves free IPs for hands-on use. [Live demo walkthrough](docs/demo/live-demo.md)

## Verification evidence

Prove financial uniqueness, crash recovery, and transfer conflicts on real PostgreSQL. Test deterministic before-apply and after-apply failures against the provider’s persisted state. Use frontend component tests and Playwright for URLs, late responses, role paths, and admin flows. Capture actual commands and outcomes in the matrix and regression evidence. Publish diagrams and slides against implemented flows.
