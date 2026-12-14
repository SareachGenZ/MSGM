FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN corepack enable

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages ./packages
COPY apps/guest-service ./apps/guest-service
RUN pnpm install --frozen-lockfile --filter @wgms/guest-service...
RUN pnpm --filter @wgms/guest-service db:generate
RUN pnpm --filter @wgms/guest-service... run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/apps/guest-service/dist ./apps/guest-service/dist
COPY --from=build /app/apps/guest-service/generated ./apps/guest-service/generated
COPY --from=build /app/apps/guest-service/node_modules ./apps/guest-service/node_modules
COPY --from=build /app/apps/guest-service/package.json ./apps/guest-service/package.json
COPY --from=build /app/packages/authz ./packages/authz
COPY --from=build /app/packages/contracts ./packages/contracts
COPY --from=build /app/packages/validation ./packages/validation
COPY --from=build /app/node_modules ./node_modules
WORKDIR /app/apps/guest-service
EXPOSE 4004
CMD ["node", "dist/main.js"]
