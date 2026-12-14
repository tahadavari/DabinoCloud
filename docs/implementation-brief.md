# ROLE AND MISSION

Act as a senior full-stack software engineer, distributed systems engineer, database architect, QA automation engineer, DevOps engineer, and technical documentation author.

Your task is to independently design, implement, test, document, and prepare for deployment a complete take-home engineering assignment named:

**Mini-Cloud Billing Desk**

This is a real engineering interview assignment. The implementation will be reviewed by experienced engineers, and I will need to explain the code, architectural decisions, concurrency guarantees, database constraints, and failure recovery mechanisms during a live technical interview.

Do not merely generate a scaffold, suggest code snippets, or provide an implementation plan. Work directly inside the current repository, create the actual files, execute commands, implement the application, run tests, investigate failures, and produce working deliverables.

Continue autonomously through implementation and verification. Ask me questions only when an essential external dependency, permission, credential, or genuinely blocking decision is required.

Prioritize correctness, simplicity, maintainability, and explainability over unnecessary complexity.

---

# 1. PROJECT CONTEXT

We are building the billing back office of a small cloud provider.

Customers maintain wallets, launch servers, attach IP addresses, and pay hourly for infrastructure usage.

Support staff manage these resources through an admin panel.

Infrastructure is provided by a separate fake infrastructure service that is slow, unreliable, and sometimes dishonest: it may report an error even though an operation actually succeeded.

The primary objective is demonstrating correct system behavior under:

- Concurrent requests
- Duplicate background jobs
- Request retries
- Partial failures
- Process crashes
- Lost responses
- Delayed responses
- Infrastructure inconsistencies
- Database concurrency conflicts
- Stale frontend search responses

Correctness under failure is more important than the number of features.

---

# 2. REQUIRED TECHNOLOGY STACK

Use the following technology stack unless a genuine technical blocker requires an alternative.

## Main Backend

- .NET 10 LTS
- ASP.NET Core Web API
- C#
- Entity Framework Core
- Npgsql
- PostgreSQL
- ASP.NET Core authentication and authorization
- .NET BackgroundService for background jobs
- Dependency injection
- OpenAPI / Swagger
- RFC 9457 Problem Details for API errors
- Structured logging
- Nullable reference types
- Async/await with cancellation tokens where appropriate

Use a pragmatic modular monolith with clear separation of responsibilities.

Do not introduce unnecessary abstractions, generic repositories, excessive CQRS, MediatR, or enterprise design patterns unless they solve a concrete problem.

## Infrastructure Service

Implement the fake infrastructure provider as a genuinely separate Python service using:

- Python 3.12+
- FastAPI
- Pydantic
- SQLAlchemy or a lightweight PostgreSQL persistence layer
- Uvicorn
- Pytest

The Python service must own its own infrastructure state.

Use a separate logical database or isolated schema with appropriate access boundaries. The main backend must communicate with it through HTTP, not directly through its database.

Additional small Python services are allowed only if they provide a clear technical benefit. Do not split the main billing domain across multiple services unnecessarily.

## Frontend

- Next.js
- React
- TypeScript with strict mode
- App Router
- Tailwind CSS
- shadcn/ui where useful
- TanStack Query where appropriate
- Accessible UI components
- Vitest
- React Testing Library
- Playwright

Build a clean, professional cloud-provider admin dashboard.

Use stable, mutually compatible dependency versions and commit lockfiles.

## Database

PostgreSQL is mandatory.

Use PostgreSQL features where appropriate:

- Transactions
- Unique constraints
- Foreign keys
- Check constraints
- Partial unique indexes
- Exclusion constraints
- Row-level locking
- Optimistic concurrency
- Transactional idempotency
- Appropriate indexes

Critical business invariants must be protected by the database, not merely by application-level checks.

## Deployment

- Docker
- Docker Compose
- Nginx reverse proxy
- Environment-based configuration
- Health checks
- Persistent volumes
- Multi-stage Docker builds
- Non-root containers where practical

The entire local system must start with:

`docker compose up --build`

No external cloud services, API keys, payment providers, or mail servers may be required for the local demo.

---

# 3. ENGINEERING PRINCIPLES

Follow these rules throughout the project:

1. All money is stored and calculated using integer minor units, preferably PostgreSQL BIGINT and C# long with checked arithmetic.
2. Never use floating-point numbers for money.
3. All business timestamps are UTC.
4. All billing-related time must come from an injectable application clock.
5. Database transactions must protect financial invariants.
6. Never assume a failed HTTP response means an operation did not happen.
7. Never assume background jobs execute exactly once.
8. Never rely exclusively on in-memory locks for distributed correctness.
9. Never implement concurrency protection using only check-then-insert application logic.
10. Never hold database transactions or row locks open while waiting for external HTTP calls.
11. Preserve historical records.
12. Prefer explicit state transitions and immutable financial records.
13. Do not claim exactly-once delivery. Implement exactly-once financial effects using database guarantees and idempotent processing.
14. Document assumptions and ambiguous requirements.
15. Do not claim that a feature is implemented unless it is actually implemented and verified.

The system must remain understandable to an engineer reviewing it in a one-hour interview.

---

# 4. REPOSITORY STRUCTURE

Use a monorepo similar to:

