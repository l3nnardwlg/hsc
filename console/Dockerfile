# Stage 1 — Static Frontend Builder
FROM node:20-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# Stage 2 — Lightweight Static Runtime (Zero Node.js in production)
FROM nginx:1.27-alpine AS runtime

LABEL org.opencontainers.image.title="AGF HSC Web Console" \
      org.opencontainers.image.description="Self-hosted web console for AGF HSC" \
      org.opencontainers.image.source="https://github.com/l3nnardwlg/hsc" \
      org.opencontainers.image.licenses="MIT"

RUN rm -f /etc/nginx/conf.d/default.conf

COPY --from=builder /app/dist /usr/share/nginx/html
COPY docker/40-hsc-entrypoint.sh /docker-entrypoint.d/40-hsc-entrypoint.sh

# Normalize line endings so Windows checkouts work identically to Linux/macOS
RUN sed -i 's/\r$//' /docker-entrypoint.d/40-hsc-entrypoint.sh \
  && chmod +x /docker-entrypoint.d/40-hsc-entrypoint.sh

ENV HSC_CONSOLE_INTERNAL_PORT=8080 \
    HSC_API_BASE_URL=/api/v1 \
    HSC_WS_URL= \
    HSC_BACKEND_URL=

EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
