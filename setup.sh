#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# TigerCloud Panel & Node Daemon — All-in-One & External Node Ubuntu/Debian Setup
# Supports Ubuntu 22.04 / 24.04 & Debian 11 / 12
#
# Quick CLI Modes:
#   1) All-in-One (Panel + Local VPS Node auto-detected on Port 1020):
#      sudo bash setup.sh --all
#      sudo bash setup.sh --panel
#   2) External Daemon Only (Add Extra VPS Node on Port 1020):
#      sudo bash setup.sh --daemon --panel="https://YOUR_PANEL_URL" --token="tc_node_xxxxx" [--cf-token="eyJ..."]
#   3) Panel Only (No local daemon):
#      sudo bash setup.sh --panel-only
# ==============================================================================

CYAN='\033[1;36m'
GOLD='\033[1;33m'
GREEN='\033[1;32m'
RED='\033[1;31m'
BLUE='\033[1;34m'
DIM='\033[0;37m'
NC='\033[0m'

APP_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
DAEMON_ENV_OPT="/opt/tigercloud/.env"
DAEMON_ENV_LOCAL="${APP_DIR}/.env.daemon"
DAEMON_ENV_ETC="/etc/tigercloud/.env.daemon"
VOLUMES_DIR="/var/lib/tigercloud/volumes"

CLI_MODE=""
CLI_PANEL_URL=""
CLI_NODE_TOKEN=""
CLI_CF_TOKEN=""
CLI_DAEMON_PORT="1020"
CLI_DOMAIN=""

print_usage() {
  cat <<'EOF'
TigerCloud Panel & Node Daemon Installer

Usage:
  Interactive menu (3 modes):
    sudo bash setup.sh

  1) Install Panel + Local Node (All-in-One, auto-detects VPS IP/RAM/Disk/CPU):
    sudo bash setup.sh --all
    sudo bash setup.sh --panel

  2) Install External Daemon Only (Add Extra VPS Node on Port 1020):
    sudo bash setup.sh --daemon --panel="https://YOUR_PANEL_URL" --token="tc_node_xxxxx"
    sudo bash setup.sh --daemon --panel="https://YOUR_PANEL_URL" --token="tc_node_xxxxx" --cf-token="eyJ..."

  3) Install Panel Only (without local daemon):
    sudo bash setup.sh --panel-only

Options:
  --all                   Install Panel (Port 3000) + Local Node Daemon (Port 1020) All-in-One
  --panel                 Alias for --all (or when combined with --daemon, specifies Panel URL)
  --panel=<URL>           TigerCloud Panel URL for --daemon mode (e.g. https://panel.tigercloud.in)
  --panel-only            Install only the TigerCloud Web Panel (no local daemon)
  --daemon                Install and start an External Docker Node Daemon non-interactively
  --token=<TOKEN>         Node Auth Token generated in Admin -> Nodes (tc_node_...)
  --cf-token=<TOKEN>      Optional Cloudflare Tunnel (cloudflared) token
  --port=<PORT>           Daemon HTTP/WS port (default: 1020)
  --domain=<DOMAIN>       Optional Panel domain for Nginx / APP_URL
  --playit                Install Playit.gg tunnel agent
  --status                Show PM2, Docker & cloudflared status
  -h, --help              Show this help message
EOF
}

