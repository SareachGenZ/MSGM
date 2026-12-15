FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN corepack enable

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages ./packages
COPY apps/collection-service ./apps/collection-service
RUN pnpm install --frozen-lockfile --filter @wgms/collection-service...
RUN pnpm --filter @wgms/collection-service db:generate
RUN pnpm --filter @wgms/collection-service... run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/apps/collection-service/dist ./apps/collection-service/dist
COPY --from=build /app/apps/collection-service/generated ./apps/collection-service/generated
COPY --from=build /app/apps/collection-service/node_modules ./apps/collection-service/node_modules
COPY --from=build /app/packages/observability ./packages/observability
COPY --from=build /app/packages/contracts ./packages/contracts
COPY --from=build /app/packages/validation ./packages/validation
COPY --from=build /app/packages/authz ./packages/authz
COPY --from=build /app/apps/collection-service/package.json ./apps/collection-service/package.json
COPY --from=build /app/node_modules ./node_modules
WORKDIR /app/apps/collection-service
EXPOSE 4007
CMD ["node", "dist/main.js"]
