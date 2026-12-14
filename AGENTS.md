# Repository instructions

## Read before changing a workflow

- Use [task.txt](task.txt) and [the implementation brief](docs/implementation-brief.md) for the acceptance criteria, [TODO.md](TODO.md) for ongoing work, and [DESIGN.md](DESIGN.md) for current decisions. Consult the closest `AGENTS.md` if a component adds one.
- Keep tasks and verification evidence current. Update affected contracts, decisions, diagrams, and runbooks in the same milestone as the code. Verify commands before describing them as working.
- Preserve user files and existing Git history. Use small, meaningful milestone commits as work lands. Keep credentials, local environment files, package caches, and build output out of Git.

## Workspace tooling

- Prefix shell commands with `rtk` when the host requires it. Where the default Node version is incompatible with CodeGraph, use Node.js 22 for CodeGraph commands without changing the project's Node runtime.
- When `.codegraph/` exists, delegate repository exploration to an Explore agent and have it use `codegraph_explore` as its primary tool. Give it the tool's call budget and ask it to reuse returned source sections. Read additional files only when the tool identifies a gap. Use only targeted symbol, caller, callee, impact, and node lookups in the main session.
- When `.codegraph/` is missing, check whether the user wants it initialized for the workspace.

## System invariants

- Keep billing and provider databases separate. Access the provider over HTTP. Commit durable intent before external calls and keep transactions free of external I/O.
- Use signed integer minor units and checked arithmetic. Change wallet balances through append-only ledger entries. Enforce uniqueness for idempotency and billing identities in PostgreSQL.
- Use injected UTC business time. Use `[start, end)` history intervals and authoritative provider timestamps for actual running time. Persist payer and applied price on every charge.
- Enforce IP ownership and assignment history using PostgreSQL constraints plus an expected version for transfers. Acquire resource locks in a consistent order and preserve at least one assignment for running servers.
- Scope retryable operations to stable IDs. Treat timeouts and ambiguous provider outcomes as reconcilable. Bound batches, preserve unprocessed work, and isolate item-level failures.
- Enforce backend role policies, validate request parameters strictly, and keep list URL state and async query identity aligned.

## Verification

- Run relevant suites for each milestone. Use PostgreSQL with independent physical connections for race and constraint tests. Use deterministic barriers, injected clocks, and deterministic failure controls for the required challenges.
- Preserve authentic before/after test output for regression evidence. Only record a case as verified after running it successfully. Add deployment results only after observing public health and access.
