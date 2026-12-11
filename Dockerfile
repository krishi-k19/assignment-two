# syntax=docker/dockerfile:1

# Final image ships everything needed at runtime: the standalone Next.js
# server, the Prisma client, the schema + checked-in migrations, the demo
# seed, and the JSON importer — so `prisma migrate deploy`, `prisma db
# seed`, and `npm run db:import-json` all work inside the container.
# Private JSON is NOT in the image (data/ is dockerignored); it is copied
# into a temp dir at import time.

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# The postinstall script runs `prisma generate`, so the schema must be
# present before npm ci. (The full prisma/ dir — migrations + seed — is
# copied later with the rest of the source.)
COPY prisma/schema.prisma ./prisma/schema.prisma
RUN npm ci

FROM deps AS build
WORKDIR /app
COPY . .
# public/ is tracked in git (robots.txt), but the runner stage copies it
# unconditionally — make sure the directory exists even in a checkout
# where it is empty or absent, or the COPY below would fail.
RUN mkdir -p public
ENV NEXT_TELEMETRY_DISABLED=1
# next.config.mjs turns on output: "standalone" only when this is set, so
# host-side `next build` / `next start` workflows stay unchanged.
ENV NEXT_BUILD_STANDALONE=1
RUN npx prisma generate
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN addgroup -S app && adduser -S app -G app
# The standalone bundle ships server.js + a pruned node_modules; overlay
# the full dependency tree so the Prisma CLI (migrate deploy / db seed)
# and the JSON importer work inside the container.
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
COPY --from=build --chown=app:app /app/node_modules ./node_modules
# Prisma schema + checked-in migrations + seed + importer at runtime.
COPY --from=build --chown=app:app /app/prisma ./prisma
COPY --from=build --chown=app:app /app/scripts ./scripts
COPY --from=build --chown=app:app /app/package.json ./package.json
USER app
EXPOSE 3000
CMD ["sh", "-c", "npx prisma migrate deploy && node server.js"]
