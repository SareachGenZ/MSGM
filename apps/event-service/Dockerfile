FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN corepack enable

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages ./packages
COPY apps/event-service ./apps/event-service
RUN pnpm install --frozen-lockfile --filter @wgms/event-service...
RUN pnpm --filter @wgms/event-service db:generate
RUN pnpm --filter @wgms/event-service... run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/apps/event-service/dist ./apps/event-service/dist
COPY --from=build /app/apps/event-service/generated ./apps/event-service/generated
COPY --from=build /app/apps/event-service/node_modules ./apps/event-service/node_modules
COPY --from=build /app/apps/event-service/package.json ./apps/event-service/package.json
COPY --from=build /app/packages/authz ./packages/authz
COPY --from=build /app/node_modules ./node_modules
WORKDIR /app/apps/event-service
EXPOSE 4003
CMD ["node", "dist/main.js"]
