# syntax=docker/dockerfile:1
# Multi-Arch (linux/amd64, linux/arm64 für Raspberry Pi 5). Basis ist das offizielle Playwright-Image,
# damit Chromium für den PDF-Export (ab Phase 2) bereitsteht. Die Version muss zur npm-Abhängigkeit
# `playwright` passen, sobald diese hinzukommt.
ARG PLAYWRIGHT_VERSION=1.66.0
ARG PNPM_VERSION=10.33.2

FROM mcr.microsoft.com/playwright:v${PLAYWRIGHT_VERSION}-noble AS build
ARG PNPM_VERSION
RUN npm install -g pnpm@${PNPM_VERSION}
WORKDIR /repo

# Erst nur die Manifeste kopieren, damit der Install-Schritt gecacht wird.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/core/package.json packages/core/
COPY packages/render/package.json packages/render/
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY fixtures/package.json fixtures/
RUN pnpm install --frozen-lockfile --filter "@tvb/server..." --filter "@tvb/web..."

COPY . .
RUN pnpm build \
 && pnpm --filter @tvb/server deploy --prod --legacy /out/server \
 && cp -r apps/server/dist /out/server/dist \
 && cp -r apps/web/dist /out/web

FROM mcr.microsoft.com/playwright:v${PLAYWRIGHT_VERSION}-noble
ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/data \
    BOOKS_DIR=/books \
    CACHE_DIR=/cache \
    WEB_DIST_DIR=/app/web
WORKDIR /app
COPY --from=build /out/server /app/server
COPY --from=build /out/web /app/web
RUN mkdir -p /books /cache
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server/dist/main.js"]
