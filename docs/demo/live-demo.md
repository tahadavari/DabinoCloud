# Live demo · 10–15 minutes

## Online showcase

1. Open [the public demo](https://demo.dabino.ir/?role=viewer) and select **Sign in**. Viewer can explore the existing data. Sign in as Owner to try creating or changing records.
2. On **Overview**, open **Replay** on the Atlas Commerce refund. Follow **Open original charge** and choose an hour before and after the assignment change to see why Atlas Commerce and Juniper Analytics paid different hours for the same IP.
3. On **Servers**, search for `atlas-checkout-prod` and open its details. Filter for **Terminated** to see decommissioned workloads and their retained billing history. On **IPs**, open the history for `192.0.2.36` to inspect the Atlas to Juniper assignment.
4. On **Customers**, open Atlas Commerce to see a wallet with credits, hourly charges, and a refund. Use the customer status filters and second page to explore the rest of the sample accounts.

## Build a scenario locally

1. Start `docker compose up --build`. Open [the desk](http://localhost:8088/) and sign in as Owner. Create two customers from **Customers** and top up both wallets.
2. Open **Servers** and create one server for each customer. Open the first server immediately to see provisioning. Wait until both say **running** and verify one IP per server. Add an extra IP to the first server.
3. Advance the clock by 20 minutes in **Operations**. Run billing and inspect the first customer’s wallet. Run two billing jobs concurrently using the integration test below. Show the exact four recovered hours and wallet assertion.
4. In **IP pool**, move the extra IP from the first server to the second. Advance 45 minutes and run billing. Inspect the IP history and both customers’ debits. The first customer pays the started IP hour, and the second pays the next one. Show the deterministic competing-transfer test for `204` and `409`.
5. Under **Operations**, configure one failure **after applying**, create a third server, and open its infrastructure operations. The worker observes the original operation and eventually updates the server to running. Terminate the third server when finished and check that its history persists.
6. Search for a server, copy its URL to a new tab, and check the filter state on reload. Show the stale-search test to demonstrate B returning before A and staying visible after A completes.
7. Sign out and try Support and Viewer. Support can create servers and adjust assignments. Viewer can read. Display the API authorization test for Owner-only top-up and Viewer mutation rejections.
8. Use [the dispute procedure](../billing-dispute.md) to trace a charge from the IP assignment through the hour and its ledger debit.

```sh
dotnet test backend/Billing.slnx --filter FullyQualifiedName~ConcurrentWorkersRecoverEveryHourAfterInterruptedBilling
dotnet test backend/Billing.slnx --filter FullyQualifiedName~CompetingTransfersKeepOneHistoryAndOnePayerPerHour
dotnet test backend/Billing.slnx --filter FullyQualifiedName~StrictQueriesRolesAndConcurrentTopupsAreEnforcedAtApi
cd frontend
npm test -- -t 'keeps results B'
npm run test:e2e
```

Choose distinct names for each demonstration. The browser workflow test creates isolated customer and request identities and terminates the servers it created at the end.