```
mini-cloud-billing-desk/
├── backend/
│   ├── src/
│   │   ├── Billing.Api/
│   │   ├── Billing.Application/
│   │   ├── Billing.Domain/
│   │   └── Billing.Infrastructure/
│   └── tests/
│       ├── Billing.UnitTests/
│       └── Billing.IntegrationTests/
├── infrastructure-service/
│   ├── app/
│   └── tests/
├── frontend/
│   ├── app/
│   ├── components/
│   ├── features/
│   ├── lib/
│   └── tests/
├── deployment/
│   └── nginx/
├── docs/
│   ├── architecture/
│   ├── diagrams/
│   ├── adr/
│   ├── presentation/
│   └── demo/
├── scripts/
├── docker-compose.yml
├── docker-compose.production.yml
├── .env.example
├── .gitignore
├── Makefile
└── README.md
```

Adjust this structure if necessary to avoid unnecessary complexity.

---

# 5. FAKE INFRASTRUCTURE SERVICE

Implement a separate FastAPI service that simulates cloud infrastructure.

It must support:

- Create server
- Get server
- List servers
- Stop server
- Delete server
- Query operation status
- Configure failure behavior

## Slow behavior

Creating a server must take several seconds before it becomes ready.

Represent provisioning explicitly rather than immediately marking the server as running.

Persist infrastructure state and operation timestamps.

## Failure behavior

Support configurable failure probabilities:

- Failure before applying an operation
- Failure after successfully applying an operation
- Configurable response latency
- Optional deterministic failure injection for tests and demos

Example configuration:

```
INFRA_FAILURE_BEFORE_RATE=0.10
INFRA_FAILURE_AFTER_RATE=0.15
INFRA_CREATE_DELAY_SECONDS=3
```

Clearly define the probability semantics and validate configuration.

## Dishonest behavior

The service must be able to:

1. Successfully create a server.
2. Persist the result.
3. Return an HTTP error or simulate a lost response.

The same behavior should be possible for stop and delete operations where practical.

## Idempotency

Use stable client-generated operation IDs and resource identifiers.

Repeated requests with the same operation ID and equivalent payload must not create duplicate infrastructure resources.

Reject reuse of an idempotency key with a conflicting payload.

Expose enough information for the billing backend to reconcile uncertain operation outcomes.

Persist operation records so idempotency survives restarts.

Provide deterministic failure controls so tests do not depend on random probabilities.

---

# 6. BILLING APPLICATION

## 6.1 Customers

Implement:

- Create customer
- List customers
- Search customers
- View customer details
- Assign and remove customer statuses
- View customer wallet
- View customer servers

Customers can have multiple simultaneous statuses, such as:

- Verified
- Suspended
- Active
- Flagged

Do not represent mutually independent statuses as a single enum column.

Use a normalized relational model where appropriate.

## 6.2 Wallet and immutable ledger

A wallet balance must be derived from an append-only history of money movements.

Implement ledger entries for:

- Top-up
- Server usage charge
- IP usage charge
- Refund
- Adjustment, if genuinely needed

The balance must be derived from the sum of signed ledger amounts.

Do not store an editable balance as the financial source of truth.

Each financial movement must contain:

- Unique identifier
- Customer ID
- Signed integer amount
- Entry type
- UTC timestamp
- Reference to the related resource or operation
- Idempotency or billing identity
- Useful audit metadata

Use database-level protections against duplicate financial effects.

Protect ledger immutability through database permissions or triggers where practical.

### Top-up idempotency

Top-ups must be safe to retry.

Implement an Idempotency-Key mechanism.

A repeated request with the same key and equivalent payload must return the existing result without creating another financial entry.

A repeated key with a different payload must return a conflict.

Concurrent duplicate top-up requests must also be safe.

Refunds must create compensating ledger entries rather than modifying previous entries.

## 6.3 Servers

Implement:

- Create server
- List servers
- Search and filter servers
- Get server details
- Terminate server
- View server billing history
- View infrastructure synchronization status

Use an explicit lifecycle, for example:

- Pending
- Provisioning
- Running
- Terminating
- Terminated
- Failed
- Unknown

Adapt the state model if necessary.

Distinguish desired state, observed infrastructure state, and uncertain operation outcomes when useful.

Servers must only be billed for actual running usage.

Do not bill provisioning time.

Do not infer actual running or termination timestamps solely from when the main backend received an HTTP response.

Use authoritative infrastructure timestamps and persist observed usage intervals.

Terminated servers must remain in historical records.

## 6.4 IP addresses

Implement a fixed pool of IP addresses.

Use documentation-safe example addresses, such as RFC 5737 addresses.

Every successfully provisioned server must receive at least one IP address.

Support:

- Allocating additional IPs
- Releasing IPs
- Moving IPs between servers
- Moving IPs across customers
- Viewing current IP assignments
- Viewing historical IP assignments
- Returning released IPs to the pool

Define and enforce what happens when moving or releasing the last IP of a running server.

Prefer rejecting operations that would violate the requirement that every running server has at least one IP, unless a replacement IP is allocated atomically.

Track IP assignment history using UTC intervals.

Each historical assignment must preserve:

- IP address ID
- Server ID
- Customer ID responsible for the usage
- Assignment start
- Assignment end
- Assignment version or equivalent concurrency token

Do not calculate historical payer information from the IP's current owner.

Use half-open time intervals: [start, end).

