#!/usr/bin/env bash
# ==============================================================================
# TigerCloud Panel — Production Ubuntu 22.04 / 24.04 Installer (Pterodactyl Base)
# Installs official pterodactyl/panel into /var/www/tigercloud, applies
# TigerCloud Panel branding, enables public registration (/auth/register) with
# automatic first-user Owner (root_admin = true) promotion, builds the React
# frontend with Yarn, and configures Nginx, PHP 8.3-FPM, MariaDB, Redis & Queue.
#
# Usage:
#   sudo ./install-tigercloud-pterodactyl.sh \
#     --domain panel.yourdomain.com \
#     --email admin@yourdomain.com \
#     [--ssl] \
#     [--branch v1.11.10]
# ==============================================================================
set -euo pipefail

APP_DIR="/var/www/tigercloud"
APP_NAME="TigerCloud Panel"
DOMAIN=""
ADMIN_EMAIL=""
ENABLE_SSL="false"
PANEL_BRANCH="v1.11.10"
DB_NAME="tigercloud"
DB_USER="tigercloud"
PHP_VERSION="8.3"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PATCH_DIR="${SCRIPT_DIR}/patches"

usage() {
  cat <<EOF
Usage: sudo $0 --domain <fqdn> [--email <email>] [--ssl] [--branch <tag_or_branch>]

Options:
  --domain <fqdn>      Required. Domain or IP for Nginx & APP_URL (e.g. panel.example.com)
  --email  <email>     Optional. Email for Let's Encrypt SSL certificates (required with --ssl)
  --ssl                Optional. Automatically provision HTTPS via Certbot + Nginx
  --branch <ref>       Optional. pterodactyl/panel git tag or branch (default: ${PANEL_BRANCH})
EOF
  exit 1
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain)
      DOMAIN="${2:-}"
      shift 2
      ;;
    --email)
      ADMIN_EMAIL="${2:-}"
      shift 2
      ;;
    --ssl)
      ENABLE_SSL="true"
      shift 1
      ;;
    --branch)
      PANEL_BRANCH="${2:-}"
      shift 2
      ;;
    -h|--help)
      usage
      ;;
    *)
      echo "[ERROR] Unknown argument: $1"
      usage
      ;;
  esac
done

if [[ $EUID -ne 0 ]]; then
  echo "[ERROR] Run this script as root (e.g. sudo ./install-tigercloud-pterodactyl.sh --domain panel.example.com)."
  exit 1
fi

if [[ -z "${DOMAIN}" ]]; then
  echo "[ERROR] --domain is required."
  usage
fi

if [[ "${ENABLE_SSL}" == "true" && -z "${ADMIN_EMAIL}" ]]; then
  echo "[ERROR] --email is required when --ssl is enabled."
  exit 1
fi

# Verify patch files exist before modifying the system
REQUIRED_PATCHES=(
  "app/Http/Controllers/Auth/RegisterController.php"
  "routes/auth.php"
  "resources/scripts/api/auth/register.ts"
  "resources/scripts/components/auth/RegisterContainer.tsx"
  "resources/scripts/routers/AuthenticationRouter.tsx"
  "resources/scripts/components/auth/LoginContainer.tsx"
)
for rel in "${REQUIRED_PATCHES[@]}"; do
  if [[ ! -f "${PATCH_DIR}/${rel}" ]]; then
    echo "[ERROR] Missing required patch file: ${PATCH_DIR}/${rel}"
    exit 1
  fi
done

export DEBIAN_FRONTEND=noninteractive

echo "========================================================================"
echo "  Installing ${APP_NAME} in ${APP_DIR}"
echo "  Domain: ${DOMAIN} | SSL: ${ENABLE_SSL} | Base Ref: ${PANEL_BRANCH}"
echo "========================================================================"

echo "[1/11] Installing base utilities and repositories (Ubuntu 22.04/24.04)..."
apt-get update -y
apt-get install -y \
  software-properties-common \
  curl \
  apt-transport-https \
  ca-certificates \
  gnupg \
  lsb-release \
  git \
  unzip \
  tar \
  openssl \
  cron \
  ufw

LC_ALL=C.UTF-8 add-apt-repository -y ppa:ondrej/php
apt-get update -y

echo "[2/11] Installing PHP ${PHP_VERSION}, MariaDB, Redis, and Nginx..."
apt-get install -y \
  "php${PHP_VERSION}" \
  "php${PHP_VERSION}-common" \
  "php${PHP_VERSION}-cli" \
  "php${PHP_VERSION}-gd" \
  "php${PHP_VERSION}-mysql" \
  "php${PHP_VERSION}-mbstring" \
  "php${PHP_VERSION}-bcmath" \
  "php${PHP_VERSION}-xml" \
  "php${PHP_VERSION}-fpm" \
  "php${PHP_VERSION}-curl" \
  "php${PHP_VERSION}-zip" \
  mariadb-server \
  redis-server \
  nginx

