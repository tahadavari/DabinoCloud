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
demo_environment="$root/.env.demo"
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

deploy_demo() {
    local directory=$1
    [[ -f "$demo_environment" ]] || return 0
    RELEASE_SHA=${directory##*/} docker compose --project-name dabinocloud-demo --env-file "$demo_environment" \
        -f "$directory/docker-compose.yml" -f "$directory/docker-compose.shared-edge.yml" \
        -f "$directory/docker-compose.shared-demo.yml" up -d --no-build --wait --wait-timeout 180
}

verify_https() {
    curl --silent --show-error --fail --retry 8 --retry-all-errors --retry-delay 3 --max-time 10 \
        --resolve "$domain:443:127.0.0.1" "https://$domain/healthz" >/dev/null &&
    curl --silent --show-error --fail --max-time 10 --resolve "$domain:443:127.0.0.1" \
        "https://$domain/api/auth/config" | python3 -c 'import json,sys; assert json.load(sys.stdin)["demo"] is False'
}

verify_demo() {
    [[ -f "$demo_environment" ]] || return 0
    local demo_domain
    demo_domain=$(sed -n 's/^DESK_DOMAIN=//p' "$demo_environment")
    curl --silent --show-error --fail --retry 5 --retry-all-errors --retry-delay 3 --max-time 10 \
        --resolve "$demo_domain:443:127.0.0.1" "https://$demo_domain/api/auth/config" |
        python3 -c 'import json,sys; assert json.load(sys.stdin)["demo"] is True'
}

compose "$release" config --quiet
compose "$release" build --pull

previous=$(readlink "$current" || :)
if [[ -n "$previous" && "$previous" != "$release" ]]; then
    backup=$(mktemp -d "$root/backups/pre-${revision:0:12}.XXXXXXXX")
    compose "$previous" exec -T db pg_dump -U postgres -Fc billing > "$backup/billing.dump"
    compose "$previous" exec -T db pg_dump -U postgres -Fc provider > "$backup/provider.dump"
fi

if deploy_demo "$release" && verify_demo && compose "$release" up -d --no-build --wait --wait-timeout 180 && verify_https; then
    ln -sfnT -- "$release" "$current"
    printf 'Ready over HTTPS: %s (%s)\n' "$domain" "$revision"
    exit 0
fi

printf '%s\n' 'Release failed readiness checks.' >&2
if [[ -n "$previous" && "$previous" != "$release" ]]; then
    if compose "$previous" up -d --no-build --wait --wait-timeout 180 && verify_https; then
        if [[ -f "$previous/docker-compose.shared-demo.yml" ]]; then deploy_demo "$previous" || :; fi
        printf 'Previous release restored: %s\n' "${previous##*/}" >&2
    else
        printf '%s\n' 'Previous release failed readiness checks. Inspect database migration compatibility and the backups.' >&2
    fi
fi
exit 1
