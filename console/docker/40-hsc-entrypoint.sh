#!/bin/sh
set -eu

PORT="${HSC_CONSOLE_INTERNAL_PORT:-8080}"
API_BASE_URL="${HSC_API_BASE_URL:-/api/v1}"
WS_URL="${HSC_WS_URL:-}"
ENABLE_FIXTURES="${HSC_ENABLE_FIXTURES:-false}"
BACKEND_URL="${HSC_BACKEND_URL:-}"

if [ "$ENABLE_FIXTURES" = "true" ] || [ "$ENABLE_FIXTURES" = "1" ]; then
  FIXTURES_BOOL="true"
else
  FIXTURES_BOOL="false"
fi

# 1. Emit runtime configuration consumed by index.html without rebuilding static assets
cat <<EOF > /usr/share/nginx/html/runtime-config.js
window.__HSC_RUNTIME_CONFIG__ = {
  apiBaseUrl: "${API_BASE_URL}",
  wsBaseUrl: "${WS_URL}",
  enableFixtures: ${FIXTURES_BOOL}
};
EOF

# 2. Configure /api/v1 REST + Brain Sync WebSocket proxy when HSC_BACKEND_URL is set,
#    or return a truthful JSON 503 status when running standalone without a backend container.
if [ -n "$BACKEND_URL" ]; then
  CLEAN_BACKEND=$(printf '%s' "$BACKEND_URL" | sed 's:/*$::')
  API_BLOCK=$(cat <<EOF
  location /api/v1/sync {
    proxy_pass ${CLEAN_BACKEND}/api/v1/sync;
    proxy_http_version 1.1;
    proxy_set_header Upgrade \$http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
  }

  location /api/v1/ {
    proxy_pass ${CLEAN_BACKEND}/api/v1/;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
  }
EOF
)
else
  API_BLOCK=$(cat <<'EOF'
  location /api/v1/ {
    default_type application/json;
    return 503 '{"code":"BACKEND_NOT_CONFIGURED","message":"HSC backend upstream (HSC_BACKEND_URL) is not configured on this console container."}';
  }
EOF
)
fi

cat <<EOF > /etc/nginx/conf.d/default.conf
server {
  listen ${PORT};
  server_name _;

  root /usr/share/nginx/html;
  index index.html;

  gzip on;
  gzip_types text/plain text/css application/json application/javascript image/svg+xml font/woff2;
  gzip_min_length 512;

  add_header X-Content-Type-Options "nosniff" always;
  add_header X-Frame-Options "DENY" always;
  add_header Referrer-Policy "same-origin" always;

  location = /healthz {
    access_log off;
    default_type text/plain;
    return 200 "ok\n";
  }

  location = /runtime-config.js {
    add_header Cache-Control "no-store, no-cache, must-revalidate";
    try_files \$uri =404;
  }

  location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
    try_files \$uri =404;
  }

${API_BLOCK}

  location / {
    add_header Cache-Control "no-cache";
    try_files \$uri \$uri/ /index.html;
  }
}
EOF
