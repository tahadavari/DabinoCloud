# Interview guide

Start with the HTTP boundary and the database invariants. Show [`InitialSchema.sql`](../backend/src/Billing.Api/Migrations/InitialSchema.sql), then follow one create into [`Reconciler.cs`](../backend/src/Billing.Api/Reconciler.cs). Open [`BillingEngine.cs`](../backend/src/Billing.Api/BillingEngine.cs) for money and [`server-search.tsx`](../frontend/features/server-search.tsx) for browser behavior.

| Interview question | Code-based answer |
| --- | --- |
| 1. What happens when staff create a server? | `Servers.Create` stores desired state, the provider operation ID, and a primary IP reservation under one database transaction. The API returns `202`. |
| 2. When does a server start billing? | `Reconciler.Record` stores the provider’s `running_at`. `BillingEngine.NextUsage` uses it as the earliest eligible instant. |
| 3. How does a slow provision survive a restart? | FastAPI stores the server in `provisioning` and its real readiness deadline. Its lifespan task finds eligible rows after a restart. |
| 4. Why is a failed provider request ambiguous? | `submit` can commit the resource and then return `503`. Billing polls the persisted operation ID before resubmitting. |
| 5. Why separate database ownership? | The provider records observations independently. The API must reconcile via HTTP, which keeps the failure boundary real. |
| 6. What prevents duplicate provider resources? | `provider_servers.id` and `provider_operations.id` are primary keys. Provider submission locks the operation and compares the stored request payload. |
| 7. How is wallet balance calculated? | `Customers.Detail` sums `ledger_entries.amount` for that customer. Amounts are returned as strings so the UI can use `BigInt` without precision loss. |
| 8. How are top-up retries handled? | The customer row lock serializes financial requests and `ledger_request_identity` enforces uniqueness. The API compares the stored amount, note, and original-entry reference before replay. |
| 9. What happens if two refunds exceed the original debit? | `MoveMoney` locks the same customer, validates the remaining refundable amount, then inserts the compensating credit in the same transaction. |
| 10. How do you define a started hour? | `NextUsage` finds positive-duration usage at or after the latest paid window end. The next charge covers 60 minutes from its selected instant. |
| 11. Who pays after an IP move? | The charge preserves the payer and source assignment chosen at the start. The destination becomes payer for the next eligible started window. |
| 12. Why is payer absent from the hour identity? | Two different customers must contend for the same resource hour. Adding payer to the key would allow duplicate charges. |
| 13. What protects nearby windows with different starts? | `billing_hour_no_overlap` rejects intersecting `[hour_start, hour_end)` windows on the same resource, even if their starts differ. |
| 14. What happens when billing crashes before a commit? | The debit and hour roll back together. Another run begins from the latest committed hour of that resource. |
| 15. What happens if the acknowledgement is lost? | The committed hour already advances that resource’s progress. Delivery can repeat while the financial effect remains unique. |
| 16. Why use a database transaction for a move? | Closing the old assignment, opening the new one, and updating the version are a single observable state change. |
| 17. What protects transfers across API instances? | The database advisory lock serializes inventory changes. The expected version rejects the stale caller and the exclusion constraint rejects overlapping direct inserts. |
| 18. Can a server lose its last IP? | `Ips.Transfer` rejects that change for running servers. Server termination closes all assignments after the provider stop is observed. |
| 19. What happens to billing during an uncertain termination? | The engine defers new windows for that resource and related open IP assignments. Reconciliation sets the authoritative stop before charging catch-up usage. |
| 20. How does the clock work across processes? | `BusinessClock` supplies real UTC or persisted simulated UTC. FastAPI reads the private token-protected endpoint when applying business events. |
| 21. Why are older results unable to replace the newer search? | The list reads the query key derived from the current URL. Responses for A and B belong to separate keys and the inactive request receives an abort signal. |
| 22. Where are roles enforced? | `Staff` defines Owner and Manage policies, each mutation declares its policy, and the parent API group requires authentication. UI checks support navigation and feedback. |
| 23. How is an unknown API parameter rejected? | `Inputs.CheckQuery` enumerates caller keys against an explicit allowlist and checks exactly one value for every accepted scalar. |
| 24. What happens when one item repeatedly fails billing? | `BillingEngine.Run` records the failed item with a retry time then continues processing other resources. Completion derives from committed hours. |
| 25. Which queries dominate cost? | Wallet aggregation reads that customer’s `ledger_customer_time` range, proportional to its ledger size. Billing makes bounded ordered resource scans and one transaction per posted hour. The IP history index supports the ordered lookup. Substring search uses `strpos` and may scan many rows. |
| 26. How would you scale the design? | First measure the full scan frequency and inventory lock contention. A persistent work queue and finer resource locking could reduce scans and enable parallel inventory updates while preserving database exclusion constraints. |

## Live requirement changes

| Change | Implementation and verification impact |
| --- | --- |
| Per-minute billing | Change window generation and the SQL duration check for new periods. Decide how existing hour windows end at the cutover. Test adjacent periods, previously purchased time, and duplicate prevention. Update the billing sequence diagram and rate display. |
| Add a staff role | Add a SQL migration for `staff_users.role`, update policy and account seeding in `Staff`, and add HTTP authorization cases plus matching navigation visibility. |
| Add another billable resource | Add its authoritative usage data, extend `billing_hours.resource_kind` and ledger kind checks, add lookup and pricing to the engine, and exercise two workers for the new identity. Update the ER and component diagrams. |
| Change IP payer rules | Introduce an effective date for the new decision, update `BillingEngine.NextUsage`, and prove which customer buys the next resource window. Keep historical charge records and update the transfer and billing policy docs. |
| Offer customer-specific prices | Add a versioned customer tariff, resolve by payer and window start, and test delayed processing spanning a price change. Keep applied price on each existing hour. |
| Add a negative-balance grace period | Add durable notice and transition state, use `BusinessClock`, and enforce that a recorded notice precedes suspension. Test failures while recording a notice, retries, and recovery after top-up. |
