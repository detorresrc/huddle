# Deploying Huddle on a VPS

One Docker Compose stack: Caddy (HTTPS), the web app, the realtime gateway, Postgres, LiveKit, and a one-shot migration job.

## Requirements

- A Linux VPS with Docker and the Compose plugin. 2 vCPU / 4 GB RAM is enough for small meetings; video load grows with participants and outbound bandwidth.
- A domain you control, with two DNS records pointing at the server's public IP:
  - `A` for `meet.example.com` (the app)
  - `A` for `lk.meet.example.com` (LiveKit signaling)
- Optional but recommended: an SMTP account for email (see [Email](#email)).
- Firewall rules open to the internet:

| Port | Protocol | Used by |
|---|---|---|
| 80, 443 | TCP | Caddy (HTTPS and certificate issuance) |
| 443 | UDP | Caddy (HTTP/3, optional) |
| 7881 | TCP | LiveKit media over TCP (fallback when UDP is blocked) |
| 7882 | UDP | LiveKit media over UDP |

Postgres, the web app, and the realtime gateway are not published to the host.

## First deploy

```sh
git clone <your repo> huddle && cd huddle
deploy/gen-env.sh meet.example.com        # writes deploy/.env with random secrets (mode 600)
nano deploy/.env                          # optional: fill in the SMTP_* lines to turn on email
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d --build
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env logs -f
```

Open `https://meet.example.com`, create an account, then create a team. Caddy requests the certificates on first start, so DNS must already resolve. The account that creates a team is its owner; owners and admins can invite people, archive channels and act as meeting hosts.

`deploy/.env` holds every secret. Keep it out of git (it is ignored) and back it up. Changing `POSTGRES_PASSWORD` after the first start does not change the password inside the existing database volume.

To save typing, the commands below use an alias:

```sh
alias dc='docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env'
```

## Settings (`deploy/.env`)

`gen-env.sh` fills in the required lines. Everything else is optional.

| Setting | Required | What it does |
|---|---|---|
| `DOMAIN` | yes | Public hostname of the app. LiveKit is served at `lk.DOMAIN`. Links in emails use `https://DOMAIN`. |
| `POSTGRES_PASSWORD` | yes | Database password (set once; see the note above). |
| `BETTER_AUTH_SECRET` | yes | Signs sign-in sessions and reset links, and encrypts two-factor keys and backup codes. **Don't change it after launch:** everyone is signed out, and everyone with two-factor on can no longer sign in until it's reset for them (see Troubleshooting). |
| `REALTIME_INTERNAL_SECRET` | yes | Shared by the web app and realtime gateway for publishing events, revoking access, and signing WebSocket tickets. |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | yes | LiveKit credentials. Used for call tokens and for host controls (mute, remove, end for all). |
| `SMTP_HOST` | no | SMTP server. Empty means email is off. |
| `SMTP_PORT` | no | Default `587`. |
| `SMTP_SECURE` | no | `false` for port 587 (STARTTLS), `true` for port 465 (TLS from the start). |
| `SMTP_USER`, `SMTP_PASS` | no | SMTP login. Leave `SMTP_USER` empty for servers without authentication. |
| `MAIL_FROM` | no | Sender, e.g. `Huddle <no-reply@meet.example.com>`. Defaults to `no-reply@DOMAIN`. |
| `MENTION_EMAIL_DELAY_MINUTES` | no | Minutes a mention stays unread before it's emailed. Default 15. |
| `MENTION_EMAIL_INTERVAL_MINUTES` | no | Minimum minutes between two mention emails to the same person. Default 60. |
| `MAX_UPLOAD_MB` | no | Per-file upload limit. Default `25`. |
| `SIGNUP_MODE` | no | `invite` (default): only people with a team invite link or email invitation can create an account. `open`: anyone who finds the site. The first account on a new server can always be created. |
| `SIGNUP_ALLOWED_DOMAINS` | no | Addresses at these domains can always sign up, e.g. `yourcompany.com` (comma-separated). |
| `ADMIN_EMAILS` | no | Server admins (comma-separated): can always sign up, and are the only ones who create teams when `TEAM_CREATION=admins`. |
| `TEAM_CREATION` | no | `anyone` (default) or `admins`. |
| `RATE_LIMIT_SCALE` | no | Multiplies the built-in limits on posting, uploads, invitations and so on. `2` doubles them, `0` turns them off. Default `1`. |
| `ALERT_EMAIL` | no | Where the monitor sends alerts (comma-separated). Needs the SMTP settings. Empty: problems are only logged. |
| `HEARTBEAT_URL` | no | Ping URL for an outside check such as Healthchecks.io; see [Monitoring and alerts](#monitoring-and-alerts). |
| `DISK_MIN_FREE_PERCENT` | no | Alert when the disk holding uploads or the database has less free space than this. Default `10`. |
| `ERROR_ALERT_THRESHOLD` | no | Alert when the web app logs this many server errors within 15 minutes. Default `10`. |

After changing `deploy/.env`, apply it with `dc up -d` (no rebuild needed).

## Email

Email powers:

- **"Forgot password?"** A reset link that works once, for one hour. Resetting signs the account out on every device.
- **Invite by email.** Team owners and admins enter addresses in the sidebar. Each invitation is a single-use link that expires after 7 days.
- **Changing your email address.** A confirmation link goes to the new address (valid 24 hours); the email changes only when it's opened. Without SMTP, the Profile page says email changes aren't available.
- **Meeting emails.** Invitations, changes and cancellations (including a single cancelled occurrence of a repeating meeting), each with a `.ics` attachment that calendar apps can import. Every recipient gets their own email, so addresses aren't shared.

Any SMTP provider works, for example Postmark, Mailgun, Amazon SES, Brevo, or your mail host. Example for a provider on port 587:

```ini
SMTP_HOST=smtp.example-provider.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-smtp-username
SMTP_PASS=your-smtp-password
MAIL_FROM=Huddle <no-reply@meet.example.com>
```

Then run `dc up -d` and test it: sign out, click **Forgot password?**, and enter your account's email.

For mail to reach inboxes rather than spam, send from a domain your provider has verified, with its SPF and DKIM DNS records in place. Many VPS providers block outgoing port 25; use 587 or 465.

Without SMTP the app still works, but reset links and invitations are not delivered and the web container logs `email not sent (SMTP_HOST is not set)`. The plain **Invite link** in the sidebar works without email.

## Update

```sh
git pull
dc up -d --build
```

The `migrate` service applies pending database migrations before the app and gateway start. Check it with `dc logs migrate`; it should end with `Migrations applied`.

`deploy/deploy.sh` does the same with checks: it moves `main` forward only (never discards edits made on the server), rebuilds, removes old images, and waits until `/api/health` is up. Run it by hand with `deploy/deploy.sh`, or let GitHub Actions run it.

### Automatic deploys (GitHub Actions)

`.github/workflows/deploy.yml` deploys every update to `main` once CI has passed on it. It connects over SSH with a key that can run only `deploy/deploy.sh`, so a leaked key can't open a shell on the server. Deploys run one at a time; if one fails, the site keeps running the previous version unless a migration failed (the log shows which).

One-time setup, after this workflow is on `main`:

1. **On the server**, get the script, then make a key that may only deploy. The `cat` and `echo` lines print values for step 2.
   ```sh
   cd ~/huddle-app && git pull
   ssh-keygen -t ed25519 -N "" -C github-actions-deploy -f ~/huddle-deploy-key
   echo "restrict,command=\"$HOME/huddle-app/deploy/deploy.sh\" $(cat ~/huddle-deploy-key.pub)" >> ~/.ssh/authorized_keys
   cat ~/huddle-deploy-key                                                          # -> DEPLOY_SSH_KEY
   echo "$(curl -4 -s ifconfig.me) $(cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub)"  # -> DEPLOY_KNOWN_HOSTS
   rm ~/huddle-deploy-key ~/huddle-deploy-key.pub
   ```
2. **On GitHub**: the repository's **Settings → Environments → New environment**, named `production`.
   - Under **Deployment branches and tags**, choose **Selected branches and tags** and add `main`.
   - **Environment secret** `DEPLOY_SSH_KEY`: the whole private key from step 1, including the `BEGIN` and `END` lines.
   - **Environment variables**:

     | Name | Value |
     |---|---|
     | `DEPLOY_HOST` | The server's public IP address (not the domain: through Cloudflare's proxy, SSH can't connect) |
     | `DEPLOY_USER` | The SSH user, e.g. `ubuntu` |
     | `DEPLOY_KNOWN_HOSTS` | The line the last `echo` printed, e.g. `54.254.218.41 ssh-ed25519 AAAA…` |
     | `DEPLOY_PORT` | Only if SSH isn't on port 22 |
   - Optional: **Required reviewers** makes each deploy wait for your approval.
3. **Lightsail**: in the instance's **Networking** tab, the SSH (22) rule must allow **Any IPv4 address**. GitHub's servers connect from changing addresses, so "Restrict to Lightsail browser SSH" blocks deploys. Attach a **static IP** if the instance doesn't have one; otherwise the address changes when it restarts and deploys stop.
4. **Test it**: on GitHub, **Actions → Deploy → Run workflow** (branch `main`). The log ends with `==> Deployed <commit>`.

Good to know:
- **The server must stay on `main` with no edits to tracked files.** If you change a tracked file on the server (for example the Caddyfile), deploys stop with a message until you undo it (`git checkout -- <file>`) or commit the change on GitHub instead. `deploy/.env` isn't tracked, so editing it is fine.
- **Builds run on the server** and use most of its CPU for a few minutes, which can make calls stutter. Merge outside meeting times.
- **To roll back**, revert the pull request on GitHub; the revert deploys like any other change. Database migrations aren't undone.
- **To pause deploys**, disable the workflow under **Actions → Deploy → ⋯ → Disable workflow**.

### Upgrading to the availability and out of office release

Adds two migrations (`0014`, `0015`). Run the normal update. Anyone who had paused notifications keeps them paused, now as Do not disturb until the same time. People who are idle for 5 minutes now show as Away.

### Upgrading to the polls, quote reply and reminders release

Adds one migration (`0013`: polls, quotes, reminders and link previews). Run the normal update. Link previews make the server fetch the linked web pages, so the VPS needs outbound HTTP/HTTPS access; it never fetches private or internal addresses.

### Upgrading to the app, photos and voice messages release

Adds one migration (thumbnail, photo size and voice length columns). Run the normal update. Thumbnails for existing photos are made the first time each is viewed. To use **Add to Home Screen** on iPhone, open the site in Safari over HTTPS (the normal setup).

### Upgrading to the Buzz release

Adds one migration (a message kind column). Run the normal update.

### Upgrading to the sign-up, team management and rate limit release

**Sign-ups become invite-only.** After this update, new accounts need a team invite link or an email invitation, or an address listed in `SIGNUP_ALLOWED_DOMAINS` or `ADMIN_EMAILS`. Existing accounts are not affected. To keep open sign-ups, add `SIGNUP_MODE=open` to `deploy/.env` before running `dc up -d --build`.

No database changes. Invite links and email invitations moved from the sidebar to **Members** (the sidebar has an **Invite people** button for owners and admins).

### Upgrading to the edit history, status and muting release

Adds one migration (edit history table, status and notification settings). Run the normal update. Edits made before the update have no earlier versions to show.

### Upgrading to the waiting room release

Adds one migration (waiting room setting and table). Run the normal update. Existing meetings keep working as before; turn the waiting room on per meeting with **Edit**.

### Upgrading to the monitoring release

Adds the `monitor` container and log size limits; no database changes. Run the normal update, then add `ALERT_EMAIL=you@example.com` (and optionally `HEARTBEAT_URL`) to `deploy/.env`, run `dc up -d`, and send the test alert from [Check that it works](#check-that-it-works). Without `ALERT_EMAIL` the monitor only writes problems to its log.

### Upgrading to the pins, saved messages and mention emails release

Adds one migration (pinned and saved messages, email preferences). Run the normal update. Mention emails need the SMTP settings from [Email](#email); without them nothing is sent. Mentions from before the update are never emailed. To change the timing, set `MENTION_EMAIL_DELAY_MINUTES` or `MENTION_EMAIL_INTERVAL_MINUTES` in `deploy/.env` (see [Settings](#settings-deployenv)).

### Upgrading to the search and online status release

Adds one migration: a search column and index on messages. Postgres fills it in for existing messages while the migration runs; on a large message history this can take a while, and new messages wait until it finishes. Run the normal update. Nothing to change in `deploy/.env`.

### Upgrading to the profile and two-factor release

Adds one migration (two-factor tables, profile pictures). Run the normal update. Profile pictures are stored in the existing `uploads` volume, so they're included in the uploads backup.

### Upgrading a server deployed before email and recurring meetings

This release adds three migrations (team invitations, meeting repeats and host controls, channel archiving). They run automatically. Two things to do by hand:

1. **Add the email lines to `deploy/.env`.** `gen-env.sh` only writes them for new installs, and it won't overwrite an existing file. Copy the `SMTP_*` and `MAIL_FROM` lines from [Email](#email) and fill them in, or leave `SMTP_HOST` empty to keep email off.
2. **Rebuild everything**, including the realtime gateway (it gained the access-revocation endpoint): `dc up -d --build`.

`LIVEKIT_API_URL` (used by host controls) is set in the Compose file to LiveKit's internal address, so it needs no change.

Back up first (next section). The migrations only add tables and columns, so the old data stays as it was.

## Check that it works

After a deploy or update:

1. Sign in, open a channel, and send a message from two browsers: it should appear in the other one without reloading. A yellow "Connecting…" banner that never goes away means the WebSocket at `wss://DOMAIN/ws` isn't getting through.
2. Start a meeting and join from a second device. You should see and hear each other. As the organizer, open **Host controls** and try **Mute** on the other person.
3. If email is on, request a password reset and accept an emailed team invite.
4. Open `https://DOMAIN/api/health`. It should show `"status":"ok"`.
5. If you set `ALERT_EMAIL`, send yourself a test alert: `dc run --rm monitor node_modules/.bin/tsx apps/monitor/src/index.ts --test-email`.

## Monitoring and alerts

The `monitor` container checks every minute:

- the web app and, through it, the database;
- the realtime gateway and LiveKit;
- free space on the disk that holds uploads and the database (below `DISK_MIN_FREE_PERCENT`, default 10%);
- server errors: `ERROR_ALERT_THRESHOLD` (default 10) or more in 15 minutes.

A check must fail twice in a row before you're told, so restarts and short blips don't send email. You get one email when something goes down and one when it's back, with the command to see that service's logs. Set `ALERT_EMAIL` (and SMTP) in `deploy/.env`, run `dc up -d`, then send the test alert above.

The monitor runs on the same server, so it can't tell you when the whole server is down. For that, add an outside check (both of these are free for a few checks):

- **Uptime check:** point a service such as UptimeRobot at `https://DOMAIN/api/health`. It answers 200 when everything works and 503 when the database, gateway or LiveKit is down.
- **Heartbeat:** create a check at Healthchecks.io and put its ping URL in `HEARTBEAT_URL`. The monitor pings it every minute (and `…/fail` while something is down); Healthchecks emails you if the pings stop.

### Logs

Each container keeps at most 50 MB of logs (five 10 MB files), so logs can't fill the disk. Server errors from the web app are single JSON lines with `"level":"error"`:

```sh
dc logs --since 1h web | grep '"level":"error"'
dc logs --since 1h monitor
```

## Back up

```sh
dc exec -T postgres pg_dump -U huddle huddle | gzip > huddle-$(date +%F).sql.gz
```

Uploaded files are in the `uploads` Docker volume, so back that up too, for example:

```sh
docker run --rm -v huddle_uploads:/data -v "$PWD":/backup alpine tar czf /backup/uploads-$(date +%F).tar.gz -C /data .
```

Restore into an empty database with `gunzip -c file.sql.gz | dc exec -T postgres psql -U huddle huddle`. Run the dump from cron and copy it off the server.

## Uploads

Files are stored on local disk in the `uploads` volume (limit 25 MB each; set `MAX_UPLOAD_MB` to change it). Images are shown inline only when their contents really are PNG, JPEG, GIF or WebP; everything else downloads as an attachment. Deleting a message deletes its files from disk.

## How the pieces connect

- `https://DOMAIN/` goes to the web app. `https://DOMAIN/ws` goes to the realtime gateway. Only `/ws` is exposed; the gateway's `/publish` and `/revoke` endpoints are reachable only from the web container and require `REALTIME_INTERNAL_SECRET`.
- `https://lk.DOMAIN` is LiveKit signaling. Audio and video travel directly to the server on UDP 7882 (or TCP 7881).
- Host controls: the web app checks that the caller is a host (meeting organizer, or team owner/admin) and then calls LiveKit's admin API at `http://livekit:7880` on the internal network.
- Meeting reminders ("starts soon", 10 minutes ahead, once per occurrence) are sent by a loop inside the web container. If you run several web containers, each reminder is still sent only once.
- Browsers need HTTPS for camera and microphone access, which Caddy provides.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Certificates fail on first start | DNS for `DOMAIN` or `lk.DOMAIN` doesn't point at the server yet, or port 80/443 is blocked. `dc logs caddy`. |
| Calls connect but there is no audio or video | UDP 7882 and TCP 7881 aren't open in the firewall (check both the server and your cloud provider's firewall). |
| Alert: "web: no answer" | The web container stopped or is restarting. `dc ps` and `dc logs --since 30m web`. |
| Alert: "server errors" | Something is failing repeatedly; the email shows the latest error. `dc logs --since 30m web \| grep '"level":"error"'`. |
| Alert: "disk … % free" | Delete old files or grow the disk. `docker system prune` removes unused images left by updates. |
| "Host controls" show an error | The web container can't reach LiveKit. `dc logs web` shows `moderation failed`; make sure the `livekit` service is running. |
| No emails arrive | `dc logs web` shows `email send failed` with the provider's reason (wrong login, unverified sender, blocked port). Check spam folders and the provider's sending log. |
| Reset or invite links point to the wrong address | `DOMAIN` in `deploy/.env` doesn't match the address people use. Fix it and run `dc up -d`. |
| Everyone was signed out | `BETTER_AUTH_SECRET` changed. |
| Someone lost their phone and their backup codes | Turn off two-factor for them (they sign in with just their password, then can set it up again): `dc exec -T postgres psql -U huddle huddle -c "update \"user\" set two_factor_enabled = false where email = 'person@example.com'; delete from two_factor where user_id = (select id from \"user\" where email = 'person@example.com');"` |
| "Too many wrong codes" at sign-in | Two-factor sign-in locks after 10 wrong codes and unlocks on its own after a while. Check that the phone's clock is set automatically; codes depend on the time. |

## Known limits

- **Restrictive networks:** users behind firewalls that block both UDP and arbitrary TCP ports may fail to connect to calls. LiveKit's built-in TURN server on 443 solves this; it needs its own domain and certificate and is not set up here.
- **Single node:** one LiveKit instance serves all rooms. Multi-node setups need Redis and are out of scope.
- **One realtime gateway:** live events and online status are kept in the gateway's memory, so run a single `realtime` container (as the Compose file does).
- **Image builds:** GitHub Actions builds all three Docker images on every pull request. Starting the full Compose stack is not tested automatically.