Protect against overlapping assignments at the database level.

Consider a PostgreSQL exclusion constraint using `btree_gist` and `tstzrange`.

Also ensure only one current assignment exists per IP.

---

# 7. HOURLY BILLING

Implement a robust hourly billing engine.

Each running server and each IP in billable use must be charged by the hour.

Every started billable hour counts as a full hour.

Each billable hour must produce exactly one financial charge.

## Important billing semantics

The assignment does not completely specify how started hours should behave when an IP changes payer during an hour.

Before implementing billing, explicitly define a coherent billing policy that satisfies:

- Every started billable hour is charged.
- The same IP cannot produce overlapping billable charges for two customers.
- A move between customers cannot create a duplicate charge for an already purchased hour.
- Historical charges remain auditable.
- Billing behavior is deterministic under retries and delayed reconciliation.

Prefer a resource-based hourly billing identity with one immutable payer per billable hour.

One possible policy is that the customer responsible when a billable hour starts pays for that entire hour, and a new owner becomes responsible from the next billable hour.

Evaluate this policy against partial-hour usage, release, reallocation, termination, and cross-customer moves.

Choose the simplest consistent policy and document it clearly in an ADR, README, UI where relevant, tests, and presentation.

Do not silently charge each assignment interval independently if that can double-charge the same IP for overlapping hours.

## Billing requirements

- Persist usage intervals.
- Persist deterministic billable-hour identities.
- Persist the payer and price applied to each charge.
- Use database uniqueness constraints for billing identities.
- Make financial entry creation and billing progress updates atomic.
- Handle multiple billing workers.
- Handle worker restarts.
- Handle partial job failures.
- Handle downtime and missed billing periods.
- Never skip unprocessed usage because a global cursor was advanced prematurely.
- Do not depend on in-memory billing progress.
- Do not use the current resource owner to calculate historical charges.
- Avoid unbounded processing in a single transaction.

A unique billing identity may include:

- Resource type
- Resource ID
- Canonical billing hour identity

Adapt the identity to the chosen billing semantics.

The uniqueness constraint must prevent the same IP and billable hour from being charged twice even if different customer IDs are involved.

Do not include customer ID in a way that defeats this invariant.

Use PostgreSQL transactions and appropriate locking or conflict-safe inserts.

Ensure that an existing charge cannot silently hide a conflicting payer, amount, or billing identity.

---

# 8. TESTABLE CLOCK

Implement an injectable application clock.

Use a design such as:

```
public interface IClock
{
    DateTimeOffset UtcNow { get; }
}
```

Alternatively, use .NET TimeProvider with a suitable persistent simulation implementation.

Support:

- Normal UTC clock mode
- Simulated clock mode
- Advancing time by minutes, hours, or days
- Viewing the current application time
- Running billing manually

Expose owner-only demo controls.

The simulated clock must be consistent across the backend, background workers, and infrastructure service for business events.

Avoid independent service clocks drifting apart.

Persist the simulated clock state or use another simple shared logical clock mechanism.

Infrastructure response delays may use real elapsed time, but billable business timestamps must use the logical application clock.

Prevent backward time movement unless a clearly isolated reset mechanism is implemented.

Production/demo configuration must explicitly control whether clock mutation is enabled.

---

# 9. AUTHENTICATION AND AUTHORIZATION

Implement three staff roles:

## Owner

Can:

- Read all records
- Manage customers
- Manage servers
- Manage IPs
- Top up wallets
- Issue refunds
- Configure demo failure behavior
- Advance the demo clock
- Trigger billing and reconciliation

## Support

Can:

- Read customer information
- Read servers and IPs
- Create and terminate servers
- Manage IP assignments
- Perform allowed non-financial customer operations

Cannot:

- Top up wallets
- Issue refunds
- Modify financial records
- Change prices
- Manipulate billing or clock controls

## Viewer

Can only read.

Enforce authorization on the backend for every relevant endpoint.

Do not rely on hidden frontend buttons for security.

Use a simple secure authentication approach compatible with the local and public deployment.

Prefer secure HttpOnly cookies or another appropriately secured authentication mechanism.

Implement CSRF protection when applicable.

Seed local demo accounts for all three roles.

Do not expose publicly deployed environments with predictable production passwords.

Include automated authorization tests.

---

# 10. STRICT API INPUT VALIDATION

All list and search endpoints must reject unknown query parameters.

For example:

```
GET /api/servers?status=running&page=1
```

is valid.

```
GET /api/servers?unknownParameter=true
```

must return HTTP 400.

Implement a reusable strict query validation mechanism.

Also validate:

- Pagination limits
- Sort fields
- Sort direction
- Status values
- Invalid identifiers
- Invalid dates
- Duplicate scalar parameters
- Negative amounts
- Integer overflow
- Malformed request bodies

Use consistent Problem Details responses.

Provide automated tests proving unknown query parameters are rejected.

---

# 11. REQUIRED CHALLENGES

These three challenges are mandatory.

Do not consider the project complete until each has a meaningful automated regression test.

## Challenge 1: Exactly-once billing

Scenario:

- Two billing jobs run simultaneously.
- Or one job crashes halfway through processing.
- The billing job runs again.

Expected behavior:

- Every eligible billable hour is charged.
- No duplicate financial entries exist.
- No billing gaps exist.
- Wallet balances are correct.

