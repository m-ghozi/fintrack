# Fintrack web (Vite static build) — production image
#
# Build context: repository root (.)
# VITE_API_URL is baked into the bundle at build time, so pass it as a
# Docker build argument from Dokploy (Environment > Build Time Arguments).

FROM node:22-bookworm-slim AS build
WORKDIR /app

# Root lockfile + workspace manifests (npm workspaces includes backend/)
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
RUN npm ci

# Only the frontend sources; backend is not needed for `vite build`.
COPY index.html vite.config.ts tsconfig.json metadata.json ./
COPY src ./src
COPY public ./public
COPY scripts ./scripts

# Fail loudly instead of silently falling back to localhost:3001 in the
# bundle when Dokploy forgets to pass the build-time argument.
ARG VITE_API_URL
RUN test -n "$VITE_API_URL" || (echo "FATAL: VITE_API_URL build arg is required (e.g. https://api.example.com/api/v1)" >&2; exit 1)
RUN echo "Building with VITE_API_URL=$VITE_API_URL"
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

FROM nginx:1.27-alpine AS runtime
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
