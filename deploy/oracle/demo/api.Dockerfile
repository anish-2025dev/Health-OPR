# DEMO ONLY (branch demo_for_oracle, never main): the whole client demo in one image, built the way
# the former Render demo was built: the API, the staff app (served at /) and the patient
# website (served at /patient/, built with VITE_BASE_PATH=/patient/). The API serves both websites
# itself (DEMO_SERVE_WEB=true, apps/api/src/demo/websites.js). Built by deploy/oracle/demo/docker-compose.yml.

# 1. Both websites. Public values only (they are baked into the browser bundle); never secrets.
FROM node:22-alpine AS web
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace apps/web --include-workspace-root=false
COPY apps/web ./apps/web
# The product list (plan M6f): vite.config.js reads it through scripts/products.js from the API
# catalog. Plain data, used only to build; none of it reaches the web stage's output.
COPY scripts/products.js ./scripts/
COPY apps/api/src ./apps/api/src
# The same values as render.yaml's VITE_* variables.
ARG VITE_API_BASE_URL=/api/v1
ARG VITE_PATIENT_PATH=/patient
ARG VITE_DEMO_MODE=true
ARG VITE_DEMO_HOSPITAL_CODE=sunrise
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL} \
    VITE_PATIENT_PATH=${VITE_PATIENT_PATH} \
    VITE_DEMO_MODE=${VITE_DEMO_MODE} \
    VITE_DEMO_HOSPITAL_CODE=${VITE_DEMO_HOSPITAL_CODE}
RUN npm run build --workspace apps/web \
 && VITE_BASE_PATH=/patient/ npm run build:patient --workspace apps/web

# 2. The API's production dependencies (as apps/api/Dockerfile).
FROM node:22-alpine AS deps
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace apps/api --include-workspace-root=false --omit=dev

# 3. Runtime: the API plus the two built websites next to it (apps/web/dist, apps/web/dist-patient).
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=deps /repo/node_modules ./node_modules
COPY apps/api ./apps/api
COPY --from=web /repo/apps/web/dist ./apps/web/dist
COPY --from=web /repo/apps/web/dist-patient ./apps/web/dist-patient
USER node
EXPOSE 4000
CMD ["node", "apps/api/src/server.js"]
