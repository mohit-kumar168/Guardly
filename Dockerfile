FROM oven/bun:1.3.0 AS bun

FROM node:22-bookworm-slim AS workspace
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /workspace
RUN chown node:node /workspace
USER node
COPY --chown=node:node package.json bun.lock ./
COPY --chown=node:node apps/api/package.json ./apps/api/package.json
COPY --chown=node:node apps/mobile/package.json ./apps/mobile/package.json
COPY --chown=node:node apps/child-mobile/package.json ./apps/child-mobile/package.json
COPY --chown=node:node apps/browser-extension/package.json ./apps/browser-extension/package.json
COPY --chown=node:node apps/dashboard/package.json ./apps/dashboard/package.json
RUN bun install --frozen-lockfile

FROM workspace AS api-build
USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
USER node
COPY --chown=node:node apps/api ./apps/api
WORKDIR /workspace/apps/api
RUN bun x --no-install prisma generate --config prisma7.config.ts

FROM workspace AS api-dependencies
RUN rm -rf node_modules apps/*/node_modules \
    && bun install --frozen-lockfile --production --filter @guardly/api

FROM node:22-bookworm-slim AS runtime
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
USER node

FROM runtime AS api
WORKDIR /workspace/apps/api
COPY --from=api-build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=api-dependencies /workspace/node_modules /workspace/node_modules
COPY --from=api-dependencies /workspace/apps/api /workspace/apps/api
COPY --from=api-build /workspace/apps/api/src /workspace/apps/api/src
EXPOSE 8000
CMD ["bun", "src/index.ts"]

FROM workspace AS mobile
COPY --chown=node:node apps/mobile ./apps/mobile
WORKDIR /workspace/apps/mobile
EXPOSE 8081
CMD ["bun", "run", "start", "--lan", "--port", "8081"]


FROM workspace AS dashboard-build
COPY --chown=node:node apps/dashboard ./apps/dashboard
WORKDIR /workspace/apps/dashboard
RUN bun run build

FROM runtime AS dashboard
ENV NODE_ENV=production
EXPOSE 3000
WORKDIR /workspace/apps/dashboard/dist
COPY --from=dashboard-build /workspace/apps/dashboard/dist ./
CMD ["bun", "server.js"]
