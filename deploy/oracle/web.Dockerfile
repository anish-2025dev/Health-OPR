# Staff app + patient website served by Caddy (automatic HTTPS). Built by deploy/oracle/docker-compose.yml.
FROM node:22-alpine AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace apps/web --include-workspace-root=false
COPY apps/web ./apps/web
# Public values only (they are baked into the browser bundle). Never pass secrets here.
ARG VITE_PATIENT_SITE_URL
ARG VITE_ENV_LABEL=
ENV VITE_API_BASE_URL=/api/v1 \
    VITE_PATIENT_SITE_URL=${VITE_PATIENT_SITE_URL} \
    VITE_ENV_LABEL=${VITE_ENV_LABEL}
RUN npm run build --workspace apps/web \
 && npm run build:patient --workspace apps/web

FROM caddy:2.8-alpine
COPY deploy/oracle/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv/staff
COPY --from=build /repo/apps/web/dist-patient /srv/patient
