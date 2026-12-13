#!/bin/sh
# Writes runtime configuration so the same image works in every environment.
cat > /usr/share/nginx/html/config.json <<EOF
{ "apiBaseUrl": "${API_BASE_URL:-}", "appName": "ProductHub" }
EOF