systemctl enable --now mariadb redis-server "php${PHP_VERSION}-fpm" nginx

echo "[3/11] Installing Composer, Node.js 20 LTS, and Yarn..."
if ! command -v composer >/dev/null 2>&1; then
  curl -sS https://getcomposer.org/installer | php -- --install-dir=/usr/local/bin --filename=composer
fi

if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | cut -d. -f1 | tr -d v)" -lt 18 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi

npm install -g yarn

echo "[4/11] Provisioning MariaDB database (${DB_NAME}) and user (${DB_USER})..."
DB_PASSWORD="$(openssl rand -hex 24)"

mariadb -u root <<SQL
CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${DB_USER}'@'127.0.0.1' IDENTIFIED BY '${DB_PASSWORD}';
ALTER USER '${DB_USER}'@'127.0.0.1' IDENTIFIED BY '${DB_PASSWORD}';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'127.0.0.1' WITH GRANT OPTION;
FLUSH PRIVILEGES;
SQL

echo "[5/11] Cloning official pterodactyl/panel into ${APP_DIR}..."
if [[ -d "${APP_DIR}" && -n "$(ls -A "${APP_DIR}" 2>/dev/null || true)" ]]; then
  BACKUP_DIR="${APP_DIR}.bak.$(date +%Y%m%d%H%M%S)"
  echo "  Existing ${APP_DIR} detected; backing up to ${BACKUP_DIR}..."
  mv "${APP_DIR}" "${BACKUP_DIR}"
fi

mkdir -p "${APP_DIR}"
if ! git clone --depth 1 --branch "${PANEL_BRANCH}" https://github.com/pterodactyl/panel.git "${APP_DIR}"; then
  echo "  Tag/branch '${PANEL_BRANCH}' not found; cloning default branch..."
  git clone --depth 1 https://github.com/pterodactyl/panel.git "${APP_DIR}"
fi

cd "${APP_DIR}"

echo "[6/11] Configuring .env and installing Composer dependencies..."
cp .env.example .env

APP_SCHEME="http"
if [[ "${ENABLE_SSL}" == "true" ]]; then
  APP_SCHEME="https"
fi

# Helper to safely set or append KEY=VALUE in .env
set_env() {
  local key="$1"
  local value="$2"
  if grep -qE "^${key}=" .env; then
    sed -i "s|^${key}=.*|${key}=${value}|" .env
  else
    echo "${key}=${value}" >> .env
  fi
}

set_env "APP_NAME" "\"${APP_NAME}\""
set_env "APP_ENV" "production"
set_env "APP_DEBUG" "false"
set_env "APP_URL" "${APP_SCHEME}://${DOMAIN}"
set_env "APP_TIMEZONE" "UTC"
set_env "DB_CONNECTION" "mysql"
set_env "DB_HOST" "127.0.0.1"
set_env "DB_PORT" "3306"
set_env "DB_DATABASE" "${DB_NAME}"
set_env "DB_USERNAME" "${DB_USER}"
set_env "DB_PASSWORD" "\"${DB_PASSWORD}\""
set_env "CACHE_DRIVER" "redis"
set_env "SESSION_DRIVER" "redis"
set_env "QUEUE_CONNECTION" "redis"
set_env "REDIS_HOST" "127.0.0.1"
set_env "REDIS_PORT" "6379"
set_env "HASHIDS_SALT" "$(openssl rand -hex 12)"

COMPOSER_ALLOW_SUPERUSER=1 composer install --no-dev --optimize-autoloader --no-interaction
php artisan key:generate --force

echo "[7/11] Rebranding user-facing UI, Blade templates, and React copy to '${APP_NAME}'..."
# Note: Only replace user-facing strings; never modify PHP namespaces (Pterodactyl\*) or composer.json.
sed -i "s/'name' => env('APP_NAME', 'Pterodactyl')/'name' => env('APP_NAME', '${APP_NAME}')/g" config/app.php

# Rebrand Blade templates (titles, headings, footer copy, mail layouts)
find resources/views -type f -name "*.blade.php" -print0 | xargs -0 -r sed -i \
  -e "s/Pterodactyl Software/${APP_NAME}/g" \
  -e "s/Pterodactyl Panel/${APP_NAME}/g" \
  -e "s/>Pterodactyl</>TigerCloud Panel</g" \
  -e "s/Pterodactyl &copy;/TigerCloud Panel \&copy;/g" \
  -e "s/'Pterodactyl'/'${APP_NAME}'/g"

# Rebrand React display text (preserving TypeScript imports/types)
find resources/scripts -type f \( -name "*.tsx" -o -name "*.ts" \) -print0 | xargs -0 -r sed -i \
  -e "s/Pterodactyl Software/${APP_NAME}/g" \
  -e "s/Pterodactyl Panel/${APP_NAME}/g" \
  -e "s/Login to Continue/Login to ${APP_NAME}/g"

