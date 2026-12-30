# syntax=docker/dockerfile:1

# ---------- API ----------
FROM --platform=$BUILDPLATFORM golang:1.26.12-alpine AS api-build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY apps/api ./apps/api
ARG TARGETOS TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
    go build -trimpath -ldflags="-s -w" -o /out/api ./apps/api/cmd/api
# The runtime image has no shell, so the data directory is prepared here.
RUN mkdir /out/data

FROM gcr.io/distroless/static-debian12:nonroot AS api
LABEL org.opencontainers.image.source=https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup \
      org.opencontainers.image.licenses=MIT
COPY --from=api-build /out/api /api
COPY --from=api-build --chown=nonroot:nonroot /out/data /data
VOLUME /data
# Without Docker Compose, the default path would be outside the volume.
ENV DATABASE_URL=file:/data/padron.db
# Building the RUC index spills hundreds of MB to temporary files. Keep them on
# the volume: Docker Compose mounts /tmp in memory.
ENV SQLITE_TMPDIR=/data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["/api", "healthcheck"]
ENTRYPOINT ["/api"]

# ---------- MCP ----------
FROM --platform=$BUILDPLATFORM oven/bun:1.4.2-alpine AS mcp-build
WORKDIR /src
COPY package.json bun.lock bunfig.toml tsconfig.base.json ./
COPY apps/mcp/package.json ./apps/mcp/
COPY sdks/typescript/package.json ./sdks/typescript/
# --ignore-scripts skips the root "prepare" script: husky needs a git checkout.
RUN bun install --frozen-lockfile --ignore-scripts
COPY apps/mcp ./apps/mcp
COPY sdks/typescript ./sdks/typescript
RUN bun run build

FROM oven/bun:1.4.2-alpine AS mcp
LABEL org.opencontainers.image.source=https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup \
      org.opencontainers.image.licenses=MIT
ENV NODE_ENV=production
WORKDIR /app
COPY --from=mcp-build /src/apps/mcp/dist/index.js ./index.js
USER bun
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["bun", "-e", "process.exit((await fetch(`http://127.0.0.1:${process.env.PORT ?? 3000}/healthz`)).ok ? 0 : 1)"]
CMD ["bun", "index.js"]

# ---------- Web ----------
FROM --platform=$BUILDPLATFORM oven/bun:1.4.2-alpine AS web-build
WORKDIR /src
COPY package.json bun.lock bunfig.toml tsconfig.base.json ./
COPY apps/web/package.json ./apps/web/
COPY packages/auth/package.json ./packages/auth/
COPY packages/i18n/package.json ./packages/i18n/
COPY packages/ui/package.json ./packages/ui/
COPY sdks/typescript/package.json ./sdks/typescript/
RUN bun install --frozen-lockfile --ignore-scripts
COPY apps/web ./apps/web
COPY packages ./packages
COPY sdks/typescript ./sdks/typescript
ENV NEXT_TELEMETRY_DISABLED=1
# The build needs no variables: the platform reads them when it starts.
RUN bun run --cwd sdks/typescript build && bun run --cwd apps/web build
# Next.js adds sharp, which is native and only optimises images. Without it, the result has no
# native code, so the same files work on every platform.
RUN cd apps/web/.next/standalone/node_modules && rm -rf sharp @img
# The runtime image has no shell, so the data directory is prepared here.
RUN mkdir /data

FROM gcr.io/distroless/nodejs24-debian12:nonroot AS web
LABEL org.opencontainers.image.source=https://github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup \
      org.opencontainers.image.licenses=MIT
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
# Docker sets HOSTNAME to the ID of the container, and the server would listen only there.
ENV HOSTNAME=0.0.0.0 PORT=3001
ENV WEB_DATABASE_URL=file:/data/web.db
WORKDIR /app
COPY --from=web-build /src/apps/web/.next/standalone ./
COPY --from=web-build /src/apps/web/.next/static ./apps/web/.next/static
COPY --from=web-build --chown=nonroot:nonroot /data /data
VOLUME /data
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["/nodejs/bin/node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/sign-in?lang=en`).then(({ ok }) => process.exit(ok ? 0 : 1), () => process.exit(1))"]
CMD ["apps/web/server.js"]
