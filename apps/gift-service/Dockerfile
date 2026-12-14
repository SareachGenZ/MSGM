FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN corepack enable

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages ./packages
COPY apps/gift-service ./apps/gift-service
RUN pnpm install --frozen-lockfile --filter @wgms/gift-service...
RUN pnpm --filter @wgms/gift-service db:generate
RUN pnpm --filter @wgms/gift-service... run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/apps/gift-service/dist ./apps/gift-service/dist
COPY --from=build /app/apps/gift-service/generated ./apps/gift-service/generated
COPY --from=build /app/apps/gift-service/node_modules ./apps/gift-service/node_modules
COPY --from=build /app/packages/contracts ./packages/contracts
COPY --from=build /app/packages/authz ./packages/authz
COPY --from=build /app/packages/observability ./packages/observability
COPY --from=build /app/packages/validation ./packages/validation
COPY --from=build /app/apps/gift-service/package.json ./apps/gift-service/package.json
COPY --from=build /app/node_modules ./node_modules
WORKDIR /app/apps/gift-service
EXPOSE 4006
CMD ["node", "dist/main.js"]
