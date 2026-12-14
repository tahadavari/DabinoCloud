# 002 — Rolling resource hours and immutable debits

**Context.** A short assignment is billable and an IP can move across customers during a purchased hour.

**Decision.** Use resource-based rolling 60-minute windows. The payer and rate at the first billable instant buy the whole window. During a gap, the first eligible instant after the previous window end starts a new one. Commit the hour and debit together. Define progress as the last committed hour end for that resource.

**Alternatives.** UTC buckets can charge twice for a single short use spanning the wall-clock boundary. Per-assignment rounding would allow a single IP to produce overlapping charges. A single global cursor could advance past unsuccessful work.

**Trade-offs and consequences.** A customer can pay a full started hour after releasing an IP. The destination can use the remainder of that purchased window. The ledger and assignment reference expose the exact payer and price on every charge, and the PostgreSQL exclusion constraint prevents overlapping billable windows.
