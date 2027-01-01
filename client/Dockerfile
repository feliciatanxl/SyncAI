# syntax=docker/dockerfile:1

FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

# Only public VITE_* variables are exposed at build time (never server credentials).
ARG VITE_ENTRA_CLIENT_ID
ARG VITE_ENTRA_TENANT_ID
ARG VITE_ENTRA_REDIRECT_URI
ARG VITE_API_BASE_URL=/api
ARG VITE_API_SCOPE
ARG VITE_CASE_DATA

ENV VITE_ENTRA_CLIENT_ID=${VITE_ENTRA_CLIENT_ID} \
    VITE_ENTRA_TENANT_ID=${VITE_ENTRA_TENANT_ID} \
    VITE_ENTRA_REDIRECT_URI=${VITE_ENTRA_REDIRECT_URI} \
    VITE_API_BASE_URL=${VITE_API_BASE_URL:-/api} \
    VITE_API_SCOPE=${VITE_API_SCOPE} \
    VITE_CASE_DATA=${VITE_CASE_DATA}

COPY index.html vite.config.js ./
COPY public ./public
COPY src ./src

RUN npm run build

FROM caddy:2-alpine AS runtime

COPY --from=builder /app/dist /srv
COPY Caddyfile /etc/caddy/Caddyfile

RUN PORT=8080 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile

EXPOSE 8080

CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
