#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
environment=${1:-.env.production}
mode=${2:-standalone}

# Deployment passwords are hex so they are safe in environment files, DSNs and connection strings.
python3 - "$environment" <<'PY'
import re
import sys
from pathlib import Path

values = dict(line.split('=', 1) for line in Path(sys.argv[1]).read_text().splitlines()
              if '=' in line and not line.lstrip().startswith('#'))
names = ('POSTGRES_PASSWORD', 'BILLING_DATABASE_PASSWORD', 'INFRA_DATABASE_PASSWORD', 'INFRA_TOKEN', 'OWNER_PASSWORD')
secrets = [values.get(name, '') for name in names]
if any(not re.fullmatch(r'[0-9a-fA-F]{32,}', value) for value in secrets) or len(set(secrets)) != len(secrets):
    sys.exit('Configure distinct secrets using at least 32 hexadecimal characters.')
if not re.fullmatch(r'[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+', values.get('DESK_DOMAIN', '')):
    sys.exit('Configure a fully-qualified deployment hostname.')
PY

case "$mode" in
    verify) exit 0 ;;
    standalone)
        docker compose --env-file "$environment" -f docker-compose.yml -f docker-compose.production.yml config --quiet
        docker compose --env-file "$environment" -f docker-compose.yml -f docker-compose.production.yml up -d --build --wait
        ;;
    *) printf '%s\n' "Usage: $0 [environment-file] [standalone|verify]" >&2; exit 2 ;;
esac
