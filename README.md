# Huddle

Teams-style chat and video meetings. npm workspaces monorepo.

- `apps/web`: Next.js app (UI, API routes, LiveKit token endpoint)
- `apps/realtime`: Node WebSocket gateway (`ws`) for chat, reactions, typing, notifications
- `packages/db`: Drizzle schema and migrations (Postgres)
- `deploy/`: Docker Compose files

## Develop

```sh
cp .env.example .env
docker compose -f deploy/docker-compose.dev.yml up -d   # Postgres + LiveKit (dev mode)
npm install
npm run db:migrate
npm run dev:realtime
npm run dev:web
```

## Notes

- One `.env` at the repo root is shared by the web app, realtime gateway and db package.
- `next build` needs `DATABASE_URL` set because routes import the database module.
- Auth: Better Auth (email and password). Teams are joined through the invite link shown to owners and admins (`/join/<code>`).
- Channels are public within a team for now. Private channels and DMs come with the chat step.
