FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages ./packages
COPY apps/notification-service ./apps/notification-service
RUN pnpm install --frozen-lockfile --filter @wgms/notification-service...
RUN pnpm --filter @wgms/notification-service db:generate
RUN pnpm --filter @wgms/notification-service... build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/apps/notification-service/dist ./apps/notification-service/dist
COPY --from=build /app/apps/notification-service/package.json ./apps/notification-service/package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/notification-service/node_modules ./apps/notification-service/node_modules
COPY --from=build /app/apps/notification-service/generated ./apps/notification-service/generated
WORKDIR /app/apps/notification-service
EXPOSE 4009
CMD ["node", "dist/main.js"]
