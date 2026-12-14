# Mini-Cloud Billing Desk — technical design

**Status:** Initial design. [TODO.md](TODO.md) tracks delivery and [the requirements matrix](docs/requirements-matrix.md) records verification.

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

Use signed 64-bit integer minor units and UTC `timestamptz`. A wallet is the sum of append-only entries. Assert money bounds at the API and use checked arithmetic at language boundaries. A refund appends a credit referencing the original debit and locks that debit when validating the refundable total. Ledger constraints and an update/delete trigger protect stored effects. Currency, rate values, and balance behavior must agree across the API, UI, and demo. The initial design uses a single currency, fixed nonnegative rates, and allows negative balances to represent outstanding usage.

Store a normalized request identity for each retryable financial mutation and enforce it with a unique constraint. A matching retry returns the committed result. A mismatched payload returns `409`. Commit the idempotency result and ledger effect together. For billing, use the resource type, resource ID, and hour start as the unique identity. The payer is committed data on the hour and excluded from the unique key. A conflicting duplicate must surface as an error.

## Provider workflow and usage time

1. Persist the server intent, stable provider resource and operation IDs, and primary IP reservation in one local transaction. Report pool exhaustion before starting provider work.
2. Dispatch the stable operation after commit. The provider validates reuse of the operation ID and reports its persisted state. It can provision slowly, fail before applying, or persist success and then return an error.
3. Reconcile using the operation ID and provider resource. Keep a retryable state for uncertain results and recover on worker restart. The provider commits its authoritative running and stopped timestamps. The billing API derives the usage interval from those values.
4. When termination is requested, defer charge calculation through the uncertain interval until the stop outcome is known. Reconciliation closes usage and releases IPs while retaining their history. Retries reuse the same workflow identities.

Observe normal deadlines with real elapsed time. The simulator queries the private backend clock endpoint for business timestamps and fails retryably when the clock is unavailable. The API reads the same clock through an injectable application service. A persistent, owner-controlled UTC simulated clock moves only forward. Its controls are scoped to explicitly enabled environments.

## IP assignments and moves

Every active allocation has one IP, server, liable customer, and monotonic assignment version. Protect intervals with a PostgreSQL exclusion constraint on the IP ID and a half-open `tstzrange`, plus a partial unique index for open assignments. Use a version check against the locked IP before closing the old assignment and opening the new one in one transaction. Two moves from the same version produce one success and one conflict. Acquire server and IP locks in deterministic order. Preserve the source server’s last IP or allocate its replacement within the same transaction. Reservations protect inventory while a server provisions. IP billable usage is the intersection of assignment history and confirmed server running time.

## Started resource hours

Use rolling, 60-minute resource windows. The first eligible instant starts a window. At its end, continuous usage starts the next window. After a gap, the first eligible instant outside the previous window starts a new one. Billing uses `[start, end)` intervals, so ending exactly at a window boundary creates no charge at that boundary. Usage that starts and ends inside a purchased window creates one full charge.

The payer when the window starts pays its full price. Transferring, releasing, and reallocating the same IP inside that window preserves its payer and price through the end of the window. For example, a window starting at `10:17Z` remains charged to A after an IP moves to B at `10:35Z`. If B still uses it at `11:17Z`, B pays for the next window. If the IP is idle at `11:17Z` and used again at `11:50Z`, the new window begins at `11:50Z`.

Serialize processing by resource with a PostgreSQL row lock. Select the earliest eligible usage at or after the resource’s last purchased window end. Commit the hour, debit, and progress in the same bounded transaction. An unsettled range for that resource defers later windows until its chronology is safe. A crash before commit leaves the window eligible. A crash after commit leaves a durable effect and cursor. Separate transactions and retry metadata let other resources continue when one fails. Persist the historical payer, applied price, and source usage record for audit.

## API and admin UI

- Owner manages financial actions, demo controls, and all records. Support manages permitted customers, servers, and IPs. Viewer reads. The API enforces role policies regardless of visible UI controls.
- Use a secure HttpOnly authentication cookie with appropriate SameSite and Secure settings, anti-CSRF protection on mutations, and server-side authorization. Seed accounts only under explicit local demo configuration.
- Validate allowlisted query parameters and disallow duplicate scalars. Use bounded pagination, validated sort/filter/date values, and RFC 9457 Problem Details for caller errors.
- Canonicalize list state into the URL, key TanStack Query by the full canonical state, forward cancellation to the transport, and render only the active key. Test with an older request that completes after the new one and ignores cancellation.

## Verification evidence

Prove financial uniqueness, crash recovery, and transfer conflicts on real PostgreSQL. Test deterministic before-apply and after-apply failures against the provider’s persisted state. Use frontend component tests and Playwright for URLs, late responses, role paths, and admin flows. Capture actual commands and outcomes in the matrix and regression evidence. Publish diagrams and slides against implemented flows.
