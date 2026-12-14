# Verification record

Executed locally on Windows with Docker Desktop using Linux containers on 14 December 2026. The running stack was available on `http://localhost:8088`.

| Check | Command | Result |
| --- | --- | --- |
| .NET release build and PostgreSQL tests | `dotnet test backend/Billing.slnx -c Release` | 18 cases passed, including 6 input unit cases and 12 PostgreSQL integration cases |
| FastAPI and provider persistence | `docker compose -f docker-compose.yml -f docker-compose.test.yml run --rm -T --build provider-tests` | 7 cases passed. Starlette’s test client reported an AnyIO deprecation warning |
| Frontend unit tests | `npm test` from `frontend/` | 2 cases passed |
| TypeScript and lint | `npm run typecheck` and `npm run lint` from `frontend/` | Both commands passed |
| Production image builds and local readiness | `docker compose up -d --build --wait` | Five services healthy. `GET /healthz` returned `{"status":"ready"}` and PostgreSQL recorded `202612140001_InitialSchema` |
| Browser workflows | `npm run test:e2e` from `frontend/` with `DESK_BROWSER_CHANNEL=chrome` | 2 passed. Covered login, reconciliation after a false failure, billing, transfer, URL reload, termination, logout, and distinct search loading, empty and error states |
| Production Compose configuration | `docker compose --env-file .env.production.example -f docker-compose.yml -f docker-compose.production.yml config --quiet` | Validated production configuration locally |
| Diagram syntax and rendering | Mermaid CLI 12.2.0 | Eight diagram sources parsed and rendered to SVG |
| PDF | `node scripts/render-presentation.mjs` and `pdfinfo` | 13 pages. Poppler rendered all pages and the contact sheet was inspected. The generator also checks heading and body overflow |

Public HTTPS and Linux VM certificate issuance are pending VM access. The [runbook](deployment.md) includes the backup and restoration commands. Physical backup restoration has yet to be exercised. See [regression evidence](regression-evidence.md) for the failing and passing stale-search runs and the provider reconciliation defect found in Playwright.
