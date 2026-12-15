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
| Presentation PDF | `node frontend/scripts/render-showcase.mjs` and `pdfinfo` | 15 landscape pages. The generator checks image loading and layout bounds. Poppler rendered every page for visual inspection |
| Product walkthrough | Hyperframes 0.10.46 and `ffprobe` | 15 scenes, 193.375 seconds, 1280 × 720, 24 fps, H.264 and English AAC narration. A frame from every scene was inspected |

Public HTTPS and Linux VM certificate issuance are pending VM access. The [runbook](deployment.md) includes the backup and restoration commands. Physical backup restoration has yet to be exercised. See [regression evidence](regression-evidence.md) for the failing and passing stale-search runs and the provider reconciliation defect found in Playwright.

## Admin redesign

The production frontend image was rebuilt and served through the local Compose stack. TypeScript, ESLint, both Vitest tests, and all four Playwright tests passed. The real-store browser workflow exercised customer and server creation, a USD top-up, IP transfer, and the server termination confirmation. Playwright checked the workspace routes at 320, 375, 768, 1024, 1440, and 1920 CSS pixels. A 780 × 360 landscape check exercised keyboard opening, Escape, focus restoration, and reduced motion. The automated axe-core checks found zero WCAG 2.0 and 2.1 A/AA rule violations in the sampled desktop views, mobile inventory and overview pages, and the IP assignment dialog. Desktop and mobile captures were also inspected visually.

## Billing Replay · 15 December 2026

- The Release .NET suite passed all 19 cases. The new PostgreSQL replay test verified read authorization, historical payer selection across a transfer, server and IP evidence, pending termination, the original debit for refunds, and the wallet credit view.
- Both Vitest cases, TypeScript, ESLint, and all four Playwright cases passed. The browser workflow opened replay from the ledger, selected the destination payer with the keyboard at 320 px, reloaded the URL to restore the selected hour, and checked both the wallet credit and refund views. The scenario advances the clock past any purchased hours left by earlier local runs before provisioning its servers.
- Chrome replay checks at 320, 768, and 1440 CSS pixels found zero horizontal overflow and zero axe-core violations in the sampled WCAG 2.0 and 2.1 A/AA rules. The production frontend image and Release API ran through Compose locally. The API used the cached .NET runtime after the new base-image download slowed the build.
## DabinoCloud release verification · 15 December 2026

On 2026-12-15, the local verification passed with 19 .NET tests, 7 provider tests, 2 Vitest tests, and 5 Playwright cases. TypeScript, ESLint, and the Docker production frontend build passed. Playwright switched between English and Persian from the sign-in screen and on a billing replay at 320 px, reloaded in Persian, verified filter and selected-hour state, and exercised a localized modal.

An isolated shared-edge Compose stack passed readiness through a Caddy container, returned `"demo":false` on the production auth configuration endpoint, and rendered `lang="fa" dir="rtl"` from the saved cookie. This smoke check used local HTTP between containers. Public DNS for `billing.dabino.ir` returned `37.152.177.254` through the public resolver at `1.1.1.1`. Production SSH timed out and public HTTPS was pending.

A Linux shell harness exercised the release script with test doubles for Docker Compose and HTTPS. It verified the first release, the pre-upgrade backup path, and reactivation of the previous release after a simulated health failure.

The GitHub runner completed all verification steps with the deployment job gated on production setup. The previous run exposed Playwright's Ubuntu 26.04 incompatibility and prompted the Ubuntu 24.04 runner pin. [Successful GitHub Actions run](https://github.com/tahadavari/DabinoCloud/actions/runs/49503347759)
