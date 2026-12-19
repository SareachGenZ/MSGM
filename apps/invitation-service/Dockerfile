FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages ./packages
COPY apps/invitation-service ./apps/invitation-service
RUN pnpm install --frozen-lockfile --filter @wgms/invitation-service...
RUN pnpm --filter @wgms/invitation-service db:generate
RUN pnpm --filter @wgms/invitation-service... build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/apps/invitation-service/dist ./apps/invitation-service/dist
COPY --from=build /app/apps/invitation-service/package.json ./apps/invitation-service/package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/invitation-service/node_modules ./apps/invitation-service/node_modules
COPY --from=build /app/apps/invitation-service/generated ./apps/invitation-service/generated
WORKDIR /app/apps/invitation-service
EXPOSE 4005
CMD ["node", "dist/main.js"]