Use real PostgreSQL integration tests.

Do not use EF Core InMemory or SQLite to prove PostgreSQL concurrency guarantees.

Run concurrent billing operations using independent database contexts and connections.

Use deterministic synchronization barriers where useful.

Test crash or failure injection:

- Before a transaction commits
- After a successful commit but before job completion is acknowledged
- After processing only part of a billing batch

Verify the final ledger contents and expected balance.

## Challenge 2: One IP, one payer

Scenario:

- An IP moves from one server to another.
- The servers may belong to different customers.
- Two simultaneous requests attempt to move the same IP to different destinations.

Expected behavior:

- Only one conflicting move succeeds.
- The losing request receives HTTP 409 or an equivalent explicit conflict.
- Historical IP assignments never overlap.
- At most one active assignment exists.
- The same IP cannot be billed twice for the same billable hour.
- Historical payer information remains correct.

Use:

- Database constraints
- Transactions
- Assignment version checks or compare-and-swap semantics
- Appropriate locking

Important: serializing two requests with a row lock is not sufficient if both conflicting moves subsequently succeed.

Require an expected assignment version or equivalent precondition so the second request cannot silently overwrite the first.

Write integration tests that:

- Execute simultaneous moves.
- Verify exactly one succeeds.
- Verify the final assignment.
- Verify historical assignment intervals.
- Verify cross-customer billing behavior.
- Attempt to bypass application logic and insert overlapping assignments directly into PostgreSQL.
- Prove the database rejects invalid data.

## Challenge 3: Stale search results

Scenario:

1. User searches for A.
2. Request A is slow.
3. User searches for B.
4. Request B completes first.
5. Request A completes afterward.

Expected behavior:

The old A response must never replace the displayed B results.

Implement:

- URL-driven search state
- Stable query keys
- Request cancellation where supported
- Latest-request correctness
- Debouncing where appropriate
- Proper loading, empty, error, and success states

Cancellation alone must not be the only correctness guarantee.

Write a deterministic frontend regression test with deferred promises or mocked network responses.

The test must prove that B remains displayed even when A resolves afterward.

Add a Playwright end-to-end test for this behavior if practical.

---

# 12. OPTIONAL CHALLENGES

Implement optional challenges in the following priority order.

Do not sacrifice the required challenges to implement optional features.

## Priority 1: Dishonest infrastructure and reconciliation

Strongly prioritize this challenge because infrastructure failure is central to the assignment.

Implement a durable operation workflow.

Possible design:

1. Persist the desired server state and operation intent.
2. Commit the local transaction.
3. Execute the infrastructure operation using a stable operation ID.
4. If the result is uncertain, persist the uncertainty.
5. Reconcile against infrastructure state.
6. Recover the correct local server state.
7. Retry safely when necessary.

Use a transactional outbox or a simpler durable operation table if justified.

Ensure that:

- A server is never lost because the infrastructure response was dishonest.
- The same infrastructure resource is not tracked twice.
- Pending operations survive backend restarts.
- Multiple workers cannot corrupt operation processing.
- Reconciliation repairs observed drift.
- Billing starts from the actual infrastructure running timestamp.
- Uncertain termination does not incorrectly stop or extend billing permanently.

Consider delaying final billing of uncertain usage periods until authoritative infrastructure state is available.

Document what happens if the infrastructure remains unavailable for a long time.

Write deterministic integration tests for:

- Create succeeded but response failed.
- Request failed before applying.
- Duplicate create retries.
- Backend restart after remote success.
- Reconciliation repairing local state.
- Termination succeeded but response failed.

## Priority 2: Billing downtime recovery

When billing is stopped for several hours, restarting it must charge every missed eligible hour exactly once.

Write an automated test using the simulated clock.

## Priority 3: Poison record isolation

One failing billing item must not prevent unrelated customers and resources from being billed.

Use bounded processing, independent transactional units, retries, and observable error records.

A failed item must remain eligible for later retry.

Write an automated test.

## Priority 4: Price changes

If time permits, implement versioned prices.

A new price applies from the next billable hour, never retroactively.

Persist the price used for each charge.

## Priority 5: Restore

If time permits, allow a terminated server to be restored within a limited time.

Restore its previous IP only if available.

Use transactional concurrency protection.

## Priority 6: Negative balance lifecycle

If time permits, implement:

- Negative balance detection
- Recorded notice
- Suspension after a configurable period
- Termination after another configurable period

Do not suspend a customer unless the required notice was successfully recorded first.

Use a local simulated notification service or durable notification record.

No external email service is required.

Clearly mark unimplemented optional challenges in documentation and presentation.

---

# 13. ADMIN PANEL

Build a polished but practical admin dashboard.

The UI should look like a modern cloud provider back office.

Use consistent typography, spacing, accessible colors, clear tables, and useful feedback.

Avoid excessive animations or decorative elements.

## Pages

### Login

- Authentication form
- Validation
- Error handling
- Local demo account information only in demo mode

### Dashboard

- Total customers
- Running servers
- Terminated servers
- Allocated IPs
- Available IPs
- Recent billing activity
- Pending infrastructure operations
- Reconciliation issues

### Server list

Support:

- Search
- Status filters
- Customer filter
- Pagination
- Sorting
- Shareable URL state

Example:

