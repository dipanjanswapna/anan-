# ANAN production images. Build one target at a time:
#   docker build --target api .
#   docker build --target web .
# Both images carry the pnpm workspace, so the API can run reviewed
# migrations and the web app can reach it over the internal network.

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV NEXT_TELEMETRY_DISABLED=1
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@10.0.0 --activate
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY apps/api/prisma ./apps/api/prisma
RUN pnpm install --frozen-lockfile
COPY . .

FROM base AS api-build
RUN pnpm --filter @anan/api prisma:generate \
  && pnpm --filter @anan/api build

FROM base AS api
ENV NODE_ENV=production
COPY --from=api-build /app/apps/api/dist ./apps/api/dist
COPY --from=api-build /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=api-build /app/node_modules ./node_modules
WORKDIR /app/apps/api
EXPOSE 4000
# Migrations are NOT run here. Run the one-shot `migrate` service from
# docker-compose.prod.yml first, so API replicas never race to migrate.
CMD ["node", "dist/main.js"]

FROM base AS web-build
ARG NEXT_PUBLIC_SITE_URL=https://anan.com
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
RUN pnpm --filter @anan/web build

FROM base AS web
ENV NODE_ENV=production
COPY --from=web-build /app/apps/web/.next ./apps/web/.next
COPY --from=web-build /app/apps/web/public ./apps/web/public
COPY --from=web-build /app/apps/web/node_modules ./apps/web/node_modules
COPY --from=web-build /app/node_modules ./node_modules
COPY --from=web-build /app/apps/web/package.json ./apps/web/package.json
COPY --from=web-build /app/apps/web/next.config.ts ./apps/web/next.config.ts
WORKDIR /app/apps/web
EXPOSE 3000
CMD ["./node_modules/.bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