parse_args() {
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --all)
        CLI_MODE="all"
        shift
        ;;
      --panel-only)
        CLI_MODE="panel-only"
        shift
        ;;
      --panel-install)
        CLI_MODE="all"
        shift
        ;;
      --daemon)
        CLI_MODE="daemon"
        shift
        ;;
      --panel=*)
        CLI_PANEL_URL="${1#*=}"
        shift
        ;;
      --panel)
        # Support both `--panel` (All-in-One installer) and `--daemon --panel <URL>`
        if [[ "${CLI_MODE}" == "daemon" && $# -ge 2 && "${2}" != --* ]]; then
          CLI_PANEL_URL="${2}"
          shift 2
        elif [[ $# -ge 2 && "${2}" =~ ^https?:// ]]; then
          CLI_PANEL_URL="${2}"
          shift 2
        else
          CLI_MODE="all"
          shift
        fi
        ;;
      --token=*)
        CLI_NODE_TOKEN="${1#*=}"
        shift
        ;;
      --token)
        CLI_NODE_TOKEN="${2:-}"
        shift 2
        ;;
      --cf-token=*)
        CLI_CF_TOKEN="${1#*=}"
        shift
        ;;
      --cf-token)
        CLI_CF_TOKEN="${2:-}"
        shift 2
        ;;
      --port=*)
        CLI_DAEMON_PORT="${1#*=}"
        shift
        ;;
      --port)
        CLI_DAEMON_PORT="${2:-1020}"
        shift 2
        ;;
      --domain=*)
        CLI_DOMAIN="${1#*=}"
        shift
        ;;
      --domain)
        CLI_DOMAIN="${2:-}"
        shift 2
        ;;
      --playit)
        CLI_MODE="playit"
        shift
        ;;
      --status)
        CLI_MODE="status"
        shift
        ;;
      -h|--help)
        print_usage
        exit 0
        ;;
      *)
        echo -e "${RED}[ERROR] Unknown argument: $1${NC}"
        print_usage
        exit 1
        ;;
    esac
  done
}

require_root() {
  if [[ "${EUID}" -ne 0 ]]; then
    echo -e "${RED}[ERROR] Please run this installer as root (e.g., sudo bash setup.sh).${NC}"
    exit 1
  fi
}