```
/servers?q=web&status=running&page=2&sort=createdAt&direction=desc
```

The list state must survive:

- Browser refresh
- Copying and sharing the URL
- Back and forward navigation

Clearly distinguish:

- Initial loading
- Background refetching
- Empty results
- Failed requests
- Successful results

Do not show previous search results as if they belong to the new search.

### Customer list

- Search
- Pagination
- Status filtering
- Multiple status badges
- Balance

### Customer details

Display:

- Customer information
- Multiple current statuses
- Current wallet balance
- Immutable money history
- Customer servers
- Current server statuses
- Top-up and refund actions for authorized owners

### Server details

Display:

- Server information
- Desired and observed status
- Infrastructure synchronization state
- Current IPs
- Historical IP assignments
- Billing history
- Operation history
- Move IP action
- Allocate additional IP action
- Release IP action
- Terminate action

Use confirmation dialogs for destructive operations.

Display HTTP 409 concurrency conflicts clearly and refresh the relevant data.

### IP pool

Display:

- Available IPs
- Assigned IPs
- Current server
- Current customer
- Assignment history

### Demo and operations page

Owner-only controls:

- Current simulated time
- Advance one hour
- Advance several hours
- Advance one day
- Custom time advancement
- Run billing
- Run reconciliation
- Configure infrastructure failures
- Inspect failed operations
- Inspect billing job results

These controls should make the required challenges easy to demonstrate live.

---

# 14. DATABASE DESIGN

Design a normalized relational schema.

Potential tables:

- staff_users
- customers
- customer_statuses
- customer_status_assignments
- wallets
- wallet_ledger_entries
- servers
- server_usage_intervals
- ip_addresses
- ip_assignments
- billing_charges
- billing_prices
- infrastructure_operations
- billing_failures
- application_clock
- audit_events

These are suggestions, not mandatory tables.

Avoid redundant tables when a simpler design provides the same guarantees.

Explicitly document:

- Primary keys
- Foreign keys
- Unique constraints
- Check constraints
- Exclusion constraints
- Indexes
- Transaction boundaries
- Isolation levels
- Locking strategy
- Concurrency tokens
- Historical record preservation

Create real EF Core migrations.

Include raw PostgreSQL migration SQL where EF Core does not directly support required constraints.

Do not rely on EnsureCreated for production schema management.

Use appropriate migration execution during startup or a dedicated migration step.

Ensure multiple application replicas do not race to apply migrations.

---

# 15. TESTING STRATEGY

Implement a meaningful automated test suite.

## Backend unit tests

Test:

- Hourly billing calculations
- Started-hour rounding
- Exact hour boundaries
- Zero-duration intervals
- Partial-hour usage
- Price calculation
- Integer overflow handling
- Clock behavior
- Server state transitions
- Authorization rules
- Billing payer selection

## Backend integration tests

Use:

- xUnit
- Testcontainers
- Real PostgreSQL
- ASP.NET Core WebApplicationFactory where appropriate

Test:

- Concurrent billing runs
- Duplicate billing retries
- Partial billing failure recovery
- Concurrent top-ups
- Conflicting idempotency payloads
- Concurrent IP moves
- Overlapping assignment rejection by PostgreSQL
- Cross-customer IP billing
- Billing downtime recovery
- Unknown query parameter rejection
- Role authorization
- Server lifecycle
- Infrastructure reconciliation
- Actual running timestamp billing
- Actual termination timestamp billing

## Python tests

Use Pytest.

Test:

- Provisioning delays
- Persistent infrastructure state
- Failure before applying
- Failure after applying
- Idempotent operation retries
- Conflicting operation payloads
- Deterministic failure injection
- Server lifecycle

## Frontend tests

Use Vitest and React Testing Library.

Test:

- Stale search responses
- Loading state
- Empty state
- Error state
- URL state serialization
- Query parameter parsing
- Permission-based UI behavior

## End-to-end tests

Use Playwright.

Cover important workflows:

- Login
- Create customer
- Top up wallet
- Create server
- Advance clock
- Run billing
- Verify wallet charges
- Move IP
- Terminate server
- Verify historical billing
- Search with URL persistence

Prefer deterministic tests.

Avoid arbitrary sleeps for concurrency tests.

Use controlled clocks, synchronization primitives, deferred promises, and explicit failure injection.

---

# 16. REGRESSION TEST EVIDENCE

The assignment explicitly requires at least one regression test that was observed failing without its fix.

You must actually demonstrate this.

Recommended process:

1. Implement a minimal relevant behavior.
2. Add a regression test that exposes a real bug.
3. Run the test and capture its actual failure.
4. Commit the failing regression test with a clear commit message.
5. Implement the fix.
6. Run the test again and verify it passes.
7. Commit the fix separately.
8. Document the test name, commands, failure reason, and fix.

Prefer doing this for stale frontend search results or another required challenge.

Do not fabricate failing test output.

Do not claim a test was executed if the environment prevented execution.

Preserve the relevant evidence in:

`docs/regression-evidence.md`

---

# 17. GIT HISTORY

Maintain a meaningful Git commit history.

Do not squash commits.

Do not generate artificial historical commits after completing the entire project.

Make real commits as implementation milestones are completed.

Suggested progression:

