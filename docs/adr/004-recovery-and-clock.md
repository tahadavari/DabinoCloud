# 004 — Durable provider intent and shared business time

**Context.** HTTP timeouts can hide committed provider actions and service clocks must agree in the demo.

**Decision.** Write intent before calling the provider. Claim it with a lease, send the stable operation ID, and query that ID to resolve uncertain outcomes. Let the provider record when its persisted state becomes running or stopped. Use a private authenticated backend endpoint for provider business time and persist the simulated value.

**Alternatives.** Synchronous server creation couples HTTP retries to resource creation and prolongs requests. Independent simulated clocks drift and make historical charges inconsistent.

**Trade-offs and consequences.** The billing API continues accepting intent while the provider is down. The provider waits for the clock before recording a business transition. The database-backed operation lease uses real time, which lets retries proceed while the simulated clock is stationary.
