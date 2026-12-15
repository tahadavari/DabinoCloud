#!/usr/bin/env bash
set -euo pipefail
umask 077

root=/srv/dabinocloud
repo="$root/repo.git"
project=tahadavari/DabinoCloud
origin="https://github.com/$project.git"
export GIT_TERMINAL_PROMPT=0

revision=$(git ls-remote --exit-code "$origin" refs/heads/main | cut -f1)
[[ "$revision" =~ ^[0-9a-f]{40}$ ]]
if [[ $(readlink "$root/current" || :) == "$root/releases/$revision" ]]; then
    exit 0
fi

runs="https://api.github.com/repos/$project/actions/workflows/ci-cd.yml/runs"
if ! curl --fail --silent --show-error --max-time 20 \
    "$runs?branch=main&head_sha=$revision&status=success&per_page=20" |
    python3 -c '
import json, sys
revision, project = sys.argv[1:]
runs = json.load(sys.stdin)["workflow_runs"]
sys.exit(not any(
    run["head_sha"] == revision and run["head_branch"] == "main"
    and (run.get("head_repository") or {}).get("full_name") == project
    and run["event"] in ("push", "workflow_dispatch") and run["conclusion"] == "success"
    for run in runs
))
' "$revision" "$project"; then
    printf 'Waiting for successful main CI on %s\n' "$revision"
    exit 0
fi

[[ -d "$repo" ]] || git init --bare "$repo"
git --git-dir="$repo" fetch --no-tags --depth=1 "$origin" refs/heads/main
[[ $(git --git-dir="$repo" rev-parse FETCH_HEAD) == "$revision" ]] || exit 0
bundle=$(mktemp -d "$root/incoming.XXXXXXXX")
trap 'rmdir -- "$bundle" 2>/dev/null || true' EXIT
git --git-dir="$repo" archive "$revision" | tar -x -C "$bundle"
bash "$bundle/scripts/release.sh" "$revision" "$bundle"
