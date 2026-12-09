# syntax=docker/dockerfile:1
# Dev toolchain for the Laravel Go API: Go 1.27 + Node 26 + Laravel CLI + psql.
# Used to (1) generate the app once with `make api-new` and (2) run it in dev with hot reload.
# The production image lives in api/Dockerfile (added after the app is generated).

FROM node:26-bookworm-slim AS node

FROM golang:1.27-bookworm AS dev
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx

RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-client ca-certificates curl unzip xz-utils \
 && rm -rf /var/lib/apt/lists/*

# Official installer (https://laravel.com/go/docs/installation). It may install into
# ~/.laravel/bin or ~/.local/bin, so link whatever it installed onto the PATH.
RUN curl -fsSL https://laravel.com/install.sh | sh \
 && bin="$(command -v laravel || find /root -maxdepth 4 -type f -name laravel -perm -u+x | head -n1)" \
 && test -n "$bin" && ln -sf "$bin" /usr/local/bin/laravel \
 && laravel --version

WORKDIR /app
EXPOSE 8000
