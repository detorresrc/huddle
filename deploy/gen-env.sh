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

# Email over SMTP for password reset, invites and meeting emails. Fill these in to turn email on.
# Port 587 uses STARTTLS (SMTP_SECURE=false); port 465 uses TLS from the start (SMTP_SECURE=true).
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
MAIL_FROM=Huddle <no-reply@$domain>

# Sign-ups: "invite" (default) needs a team invite link or email invitation; "open" lets anyone register.
SIGNUP_MODE=invite
# Addresses at these domains may always sign up, e.g. yourcompany.com (comma-separated).
SIGNUP_ALLOWED_DOMAINS=
# Server admins: may always sign up; with TEAM_CREATION=admins only they create teams.
ADMIN_EMAILS=
TEAM_CREATION=anyone

# Alerts from the monitor container (needs the SMTP settings above). Comma-separate several addresses.
ALERT_EMAIL=
# Optional: a Healthchecks.io (or similar) ping URL, so you hear about it if this whole server goes down.
HEARTBEAT_URL=
ENV
echo "Wrote $out"
