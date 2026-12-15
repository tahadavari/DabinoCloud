# Dabino Billing Desk

An admin desk for cloud servers, IP assignments, and hourly wallet charges. The Next.js frontend and ASP.NET Core API share an origin through Nginx. The API owns billing data in PostgreSQL and talks over HTTP to a FastAPI simulator with its own PostgreSQL database.

## Start locally

Install Docker with Compose v2 and run from the repository root:

```sh
docker compose up --build
```

Open the [admin desk](http://localhost:8088/). [Readiness](http://localhost:8088/healthz) checks the API’s database connection. The first start initializes both PostgreSQL databases and applies the billing schema with EF Core. Compose keeps the data and session keys in named volumes. Optional local settings are in [.env.example](.env.example).

| Role | Local username | Local password |
| --- | --- | --- |
| Owner | `owner` | `Local-Owner-Desk-2026!` |
| Support | `support` | `Local-Support-Desk-2026!` |
| Viewer | `viewer` | `Local-Viewer-Desk-2026!` |

Sign in as Owner and open **Operations** to advance the clock, run billing and reconciliation, or inject a one-shot provider failure. If the provider fails after applying an operation, the reconciler queries the original operation ID and follows the resulting resource. [The live demo](docs/demo/live-demo.md) contains a repeatable walkthrough.

The provider checks the before-apply probability first. Requests that survive that check are eligible for the after-apply probability. A one-shot setting overrides both checks for the next unapplied operation attempt. Initial environment defaults seed the persisted failure settings when the provider database starts for the first time.

## Billing policy

The balance is the sum of signed minor-unit ledger entries. A resource starts a 60-minute window at its first billable instant. Continuous usage starts another window at the boundary. After an idle period, the next use outside the purchased window starts a new one. An IP transfer during a purchased hour leaves that hour’s payer and price in place. Provisioning time is excluded, using the provider’s recorded running and stopped timestamps.

PostgreSQL enforces immutable ledger rows, idempotency identity, non-overlapping IP assignments, one active assignment, and unique, non-overlapping billing windows per resource. A resource lock and one transaction protect a charge and its progress. The API requires the IP’s expected version and rejects transfers that would remove a running server’s last IP. The [billing dispute guide](docs/billing-dispute.md) shows the SQL used to investigate a charge.

## Verify

The .NET suite requires .NET 10 and Docker with Linux containers. The frontend uses Node.js 22.12 or later. Use the running local Compose stack for browser tests.

```sh
dotnet test backend/Billing.slnx
cd frontend
npm ci
npm test
npm run typecheck
npm run lint
npm run build
npx playwright install chromium
npm run test:e2e
```

From the repository root, run provider tests inside the Compose network. They create and remove an isolated PostgreSQL schema.

```sh
docker compose -f docker-compose.yml -f docker-compose.test.yml run --rm -T provider-tests
```

The public deployment uses the [Linux VM runbook](docs/deployment.md), with TLS and local demo settings disabled. Public verification depends on authorized VM access and a hostname.

## Project files

- [Design](DESIGN.md), [implementation checklist](TODO.md), and [requirements matrix](docs/requirements-matrix.md)
- [Decision records](docs/adr), [editable Mermaid diagrams](docs/diagrams), and [regression evidence](docs/regression-evidence.md)
- [Live demo](docs/demo/live-demo.md), [interview guide](docs/interview-guide.md), [presentation PDF](docs/presentation/mini-cloud-billing-desk.pdf), and [product walkthrough video](docs/presentation/dabino-product-walkthrough.mp4)

The [product presentation source](docs/presentation/showcase/story.mjs) drives the English PDF and the Hyperframes walkthrough. See [the reproduction notes](docs/presentation/showcase/README.md) for capture, narration, and rendering commands. The [original technical deck](docs/presentation/slides.html) can be exported separately with `node scripts/render-presentation.mjs` from `frontend/`.

Current limits include a 32-address pool, fixed rates, no server restore, and balances that can go negative without automated enforcement. Balance and operation history views return bounded recent records. The reconciliation worker recovers persisted create/delete intents. A full inventory drift sweep and production-grade alerting are outside the current scope.
