# Production image for Coolify. Replaces the nixpacks build pack (2026-10-22),
# whose pinned nixpkgs only offered Node 22.11.0 (CVE-2026-111497).
# node:22-bookworm-slim floats on patched Node 22 releases: a forced Coolify
# redeploy picks up future security fixes. Mirrors the old nixpacks plan:
# root user, /app, npm ci, standalone build, same start command.
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ pkg-config curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
RUN npm ci --include=dev

# Coolify passes these as build args; nixpacks exposed them during the build.
ARG COCKPIT_API_KEY COCKPIT_PASSWORD DEVSERVER_FS_URL ENERGY_BRIDGE_KEY ENERGY_BRIDGE_URL \
    FITBIT_CLIENT_ID FITBIT_CLIENT_SECRET FITBIT_REDIRECT_URI FS_ACCESS_KEY HOME_BRIDGE_KEY \
    HOME_BRIDGE_URL OFFICE_API_KEY UMAMI_PASSWORD UMAMI_URL UMAMI_USER \
    VENTILATION_BRIDGE_KEY VENTILATION_BRIDGE_URL

COPY . .
RUN npm run build \
 && cp -r public .next/standalone/public \
 && cp -r .next/static .next/standalone/.next/static

ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
EXPOSE 3000
CMD ["node", ".next/standalone/server.js"]
