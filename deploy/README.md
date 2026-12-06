# Deploying Huddle on a VPS

One Docker Compose stack: Caddy (HTTPS), the web app, the realtime gateway, Postgres, LiveKit, and a one-shot migration job.

## Requirements

- A Linux VPS with Docker and the Compose plugin. 2 vCPU / 4 GB RAM is enough for small meetings; video load grows with participants and outbound bandwidth.
- A domain you control, with two DNS records pointing at the server's public IP:
  - `A` for `meet.example.com` (the app)
  - `A` for `lk.meet.example.com` (LiveKit signaling)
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
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d --build
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env logs -f
```

Open `https://meet.example.com`, create an account, then create a team. Caddy requests the certificates on first start, so DNS must already resolve.

`deploy/.env` holds every secret. Keep it out of git (it is ignored) and back it up. Changing `POSTGRES_PASSWORD` after the first start does not change the password inside the existing database volume.

## Update

```sh
git pull
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d --build
```

The `migrate` service runs pending database migrations before the app and gateway start.

## Back up

```sh
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env exec -T postgres \
  pg_dump -U huddle huddle | gzip > huddle-$(date +%F).sql.gz
```

Uploaded files are in the `uploads` Docker volume, so back that up too, for example:

```sh
docker run --rm -v huddle_uploads:/data -v "$PWD":/backup alpine tar czf /backup/uploads-$(date +%F).tar.gz -C /data .
```

Restore into an empty database with `gunzip -c file.sql.gz | docker compose ... exec -T postgres psql -U huddle huddle`. Run the dump from cron and copy it off the server.

## Email

Password reset, team invites by email, and meeting invitations need an SMTP server. Any provider works (for example Postmark, Mailgun, Amazon SES, or your mail host). Fill in the `SMTP_*` and `MAIL_FROM` lines in `deploy/.env`, then run `docker compose ... up -d` again. Use port 587 with `SMTP_SECURE=false` (STARTTLS) or port 465 with `SMTP_SECURE=true`.

For mail to arrive in inboxes rather than spam, send from a domain whose SPF and DKIM records your provider has set up.

Without SMTP the app still works, but "Forgot password?" emails and invitations are not delivered; the web container logs `email not sent`.

## Uploads

Files are stored on local disk in the `uploads` volume (limit 25 MB each; set `MAX_UPLOAD_MB` in `deploy/.env` to change it). Images are shown inline only when their contents really are PNG, JPEG, GIF or WebP; everything else downloads as an attachment.

## How the pieces connect

- `https://DOMAIN/` goes to the web app. `https://DOMAIN/ws` goes to the realtime gateway. Only `/ws` is exposed; the gateway's `/publish` endpoint is reachable only from the web container.
- `https://lk.DOMAIN` is LiveKit signaling. Audio and video travel directly to the server on UDP 7882 (or TCP 7881).
- Browsers need HTTPS for camera and microphone access, which Caddy provides.

## Known limits

- **Restrictive networks:** users behind firewalls that block both UDP and arbitrary TCP ports may fail to connect to calls. LiveKit's built-in TURN server on 443 solves this; it needs its own domain and certificate and is not set up here.
- **Single node:** one LiveKit instance serves all rooms. Multi-node setups need Redis and are out of scope.
- **Not verified here:** `docker build` was not run in the authoring environment (no container runtime). The Compose file, Caddyfile, and LiveKit config were validated with the real tools, and each image stage's commands were run by hand. Watch the first build for surprises.
