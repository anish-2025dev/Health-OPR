# Builds the static web bundle and serves it with nginx as a non-root user, on port 8080. Not used by
# the Oracle deployment (which uses deploy/oracle/web.Dockerfile). Build
# from the repository root:
#   docker build -f apps/web/Dockerfile --build-arg VITE_API_BASE_URL=https://api.example.com/api/v1 -t healthos-web .
#   docker run -p 8080:8080 healthos-web
FROM node:22-alpine AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace apps/web --include-workspace-root=false
COPY apps/web ./apps/web
# The product list (plan M6f): vite.config.js reads it through scripts/products.js from the API
# catalog. Plain data, used only to build; none of it reaches the final image.
COPY scripts/products.js ./scripts/
COPY apps/api/src ./apps/api/src
ARG VITE_API_BASE_URL
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
RUN npm run build --workspace apps/web

# The unprivileged nginx image runs as user nginx (uid 101) and listens on 8080 (Trivy DS-0002).
FROM nginxinc/nginx-unprivileged:1.31-alpine
USER 0
RUN apk upgrade --no-cache
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
USER 101
EXPOSE 8080