echo "[8/11] Applying TigerCloud Panel Laravel & React public registration patches..."
for rel in "${REQUIRED_PATCHES[@]}"; do
  mkdir -p "${APP_DIR}/$(dirname "${rel}")"
  cp "${PATCH_DIR}/${rel}" "${APP_DIR}/${rel}"
  echo "  Installed patch: ${rel}"
done

echo "[9/11] Running database migrations and building production React bundle..."
php artisan migrate --seed --force

# Webpack 4/5 inside Pterodactyl requires legacy OpenSSL provider on Node 18/20+
yarn install --network-timeout 120000
NODE_OPTIONS=--openssl-legacy-provider yarn build:production

echo "[10/11] Setting permissions, systemd queue worker, and Laravel scheduler cron..."
chown -R www-data:www-data "${APP_DIR}"
chmod -R 755 "${APP_DIR}/storage" "${APP_DIR}/bootstrap/cache"
chmod 640 "${APP_DIR}/.env"

cat <<EOF > /etc/systemd/system/tigercloud-queue.service
[Unit]
Description=TigerCloud Panel Queue Worker
After=redis-server.service mariadb.service

[Service]
User=www-data
Group=www-data
Restart=always
ExecStart=/usr/bin/php ${APP_DIR}/artisan queue:work --queue=high,standard,low --sleep=3 --tries=3
StartLimitInterval=180
StartLimitBurst=30
RestartSec=5s

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now tigercloud-queue.service

cat <<EOF > /etc/cron.d/tigercloud-panel
* * * * * www-data /usr/bin/php ${APP_DIR}/artisan schedule:run >> /dev/null 2>&1
EOF
chmod 644 /etc/cron.d/tigercloud-panel

echo "[11/11] Configuring Nginx reverse proxy for ${DOMAIN}..."
cat <<EOF > /etc/nginx/sites-available/tigercloud.conf
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN};

    root ${APP_DIR}/public;
    index index.php;

    access_log /var/log/nginx/tigercloud.access.log;
    error_log  /var/log/nginx/tigercloud.error.log error;

    client_max_body_size 100m;
    client_body_timeout 120s;
    sendfile off;

    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "DENY" always;
    add_header X-XSS-Protection "1; mode=block" always;
    add_header Referrer-Policy "same-origin" always;

    location / {
        try_files \$uri \$uri/ /index.php?\$query_string;
    }

    location ~ \.php\$ {
        fastcgi_split_path_info ^(.+\.php)(/.+)\$;
        fastcgi_pass unix:/run/php/php${PHP_VERSION}-fpm.sock;
        fastcgi_index index.php;
        include fastcgi_params;
        fastcgi_param PHP_VALUE "upload_max_filesize = 100M \n post_max_size=100M";
        fastcgi_param SCRIPT_FILENAME \$document_root\$fastcgi_script_name;
        fastcgi_param HTTP_PROXY "";
        fastcgi_intercept_errors off;
        fastcgi_buffer_size 16k;
        fastcgi_buffers 4 16k;
        fastcgi_connect_timeout 300;
        fastcgi_send_timeout 300;
        fastcgi_read_timeout 300;
    }

    location ~ /\.ht {
        deny all;
    }
}
EOF

ln -sf /etc/nginx/sites-available/tigercloud.conf /etc/nginx/sites-enabled/tigercloud.conf
rm -f /etc/nginx/sites-enabled/default

nginx -t
systemctl reload nginx

if [[ "${ENABLE_SSL}" == "true" ]]; then
  echo "[SSL] Provisioning Let's Encrypt TLS certificate for ${DOMAIN}..."
  apt-get install -y certbot python3-certbot-nginx
  certbot --nginx -d "${DOMAIN}" --non-interactive --agree-tos -m "${ADMIN_EMAIL}" --redirect
fi

sudo -u www-data php "${APP_DIR}/artisan" config:clear
sudo -u www-data php "${APP_DIR}/artisan" route:clear
sudo -u www-data php "${APP_DIR}/artisan" view:clear
sudo -u www-data php "${APP_DIR}/artisan" optimize

ufw allow OpenSSH >/dev/null 2>&1 || true
ufw allow 'Nginx Full' >/dev/null 2>&1 || true

echo "========================================================================"
echo "  ${APP_NAME} installed successfully in ${APP_DIR}!"
echo "  Registration URL: ${APP_SCHEME}://${DOMAIN}/auth/register"
echo "  Login URL:        ${APP_SCHEME}://${DOMAIN}/auth/login"
echo ""
echo "  IMPORTANT: Visit /auth/register immediately to create the first"
echo "  account — it will automatically receive Root Admin (Owner) access."
echo "========================================================================"
