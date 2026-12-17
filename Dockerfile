# TigerCloud Panel + Local Node Daemon — Production Docker Image
# Built for Docker-supported Linux VPS deployments with host Docker socket access.

FROM node:20-bookworm-slim AS builder

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json .npmrc ./
COPY package-lock.json* ./
RUN npm install --legacy-peer-deps

COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
COPY server.ts ./
COPY server ./server
RUN npm run build
RUN npm prune --omit=dev --legacy-peer-deps


FROM node:20-bookworm-slim AS runtime

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    openssl \
    openssh-client \
    tar \
    gzip \
    unzip \
    procps \
    tini \
  && rm -rf /var/lib/apt/lists/* \
  && npm install -g tsx@^4.21.0 \
  && npm cache clean --force

COPY package.json .npmrc ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY server.ts tsconfig.json ecosystem.config.cjs ecosystem.config.js ./
COPY server ./server

RUN mkdir -p /app/node_modules/.bin /var/lib/tigercloud/data /var/lib/tigercloud/volumes /var/lib/tigercloud/backups \
  && ln -sf "$(command -v tsx)" /app/node_modules/.bin/tsx

ENV NODE_ENV=production \
    MODE=both \
    PORT=3000 \
    DAEMON_PORT=1020 \
    AUTO_LOCAL_NODE=true \
    DATA_ROOT=/var/lib/tigercloud/data \
    SERVERS_DIR=/var/lib/tigercloud/volumes \
    BACKUPS_DIR=/var/lib/tigercloud/backups \
    VOLUMES_DIR=/var/lib/tigercloud/volumes \
    DATABASE_PATH=/var/lib/tigercloud/data/tigercloud.sqlite \
    DOCKER_SOCKET=/var/run/docker.sock

EXPOSE 3000 1020

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT:-3000}/api/health" || exit 1

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["npm", "start"]
