# 001 — Billing monolith and separate provider persistence

**Context.** Money, assignment, and server history share transactional invariants. Infrastructure observations cross an unreliable HTTP boundary.

**Decision.** Use a modular ASP.NET Core process with PostgreSQL, plus a separate FastAPI provider and provider database. EF Core applies migrations and feature modules use parameterized Dapper/Npgsql statements for explicit locking and constraints.

**Alternatives.** Services per billing domain would distribute transactions and add deployable processes. Sharing tables with the provider would remove the failure boundary required by the task.

**Trade-offs and consequences.** Connections and grants preserve data ownership while one PostgreSQL instance limits local operational cost. The API process hosts both background jobs. The services can run in multiple replicas, subject to database connection and lock capacity.
