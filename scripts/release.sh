#!/usr/bin/env bash
set -euo pipefail
umask 077

root=/srv/dabinocloud
revision=${1:?Supply the release commit}
bundle=${2:?Supply the extracted release directory}
[[ "$revision" =~ ^[0-9a-f]{40}$ ]]
[[ "$bundle" == "$root"/incoming.* && -d "$bundle" ]]

exec 9>"$root/deploy.lock"
flock -w 600 9

releases="$root/releases"
mkdir -p "$releases" "$root/backups"
current="$root/current"
release="$releases/$revision"
environment="$root/.env.production"
sh "$bundle/scripts/deploy.sh" "$environment" verify
domain=$(sed -n 's/^DESK_DOMAIN=//p' "$environment")
if [[ ! -d "$release" ]]; then
    mv -- "$bundle" "$release"
fi

compose() {
    local directory=$1
    shift
    RELEASE_SHA=${directory##*/} docker compose --project-name dabinocloud --env-file "$environment" \
        -f "$directory/docker-compose.yml" -f "$directory/docker-compose.shared-edge.yml" "$@"
}

verify_https() {
    curl --silent --show-error --fail --retry 8 --retry-all-errors --retry-delay 3 --max-time 10 \
        --resolve "$domain:443:127.0.0.1" "https://$domain/healthz" >/dev/null &&
    curl --silent --show-error --fail --max-time 10 --resolve "$domain:443:127.0.0.1" \
        "https://$domain/api/auth/config" | python3 -c 'import json,sys; assert json.load(sys.stdin)["demo"] is False'
}

compose "$release" config --quiet
compose "$release" build --pull

previous=$(readlink "$current" || :)
if [[ -n "$previous" && "$previous" != "$release" ]]; then
    backup=$(mktemp -d "$root/backups/pre-${revision:0:12}.XXXXXXXX")
    compose "$previous" exec -T db pg_dump -U postgres -Fc billing > "$backup/billing.dump"
    compose "$previous" exec -T db pg_dump -U postgres -Fc provider > "$backup/provider.dump"
fi

if compose "$release" up -d --no-build --wait --wait-timeout 180 && verify_https; then
    ln -sfnT -- "$release" "$current"
    printf 'Ready over HTTPS: %s (%s)\n' "$domain" "$revision"
    exit 0
fi

printf '%s\n' 'Release failed readiness checks.' >&2
if [[ -n "$previous" && "$previous" != "$release" ]]; then
    if compose "$previous" up -d --no-build --wait --wait-timeout 180 && verify_https; then
        printf 'Previous release restored: %s\n' "${previous##*/}" >&2
    else
        printf '%s\n' 'Previous release failed readiness checks. Inspect database migration compatibility and the backups.' >&2
    fi
fi
exit 1
