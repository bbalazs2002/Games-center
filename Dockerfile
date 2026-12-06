# Two-stage build — see docs/deployment-specifikacio.md §5 and
# docs/installer-kompatibilitas-specifikacio.md §3.3. The `build`
# stage needs every devDependency (tsc/vite/prisma generate); the `runtime`
# stage only needs production deps, since the server runs straight from
# source via tsx (same as `npm run server:dev`, no separate server-build
# step) — this is why `tsx`/`prisma` live in "dependencies", not
# "devDependencies", in package.json.

FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
# No build-time configuration: the sub-path (BASE_PATH) and the enabled games (ENABLED_GAMES)
# are runtime env vars the server injects into index.html — see
# docs/installer-kompatibilitas-specifikacio.md §3.1 — so ONE image fits every installation.
RUN npx prisma generate
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
# Baked in by the release build (`--build-arg APP_VERSION=1.2.3`): /api/health reports it and the
# installer compares it with the release it just started. The compose file's APP_VERSION only
# selects the image tag, it never reaches the container's environment.
ARG APP_VERSION=unknown
ENV APP_VERSION=$APP_VERSION

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Prisma's generated client is written into node_modules/@prisma/client and
# node_modules/.prisma by `prisma generate` in the build stage — `npm ci
# --omit=dev` above reinstalls node_modules from scratch, wiping that, so it
# has to be copied back in explicitly rather than regenerated again here.
COPY --from=build /app/node_modules/.prisma /app/node_modules/.prisma
COPY --from=build /app/dist ./dist
COPY src/server ./src/server
COPY src/shared ./src/shared
COPY prisma ./prisma
COPY public ./public
# `tsx` resolves the `@client`/`@server`/`@shared` path aliases (see
# tsconfig.json's `paths`) by reading the nearest tsconfig.json at runtime —
# it does its own resolution pass independent of `tsc`, so this has to be
# present even though nothing here type-checks in the runtime stage. Without
# it, every `@shared/...` import in src/server throws "Cannot find package"
# the moment the container starts. `@client/*` stays defined-but-unreachable
# here since src/client is never copied into this stage — fine, no
# src/server file imports from it.
COPY tsconfig.json ./

EXPOSE 2567
# `prisma migrate deploy` runs on every container start (idempotent — a
# no-op if the schema is already current), not as a separate CI/deploy step,
# so the schema is always current regardless of how the container gets
# (re)started — see docs/deployment-specifikacio.md §7.1. `prisma db seed`
# (prisma/seed.ts, itself just an idempotent `upsert`) runs right after for
# the same reason — real production bug (2026-07-30): the seed step was
# never part of the deploy/startup path at all, so the live database never
# got its `FAMILY2026` InviteCode row, and every AI-opponent creation
# (`ensureAiUser`'s own `user.upsert`, needed by ANY game's multiplayer AI
# opponent, first hit for real by Ramses) failed on the `users_inviteCode_fkey`
# foreign key.
CMD ["sh", "-c", "npx prisma migrate deploy && npx prisma db seed && npx tsx src/server/index.ts"]
