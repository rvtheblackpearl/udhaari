# syntax=docker/dockerfile:1

# ---------- dev: ng serve with hot reload (source is bind-mounted) ----------
FROM node:26-alpine AS dev
WORKDIR /app
ENV NG_CLI_ANALYTICS=false
EXPOSE 4200
# node_modules lives in a named volume; install on start if package-lock changed.
CMD ["sh", "-c", "npm ci --no-audit --no-fund && npx ng serve --host 0.0.0.0 --port 4200 --poll 1000"]

# ---------- build: production bundle ----------
FROM node:26-alpine AS build
WORKDIR /app
ENV NG_CLI_ANALYTICS=false
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# ---------- prod: nginx serves the SPA and proxies /api ----------
FROM nginx:alpine AS prod
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist/udhaari-web/browser /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/healthz || exit 1