1. Initialize repository and development environment.
2. Add PostgreSQL schema and migrations.
3. Implement infrastructure simulator.
4. Implement authentication and authorization.
5. Implement customers and wallet ledger.
6. Implement server lifecycle.
7. Implement IP allocation and concurrency constraints.
8. Implement hourly billing.
9. Add concurrency and crash recovery tests.
10. Implement reconciliation.
11. Build admin dashboard.
12. Add stale search regression test.
13. Fix stale search regression.
14. Add deployment configuration.
15. Add UML diagrams and technical documentation.
16. Generate presentation.
17. Final verification and cleanup.

Adapt commit order to the actual implementation.

Do not overwrite existing user changes.

Do not commit secrets, credentials, database dumps containing sensitive data, or generated dependency directories.

---

# 18. UML DIAGRAMS

Create editable diagram source files using PlantUML or Mermaid.

Diagrams must describe the actual implemented system.

Do not generate diagrams for imaginary or unimplemented features.

Required diagrams:

## Component architecture

Show:

- Browser
- Next.js frontend
- ASP.NET Core API
- Billing worker
- Reconciliation worker
- PostgreSQL
- FastAPI infrastructure service
- Infrastructure persistence
- Nginx
- Communication boundaries

## Entity relationship diagram

Show:

- Tables
- Relationships
- Cardinalities
- Important unique constraints
- Exclusion constraints
- Ledger immutability protections
- Billing identity constraints
- Assignment versioning

## Server state machine

Show:

- Provisioning
- Running
- Uncertain operation outcomes
- Termination
- Failure
- Reconciliation transitions

## IP state machine

Show:

- Available
- Assigned
- Moved
- Released
- Historical assignments
- Concurrency conflict behavior

## Sequence diagram: Create server

Include:

- Durable operation intent
- Infrastructure request
- Slow provisioning
- Successful response
- Failure before applying
- Failure after applying
- Reconciliation
- Actual usage start

## Sequence diagram: Billing run

Include:

- Two concurrent workers
- Billable-hour calculation
- Transaction boundaries
- Unique constraint
- Duplicate charge prevention
- Crash and retry behavior

## Sequence diagram: Move IP

Include:

- Two competing requests
- Expected assignment version
- Transaction
- Row locking or compare-and-swap
- Closing old assignment
- Creating new assignment
- Database overlap protection
- HTTP 409 for the losing request

## Sequence diagram: UI search

Include:

- Search A
- Search B
- URL state update
- Request cancellation where applicable
- B returning first
- A returning late
- Prevention of stale UI updates

Store sources in:

`docs/diagrams/`

Render SVG or PNG versions where practical.

Include diagrams in the README or technical documentation.

---

# 19. ARCHITECTURE DECISION RECORDS

Create concise ADRs covering actual decisions.

Suggested ADRs:

- Why a modular monolith instead of full microservices
- Why PostgreSQL
- Why immutable wallet ledger
- Exactly-once financial effects
- Hourly billing semantics
- IP transfer concurrency and exclusion constraints
- Infrastructure idempotency and reconciliation
- Testable clock design
- Frontend URL state and stale response prevention
- Authentication and deployment security

For each ADR include:

- Context
- Decision
- Alternatives considered
- Trade-offs
- Consequences

Avoid generic architecture essays.

Explain decisions using the actual implementation.

---

# 20. TECHNICAL PRESENTATION

Generate a real PDF presentation containing approximately 10–15 slides.

Also include editable presentation source files.

Use a reproducible local presentation-generation approach, such as Marp, HTML/CSS with headless Chromium, or another suitable tool.

The final PDF must exist at:

`docs/presentation/mini-cloud-billing-desk.pdf`

Suggested slide structure:

1. Project overview and requirements
2. System architecture
3. Technology choices and trade-offs
4. Database model and protected invariants
5. Immutable wallet ledger
6. Server and IP lifecycle
7. Infrastructure failure and reconciliation
8. Exactly-once billing
9. Billing crash and concurrency recovery
10. One IP, one payer
11. Frontend URL state and stale search results
12. Automated tests and regression evidence
13. Deployment and live demo
14. Billing dispute investigation
15. Limitations and future improvements

Keep slides plain, professional, and readable.

Use diagrams from the actual codebase.

Do not exaggerate guarantees.

Clearly distinguish:

- Implemented and tested
- Implemented but not fully verified
- Not implemented

Include concise speaker notes separately if useful.

Verify that the generated PDF opens correctly and that diagrams and text are not clipped.

---

# 21. BILLING DISPUTE INVESTIGATION

The assignment asks:

"A customer says we charged them for an IP they removed yesterday. How would you find out whether they are right, using your system?"

Provide a practical answer in the documentation and presentation.

Explain how to:

1. Identify the customer and IP.
2. Inspect historical IP assignments.
3. Determine the exact assignment and release timestamps.
4. Inspect relevant billable-hour identities.
5. Determine which customer was responsible for each hour.
6. Inspect ledger entries.
7. Verify the price applied.
8. Compare the result with documented started-hour billing semantics.
9. Inspect infrastructure or audit records if relevant.
10. Issue an authorized compensating refund if the charge was incorrect.

Provide actual SQL queries compatible with the implemented schema.

Where practical, make the same investigation possible through the admin UI.

---

# 22. PUBLIC DEPLOYMENT

The assignment requires a publicly accessible deployment.

