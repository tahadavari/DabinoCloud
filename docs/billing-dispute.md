# Investigate a disputed IP charge

Ask for the customer identity, IP address, and the reported removal time with its timezone. Normalize the time to UTC. In the customer's **Money movements**, select **Replay** on the disputed debit. Use the UTC timeline and **Recorded hours** to compare assignment changes with the purchased windows. **Why this payer?** shows the recorded payer, source server, and rate. You can share the internal replay URL with another staff member to open the selected range and hour. The IP pool also retains the full assignment history for the address.

The following `psql` queries work against the billing schema. Set `ip`, `customer_email`, `from_utc`, and `to_utc` to the values for the dispute. Include the hour preceding the reported release when choosing the window.

```sql
\set ip '192.0.2.10'
\set customer_email 'customer@example.test'
\set from_utc '2026-12-13T00:00:00Z'
\set to_utc '2026-12-15T00:00:00Z'

SELECT c.id, c.name, c.email FROM customers c WHERE c.email = :'customer_email';

SELECT host(i.address) AS address, a.id, s.name, c.email, a.starts_at, a.ends_at,
       s.running_at, s.stopped_at, a.version
FROM ip_addresses i
JOIN ip_assignments a ON a.ip_id = i.id
JOIN servers s ON s.id = a.server_id
JOIN customers c ON c.id = a.customer_id
WHERE i.address = :'ip'::inet
ORDER BY a.starts_at, a.version;

SELECT h.hour_start, h.hour_end, payer.email AS charged_to, h.price,
       h.source_assignment_id, e.id AS ledger_entry_id, e.amount, e.occurred_at,
       coalesce((SELECT sum(r.amount) FROM ledger_entries r WHERE r.original_entry_id = e.id), 0)
           AS refunded_minor_units
FROM ip_addresses i
JOIN billing_hours h ON h.resource_kind = 'ip' AND h.resource_id = i.id
JOIN customers payer ON payer.id = h.customer_id
JOIN ledger_entries e ON e.id = h.ledger_entry_id
WHERE i.address = :'ip'::inet AND h.hour_start < :'to_utc'::timestamptz
  AND h.hour_end > :'from_utc'::timestamptz
ORDER BY h.hour_start;
```

If the customer’s confirmed assignment covered the start of the disputed window, the full charge is valid even when the IP was released before that window ended. A subsequent hour should have the payer associated with the billable interval when that new window starts. Compare the debit against `billing_hours.price`. For a terminated server, inspect `infrastructure_operations` for the server’s create/delete operation IDs and compare the provider’s timestamps.

When the debit was incorrect, use the Owner UI to issue a compensating refund for the original charge and record the reason. A retry uses the same idempotency identity. The original charge remains available for audit.
