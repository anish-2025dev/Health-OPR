# Staff app + patient website served by Caddy (automatic HTTPS). Built by deploy/oracle/docker-compose.yml.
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
# Public values only (they are baked into the browser bundle). Never pass secrets here.
ARG VITE_PATIENT_SITE_URL
ARG VITE_ENV_LABEL=
ENV VITE_API_BASE_URL=/api/v1 \
    VITE_PATIENT_SITE_URL=${VITE_PATIENT_SITE_URL} \
    VITE_ENV_LABEL=${VITE_ENV_LABEL}
RUN npm run build --workspace apps/web \
 && npm run build:patient --workspace apps/web

FROM caddy:2.11-alpine
# Run Caddy as an unprivileged user (Trivy DS-0002). Ports 80/443 still work: the image's caddy binary
# has cap_net_bind_service, and Docker lets containers bind low ports. Certificates live in /data and
# /config, owned by this user so that new named volumes copy that ownership; update.sh and rollback.sh
# re-apply it before each start (web_volumes_owner in scripts/lib.sh). The uid is fixed for that reason.
RUN apk upgrade --no-cache \
 && addgroup -S -g 10001 caddy && adduser -S -D -H -u 10001 -G caddy -s /sbin/nologin caddy \
 && mkdir -p /data/caddy /config/caddy \
 && chown -R caddy:caddy /data /config
COPY deploy/oracle/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv/staff
COPY --from=build /repo/apps/web/dist-patient /srv/patient
USER caddy
