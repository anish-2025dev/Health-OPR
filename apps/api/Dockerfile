# Production-style image for the API. Build from the repository root:
#   docker build -f apps/api/Dockerfile -t healthos-api .
FROM node:22-alpine AS deps
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace apps/api --include-workspace-root=false --omit=dev

FROM node:22-alpine
# Security fixes for the OS packages, and no npm/npx/corepack at runtime: the API, migrations and the
# health check only run `node`, and the npm bundled in the base image carries its own vulnerable
# dependencies (Trivy image scan, QA Q3).
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=deps /repo/node_modules ./node_modules
COPY apps/api ./apps/api
USER node
EXPOSE 4000
CMD ["node", "apps/api/src/server.js"]
