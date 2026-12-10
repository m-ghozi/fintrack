# Fintrack API (NestJS + Prisma) — production image
#
# Build context: repository root (.) because npm workspaces hoist deps.
# Dockerfile path: backend/Dockerfile

FROM node:22-bookworm-slim AS build
WORKDIR /app

# Prisma engines need OpenSSL at build and runtime.
RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
RUN npm ci

COPY backend ./backend

# Generate the Prisma client, then compile NestJS to backend/dist.
RUN npm run prisma:generate -w backend \
  && npm run build -w backend

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production

RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

# Full node_modules keeps the Prisma CLI available for `migrate deploy`
# (optional entrypoint). Generated client lives in node_modules/.prisma.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/backend/dist ./backend/dist
COPY --from=build /app/backend/prisma ./backend/prisma
COPY package.json ./
COPY backend/package.json ./backend/package.json

# The app reads configuration from environment variables (Dokploy).
# All three DATABASE_URL / APP_DATABASE_URL / AUTH_DATABASE_URL must be set
# when NODE_ENV=production or src/env.ts refuses to boot.
EXPOSE 3001
CMD ["node", "backend/dist/main.js"]
