FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages ./packages
COPY apps/file-service ./apps/file-service
RUN pnpm install --frozen-lockfile --filter @wgms/file-service...
RUN pnpm --filter @wgms/file-service db:generate
RUN pnpm --filter @wgms/file-service... build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/apps/file-service/dist ./apps/file-service/dist
COPY --from=build /app/apps/file-service/package.json ./apps/file-service/package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/file-service/node_modules ./apps/file-service/node_modules
COPY --from=build /app/apps/file-service/generated ./apps/file-service/generated
WORKDIR /app/apps/file-service
EXPOSE 4010
CMD ["node", "dist/main.js"]
