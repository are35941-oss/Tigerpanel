#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# TigerCloud Panel & Node Daemon — 1-Command & Interactive Ubuntu/Debian Setup
# Supports Ubuntu 22.04 / 24.04 & Debian 11 / 12
#
# Quick 1-Line Node Auto-Connect (NO config.yml needed):
#   sudo bash setup.sh --daemon --panel="https://YOUR_PANEL_URL" --token="tc_node_xxxxx" [--cf-token="eyJ..."]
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

print_usage() {
  cat <<'EOF'
TigerCloud Panel & Node Daemon Installer

Usage:
  Interactive menu:
    sudo bash setup.sh

  1-Line Auto-Connect Node Daemon (no config.yml needed):
    sudo bash setup.sh --daemon --panel="https://YOUR_PANEL_URL" --token="tc_node_xxxxx"
    sudo bash setup.sh --daemon --panel="https://YOUR_PANEL_URL" --token="tc_node_xxxxx" --cf-token="eyJ..."

Options:
  --daemon                Install and start the Docker Node Daemon non-interactively
  --panel=<URL>           TigerCloud Panel URL (e.g. https://panel.tigercloud.in)
  --token=<TOKEN>         Node Auth Token generated in Admin -> Nodes (tc_node_...)
  --cf-token=<TOKEN>      Optional Cloudflare Tunnel (cloudflared) token
  --port=<PORT>           Daemon HTTP/WS port (default: 1020)
  --panel-install         Run the interactive TigerCloud Panel installer
  --playit                Install Playit.gg tunnel agent
  --status                Show PM2, Docker & cloudflared status
  -h, --help              Show this help message
EOF
}

parse_args() {
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --daemon)
        CLI_MODE="daemon"
        shift
        ;;
      --panel=*)
        CLI_PANEL_URL="${1#*=}"
        shift
        ;;
      --panel)
        CLI_PANEL_URL="${2:-}"
        shift 2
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
      --panel-install)
        CLI_MODE="panel"
        shift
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
  echo -e "${GOLD}  Real Docker Containers · Cloudflared Tunnels · 1-Line Node Connect${NC}"
  echo -e "${DIM}  Install Directory: ${APP_DIR}${NC}"
  echo ""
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

install_panel() {
  echo -e "${BLUE}==============================================================${NC}"
  echo -e "${CYAN}  OPTION 1: INSTALLING TIGERCLOUD PANEL (MODE=panel)${NC}"
  echo -e "${BLUE}==============================================================${NC}"

  install_node20_and_pm2
  install_cloudflared

  echo -e "${CYAN}[*] Installing Nginx...${NC}"
  apt-get install -y nginx
  systemctl enable --now nginx

  read -rp "$(echo -e "${GOLD}Enter Panel Domain or Server IP (e.g., panel.tigercloud.in): ${NC}")" PANEL_DOMAIN
  PANEL_DOMAIN="${PANEL_DOMAIN:-_}"

  read -rp "$(echo -e "${GOLD}Configure free Let's Encrypt SSL with Certbot? (y/N): ${NC}")" ENABLE_SSL
  SSL_EMAIL=""
  if [[ "${ENABLE_SSL,,}" == "y" && "${PANEL_DOMAIN}" != "_" ]]; then
    read -rp "$(echo -e "${GOLD}Enter email address for Let's Encrypt SSL notifications: ${NC}")" SSL_EMAIL
  fi

  echo -e "${CYAN}[*] Installing Panel dependencies & building production frontend...${NC}"
  cd "${APP_DIR}"
  npm install
  npm run build

  # Generate .env safely without overwriting existing JWT_SECRET if already present
  if [[ -f "${APP_DIR}/.env" ]] && grep -q '^JWT_SECRET=' "${APP_DIR}/.env"; then
    EXISTING_JWT="$(grep '^JWT_SECRET=' "${APP_DIR}/.env" | cut -d'=' -f2- | tr -d '"')"
  else
    EXISTING_JWT="$(openssl rand -hex 32)"
  fi

  SCHEME="http"
  if [[ "${ENABLE_SSL,,}" == "y" && "${PANEL_DOMAIN}" != "_" ]]; then
    SCHEME="https"
  fi
  APP_URL_VAL="${SCHEME}://${PANEL_DOMAIN}"
  [[ "${PANEL_DOMAIN}" == "_" ]] && APP_URL_VAL="http://127.0.0.1:3000"

  cat > "${APP_DIR}/.env" <<EOF
MODE=panel
NODE_ENV=production
PORT=3000
APP_URL="${APP_URL_VAL}"
JWT_SECRET="${EXISTING_JWT}"
DATABASE_PATH="${APP_DIR}/data/tigercloud.sqlite"
EOF
  chmod 600 "${APP_DIR}/.env"

  echo -e "${CYAN}[*] Writing Nginx reverse proxy configuration (HTTP + WebSockets)...${NC}"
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

  echo -e "${CYAN}[*] Starting TigerCloud Panel with PM2 + systemd startup...${NC}"
  pm2 delete tigercloud-panel >/dev/null 2>&1 || true
  MODE=panel NODE_ENV=production pm2 start "${APP_DIR}/node_modules/.bin/tsx" \
    --name tigercloud-panel \
    --cwd "${APP_DIR}" \
    -- server.ts
  pm2 save
  pm2 startup systemd -u root --hp /root >/dev/null 2>&1 || true

  echo ""
  echo -e "${GREEN}==============================================================${NC}"
  echo -e "${GREEN}  TigerCloud Panel Installed & Running!${NC}"
  echo -e "${GREEN}==============================================================${NC}"
  echo -e "  Panel URL   : ${CYAN}${APP_URL_VAL}${NC}"
  echo -e "  First User  : Register at ${CYAN}${APP_URL_VAL}/register${NC} to claim ${GOLD}OWNER${NC} role."
  echo -e "  Cloudflared : Installed — paste your Panel Tunnel Token in ${GOLD}Admin -> Settings${NC}."
  echo -e "  Logs        : ${DIM}pm2 logs tigercloud-panel${NC}"
  echo ""
}

