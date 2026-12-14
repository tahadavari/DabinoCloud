# Regression evidence

## Older server search overwrites the newer result

Run from `frontend/` with `npm test`. The test in [`tests/server-search.test.tsx`](../frontend/tests/server-search.test.tsx) drives two deferred requests and completes B before A. The transport deliberately ignores cancellation.

For the baseline run, `useServerResults` was temporarily changed to publish each response directly into shared React state using `load(query).then(setData)`. The test itself was identical for both runs. The baseline completed with exit code 1:

```text
FAIL  tests/server-search.test.tsx > server search > keeps results B when older results A complete after B and ignore cancellation
AssertionError: expected 'A' to be 'B' // Object.is equality
Expected: "B"
Received: "A"
Test Files  1 failed (1)
     Tests  1 failed | 1 passed (2)
```

After restoring the full canonical search key and forwarding cancellation in [`useServerResults`](../frontend/features/server-search.tsx), the same command exited successfully:

```text
Test Files  1 passed (1)
     Tests  2 passed (2)
```

The baseline was a controlled local mutation of the search hook. The committed source implements the verified behavior.

## Provider reconciliation while `running_at` is null

The full Playwright workflow failed on the first Compose run. After the simulator committed a create and returned HTTP 503, the application remained `pending` during the observed interval. Its worker logged `42P08: could not determine data type of parameter $1` when the provider was still provisioning. Reconciliation declared that parameter as `timestamptz` explicitly. The rerun of `staff browser workflow bills confirmed usage and reconciles a dishonest create` passed against the running stack.
