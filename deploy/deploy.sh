#!/usr/bin/env bash
#
# Updates the server to a commit on main and restarts Huddle. Runs on the server.
#
#   deploy/deploy.sh <commit>     deploy that commit (it must be on origin/main)
#   deploy/deploy.sh              deploy the latest origin/main
#
# GitHub Actions calls it over SSH with a key that may run nothing else (see
# deploy/README.md, "Automatic deploys"). The key's forced command passes what the
# workflow asked for in SSH_ORIGINAL_COMMAND, as "deploy <commit>".
#
# Never discards changes: it stops if tracked files were edited on the server, if the
# checkout isn't on main, or if main can't simply move forward to the commit.

# Everything is inside main(), so bash has read the whole script before running it.
# (This script updates itself when it pulls a new version.)
main() {
  set -euo pipefail
  local repo
  repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  cd "$repo"

  local request="${1:-${SSH_ORIGINAL_COMMAND:-}}"
  local target
  case "$request" in
    "" | deploy) target="" ;;
    "deploy "*) target="${request#deploy }" ;;
    *) target="$request" ;;
  esac
  if [[ -n "$target" && ! "$target" =~ ^[0-9a-f]{40}$ ]]; then
    echo "deploy: expected a full commit id, got: $request" >&2
    exit 2
  fi

  # One deploy at a time on this server.
  exec 9>"${TMPDIR:-/tmp}/huddle-deploy.lock"
  if ! flock -w 1800 9; then
    echo "deploy: another deploy is still running" >&2
    exit 1
  fi

  local branch
  branch="$(git symbolic-ref --quiet --short HEAD || true)"
  if [[ "$branch" != "main" ]]; then
    echo "deploy: the server checkout is on '${branch:-a detached commit}', not main. Run: git checkout main" >&2
    exit 1
  fi
  if ! git diff --quiet || ! git diff --cached --quiet; then
    echo "deploy: files tracked by git were changed on the server; not touching them:" >&2
    git status --short --untracked-files=no >&2
    exit 1
  fi
  if [[ ! -f deploy/.env ]]; then
    echo "deploy: deploy/.env is missing" >&2
    exit 1
  fi

  echo "==> Fetching from GitHub"
  git fetch --quiet origin main
  if [[ -z "$target" ]]; then
    target="$(git rev-parse origin/main)"
  elif ! git merge-base --is-ancestor "$target" origin/main 2>/dev/null; then
    echo "deploy: $target is not on origin/main" >&2
    exit 1
  fi

  if git merge-base --is-ancestor "$target" HEAD; then
    echo "==> Already at $(git rev-parse --short HEAD), which includes $(git rev-parse --short "$target"); rebuilding anyway"
  else
    echo "==> Updating $(git rev-parse --short HEAD) -> $(git rev-parse --short "$target")"
    git merge --ff-only --quiet "$target"
  fi
  git log -1 --format='    %h %s (%an, %cr)'

  local compose=(docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env)
  echo "==> Building and restarting (database migrations run first)"
  "${compose[@]}" up -d --build --remove-orphans

  echo "==> Removing old images"
  docker image prune -f >/dev/null
  docker builder prune -f --filter until=168h >/dev/null 2>&1 || true

  local domain
  domain="$(sed -n 's/^DOMAIN=//p' deploy/.env | tail -n 1 | tr -d "\"' ")"
  echo "==> Waiting for https://$domain/api/health"
  local health="" attempt
  for attempt in $(seq 1 36); do
    # Straight to this server's Caddy, whatever DNS or Cloudflare say.
    if health="$(curl -fsS --max-time 5 --resolve "$domain:443:127.0.0.1" "https://$domain/api/health" 2>/dev/null)"; then
      echo "    $health"
      "${compose[@]}" ps --format 'table {{.Service}}\t{{.Status}}'
      echo "==> Deployed $(git rev-parse --short HEAD)"
      return 0
    fi
    if ((attempt < 36)); then sleep 5; fi
  done
  echo "deploy: the app isn't healthy after 3 minutes. Last answer: ${health:-none}" >&2
  "${compose[@]}" ps >&2 || true
  "${compose[@]}" logs --tail 40 migrate web >&2 || true
  exit 1
}

main "$@"
exit $?
