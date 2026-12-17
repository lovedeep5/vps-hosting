# @vps/api for Dokploy. Build from the repo root: docker build -f apps/api/Dockerfile .
# Node 24 runs the TypeScript sources directly (type stripping), so there is no build step.
# The agent that runs on customer servers is built here too, and served to them at /agent/binary.
FROM golang:1.25-alpine AS agent
WORKDIR /agent
COPY agent ./
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o /vps-agent .

FROM node:24-slim
ENV AGENT_BINARY=/repo/vps-agent
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NODE_ENV=production
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY packages/db/package.json packages/db/
COPY packages/types/package.json packages/types/
COPY packages/templates/package.json packages/templates/
RUN pnpm install --frozen-lockfile --prod --filter @vps/api... && rm -rf /pnpm/store
COPY packages/db packages/db
COPY packages/types packages/types
COPY packages/templates packages/templates
COPY apps/api apps/api
COPY --from=agent /vps-agent /repo/vps-agent
USER node
WORKDIR /repo/apps/api
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:4000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/main.ts"]