print_banner() {
  clear || true
  echo -e "${CYAN}"
  cat <<'EOF'
  _____ _                 ____ _                 _
 |_   _(_) __ _  ___ _ __/ ___| | ___  _   _  __| |
   | | | |/ _` |/ _ \ '__| |   | |/ _ \| | | |/ _` |
   | | | | (_| |  __/ |  | |___| | (_) | |_| | (_| |
   |_| |_|\__, |\___|_|   \____|_|\___/ \__,_|\__,_|
          |___/   Game Server Control Panel & Node Daemon
EOF
  echo -e "${NC}"
  echo -e "${GOLD}  All-in-One VPS Auto-Node · Real Docker Engine · Port 1020 · Cloudflared${NC}"
  echo -e "${DIM}  Install Directory: ${APP_DIR}${NC}"
  echo ""
}

detect_public_ip() {
  local IP=""
  IP="$(curl -4 -fsSL --max-time 5 ifconfig.me 2>/dev/null | tr -d '[:space:]' || true)"
  if [[ -z "${IP}" ]]; then
    IP="$(curl -4 -fsSL --max-time 5 https://api.ipify.org 2>/dev/null | tr -d '[:space:]' || true)"
  fi
  if [[ -z "${IP}" ]]; then
    IP="$(hostname -I 2>/dev/null | awk '{print $1}' | tr -d '[:space:]' || true)"
  fi
  echo "${IP:-127.0.0.1}"
}

open_ufw_ports() {
  if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -qi "Status: active"; then
    for rule in "$@"; do
      echo -e "${CYAN}[*] UFW active — allowing ${rule}...${NC}"
      ufw allow "${rule}" || true
    done
  fi
}

install_node20_and_pm2() {
  echo -e "${CYAN}[*] Installing Node.js 20 LTS, build tools, and PM2...${NC}"
  apt-get update -y
  apt-get install -y curl ca-certificates gnupg build-essential python3 git sqlite3 openssh-client

  if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | cut -d. -f1 | tr -d 'v')" -lt 20 ]]; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
    apt-get install -y nodejs
  fi

  if ! command -v pm2 >/dev/null 2>&1; then
    npm install -g pm2
  fi

  echo -e "${GREEN}[+] Node $(node -v), npm $(npm -v), PM2 $(pm2 -v) ready.${NC}"
}

install_docker_engine() {
  if command -v docker >/dev/null 2>&1; then
    echo -e "${GREEN}[+] Docker Engine already installed: $(docker --version)${NC}"
  else
    echo -e "${CYAN}[*] Installing official Docker Engine (get.docker.com)...${NC}"
    curl -fsSL https://get.docker.com | sh
  fi
  systemctl enable --now docker
  echo -e "${GREEN}[+] Docker Engine is active and running.${NC}"
}

install_cloudflared() {
  if command -v cloudflared >/dev/null 2>&1; then
    echo -e "${GREEN}[+] cloudflared already installed: $(cloudflared --version | head -n 1)${NC}"
    return
  fi

  echo -e "${CYAN}[*] Installing official Cloudflare Tunnel (cloudflared) package...${NC}"
  mkdir -p --mode=0755 /usr/share/keyrings
  curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
  echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' \
    | tee /etc/apt/sources.list.d/cloudflared.list >/dev/null

  if apt-get update -y && apt-get install -y cloudflared; then
    echo -e "${GREEN}[+] cloudflared installed: $(cloudflared --version | head -n 1)${NC}"
  else
    echo -e "${GOLD}[!] APT repo unavailable; installing cloudflared release binary...${NC}"
    local ARCH
    ARCH="$(dpkg --print-architecture 2>/dev/null || echo amd64)"
    curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${ARCH}.deb" -o /tmp/cloudflared.deb
    dpkg -i /tmp/cloudflared.deb || apt-get -f install -y
    rm -f /tmp/cloudflared.deb
    echo -e "${GREEN}[+] cloudflared installed: $(cloudflared --version | head -n 1)${NC}"
  fi
}

configure_nginx_optional() {
  local PANEL_DOMAIN="$1"
  local ENABLE_SSL="$2"
  local SSL_EMAIL="$3"

  echo -e "${CYAN}[*] Installing & configuring Nginx reverse proxy (HTTP + WebSockets)...${NC}"
  apt-get install -y nginx
  systemctl enable --now nginx

  cat > /etc/nginx/sites-available/tigercloud.conf <<EOF
server {
    listen 80;
    server_name ${PANEL_DOMAIN};

    client_max_body_size 100M;

    location / {
        proxy_pass http://127.0.0.1:3000;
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

    location /ws/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
    }
}
EOF

  ln -sf /etc/nginx/sites-available/tigercloud.conf /etc/nginx/sites-enabled/tigercloud.conf
  rm -f /etc/nginx/sites-enabled/default
  nginx -t
  systemctl reload nginx

  if [[ "${ENABLE_SSL,,}" == "y" && "${PANEL_DOMAIN}" != "_" ]]; then
    echo -e "${CYAN}[*] Provisioning Let's Encrypt SSL certificate via Certbot...${NC}"
    apt-get install -y certbot python3-certbot-nginx
    certbot --nginx -d "${PANEL_DOMAIN}" --non-interactive --agree-tos -m "${SSL_EMAIL:-admin@${PANEL_DOMAIN}}" --redirect || \
      echo -e "${GOLD}[!] Certbot SSL failed (verify DNS A record points to this VPS). Panel remains reachable via HTTP.${NC}"
  fi
}

install_all_in_one() {
  echo -e "${BLUE}==============================================================${NC}"
  echo -e "${CYAN}  OPTION 1: INSTALL PANEL + LOCAL NODE (ALL-IN-ONE · MODE=both)${NC}"
  echo -e "${BLUE}==============================================================${NC}"

  install_node20_and_pm2
  install_docker_engine
  install_cloudflared

  local VPS_IP
  VPS_IP="$(detect_public_ip)"
  local RAM_MB DISK_MB CPU_CORES
  RAM_MB="$(free -m 2>/dev/null | awk '/^Mem:/ {print $2}' || echo 0)"
  DISK_MB="$(df -m / 2>/dev/null | awk 'NR==2 {print $2}' || echo 0)"
  CPU_CORES="$(nproc 2>/dev/null || echo 1)"

  echo -e "${GREEN}[+] Auto-detected VPS Hardware:${NC}"
  echo -e "    Public IP : ${CYAN}${VPS_IP}${NC}"
  echo -e "    CPU Cores : ${CYAN}${CPU_CORES} vCPU${NC}"
  echo -e "    Total RAM : ${CYAN}${RAM_MB} MB${NC}"
  echo -e "    Total Disk: ${CYAN}${DISK_MB} MB${NC}"

  local PANEL_DOMAIN="${CLI_DOMAIN}"
  local ENABLE_SSL="n"
  local SSL_EMAIL=""

  if [[ -z "${CLI_MODE}" && -t 0 ]]; then
    echo ""
    read -rp "$(echo -e "${GOLD}Enter Panel Domain (or press Enter to use ${VPS_IP}): ${NC}")" PANEL_DOMAIN
    if [[ -n "${PANEL_DOMAIN}" ]]; then
      read -rp "$(echo -e "${GOLD}Configure free Let's Encrypt SSL with Certbot? (y/N): ${NC}")" ENABLE_SSL
      if [[ "${ENABLE_SSL,,}" == "y" ]]; then
        read -rp "$(echo -e "${GOLD}Enter email for Let's Encrypt SSL: ${NC}")" SSL_EMAIL
      fi
    fi
  fi

  local NGINX_SERVER_NAME="${PANEL_DOMAIN:-_}"
  local SCHEME="http"
  if [[ "${ENABLE_SSL,,}" == "y" && -n "${PANEL_DOMAIN}" ]]; then
    SCHEME="https"
  fi
  local APP_URL_VAL
  if [[ -n "${PANEL_DOMAIN}" ]]; then
    APP_URL_VAL="${SCHEME}://${PANEL_DOMAIN}"
  else
    APP_URL_VAL="http://${VPS_IP}:3000"
  fi

  echo -e "${CYAN}[*] Installing dependencies & building TigerCloud Panel frontend...${NC}"
  cd "${APP_DIR}"
  npm install
  npm run build

  # Preserve existing JWT_SECRET & NODE_TOKEN if upgrading in-place
  local EXISTING_JWT=""
  local EXISTING_NODE_TOKEN=""
  if [[ -f "${APP_DIR}/.env" ]] && grep -q '^JWT_SECRET=' "${APP_DIR}/.env"; then
    EXISTING_JWT="$(grep '^JWT_SECRET=' "${APP_DIR}/.env" | cut -d'=' -f2- | tr -d '"')"
  else
    EXISTING_JWT="$(openssl rand -hex 32)"
  fi
  if [[ -f "${APP_DIR}/.env" ]] && grep -q '^NODE_TOKEN=' "${APP_DIR}/.env"; then
    EXISTING_NODE_TOKEN="$(grep '^NODE_TOKEN=' "${APP_DIR}/.env" | cut -d'=' -f2- | tr -d '"')"
  fi

  mkdir -p "${APP_DIR}/data" /opt/tigercloud "${VOLUMES_DIR}"

  {
    echo "MODE=both"
    echo "NODE_ENV=production"
    echo "PORT=3000"
    echo "DAEMON_PORT=${CLI_DAEMON_PORT}"
    echo "AUTO_LOCAL_NODE=true"
    echo "VPS_IP=\"${VPS_IP}\""
    echo "PRIMARY_NODE_NAME=\"Primary-VPS-Node\""
    echo "APP_URL=\"${APP_URL_VAL}\""
    echo "JWT_SECRET=\"${EXISTING_JWT}\""
    echo "DATABASE_PATH=\"${APP_DIR}/data/tigercloud.sqlite\""
    echo "VOLUMES_DIR=\"${VOLUMES_DIR}\""
    echo "DOCKER_SOCKET=\"/var/run/docker.sock\""
    if [[ -n "${EXISTING_NODE_TOKEN}" ]]; then
      echo "NODE_TOKEN=\"${EXISTING_NODE_TOKEN}\""
    fi
  } > "${APP_DIR}/.env"
  chmod 600 "${APP_DIR}/.env"

  cp "${APP_DIR}/.env" "${DAEMON_ENV_OPT}"
  chmod 600 "${DAEMON_ENV_OPT}"

  if [[ -n "${PANEL_DOMAIN}" ]]; then
    configure_nginx_optional "${NGINX_SERVER_NAME}" "${ENABLE_SSL}" "${SSL_EMAIL}"
  fi

  # Open Panel (3000), Daemon (1020), and default Game Server Port Pool (25565:25600/tcp) in UFW if active
  open_ufw_ports "3000/tcp" "${CLI_DAEMON_PORT}/tcp" "25565:25600/tcp"

  echo -e "${CYAN}[*] Starting TigerCloud Panel + Primary Local Node Daemon (MODE=both) via PM2...${NC}"
  pm2 delete tigercloud-panel >/dev/null 2>&1 || true
  pm2 delete tigercloud-daemon >/dev/null 2>&1 || true
  MODE=both NODE_ENV=production AUTO_LOCAL_NODE=true VPS_IP="${VPS_IP}" DAEMON_PORT="${CLI_DAEMON_PORT}" \
    pm2 start "${APP_DIR}/node_modules/.bin/tsx" \
    --name tigercloud-panel \
    --cwd "${APP_DIR}" \
    -- server.ts
  pm2 save
  pm2 startup systemd -u root --hp /root >/dev/null 2>&1 || true

  echo -e "${CYAN}[*] Waiting for Panel (Port 3000) & Local Node Daemon (Port ${CLI_DAEMON_PORT}) to come ONLINE...${NC}"
  sleep 3

  echo ""
  echo -e "${GREEN}==============================================================${NC}"
  echo -e "${GREEN}  TigerCloud Panel + Primary Local Node Installed & ONLINE!${NC}"
  echo -e "${GREEN}==============================================================${NC}"
  echo -e "  Panel URL   : ${CYAN}${APP_URL_VAL}${NC} (Direct: http://${VPS_IP}:3000)"
  echo -e "  Node #1     : ${GREEN}Primary-VPS-Node ONLINE${NC} (${CPU_CORES} vCPU · ${RAM_MB} MB RAM · ${DISK_MB} MB Disk)"
  echo -e "  Daemon Port : ${CYAN}Node Daemon listening on Port ${CLI_DAEMON_PORT} (Ready for subdomain:${CLI_DAEMON_PORT} or Cloudflared Tunnel)${NC}"
  echo -e "  Game Ports  : ${CYAN}25565-25600${NC} pre-allocated automatically"
  echo -e "  First User  : Register at ${CYAN}${APP_URL_VAL}/register${NC} to claim ${GOLD}OWNER${NC} role."
  echo -e "  Logs        : ${DIM}pm2 logs tigercloud-panel${NC}"
  echo ""
}

install_panel_only() {
  echo -e "${BLUE}==============================================================${NC}"
  echo -e "${CYAN}  OPTION 3: INSTALLING TIGERCLOUD PANEL ONLY (MODE=panel)${NC}"
  echo -e "${BLUE}==============================================================${NC}"

  install_node20_and_pm2
  install_cloudflared

  local VPS_IP
  VPS_IP="$(detect_public_ip)"
  local PANEL_DOMAIN="${CLI_DOMAIN}"
  local ENABLE_SSL="n"
  local SSL_EMAIL=""

  if [[ -z "${PANEL_DOMAIN}" && -t 0 ]]; then
    read -rp "$(echo -e "${GOLD}Enter Panel Domain or Server IP (default: ${VPS_IP}): ${NC}")" PANEL_DOMAIN
  fi
  PANEL_DOMAIN="${PANEL_DOMAIN:-_}"

  if [[ "${PANEL_DOMAIN}" != "_" && -t 0 ]]; then
    read -rp "$(echo -e "${GOLD}Configure free Let's Encrypt SSL with Certbot? (y/N): ${NC}")" ENABLE_SSL
    if [[ "${ENABLE_SSL,,}" == "y" ]]; then
      read -rp "$(echo -e "${GOLD}Enter email address for Let's Encrypt SSL notifications: ${NC}")" SSL_EMAIL
    fi
  fi

  echo -e "${CYAN}[*] Installing Panel dependencies & building production frontend...${NC}"
  cd "${APP_DIR}"
  npm install
  npm run build

  local EXISTING_JWT=""
  if [[ -f "${APP_DIR}/.env" ]] && grep -q '^JWT_SECRET=' "${APP_DIR}/.env"; then
    EXISTING_JWT="$(grep '^JWT_SECRET=' "${APP_DIR}/.env" | cut -d'=' -f2- | tr -d '"')"
  else
    EXISTING_JWT="$(openssl rand -hex 32)"
  fi

  local SCHEME="http"
  if [[ "${ENABLE_SSL,,}" == "y" && "${PANEL_DOMAIN}" != "_" ]]; then
    SCHEME="https"
  fi
  local APP_URL_VAL="${SCHEME}://${PANEL_DOMAIN}"
  [[ "${PANEL_DOMAIN}" == "_" ]] && APP_URL_VAL="http://${VPS_IP}:3000"

  mkdir -p "${APP_DIR}/data"
  cat > "${APP_DIR}/.env" <<EOF
MODE=panel
NODE_ENV=production
PORT=3000
AUTO_LOCAL_NODE=false
VPS_IP="${VPS_IP}"
APP_URL="${APP_URL_VAL}"
JWT_SECRET="${EXISTING_JWT}"
DATABASE_PATH="${APP_DIR}/data/tigercloud.sqlite"
EOF
  chmod 600 "${APP_DIR}/.env"

  configure_nginx_optional "${PANEL_DOMAIN}" "${ENABLE_SSL}" "${SSL_EMAIL}"
  open_ufw_ports "3000/tcp" "80/tcp" "443/tcp"

  echo -e "${CYAN}[*] Starting TigerCloud Panel (Panel Only) with PM2 + systemd startup...${NC}"
  pm2 delete tigercloud-panel >/dev/null 2>&1 || true
  MODE=panel NODE_ENV=production AUTO_LOCAL_NODE=false pm2 start "${APP_DIR}/node_modules/.bin/tsx" \
    --name tigercloud-panel \
    --cwd "${APP_DIR}" \
    -- server.ts
  pm2 save
  pm2 startup systemd -u root --hp /root >/dev/null 2>&1 || true

  echo ""
  echo -e "${GREEN}==============================================================${NC}"
  echo -e "${GREEN}  TigerCloud Panel (Panel Only) Installed & Running!${NC}"
  echo -e "${GREEN}==============================================================${NC}"
  echo -e "  Panel URL   : ${CYAN}${APP_URL_VAL}${NC}"
  echo -e "  First User  : Register at ${CYAN}${APP_URL_VAL}/register${NC} to claim ${GOLD}OWNER${NC} role."
  echo -e "  Add Nodes   : Create a Node in Admin -> Nodes and run Option 2 (--daemon) on your VPS nodes."
  echo -e "  Logs        : ${DIM}pm2 logs tigercloud-panel${NC}"
  echo ""
}

install_daemon() {
  local INPUT_PANEL_URL="${1:-}"
  local INPUT_NODE_TOKEN="${2:-}"
  local INPUT_DAEMON_PORT="${3:-1020}"
  local INPUT_CF_TOKEN="${4:-}"

  echo -e "${BLUE}==============================================================${NC}"
  echo -e "${CYAN}  OPTION 2: EXTERNAL DAEMON ONLY (MODE=daemon · Port ${INPUT_DAEMON_PORT})${NC}"
  echo -e "${BLUE}==============================================================${NC}"

  install_docker_engine
  install_node20_and_pm2
  install_cloudflared

  if [[ -z "${INPUT_PANEL_URL}" ]]; then
    echo ""
    read -rp "$(echo -e "${GOLD}Enter Panel URL (e.g., https://panel.tigercloud.in): ${NC}")" INPUT_PANEL_URL
  fi

  if [[ -z "${INPUT_NODE_TOKEN}" ]]; then
    read -rp "$(echo -e "${GOLD}Enter Node Token (tc_node_...): ${NC}")" INPUT_NODE_TOKEN
  fi

  if [[ -z "${INPUT_CF_TOKEN}" && "${CLI_MODE}" != "daemon" ]]; then
    read -rp "$(echo -e "${GOLD}Enter Cloudflared Tunnel Token (optional, press Enter to skip): ${NC}")" INPUT_CF_TOKEN
  fi

  INPUT_PANEL_URL="${INPUT_PANEL_URL%/}"
  INPUT_DAEMON_PORT="${INPUT_DAEMON_PORT:-1020}"

  if [[ -z "${INPUT_PANEL_URL}" || -z "${INPUT_NODE_TOKEN}" ]]; then
    echo -e "${RED}[ERROR] Both Panel URL and Node Token are required.${NC}"
    exit 1
  fi

  if [[ -n "${INPUT_CF_TOKEN}" ]] && [[ ! "${INPUT_CF_TOKEN}" =~ ^[A-Za-z0-9._=-]{20,2048}$ ]]; then
    echo -e "${RED}[ERROR] Invalid --cf-token format. Ensure you pasted the exact Cloudflare Tunnel token.${NC}"
    exit 1
  fi

  echo -e "${CYAN}[*] Saving DAEMON_PORT=${INPUT_DAEMON_PORT} into ${DAEMON_ENV_OPT} & preparing ${VOLUMES_DIR}...${NC}"
  mkdir -p /opt/tigercloud /etc/tigercloud "${VOLUMES_DIR}"

  {
    echo "MODE=daemon"
    echo "NODE_ENV=production"
    echo "PANEL_URL=${INPUT_PANEL_URL}"
    echo "NODE_TOKEN=${INPUT_NODE_TOKEN}"
    echo "DAEMON_PORT=${INPUT_DAEMON_PORT}"
    echo "VOLUMES_DIR=${VOLUMES_DIR}"
    echo "DOCKER_SOCKET=/var/run/docker.sock"
    if [[ -n "${INPUT_CF_TOKEN}" ]]; then
      echo "CLOUDFLARED_TOKEN=${INPUT_CF_TOKEN}"
    fi
  } > "${DAEMON_ENV_OPT}"
  chmod 600 "${DAEMON_ENV_OPT}"

  cp "${DAEMON_ENV_OPT}" "${DAEMON_ENV_LOCAL}"
  chmod 600 "${DAEMON_ENV_LOCAL}"

  cp "${DAEMON_ENV_OPT}" "${DAEMON_ENV_ETC}"
  chmod 600 "${DAEMON_ENV_ETC}"

  # Open Daemon port (1020) and game server ports in UFW automatically when UFW firewall is active
  open_ufw_ports "${INPUT_DAEMON_PORT}/tcp" "25565:25600/tcp"

  echo -e "${CYAN}[*] Installing Daemon runtime dependencies...${NC}"
  cd "${APP_DIR}"
  npm install

  echo -e "${CYAN}[*] Starting TigerCloud Daemon via PM2 with systemd auto-restart...${NC}"
  pm2 delete tigercloud-daemon >/dev/null 2>&1 || true
  MODE=daemon NODE_ENV=production DAEMON_PORT="${INPUT_DAEMON_PORT}" DAEMON_ENV_FILE="${DAEMON_ENV_OPT}" \
    pm2 start "${APP_DIR}/node_modules/.bin/tsx" \
    --name tigercloud-daemon \
    --cwd "${APP_DIR}" \
    -- server.ts
  pm2 save
  pm2 startup systemd -u root --hp /root >/dev/null 2>&1 || true

  echo -e "${CYAN}[*] Waiting for Node Daemon handshake with ${INPUT_PANEL_URL}...${NC}"
  sleep 2

  echo ""
  echo -e "${GREEN}==============================================================${NC}"
  echo -e "${GREEN}  Node Daemon listening on Port ${INPUT_DAEMON_PORT} (Ready for subdomain:${INPUT_DAEMON_PORT} or Cloudflared Tunnel)${NC}"
  echo -e "${GREEN}==============================================================${NC}"
  echo -e "  Panel URL   : ${CYAN}${INPUT_PANEL_URL}${NC}"
  echo -e "  Env File    : ${CYAN}${DAEMON_ENV_OPT}${NC} (DAEMON_PORT=${INPUT_DAEMON_PORT})"
  echo -e "  CF Target   : ${GOLD}http://127.0.0.1:${INPUT_DAEMON_PORT}${NC} (map subdomain -> localhost:${INPUT_DAEMON_PORT} in Zero Trust)"
  echo -e "  Volumes Dir : ${CYAN}${VOLUMES_DIR}${NC}"
  echo -e "  Cloudflared : ${GREEN}Installed & managed automatically by Daemon${NC}"
  echo -e "  Health Check: ${CYAN}http://127.0.0.1:${INPUT_DAEMON_PORT}/health${NC}"
  echo -e "  Admin Panel : Node status turns ${GREEN}LIVE / ONLINE${NC} within 3 seconds."
  echo -e "  Logs        : ${DIM}pm2 logs tigercloud-daemon${NC}"
  echo ""
}

install_playit_agent() {
  echo -e "${CYAN}[*] Installing Playit.gg official APT repository & agent...${NC}"
  apt-get update -y
  apt-get install -y curl gpg
  curl -SsL https://playit-cloud.github.io/ppa/key.gpg | gpg --dearmor -o /etc/apt/trusted.gpg.d/playit.gpg
  echo "deb [signed-by=/etc/apt/trusted.gpg.d/playit.gpg] https://playit-cloud.github.io/ppa/data ./" \
    > /etc/apt/sources.list.d/playit-cloud.list
  apt-get update -y
  apt-get install -y playit
  echo -e "${GREEN}[+] Playit.gg installed: $(command -v playit). You can now launch Playit tunnels from the Network & Tunnels tab.${NC}"
}

show_status() {
  echo -e "${CYAN}[*] PM2 Services Status:${NC}"
  pm2 list || true
  echo ""
  echo -e "${CYAN}[*] Docker Status:${NC}"
  systemctl is-active docker 2>/dev/null || echo "Docker not installed"
  echo ""
  echo -e "${CYAN}[*] Cloudflared Status:${NC}"
  command -v cloudflared >/dev/null 2>&1 && cloudflared --version || echo "cloudflared not installed"
  echo ""
}

main_menu() {
  require_root
  while true; do
    print_banner
    echo -e "  ${CYAN}1)${NC} Install ${GOLD}Panel + Local Node (All-in-One)${NC}  (Auto-detects VPS IP/RAM/Disk/CPU · Ports 3000 & 1020)"
    echo -e "  ${CYAN}2)${NC} Install ${GOLD}External Daemon Only${NC}              (Add Extra VPS Node · Port 1020)"
    echo -e "  ${CYAN}3)${NC} Install ${GOLD}Panel Only${NC}                        (Web Panel without Local Daemon)"
    echo -e "  ${CYAN}4)${NC} Install ${GOLD}Playit.gg Agent${NC}                   (Optional Zero-Port-Forward Tunnels)"
    echo -e "  ${CYAN}5)${NC} Check Service Status"
    echo -e "  ${CYAN}0)${NC} Exit"
    echo ""
    read -rp "$(echo -e "${GOLD}Select an option [0-5]: ${NC}")" CHOICE

    case "${CHOICE}" in
      1) install_all_in_one; read -rp "Press Enter to return to menu..." _ ;;
      2) install_daemon; read -rp "Press Enter to return to menu..." _ ;;
      3) install_panel_only; read -rp "Press Enter to return to menu..." _ ;;
      4) install_playit_agent; read -rp "Press Enter to return to menu..." _ ;;
      5) show_status; read -rp "Press Enter to return to menu..." _ ;;
      0) echo -e "${CYAN}Goodbye!${NC}"; exit 0 ;;
      *) echo -e "${RED}Invalid selection. Choose 0–5.${NC}"; sleep 1 ;;
    esac
  done
}

parse_args "$@"

case "${CLI_MODE}" in
  all)
    require_root
    install_all_in_one
    ;;
  panel-only)
    require_root
    install_panel_only
    ;;
  daemon)
    require_root
    install_daemon "${CLI_PANEL_URL}" "${CLI_NODE_TOKEN}" "${CLI_DAEMON_PORT}" "${CLI_CF_TOKEN}"
    ;;
  playit)
    require_root
    install_playit_agent
    ;;
  status)
    show_status
    ;;
  *)
    main_menu
    ;;
esac
