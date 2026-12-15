# Deploy DabinoCloud

## Shared Caddy server for dabino.ir

The GitHub workflow verifies pull requests and pushes to `main`. The current production VM polls GitHub for successful CI on the current `main` revision and releases that revision locally. The workflow also supports an SSH deployment for installations with a reachable deployment account.

The production hostname is `dabino.ir` on the existing VM at `37.152.177.254`. Caddy on the shared VM provides the public route and automatic TLS. The application uses the `dabinocloud` Compose project, private data volumes, and a dedicated ingress network shared with Caddy. [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https)

### One-time server setup

1. Establish verified SSH access for a dedicated deployment account with Docker privileges. On the VM, install Docker Compose 2.24.4 or later, Bash, Python 3, `curl`, and `flock`. Create `/srv/dabinocloud` with that account as owner and mode `0700`.
2. Save [.env.production.example](../.env.production.example) as `/srv/dabinocloud/.env.production` with mode `0600`. Set `DESK_DOMAIN=dabino.ir` and generate a distinct `openssl rand -hex 32` value for each required password and token. Store owner credentials in the team's password manager. Set both `DESK_EDGE_SUBNET` and `DESK_PROXY_IP` if the default subnet overlaps a host route.
3. Create the ingress network with `docker network create dabinocloud-ingress`. Persist this external network as an additional network on the existing KarBejoor Caddy service with its current app network. Attach only that Caddy service to the ingress from the KarBejoor project. DabinoCloud's Nginx proxy attaches automatically during deployment.
4. Add this site block alongside the live Caddy sites. Validate and reload the resulting config, then check KarBejoor's HTTPS health. Keep the network and site block in the canonical Caddy deployment so service recreation preserves them.

   ```caddyfile
   dabino.ir {
       reverse_proxy dabinocloud-proxy:80
   }
   ```

5. Before switching DNS, start the verified source with the shared-edge Compose configuration. From the ingress network, check Nginx's `/healthz` and `/` using the request header `Host: dabino.ir`. Record the current ArvanCloud apex A record, then point it to `37.152.177.254`. Check [public readiness](https://dabino.ir/healthz), the Dabino login screen, and staff access over HTTPS. If cutover verification fails, restore the previous apex A record while investigating.
6. On the shared VM, install [poll-production.sh](../scripts/poll-production.sh) as `/usr/local/sbin/dabinocloud-poll-production`. Run it as a systemd oneshot with a timer that waits at least two minutes after each run. Keep the GitHub variable `PRODUCTION_DEPLOY_ENABLED` unset for this setup. The timer only needs outbound HTTPS.

The shared VM applies the Dabino Caddy site from `/etc/dabinocloud-edge.caddy`. The `dabinocloud-edge.timer` restores the network attachment and validated combined Caddy configuration when the KarBejoor edge container is recreated. Check deployment and edge logs with `journalctl -u dabinocloud-production -u dabinocloud-edge`.

To use the optional SSH deployment on another installation, configure the GitHub `production` environment for `main`, set `DEPLOY_HOST`, `DEPLOY_USER` and optionally `DEPLOY_PORT`, and add `DEPLOY_SSH_KEY` and `DEPLOY_KNOWN_HOSTS` using an independently verified host key. Confirm the runner can reach the endpoint before setting `PRODUCTION_DEPLOY_ENABLED=true`.

### Public demo

The sign-in page links all three demo roles to `https://demo.dabino.ir` when `DESK_DEMO_URL` is set in the production environment file. Set up a separate `/srv/dabinocloud/.env.demo` with that hostname, its own database passwords and provider token, and a distinct `DESK_EDGE_SUBNET` and `DESK_PROXY_IP`. Leave the demo account usernames and passwords unset to use the built-in presets. The release script serves the demo with a separate Compose project and storage, and the same release images as production. The demo has its own clock, provider state, and cookie signing keys. All demo visitors share the sample workspace.

Point `demo.dabino.ir` at the production VM and add a separate Caddy site that proxies to `dabinocloud-demo-proxy:80`. Include `X-Robots-Tag: noindex, nofollow` on that site. Production keeps demo mode disabled.