Prepare a production-ready-enough deployment for a single Linux VM.

The application must still support one-command local startup.

Create:

- Production Docker Compose configuration
- Nginx reverse proxy configuration
- Persistent PostgreSQL volume
- Environment variable templates
- Health checks
- Database migration strategy
- Restart policies
- Deployment script
- Backup and restore instructions
- Firewall configuration instructions
- HTTPS setup instructions

Use same-origin routing where practical:

```
https://example-domain/
https://example-domain/api/
```

Do not publicly expose PostgreSQL.

Do not publicly expose the fake infrastructure service unless necessary.

Keep internal infrastructure endpoints on the private Docker network.

Protect demo controls with authentication and explicit configuration.

Never expose default production credentials.

Provide a documented way to create reviewer accounts.

If authorized VM access and required credentials are already available, deploy the application and verify public accessibility.

If VM access is not available:

- Complete all deployment preparation.
- Provide exact deployment commands.
- Clearly state that public deployment is pending VM access.
- Tell me precisely what information or access is required.
- Do not invent a public URL.
- Do not claim deployment succeeded.

The assignment provider offers a free VM on request, so do not introduce paid external infrastructure dependencies.

---

# 23. README REQUIREMENTS

Create a concise but useful README.

Include:

- Project overview
- Technology stack
- Architecture summary
- Prerequisites
- One-command startup
- Local application URLs
- Demo authentication instructions
- Environment configuration
- Database migrations
- How to run all tests
- How to run individual test suites
- How to advance the clock
- How to run billing manually
- How to simulate infrastructure failures
- How to demonstrate concurrency challenges
- Billing semantics
- Database guarantees
- Implemented optional challenges
- Known limitations
- Public deployment instructions
- UML diagram locations
- Presentation PDF location

Commands must match the actual repository.

Do not document commands that have not been implemented.

---

# 24. LIVE DEMO SCRIPT

Create:

`docs/demo/live-demo.md`

Prepare a practical 10–15 minute demo.

Include:

1. Start the application.
2. Log in as owner.
3. Create or select two customers.
4. Top up both wallets.
5. Create servers.
6. Demonstrate slow infrastructure provisioning.
7. Advance the clock.
8. Run billing.
9. Show ledger entries and balances.
10. Run two billing jobs concurrently.
11. Prove no duplicate charges exist.
12. Move an IP across customers.
13. Demonstrate a conflicting concurrent move.
14. Show assignment history and payer correctness.
15. Simulate a dishonest infrastructure response.
16. Run reconciliation.
17. Demonstrate stale frontend search protection.
18. Log in as support and viewer.
19. Demonstrate backend authorization.
20. Investigate a billing dispute.

Create scripts or test commands for scenarios that are difficult to demonstrate manually.

The demo must be deterministic and repeatable.

---

# 25. INTERVIEW PREPARATION

Create:

`docs/interview-guide.md`

Explain the actual project in simple technical language.

Include:

- How the entire system works
- Important classes and files
- How a server creation request travels through the system
- How billing works
- Why the billing uniqueness constraint is correct
- Why database transactions are necessary
- Why application-level locking is insufficient
- How PostgreSQL exclusion constraints work
- How concurrent IP moves are rejected
- How idempotency differs from exactly-once delivery
- How crash recovery works
- How infrastructure reconciliation works
- How frontend stale responses are prevented
- How the application clock works
- Time and space complexity of important operations
- Important SQL queries and their indexes
- Current architectural limitations
- How the system could scale

Also include at least 20 likely technical interview questions with answers based on the actual code.

Include several possible live requirement changes, such as:

- Changing hourly billing to minute-based billing
- Adding a new staff role
- Adding another billable resource
- Changing IP transfer billing semantics
- Adding a customer-specific price
- Introducing a grace period for negative balances

Explain which code, database constraints, tests, and diagrams would need to change.

Do not provide generic answers disconnected from the implementation.

---

# 26. SECURITY AND QUALITY

Apply practical security and quality measures.

Include:

- Password hashing
- Backend authorization
- CSRF protection where applicable
- Strict request validation
- Safe parameterized database access
- Appropriate CORS configuration
- Secure cookie configuration
- Secret management through environment variables
- Request timeouts
- Bounded retries
- Cancellation tokens
- Structured logging
- Correlation IDs
- Useful error responses
- No sensitive information in logs
- Dependency version pinning
- Basic accessibility
- Responsive frontend layout

Do not overengineer security beyond the assignment scope, but explicitly document remaining production security limitations.

---

# 27. OBSERVABILITY

Implement useful operational visibility.

Include structured logs for:

- Infrastructure operation IDs
- Server IDs
- Customer IDs
- Billing run IDs
- Billing charge identities
- Duplicate charge prevention
- Reconciliation actions
- Failed operations
- IP concurrency conflicts

Expose health endpoints.

Make it possible to identify:

- Pending operations
- Failed billing items
- Uncertain infrastructure state
- Reconciliation results

Avoid introducing Prometheus, Grafana, or other external systems unless they provide a concrete benefit without increasing setup complexity.

---

# 28. IMPLEMENTATION PRIORITY

Work in this order:

## Phase 1: Foundation

- Inspect the repository and available tools.
- Establish a concise implementation plan.
- Create repository structure.
- Configure Docker Compose.
- Configure PostgreSQL.
- Implement schema and migrations.
- Establish test infrastructure.