install_daemon() {
  local INPUT_PANEL_URL="${1:-}"
  local INPUT_NODE_TOKEN="${2:-}"
  local INPUT_DAEMON_PORT="${3:-1020}"
  local INPUT_CF_TOKEN="${4:-}"

  echo -e "${BLUE}==============================================================${NC}"
  echo -e "${CYAN}  TIGERCLOUD NODE DAEMON AUTO-CONNECT (MODE=daemon · Port ${INPUT_DAEMON_PORT})${NC}"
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

  # Open Daemon port in UFW automatically when UFW firewall is active
  if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -qi "Status: active"; then
    echo -e "${CYAN}[*] UFW is active — opening TCP port ${INPUT_DAEMON_PORT}...${NC}"
    ufw allow "${INPUT_DAEMON_PORT}/tcp" || true
  fi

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
    echo -e "  ${CYAN}1)${NC} Install ${GOLD}TigerCloud Panel${NC}        (Web UI + SQLite + Nginx + Cloudflared + PM2)"
    echo -e "  ${CYAN}2)${NC} Install ${GOLD}TigerCloud Daemon (Node)${NC} (Docker + Cloudflared + .env.daemon + PM2)"
    echo -e "  ${CYAN}3)${NC} Install ${GOLD}Playit.gg Agent${NC}          (Optional Zero-Port-Forward Tunnels)"
    echo -e "  ${CYAN}4)${NC} Check Service Status"
    echo -e "  ${CYAN}0)${NC} Exit"
    echo ""
    read -rp "$(echo -e "${GOLD}Select an option [0-4]: ${NC}")" CHOICE

    case "${CHOICE}" in
      1) install_panel; read -rp "Press Enter to return to menu..." _ ;;
      2) install_daemon; read -rp "Press Enter to return to menu..." _ ;;
      3) install_playit_agent; read -rp "Press Enter to return to menu..." _ ;;
      4) show_status; read -rp "Press Enter to return to menu..." _ ;;
      0) echo -e "${CYAN}Goodbye!${NC}"; exit 0 ;;
      *) echo -e "${RED}Invalid selection. Choose 0–4.${NC}"; sleep 1 ;;
    esac
  done
}

parse_args "$@"

case "${CLI_MODE}" in
  daemon)
    require_root
    install_daemon "${CLI_PANEL_URL}" "${CLI_NODE_TOKEN}" "${CLI_DAEMON_PORT}" "${CLI_CF_TOKEN}"
    ;;
  panel)
    require_root
    install_panel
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
