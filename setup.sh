#!/usr/bin/env bash
# ==============================================================================
# TigerCloud Panel — Automated Ubuntu/Debian VPS Provisioning Script
# Usage: sudo ./setup.sh --domain panel.yourdomain.com --email admin@yourdomain.com
# ==============================================================================
set -euo pipefail

DOMAIN=""
EMAIL=""
APP_DIR="/opt/tigercloud-panel"
SERVICE_USER="www-data"
PORT="3000"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain)
      DOMAIN="${2:-}"
      shift 2
      ;;
    --email)
      EMAIL="${2:-}"
      shift 2
      ;;
    --dir)
      APP_DIR="${2:-/opt/tigercloud-panel}"
      shift 2
      ;;
    --port)
      PORT="${2:-3000}"
      shift 2
      ;;
    *)
      echo "Unknown option: $1"
      echo "Usage: sudo $0 [--domain panel.example.com] [--email admin@example.com]"
      exit 1
      ;;
  esac
done

if [[ $EUID -ne 0 ]]; then
  echo "[ERROR] Please run this script as root (use sudo ./setup.sh)."
  exit 1
fi

echo "============================================================"
echo "  TigerCloud Panel — Ubuntu/Debian VPS Setup"
echo "============================================================"

echo "[1/7] Installing system packages and native build tools..."
apt-get update -y
apt-get install -y curl git build-essential python3 openssl nginx ufw

if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]]; then
  echo "[2/7] Installing Node.js 20 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
else
  echo "[2/7] Node.js $(node -v) already installed."
fi

echo "[3/7] Preparing application directory at ${APP_DIR}..."
mkdir -p "${APP_DIR}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ "${SCRIPT_DIR}" != "${APP_DIR}" ]]; then
  cp -a "${SCRIPT_DIR}/." "${APP_DIR}/"
fi

cd "${APP_DIR}"
echo "[4/7] Installing npm dependencies and building frontend bundle..."
npm install --no-audit --no-fund
npm run build

echo "[5/7] Generating environment configuration and SQLite storage..."
mkdir -p "${APP_DIR}/data/servers"
if [[ ! -f "${APP_DIR}/.env" ]]; then
  JWT_SECRET="$(openssl rand -hex 32)"
  cat <<EOF > "${APP_DIR}/.env"
NODE_ENV=production
PORT=${PORT}
JWT_SECRET=${JWT_SECRET}
DATABASE_PATH=./data/tigercloud.db
EOF
  chmod 600 "${APP_DIR}/.env"
fi

chown -R "${SERVICE_USER}:${SERVICE_USER}" "${APP_DIR}/data" "${APP_DIR}/.env"

echo "[6/7] Installing systemd service (tigercloud-panel.service)..."
cat <<EOF > /etc/systemd/system/tigercloud-panel.service
[Unit]
Description=TigerCloud Game Server Control Panel
After=network.target

[Service]
Type=simple
User=${SERVICE_USER}
Group=${SERVICE_USER}
WorkingDirectory=${APP_DIR}
EnvironmentFile=${APP_DIR}/.env
ExecStart=$(command -v npx) tsx ${APP_DIR}/server.ts
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now tigercloud-panel

echo "[7/7] Configuring Nginx reverse proxy and firewall..."
SERVER_NAME="${DOMAIN:-_}"
cat <<EOF > /etc/nginx/sites-available/tigercloud-panel
server {
    listen 80;
    server_name ${SERVER_NAME};

    client_max_body_size 50M;

    location / {
        proxy_pass http://127.0.0.1:${PORT};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }

    location /ws/console {
        proxy_pass http://127.0.0.1:${PORT}/ws/console;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_read_timeout 86400s;
    }
}
EOF

ln -sf /etc/nginx/sites-available/tigercloud-panel /etc/nginx/sites-enabled/tigercloud-panel
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

ufw allow OpenSSH >/dev/null 2>&1 || true
ufw allow 'Nginx Full' >/dev/null 2>&1 || true

if [[ -n "${DOMAIN}" && -n "${EMAIL}" ]]; then
  echo "[SSL] Provisioning Let's Encrypt certificate for ${DOMAIN}..."
  apt-get install -y certbot python3-certbot-nginx
  certbot --nginx -d "${DOMAIN}" --non-interactive --agree-tos -m "${EMAIL}" --redirect
fi

echo "============================================================"
echo "  TigerCloud Panel installation complete!"
if [[ -n "${DOMAIN}" ]]; then
  echo "  Panel URL: https://${DOMAIN}/register"
else
  echo "  Panel URL: http://$(hostname -I | awk '{print $1}')/register"
fi
echo "  Register the first account to claim the OWNER role."
echo "============================================================"
