FROM oven/bun:1.3.0 AS bun

FROM node:22-bookworm-slim AS workspace
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /workspace
RUN chown node:node /workspace
USER node
COPY --chown=node:node package.json bun.lock ./
COPY --chown=node:node apps/api/package.json ./apps/api/package.json
COPY --chown=node:node apps/mobile/package.json ./apps/mobile/package.json
RUN bun install --frozen-lockfile

FROM workspace AS api
USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
USER node
COPY --chown=node:node apps/api ./apps/api
WORKDIR /workspace/apps/api
RUN bun x --no-install prisma generate --config prisma7.config.ts
EXPOSE 8000
CMD ["bun", "src/index.ts"]

FROM workspace AS mobile
COPY --chown=node:node apps/mobile ./apps/mobile
WORKDIR /workspace/apps/mobile
EXPOSE 8081
CMD ["bun", "run", "start", "--lan", "--port", "8081"]