## Phase 2: Core backend

- Authentication and authorization
- Customers
- Wallet ledger
- Idempotent top-ups
- Infrastructure simulator
- Server lifecycle
- IP allocation and movement

## Phase 3: Correctness

- Hourly billing
- Database uniqueness guarantees
- Database exclusion constraints
- Concurrency tests
- Crash recovery tests
- Testable clock
- Strict API validation

## Phase 4: Infrastructure resilience

- Durable operations
- Idempotent infrastructure calls
- Reconciliation
- Downtime recovery
- Failure isolation

## Phase 5: Frontend

- Admin layout
- Login
- Server list
- URL state
- Customer details
- Server details
- IP management
- Demo controls
- Stale search regression test

## Phase 6: Verification

- Run all tests.
- Run static analysis.
- Build all services.
- Start the full Docker Compose stack.
- Verify migrations.
- Verify health checks.
- Run end-to-end workflows.
- Fix discovered issues.

## Phase 7: Deliverables

- README
- ADRs
- UML diagrams
- Regression evidence
- Demo script
- Interview guide
- PDF presentation
- Deployment configuration

## Phase 8: Final audit

Review the original requirements against the actual implementation.

Do not spend excessive time polishing UI or implementing optional features while required correctness tests are incomplete.

---

# 29. ACCEPTANCE CRITERIA

The project is considered complete only when:

- The full local system starts with one command.
- PostgreSQL is used as the relational database.
- The .NET backend is implemented and functional.
- The FastAPI infrastructure service is separate and functional.
- The Next.js frontend is functional.
- Customers and wallets work.
- Wallet balance derives from immutable ledger entries.
- Top-ups are idempotent.
- Server lifecycle works.
- IP allocation and movement work.
- Billing uses a testable clock.
- Billing uses integer money.
- Concurrent billing cannot create duplicate charges.
- Billing recovery cannot silently skip eligible hours.
- Concurrent conflicting IP moves cannot both succeed.
- PostgreSQL rejects overlapping IP assignments.
- Cross-customer IP billing is consistent.
- Stale search responses cannot overwrite newer results.
- Unknown query parameters are rejected.
- All three staff roles are enforced by the backend.
- Loading, empty, and error states are distinct.
- Required automated tests exist.
- At least one real regression failure and fix is documented.
- Git history contains meaningful unsquashed commits.
- Editable UML sources exist.
- Diagrams match the implemented code.
- README commands are accurate.
- The technical presentation PDF exists.
- Deployment configuration is ready.
- Public deployment is verified or explicitly marked as blocked by missing VM access.

---

# 30. REQUIREMENTS TRACEABILITY

Create:

`docs/requirements-matrix.md`

For every original assignment requirement, include:

- Requirement
- Implementation status
- Relevant source files
- Database constraint, if applicable
- Automated test name
- Verification result
- Known limitation

Use this matrix as the final review checklist.

Do not mark a requirement as verified unless you have actual evidence.

---

# 31. FINAL VERIFICATION AND HANDOVER

Before finishing:

1. Inspect the complete repository.
2. Run backend unit tests.
3. Run PostgreSQL integration tests.
4. Run Python tests.
5. Run frontend tests.
6. Run TypeScript type checking.
7. Run linting.
8. Run production builds.
9. Start Docker Compose.
10. Verify health checks.
11. Run end-to-end tests where the environment supports them.
12. Verify the PDF presentation.
13. Check that documentation matches the code.
14. Check for committed secrets.
15. Check Git status and commit history.

If an environment limitation prevents a test from running, document the exact limitation and command required to reproduce it elsewhere.

Do not hide failures or invent successful results.

At the end, provide a concise handover report containing:

- What was implemented
- Architecture summary
- Important database guarantees
- Required challenge results
- Optional challenge results
- Actual test execution results
- Regression evidence
- Local startup command
- Local application URLs
- Demo login instructions
- Public deployment status
- Presentation PDF path
- UML source paths
- Git repository status
- Known limitations
- Remaining manual steps

---

# 32. EXECUTION INSTRUCTIONS

You are authorized to create and modify project files, run local development commands, install project dependencies where permitted, build containers, run tests, and create meaningful Git commits.

Do not perform destructive operations outside the project directory.

Do not publish the repository, purchase services, expose credentials, or deploy to an external server without appropriate authorization and access.

Do not stop after writing an implementation plan.

Do not stop after generating a scaffold.

Do not leave core functionality as TODOs, placeholders, mocks, or pseudocode.

Do not implement fake tests that merely verify mocked behavior when real database correctness is required.

Do not fabricate test results, deployment results, commit history, diagrams, or regression evidence.

When requirements are ambiguous, choose a reasonable, minimal, internally consistent solution and document the assumption.

Keep the code straightforward enough for me to explain and modify during a live engineering interview.

The review priorities, in descending order, are:

1. Correct behavior under failure.
2. Database-enforced business invariants.
3. Meaningful automated regression tests.
4. Frontend URL state and asynchronous correctness.
5. Accurate diagrams and honest documentation.
6. Number of implemented features.

A smaller correct system is better than a larger unreliable one.

Start by inspecting the repository and available development tools, then proceed with actual implementation immediately. Continue until the deliverables are complete or a genuine external blocker prevents further progress.