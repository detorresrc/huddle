# syntax=docker/dockerfile:1
# Build from the repo root:  docker build -f deploy/Dockerfile --target <web|realtime|migrate> .

FROM node:22-slim AS base
WORKDIR /app

# Workspace manifests only, so dependency layers are cached until package files change.
FROM base AS manifests
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/realtime/package.json apps/realtime/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/

# ---------------------------------------------------------------- web
FROM manifests AS build
RUN npm ci
COPY . .
# The secret is only a placeholder so Next can load the auth module while building.
# It is not part of the runtime image; the real value comes from the environment.
ENV NEXT_TELEMETRY_DISABLED=1 BETTER_AUTH_SECRET=build-time-placeholder
RUN npm run build -w @huddle/web

FROM node:22-slim AS web
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /app/apps/web/public ./apps/web/public
# Uploaded files live here; compose mounts a volume at this path.
RUN mkdir -p /app/uploads && chown node:node /app/uploads
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

# ---------------------------------------------------------------- realtime
FROM manifests AS realtime-deps
RUN npm ci --omit=dev -w @huddle/realtime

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
RUN npm ci --omit=dev -w @huddle/db

FROM node:22-slim AS migrate
ENV NODE_ENV=production
WORKDIR /app
COPY --from=migrate-deps /app/node_modules ./node_modules
COPY package.json ./
COPY packages/db packages/db
USER node
CMD ["node_modules/.bin/tsx", "packages/db/src/migrate.ts"]
