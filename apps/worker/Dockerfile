# @vps/worker for Dokploy. Build from the repo root: docker build -f apps/worker/Dockerfile .
# Node 24 runs the TypeScript sources directly (type stripping), so there is no build step.
FROM node:24-slim
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NODE_ENV=production
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/worker/package.json apps/worker/
COPY packages/db/package.json packages/db/
COPY packages/types/package.json packages/types/
COPY packages/templates/package.json packages/templates/
RUN pnpm install --frozen-lockfile --prod --filter @vps/worker... && rm -rf /pnpm/store
COPY packages/db packages/db
COPY packages/types packages/types
COPY packages/templates packages/templates
COPY apps/worker apps/worker
USER node
WORKDIR /repo/apps/worker
CMD ["node", "src/main.ts"]
