# Deploy to a Linux VM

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
