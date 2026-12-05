#!/usr/bin/env bash
# Usage: deploy/gen-env.sh <domain>     e.g. deploy/gen-env.sh meet.example.com
# Writes deploy/.env with fresh random secrets. Refuses to overwrite an existing file.
set -euo pipefail

domain="${1:-}"
if [[ -z "$domain" ]]; then echo "usage: $0 <domain>" >&2; exit 1; fi
out="$(dirname "$0")/.env"
if [[ -e "$out" ]]; then echo "$out already exists; remove it first to regenerate" >&2; exit 1; fi

# N random bytes as hex, from the kernel RNG (no openssl needed). Fails if the output is short.
rand() {
  local out
  out="$(od -An -tx1 -N"$1" /dev/urandom | tr -d ' \n')"
  if [[ ${#out} -ne $(( $1 * 2 )) ]]; then echo "could not read random bytes" >&2; exit 1; fi
  printf '%s' "$out"
}

umask 077
cat > "$out" <<ENV
DOMAIN=$domain
POSTGRES_PASSWORD=$(rand 24)
BETTER_AUTH_SECRET=$(rand 32)
REALTIME_INTERNAL_SECRET=$(rand 32)
LIVEKIT_API_KEY=API$(rand 6)
LIVEKIT_API_SECRET=$(rand 32)
ENV
echo "Wrote $out"