Populate a new demo workspace with `node scripts/seed-public-demo.mjs` using Node.js 22 or later. To preview it on a fresh local Compose instance, pass `http://localhost:8088` as the argument. The script checks demo mode and the simulated clock before writing data. It advances the clock, creates provider-backed servers, posts charges and refunds, and prints the sample replay URLs. Stable request keys and customer emails let the same operator resume a failed run. Run one copy at a time against the demo workspace. Releases reuse its existing volumes.

### Subsequent releases

GitHub Actions uses Ubuntu 24.04 for Playwright compatibility. CI runs .NET and PostgreSQL integration tests, provider tests, frontend type checking and lint, Vitest, and Playwright against Compose. The timer verifies CI for the exact revision and confirms the fetched commit before extracting it. The server serializes releases with `flock`, builds commit-tagged app images, dumps both databases before changing revisions, and checks container health and HTTPS through Caddy. Failed startup or readiness tries to restore the previous application images. Database migrations must be compatible with the previous version for that rollback to succeed. Credentials, backup files, and release state live outside Git.

## Standalone Linux VM

The production configuration publishes Nginx on TCP 80 and 443. Billing, provider, and PostgreSQL ports stay on the Compose network. Use Docker Engine with Docker Compose 2.24.4 or later, Python 3, Certbot, and a DNS name pointing to the VM. This runbook assumes a fresh deployment volume.

Nginx has a fixed address on the edge network so the API can trust its forwarded scheme and client IP. Set `DESK_EDGE_SUBNET` and `DESK_PROXY_IP` together if the default `10.216.232.0/28` overlaps an existing route on the VM.

## Initial deployment

1. Configure DNS for the VM. In the host and provider firewalls, allow incoming TCP 80 and 443 and preserve the SSH port from authorized addresses. Verify SSH access before changing firewall rules.
2. Copy `.env.production.example` to `.env.production` and restrict permissions with `chmod 600 .env.production`. Set `DESK_DOMAIN`. Use a fresh `openssl rand -hex 32` for each required secret. Configure a different password for each reviewer account you want to create.
3. Obtain a certificate while port 80 is available, then build and start the services:

   ```sh
   sudo certbot certonly --standalone -d billing.example.com
   sh scripts/deploy.sh .env.production
   curl --fail https://billing.example.com/healthz
   ```

4. Log in as the configured owner and reviewer and check role-specific access. Set unused account passwords to empty before the first start to skip them. To add an account later, configure a fresh username for the relevant role and redeploy. Existing users retain their current password and role. Remove or rotate long-lived reviewer access in a controlled administrative maintenance window.

Certificate renewal needs TCP 80 for the standalone Certbot method. Schedule a renewal window that stops `proxy`, runs `certbot renew`, and starts `proxy` again. Verify the renewed certificate over HTTPS. An HTTP-01 webroot setup can eliminate that interruption when adding certificate automation.

## Migrations and rollback

The API applies pending EF migrations before serving traffic. Use [`scripts/deploy.sh`](../scripts/deploy.sh) to validate and start the production configuration. Back up both databases before upgrades. A previous application image can use the migrated database only when the schema remains compatible with it. Use the verified backup for incompatible changes.

## Backup and restore

Run from the repository root. Quiesce `proxy`, `api`, and `infrastructure` in a maintenance window for a coordinated point-in-time pair of dumps. Keep backups private and retain copies outside the VM. The commands below use a shell function for the production Compose arguments.

```sh
desk() { docker compose --env-file .env.production -f docker-compose.yml -f docker-compose.production.yml "$@"; }
umask 077
desk stop proxy api infrastructure
desk exec -T db pg_dump -U postgres -Fc billing > billing.dump
desk exec -T db pg_dump -U postgres -Fc provider > provider.dump
desk start infrastructure api proxy
```

To validate recovery, start PostgreSQL in a **fresh isolated deployment**. Keep the app services stopped, then run:

```sh
desk up -d --wait db
desk exec -T db pg_restore -U postgres -d billing < billing.dump
desk exec -T db pg_restore -U postgres -d provider < provider.dump
sh scripts/deploy.sh .env.production
```

Run readiness and role checks after restoration. The data-protection key volume is separate. An installation with fresh keys will require staff to sign in again. Account hashes and audit records in the backups remain sensitive operational data.
