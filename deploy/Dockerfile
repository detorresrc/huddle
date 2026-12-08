# syntax=docker/dockerfile:1
# Build from the repo root:  docker build -f deploy/Dockerfile --target <web|realtime|migrate|monitor> .

FROM node:22-slim AS base
WORKDIR /app

# Workspace manifests only, so dependency layers are cached until package files change.
FROM base AS manifests
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/realtime/package.json apps/realtime/
COPY apps/monitor/package.json apps/monitor/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/

# ---------------------------------------------------------------- web
FROM manifests AS build
RUN npm ci
COPY . .
# Next loads the auth module while building, so it needs a secret and a URL. These are throwaway
# build-time values (a fresh random secret each build); the real ones come from deploy/.env at runtime.
# No database is needed or available during the build.
ENV NEXT_TELEMETRY_DISABLED=1
RUN BETTER_AUTH_SECRET="$(head -c 32 /dev/urandom | base64)" BETTER_AUTH_URL=http://localhost:3000 \
    npm run build -w @huddle/web

FROM node:22-slim AS web
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /app/apps/web/public ./apps/web/public
# Uploaded files live here; compose mounts a volume at this path.
# The standalone server runs from /app/apps/web and stores files in ./uploads there.
# The node user must own it; compose mounts the uploads volume at this path.
RUN mkdir -p /app/apps/web/uploads && chown node:node /app/apps/web/uploads
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

# ---------------------------------------------------------------- realtime
# Runtime-only installs skip package install scripts. None are needed (esbuild, used by tsx, works
# without its optional post-install check), and drizzle-kit's old esbuild copy would otherwise
# fail its version check against the newer binary that tsx brings.
FROM manifests AS realtime-deps
RUN npm ci --omit=dev --ignore-scripts -w @huddle/realtime

FROM node:22-slim AS realtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=realtime-deps /app/node_modules ./node_modules
COPY package.json ./
COPY packages/db packages/db
COPY packages/shared packages/shared
COPY apps/realtime apps/realtime
USER node
EXPOSE 4001
CMD ["node_modules/.bin/tsx", "apps/realtime/src/index.ts"]

# ---------------------------------------------------------------- migrate (one-shot)
FROM manifests AS migrate-deps
RUN npm ci --omit=dev --ignore-scripts -w @huddle/db

FROM node:22-slim AS migrate
ENV NODE_ENV=production
WORKDIR /app
COPY --from=migrate-deps /app/node_modules ./node_modules
COPY package.json ./
COPY packages/db packages/db
USER node
CMD ["node_modules/.bin/tsx", "packages/db/src/migrate.ts"]

# ---------------------------------------------------------------- monitor
FROM manifests AS monitor-deps
RUN npm ci --omit=dev --ignore-scripts -w @huddle/monitor

FROM node:22-slim AS monitor
ENV NODE_ENV=production
WORKDIR /app
COPY --from=monitor-deps /app/node_modules ./node_modules
COPY package.json ./
COPY apps/monitor apps/monitor
USER node
CMD ["node_modules/.bin/tsx", "apps/monitor/src/index.ts"]
