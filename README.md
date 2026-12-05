# Huddle

Teams-style chat and video meetings. Bun workspaces monorepo.

- `apps/web`: Next.js app (UI, API routes, LiveKit token endpoint)
- `apps/realtime`: Bun WebSocket gateway for chat, reactions, typing, notifications
- `packages/db`: Drizzle schema and migrations (Postgres)
- `deploy/`: Docker Compose files

## Develop

```sh
cp .env.example .env
docker compose -f deploy/docker-compose.dev.yml up -d   # Postgres + LiveKit (dev mode)
bun install
bun run db:migrate
bun run dev:realtime
bun run dev:web
```

## Runtime notes

Bun is the package manager and runs the dev server and the realtime gateway.
`next build` and `next start` run on Node: under Bun's runtime, `next build`
fails and `next start` returns 500 (tested with Bun 1.2.14 and Next 16.5).
The production Docker image for `apps/web` therefore uses a Node base image.
