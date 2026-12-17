#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# TigerCloud Panel & Multi-Node Daemon — Zero-Systemd Installer
# Works on Standard VPS (Ubuntu/Debian), Docker Containers, GitHub Codespaces & Proot
#
# Quick CLI Modes:
#   1) All-in-One (Panel + Primary Local VPS Node on Port 1020):
#      bash setup.sh --all
#      bash setup.sh --panel
#   2) External Multi-Node Daemon (Run 1 or many isolated Daemons on the same or separate VPS):
#      bash <(curl -fsSL https://raw.githubusercontent.com/are35941-oss/Tigerpanel/main/setup.sh) \
#        --daemon --panel="https://YOUR_PANEL_URL" --token="tc_node_xxxxx" --port="1020" --name="node-1"
#   3) Panel Only (No local daemon):
#      bash setup.sh --panel-only
#   4) Docker Compose VPS Stack (Containerized Panel + Local Node + Host Docker Socket):
#      bash setup.sh --docker
# ==============================================================================

CYAN='\033[1;36m'
GOLD='\033[1;33m'
GREEN='\033[1;32m'
RED='\033[1;31m'
BLUE='\033[1;34m'
DIM='\033[0;37m'
NC='\033[0m'

REPO_URL="${TIGERCLOUD_REPO_URL:-https://github.com/are35941-oss/Tigerpanel.git}"
SCRIPT_SOURCE="${BASH_SOURCE[0]:-}"
if [[ -n "${SCRIPT_SOURCE}" && -f "${SCRIPT_SOURCE}" ]]; then
  SCRIPT_DIR="$(cd "$(dirname "${SCRIPT_SOURCE}")" && pwd)"
else
  SCRIPT_DIR="$(pwd)"
fi

if [[ -n "${INSTALL_DIR:-}" ]]; then
  APP_DIR="${INSTALL_DIR}"
elif [[ -n "${APP_DIR:-}" ]]; then
  APP_DIR="${APP_DIR}"
elif [[ -f "${SCRIPT_DIR}/package.json" && -f "${SCRIPT_DIR}/server.ts" ]]; then
  APP_DIR="${SCRIPT_DIR}"
elif [[ -f "$(pwd)/package.json" && -f "$(pwd)/server.ts" ]]; then
  APP_DIR="$(pwd)"
else
  APP_DIR="/opt/tigercloud/app"
fi
INSTALL_DIR="${APP_DIR}"

NODES_ENV_BASE="/opt/tigercloud/nodes"
VOLUMES_BASE="/var/lib/tigercloud/volumes"
RUN_DIR="/tmp/tigercloud-run"

CLI_MODE=""
CLI_PANEL_URL=""
CLI_NODE_TOKEN=""
CLI_CF_TOKEN=""
CLI_DAEMON_PORT="1020"
CLI_PANEL_PORT=""
CLI_PORT_EXPLICIT="false"
CLI_NODE_NAME=""
CLI_DOMAIN=""
DEPS_BOOTSTRAPPED="false"

print_usage() {
  cat <<'EOF'
TigerCloud Panel & Multi-Node Daemon Installer (Zero-Systemd · PM2 + nohup fallback)

Usage:
  Interactive menu:
    bash setup.sh

  1) Install Panel + Local Node (All-in-One, auto-detects VPS IP/RAM/Disk/CPU):
    bash setup.sh --all
    bash setup.sh --panel --panel-port=8080

  2) Install Multi-Node Daemon (supports multiple isolated nodes on 1 or more machines):
    bash setup.sh --daemon --panel="https://YOUR_PANEL_URL" --token="tc_node_xxxxx" --port="1020" --name="node-1"
    bash setup.sh --daemon --panel="https://YOUR_PANEL_URL" --token="tc_node_yyyyy" --port="1021" --name="node-2"

  3) Install Panel Only (without local daemon):
    bash setup.sh --panel-only --panel-port=8080

  4) Docker Compose Stack (Containerized Panel + Local Node for Docker VPS):
    bash setup.sh --docker --panel-port=3000

Options:
  --all                   Install Panel (custom port, default 3000) + Primary Local Node Daemon (Port 1020)
  --panel                 Alias for --all (or Panel URL when combined with --daemon)
  --panel=<URL>           TigerCloud Panel URL for --daemon mode (e.g. https://panel.tigercloud.in)
  --panel-port=<PORT>     Custom port for the TigerCloud Web Panel (1-65535, default: 3000)
  --panel-only            Install only the TigerCloud Web Panel (no local daemon)
  --docker                Deploy containerized Panel + Local Node via Docker Compose (port 3000/custom)
  --daemon                Install and start an isolated Node Daemon non-interactively
  --token=<TOKEN>         Node Auth Token generated in Admin -> Nodes (tc_node_...)
  --name=<NODE_SLUG>      Unique Node Slug for Multi-Node isolation (e.g. node-1, node-2)
  --port=<PORT>           Daemon HTTP/WS port (default: 1020; auto-increments if already in use)
  --cf-token=<TOKEN>      Optional Cloudflare Tunnel (cloudflared) token
  --domain=<DOMAIN>       Optional Panel domain for Nginx / APP_URL
  --playit                Install Playit.gg tunnel agent
  --status                Show PM2 / background daemon, Docker & cloudflared status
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
      --docker)
        CLI_MODE="docker"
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
      --name=*)
        CLI_NODE_NAME="${1#*=}"
        shift
        ;;
      --name)
        CLI_NODE_NAME="${2:-}"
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
      --panel-port=*)
        CLI_PANEL_PORT="${1#*=}"
        shift
        ;;
      --panel-port)
        CLI_PANEL_PORT="${2:-3000}"
        shift 2
        ;;
      --port=*)
        CLI_DAEMON_PORT="${1#*=}"
        CLI_PORT_EXPLICIT="true"
        shift
        ;;
      --port)
        CLI_DAEMON_PORT="${2:-1020}"
        CLI_PORT_EXPLICIT="true"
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

has_systemd() {
  if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
    return 0
  else
    return 1
  fi
}

run_privileged() {
  if [[ "${EUID}" -eq 0 ]]; then
    "$@"
  elif command -v sudo >/dev/null 2>&1; then
    sudo "$@"
  else
    "$@"
  fi
}

sanitize_node_slug() {
  local raw="${1:-}"
  local cleaned
  cleaned="$(printf '%s' "${raw}" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9_-]//g' | cut -c1-48)"
  if [[ -z "${cleaned}" ]]; then
    cleaned="node-1"
  fi
  printf '%s' "${cleaned}"
}

detect_next_node_slug() {
  local env_dir="$1"
  local idx=1
  while [[ -f "${env_dir}/node-${idx}.env" ]]; do
    idx=$((idx + 1))
  done
  printf 'node-%d' "${idx}"
}

is_port_in_use() {
  local port="$1"
  if command -v ss >/dev/null 2>&1; then
    if ss -ltn 2>/dev/null | awk '{print $4}' | grep -Eq "(:|\\])${port}$"; then
      return 0
    fi
  elif command -v netstat >/dev/null 2>&1; then
    if netstat -ltn 2>/dev/null | awk '{print $4}' | grep -Eq "(:|\\])${port}$"; then
      return 0
    fi
  elif command -v node >/dev/null 2>&1; then
    if node -e "const n=require('net');const s=n.createServer();s.once('error',()=>process.exit(0));s.once('listening',()=>s.close(()=>process.exit(1)));s.listen(${port},'0.0.0.0');" 2>/dev/null; then
      return 0
    fi
  fi
  return 1
}

find_available_port() {
  local port="${1:-1020}"
  if ! [[ "${port}" =~ ^[0-9]+$ ]] || (( port < 1020 || port > 65535 )); then
    port=1020
  fi
  local attempts=0
  while is_port_in_use "${port}" && (( attempts < 100 && port < 65535 )); do
    port=$((port + 1))
    attempts=$((attempts + 1))
  done
  printf '%d' "${port}"
}

has_interactive_tty() {
  [[ -t 0 ]] && return 0
  if [[ -r /dev/tty && -w /dev/tty ]]; then
    return 0
  fi
  return 1
}

prompt_read() {
  local __var="$1"
  local __prompt="$2"
  local __default="${3:-}"
  local __val=""
  if [[ -t 0 ]]; then
    read -rp "${__prompt}" __val || __val=""
  elif [[ -r /dev/tty && -w /dev/tty ]]; then
    read -rp "${__prompt}" __val < /dev/tty || __val=""
  else
    __val=""
  fi
  if [[ -z "${__val}" && -n "${__default}" ]]; then
    __val="${__default}"
  fi
  printf -v "${__var}" '%s' "${__val}"
}

resolve_panel_port() {
  local daemon_port="${1:-1020}"
  local candidate="${CLI_PANEL_PORT:-}"

  while true; do
    if [[ -z "${candidate}" ]]; then
      if has_interactive_tty; then
        prompt_read candidate "$(echo -e "${GOLD}Enter custom port for TigerCloud Panel [default: 3000]: ${NC}")" "3000"
      else
        candidate="3000"
      fi
    fi

    candidate="$(printf '%s' "${candidate}" | tr -d '[:space:]')"
    if ! [[ "${candidate}" =~ ^[0-9]+$ ]] || (( candidate < 1 || candidate > 65535 )); then
      echo -e "${RED}[ERROR] Invalid port '${candidate}'. Enter a number between 1 and 65535.${NC}" >&2
      if [[ -n "${CLI_PANEL_PORT}" ]] || ! has_interactive_tty; then
        exit 1
      fi
      candidate=""
      continue
    fi

    if (( candidate == 1020 || candidate == daemon_port )); then
      echo -e "${RED}[ERROR] Port ${candidate} conflicts with the Node Daemon port (${daemon_port}). Choose a different port.${NC}" >&2
      if [[ -n "${CLI_PANEL_PORT}" ]] || ! has_interactive_tty; then
        exit 1
      fi
      candidate=""
      continue
    fi

    printf '%d' "${candidate}"
    return 0
  done
}

print_banner() {
  clear 2>/dev/null || true
  echo -e "${CYAN}"
  cat <<'EOF'
  _____ _                 ____ _                 _
 |_   _(_) __ _  ___ _ __/ ___| | ___  _   _  __| |
   | | | |/ _` |/ _ \ '__| |   | |/ _ \| | | |/ _` |
   | | | | (_| |  __/ |  | |___| | (_) | |_| | (_| |
   |_| |_|\__, |\___|_|   \____|_|\___/ \__,_|\__,_|
          |___/   Game Server Control Panel & Multi-Node Daemon
EOF
  echo -e "${NC}"
  echo -e "${GOLD}  Zero-Systemd (PM2 + nohup) · Multi-Node Isolated Daemons · Docker · Cloudflared${NC}"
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
  if command -v ufw >/dev/null 2>&1 && run_privileged ufw status 2>/dev/null | grep -qi "Status: active"; then
    for rule in "$@"; do
      echo -e "${CYAN}[*] UFW active — allowing ${rule}...${NC}"
      run_privileged ufw allow "${rule}" || true
    done
  fi
}

ensure_app_checkout() {
  if [[ -f "${APP_DIR}/package.json" && -f "${APP_DIR}/server.ts" ]]; then
    INSTALL_DIR="${APP_DIR}"
    if [[ -d "${APP_DIR}/.git" && "${TIGERCLOUD_SKIP_PULL:-0}" != "1" ]]; then
      echo -e "${CYAN}[*] Syncing latest TigerCloud updates in ${APP_DIR}...${NC}"
      git -C "${APP_DIR}" fetch --depth 1 origin main >/dev/null 2>&1 || true
      git -C "${APP_DIR}" pull --ff-only >/dev/null 2>&1 || true
    fi
    return 0
  fi

  echo -e "${CYAN}[*] Preparing TigerCloud source in ${APP_DIR}...${NC}"
  if ! mkdir -p "$(dirname "${APP_DIR}")" 2>/dev/null; then
    APP_DIR="${HOME}/.tigercloud/app"
    mkdir -p "$(dirname "${APP_DIR}")"
  fi
  INSTALL_DIR="${APP_DIR}"

  if [[ -d "${APP_DIR}/.git" ]]; then
    git -C "${APP_DIR}" fetch --depth 1 origin main >/dev/null 2>&1 || true
    git -C "${APP_DIR}" pull --ff-only >/dev/null 2>&1 || true
  else
    rm -rf "${APP_DIR}"
    git clone --depth 1 "${REPO_URL}" "${APP_DIR}"
  fi
}

bootstrap_dependencies() {
  if [[ "${DEPS_BOOTSTRAPPED}" == "true" ]]; then
    return 0
  fi

  echo -e "${BLUE}==============================================================${NC}"
  echo -e "${CYAN}  STEP 0: INSTALLING & UPDATING ALL SYSTEM DEPENDENCIES${NC}"
  echo -e "${BLUE}==============================================================${NC}"

  export DEBIAN_FRONTEND=noninteractive

  if command -v apt-get >/dev/null 2>&1; then
    if [[ "${EUID}" -eq 0 ]] || command -v sudo >/dev/null 2>&1; then
      echo -e "${CYAN}[*] Updating APT package lists & installing core system packages...${NC}"
      run_privileged apt-get update -y || true
      run_privileged apt-get install -y --no-install-recommends \
        curl wget ca-certificates gnupg build-essential python3 python3-setuptools git sqlite3 \
        tar gzip unzip openssl openssh-client iproute2 procps psmisc || \
        run_privileged apt-get install -y \
          curl wget ca-certificates gnupg build-essential python3 git sqlite3 \
          tar gzip unzip openssl openssh-client iproute2 procps psmisc || true
    else
      echo -e "${GOLD}[!] Non-root environment without sudo — skipping system APT updates.${NC}"
    fi
  elif command -v dnf >/dev/null 2>&1; then
    if [[ "${EUID}" -eq 0 ]] || command -v sudo >/dev/null 2>&1; then
      echo -e "${CYAN}[*] Installing DNF dependencies...${NC}"
      run_privileged dnf install -y curl wget ca-certificates gcc-c++ make python3 git sqlite tar gzip unzip openssl openssh-clients iproute procps-ng psmisc || true
    fi
  elif command -v apk >/dev/null 2>&1; then
    if [[ "${EUID}" -eq 0 ]] || command -v sudo >/dev/null 2>&1; then
      echo -e "${CYAN}[*] Installing Alpine APK dependencies...${NC}"
      run_privileged apk update || true
      run_privileged apk add --no-cache bash curl wget ca-certificates build-base python3 git sqlite tar gzip unzip openssl openssh-client iproute2 procps psmisc || true
    fi
  fi

  echo -e "${CYAN}[*] Checking & updating Node.js 20 LTS and PM2...${NC}"
  if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | cut -d. -f1 | tr -d 'v')" -lt 20 ]]; then
    if command -v apt-get >/dev/null 2>&1; then
      curl -fsSL https://deb.nodesource.com/setup_20.x | run_privileged bash -
      run_privileged apt-get install -y nodejs
    elif command -v dnf >/dev/null 2>&1; then
      curl -fsSL https://rpm.nodesource.com/setup_20.x | run_privileged bash -
      run_privileged dnf install -y nodejs
    elif command -v apk >/dev/null 2>&1; then
      run_privileged apk add --no-cache nodejs npm
    else
      echo -e "${RED}[ERROR] Node.js 20+ is required. Please install Node.js 20+ first.${NC}"
      exit 1
    fi
  fi

  if ! command -v pm2 >/dev/null 2>&1; then
    echo -e "${CYAN}[*] Installing PM2 process supervisor...${NC}"
    run_privileged npm install --legacy-peer-deps -g pm2@latest || npm install --legacy-peer-deps -g pm2@latest || true
  else
    echo -e "${CYAN}[*] Updating PM2 process supervisor...${NC}"
    run_privileged npm install --legacy-peer-deps -g pm2@latest >/dev/null 2>&1 || npm install --legacy-peer-deps -g pm2@latest >/dev/null 2>&1 || true
  fi

  local pm2_ver="unavailable (will use nohup fallback)"
  if command -v pm2 >/dev/null 2>&1; then
    pm2_ver="$(pm2 -v 2>/dev/null || echo 'installed')"
  fi

  DEPS_BOOTSTRAPPED="true"
  echo -e "${GREEN}[+] Dependencies ready: Node $(node -v), npm $(npm -v), git $(git --version 2>/dev/null | awk '{print $3}' || echo 'ok'), PM2 ${pm2_ver}.${NC}"
  echo ""
}

install_node20_and_pm2() {
  bootstrap_dependencies
}

start_docker_gracefully() {
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    echo -e "${GREEN}[+] Docker Engine is already running.${NC}"
    return 0
  fi

  if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
    run_privileged systemctl enable --now docker || true
  else
    echo -e "${GOLD}[!] systemd not detected (Docker/Codespace/Proot) — starting Docker daemon gracefully...${NC}"
    if command -v service >/dev/null 2>&1; then
      run_privileged service docker start >/dev/null 2>&1 || true
    fi
    if ! docker info >/dev/null 2>&1 && command -v dockerd >/dev/null 2>&1; then
      mkdir -p "${RUN_DIR}"
      nohup run_privileged dockerd >"${RUN_DIR}/dockerd.log" 2>&1 &
      sleep 2
    fi
  fi

  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    echo -e "${GREEN}[+] Docker Engine is active and running.${NC}"
  else
    echo -e "${GOLD}[!] Docker socket is not reachable in this container/proot — Daemon will still connect ONLINE and manage host telemetry.${NC}"
  fi
}

install_docker_engine() {
  if command -v docker >/dev/null 2>&1; then
    echo -e "${GREEN}[+] Docker CLI detected: $(docker --version)${NC}"
  elif [[ "${EUID}" -eq 0 ]] || command -v sudo >/dev/null 2>&1; then
    echo -e "${CYAN}[*] Installing official Docker Engine (get.docker.com)...${NC}"
    curl -fsSL https://get.docker.com | run_privileged sh || \
      echo -e "${GOLD}[!] Docker Engine install skipped in restricted container environment.${NC}"
  else
    echo -e "${GOLD}[!] Non-root restricted environment detected; skipping Docker Engine installation.${NC}"
  fi
  if [[ -n "${SUDO_USER:-}" ]] && getent group docker >/dev/null 2>&1; then
    run_privileged usermod -aG docker "${SUDO_USER}" || true
  fi
  start_docker_gracefully
}

install_cloudflared() {
  if command -v cloudflared >/dev/null 2>&1; then
    echo -e "${GREEN}[+] cloudflared already installed: $(cloudflared --version | head -n 1)${NC}"
    return 0
  fi

  if ! command -v apt-get >/dev/null 2>&1 || ([[ "${EUID}" -ne 0 ]] && ! command -v sudo >/dev/null 2>&1); then
    echo -e "${GOLD}[!] Skipping system cloudflared package install in non-root/non-apt environment.${NC}"
    return 0
  fi

  echo -e "${CYAN}[*] Installing official Cloudflare Tunnel (cloudflared) package...${NC}"
  run_privileged mkdir -p --mode=0755 /usr/share/keyrings
  curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | run_privileged tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null || true
  echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' \
    | run_privileged tee /etc/apt/sources.list.d/cloudflared.list >/dev/null || true

  if run_privileged apt-get update -y && run_privileged apt-get install -y cloudflared; then
    echo -e "${GREEN}[+] cloudflared installed: $(cloudflared --version | head -n 1)${NC}"
  else
    echo -e "${GOLD}[!] APT repo unavailable; installing cloudflared release binary...${NC}"
    local ARCH
    ARCH="$(dpkg --print-architecture 2>/dev/null || echo amd64)"
    if curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${ARCH}.deb" -o /tmp/cloudflared.deb; then
      run_privileged dpkg -i /tmp/cloudflared.deb || run_privileged apt-get -f install -y || true
      rm -f /tmp/cloudflared.deb
    fi
    if command -v cloudflared >/dev/null 2>&1; then
      echo -e "${GREEN}[+] cloudflared installed: $(cloudflared --version | head -n 1)${NC}"
    fi
  fi
}

configure_nginx_optional() {
  local PANEL_DOMAIN="$1"
  local ENABLE_SSL="$2"
  local SSL_EMAIL="$3"
  local PANEL_PORT="${4:-3000}"

  if ! command -v apt-get >/dev/null 2>&1 || ([[ "${EUID}" -ne 0 ]] && ! command -v sudo >/dev/null 2>&1); then
    echo -e "${GOLD}[!] Skipping Nginx reverse proxy setup in restricted container environment.${NC}"
    return 0
  fi

  echo -e "${CYAN}[*] Installing & configuring Nginx reverse proxy (HTTP + WebSockets -> 127.0.0.1:${PANEL_PORT})...${NC}"
  run_privileged apt-get install -y nginx

  if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
    run_privileged systemctl enable --now nginx || true
  else
    run_privileged service nginx start >/dev/null 2>&1 || run_privileged nginx || true
  fi

  run_privileged tee /etc/nginx/sites-available/tigercloud.conf >/dev/null <<EOF
server {
    listen 80;
    server_name ${PANEL_DOMAIN};

    client_max_body_size 100M;

    location / {
        proxy_pass http://127.0.0.1:${PANEL_PORT};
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
        proxy_pass http://127.0.0.1:${PANEL_PORT};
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

  run_privileged ln -sf /etc/nginx/sites-available/tigercloud.conf /etc/nginx/sites-enabled/tigercloud.conf
  run_privileged rm -f /etc/nginx/sites-enabled/default
  run_privileged nginx -t

  if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
    run_privileged systemctl reload nginx
  else
    run_privileged nginx -s reload 2>/dev/null || run_privileged service nginx reload 2>/dev/null || true
  fi

  if [[ "${ENABLE_SSL,,}" == "y" && "${PANEL_DOMAIN}" != "_" ]]; then
    echo -e "${CYAN}[*] Provisioning Let's Encrypt SSL certificate via Certbot...${NC}"
    run_privileged apt-get install -y certbot python3-certbot-nginx
    run_privileged certbot --nginx -d "${PANEL_DOMAIN}" --non-interactive --agree-tos -m "${SSL_EMAIL:-admin@${PANEL_DOMAIN}}" --redirect || \
      echo -e "${GOLD}[!] Certbot SSL failed (verify DNS A record points to this VPS). Panel remains reachable via HTTP.${NC}"
  fi
}

free_port() {
  local port="$1"
  if ! [[ "${port}" =~ ^[0-9]+$ ]]; then
    return 0
  fi
  if command -v fuser >/dev/null 2>&1; then
    run_privileged fuser -k "${port}/tcp" >/dev/null 2>&1 || true
  fi
  if command -v lsof >/dev/null 2>&1; then
    local pids
    pids="$(run_privileged lsof -t -iTCP:"${port}" -sTCP:LISTEN 2>/dev/null || true)"
    if [[ -n "${pids}" ]]; then
      # shellcheck disable=SC2086
      run_privileged kill -9 ${pids} >/dev/null 2>&1 || true
    fi
  fi
}

verify_build_artifacts() {
  local require_frontend="${1:-true}"
  if [[ "${require_frontend}" == "true" && ! -f "${APP_DIR}/dist/index.html" ]]; then
    echo -e "${RED}[ERROR] Build failed: ${APP_DIR}/dist/index.html is missing. Stopping before PM2 startup.${NC}"
    exit 1
  fi
  if [[ ! -f "${APP_DIR}/dist/server/server.mjs" ]]; then
    echo -e "${RED}[ERROR] Build failed: ${APP_DIR}/dist/server/server.mjs is missing. Stopping before PM2 startup.${NC}"
    exit 1
  fi
}

prepare_node_runtime() {
  cd "${APP_DIR}"
  rm -f "${APP_DIR}"/core.[0-9]* 2>/dev/null || true
  ulimit -c 0 2>/dev/null || true

  if [[ -d "${APP_DIR}/node_modules/better-sqlite3" ]]; then
    if ! node -e "import('better-sqlite3').then(({default:D})=>{const d=new D('/tmp/tc-sqlite-probe.db');d.pragma('journal_mode = DELETE');d.prepare('SELECT 1').get();d.close();}).catch(()=>process.exit(1))" >/dev/null 2>&1; then
      echo -e "${GOLD}[!] Rebuilding better-sqlite3 native addon for Node $(node -v)...${NC}"
      npm rebuild better-sqlite3 --build-from-source || npm rebuild better-sqlite3 || true
    fi
    rm -f /tmp/tc-sqlite-probe.db /tmp/tc-sqlite-probe.db-wal /tmp/tc-sqlite-probe.db-shm 2>/dev/null || true
  fi
}

install_and_build_app() {
  local build_target="${1:-full}"
  cd "${APP_DIR}"
  rm -f "${APP_DIR}"/core.[0-9]* 2>/dev/null || true
  ulimit -c 0 2>/dev/null || true

  local total_ram_mb
  total_ram_mb="$(free -m 2>/dev/null | awk '/^Mem:/ {print $2}' || echo 1024)"
  if ! [[ "${total_ram_mb}" =~ ^[0-9]+$ ]]; then
    total_ram_mb=1024
  fi
  local heap_limit="1536"
  if (( total_ram_mb < 1800 )); then
    heap_limit="1024"
  fi

  export RAYON_NUM_THREADS=2
  export TOKIO_WORKER_THREADS=2
  export UV_THREADPOOL_SIZE=2
  export GOMAXPROCS=2
  export NODE_OPTIONS="--max-old-space-size=${heap_limit}"

  if [[ "${build_target}" == "full" || ! -d "${APP_DIR}/node_modules" ]]; then
    npm install --legacy-peer-deps --no-audit --no-fund
  fi
  prepare_node_runtime

  if [[ "${build_target}" == "full" ]]; then
    if ! npm run build; then
      echo -e "${RED}[ERROR] Build failed (npm run build). Aborting PM2 startup.${NC}"
      exit 1
    fi
    verify_build_artifacts "true"
  else
    if ! npm run build:server; then
      echo -e "${RED}[ERROR] Server build failed (npm run build:server). Aborting PM2 startup.${NC}"
      exit 1
    fi
    verify_build_artifacts "false"
  fi
  unset NODE_OPTIONS
}

# ==============================================================================
# Zero-Systemd Process Runner: PM2 (compiled Node bundle) + automatic nohup fallback
# ==============================================================================
start_nohup_service() {
  local PROC_NAME="$1"
  local ENV_FILE="$2"
  shift 2

  mkdir -p "${RUN_DIR}"
  local PID_FILE="${RUN_DIR}/${PROC_NAME}.pid"
  local LOG_FILE="${RUN_DIR}/${PROC_NAME}.log"
  local COMPILED_BIN="${APP_DIR}/dist/server/server.mjs"
  local TSX_BIN="${APP_DIR}/node_modules/.bin/tsx"

  if [[ -f "${PID_FILE}" ]]; then
    local OLD_PID
    OLD_PID="$(cat "${PID_FILE}" 2>/dev/null || true)"
    if [[ -n "${OLD_PID}" ]] && kill -0 "${OLD_PID}" 2>/dev/null; then
      kill "${OLD_PID}" 2>/dev/null || true
      sleep 1
    fi
    rm -f "${PID_FILE}"
  fi

  (
    cd "${APP_DIR}"
    ulimit -c 0 2>/dev/null || true
    if [[ -n "${ENV_FILE}" && -f "${ENV_FILE}" ]]; then
      set -a
      # shellcheck disable=SC1090
      source "${ENV_FILE}"
      set +a
    fi
    if [[ -f "${COMPILED_BIN}" ]]; then
      nohup env UV_THREADPOOL_SIZE=2 SQLITE_JOURNAL_MODE=DELETE NODE_OPTIONS=--max-old-space-size=768 "$@" node "${COMPILED_BIN}" >>"${LOG_FILE}" 2>&1 &
    else
      nohup env UV_THREADPOOL_SIZE=2 SQLITE_JOURNAL_MODE=DELETE NODE_OPTIONS=--max-old-space-size=768 "$@" "${TSX_BIN}" server.ts >>"${LOG_FILE}" 2>&1 &
    fi
    echo $! > "${PID_FILE}"
  )
  sleep 1
  local NEW_PID
  NEW_PID="$(cat "${PID_FILE}" 2>/dev/null || true)"
  echo -e "${GREEN}[+] ${PROC_NAME} started in background (PID: ${NEW_PID:-unknown} · Log: ${LOG_FILE}).${NC}"
}

start_managed_service() {
  local PROC_NAME="$1"
  local ENV_FILE="$2"
  shift 2
  # Remaining args are KEY=VALUE env pairs

  mkdir -p "${RUN_DIR}"
  local PID_FILE="${RUN_DIR}/${PROC_NAME}.pid"
  local LOG_FILE="${RUN_DIR}/${PROC_NAME}.log"
  local PM2_START_LOG="${RUN_DIR}/${PROC_NAME}.pm2-start.log"
  local COMPILED_BIN="${APP_DIR}/dist/server/server.mjs"
  local TSX_BIN="${APP_DIR}/node_modules/.bin/tsx"

  rm -f "${APP_DIR}"/core.[0-9]* 2>/dev/null || true
  ulimit -c 0 2>/dev/null || true

  # Stop any prior nohup fallback process cleanly
  if [[ -f "${PID_FILE}" ]]; then
    local OLD_PID
    OLD_PID="$(cat "${PID_FILE}" 2>/dev/null || true)"
    if [[ -n "${OLD_PID}" ]] && kill -0 "${OLD_PID}" 2>/dev/null; then
      kill "${OLD_PID}" 2>/dev/null || true
      sleep 1
    fi
    rm -f "${PID_FILE}"
  fi

  # Primary Supervisor: PM2 (zero systemd needed!)
  if command -v pm2 >/dev/null 2>&1; then
    echo -e "${CYAN}[*] Starting ${PROC_NAME} with PM2...${NC}"
    pm2 delete "${PROC_NAME}" >/dev/null 2>&1 || true
    : > "${PM2_START_LOG}"

    local PM2_OK=false
    local ECOSYSTEM_CANDIDATES=()
    if [[ -f "${INSTALL_DIR}/ecosystem.config.js" ]]; then
      ECOSYSTEM_CANDIDATES+=("${INSTALL_DIR}/ecosystem.config.js")
    fi
    if [[ -f "${INSTALL_DIR}/ecosystem.config.cjs" ]]; then
      ECOSYSTEM_CANDIDATES+=("${INSTALL_DIR}/ecosystem.config.cjs")
    fi

    local eco_file
    for eco_file in "${ECOSYSTEM_CANDIDATES[@]}"; do
      if (cd "${INSTALL_DIR}" && env UV_THREADPOOL_SIZE=2 SQLITE_JOURNAL_MODE=DELETE NODE_OPTIONS=--max-old-space-size=768 "$@" pm2 start "${eco_file}" --only "${PROC_NAME}" --update-env) >>"${PM2_START_LOG}" 2>&1; then
        PM2_OK=true
        break
      fi
    done

    if [[ "${PM2_OK}" != "true" ]]; then
      if [[ -f "${COMPILED_BIN}" ]]; then
        if (cd "${INSTALL_DIR}" && env UV_THREADPOOL_SIZE=2 SQLITE_JOURNAL_MODE=DELETE NODE_OPTIONS=--max-old-space-size=768 "$@" pm2 start "${COMPILED_BIN}" \
          --name "${PROC_NAME}" \
          --cwd "${INSTALL_DIR}" \
          --interpreter node \
          --max-restarts 10 \
          --min-uptime 10s \
          --restart-delay 5000 \
          --update-env) >>"${PM2_START_LOG}" 2>&1; then
          PM2_OK=true
        fi
      elif (cd "${INSTALL_DIR}" && env UV_THREADPOOL_SIZE=2 SQLITE_JOURNAL_MODE=DELETE NODE_OPTIONS=--max-old-space-size=768 "$@" pm2 start "${TSX_BIN}" \
        --name "${PROC_NAME}" \
        --cwd "${INSTALL_DIR}" \
        --interpreter none \
        --max-restarts 10 \
        --min-uptime 10s \
        --restart-delay 5000 \
        --update-env \
        -- server.ts) >>"${PM2_START_LOG}" 2>&1; then
        PM2_OK=true
      fi
    fi

    if [[ "${PM2_OK}" == "true" ]]; then
      pm2 save >/dev/null 2>&1 || true
      if command -v timeout >/dev/null 2>&1; then
        if has_systemd; then
          timeout 10 run_privileged env PATH="$PATH" pm2 startup systemd -u "${USER:-root}" --hp "${HOME:-/root}" >/dev/null 2>&1 || \
            timeout 10 pm2 startup >/dev/null 2>&1 || true
        else
          timeout 10 pm2 startup >/dev/null 2>&1 || true
        fi
      else
        pm2 startup >/dev/null 2>&1 || true
      fi
      echo -e "${GREEN}[+] ${PROC_NAME} launched under PM2 (cwd: ${INSTALL_DIR} · logs: pm2 logs ${PROC_NAME}).${NC}"
      return 0
    fi

    echo -e "${GOLD}[!] PM2 start warning (${PM2_START_LOG}):${NC}"
    tail -n 10 "${PM2_START_LOG}" 2>/dev/null || true
    echo -e "${GOLD}[!] Switching to nohup background supervisor...${NC}"
  else
    echo -e "${GOLD}[!] PM2 unavailable — starting ${PROC_NAME} via nohup background supervisor...${NC}"
  fi

  start_nohup_service "${PROC_NAME}" "${ENV_FILE}" "$@"
}

check_http_200() {
  local url="$1"
  local code
  code="$(curl -sS -o /dev/null -w "%{http_code}" --max-time 2 "${url}" 2>/dev/null || echo "000")"
  [[ "${code}" == "200" ]]
}

verify_or_fallback_service() {
  local PROC_NAME="$1"
  local ENV_FILE="$2"
  local HEALTH_URL="$3"
  shift 3

  echo -e "${CYAN}[*] Polling ${HEALTH_URL} every 2s (up to 30s) for ${PROC_NAME}...${NC}"

  local attempts=0
  local HEALTH_OK=false
  while (( attempts < 15 )); do
    if check_http_200 "${HEALTH_URL}"; then
      HEALTH_OK=true
      break
    fi
    sleep 2
    attempts=$((attempts + 1))
  done

  local PM2_STATUS_LINE=""
  if command -v pm2 >/dev/null 2>&1; then
    pm2 status || true
    PM2_STATUS_LINE="$(pm2 jlist 2>/dev/null | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{try{const idx=d.indexOf('[');const arr=JSON.parse(idx>=0?d.slice(idx):d);const p=arr.find(x=>x.name===process.argv[1]);console.log(p?.pm2_env?.status||'missing');}catch{console.log('unknown');}})" "${PROC_NAME}" 2>/dev/null || echo "unknown")"
  fi

  if [[ "${HEALTH_OK}" == "true" && ( "${PM2_STATUS_LINE}" == "online" || "${PM2_STATUS_LINE}" == "" || "${PM2_STATUS_LINE}" == "unknown" ) ]]; then
    echo -e "${GREEN}✅ ONLINE — ${PROC_NAME} returned HTTP 200 (${HEALTH_URL})${NC}"
    return 0
  fi

  echo -e "${RED}[!] ${PROC_NAME} failed to return HTTP 200 within 30s (PM2 status: ${PM2_STATUS_LINE:-unavailable}). Last 30 log lines:${NC}"
  if command -v pm2 >/dev/null 2>&1; then
    pm2 logs "${PROC_NAME}" --nostream --lines 30 2>/dev/null || true
    pm2 delete "${PROC_NAME}" >/dev/null 2>&1 || true
    pm2 save >/dev/null 2>&1 || true
  fi
  rm -f "${APP_DIR}"/core.[0-9]* 2>/dev/null || true

  echo -e "${GOLD}[!] Switching ${PROC_NAME} to direct Node supervisor fallback...${NC}"
  start_nohup_service "${PROC_NAME}" "${ENV_FILE}" "$@"

  local fallback_attempts=0
  while (( fallback_attempts < 15 )); do
    if check_http_200 "${HEALTH_URL}"; then
      echo -e "${GREEN}✅ ONLINE — ${PROC_NAME} recovered cleanly and returned HTTP 200 (${HEALTH_URL})${NC}"
      return 0
    fi
    sleep 2
    fallback_attempts=$((fallback_attempts + 1))
  done

  echo -e "${RED}[ERROR] ${PROC_NAME} failed to bind ${HEALTH_URL} after 30s. Recent logs:${NC}"
  tail -n 30 "${RUN_DIR}/${PROC_NAME}.log" 2>/dev/null || true
  return 1
}

resolve_writable_dir() {
  local preferred="$1"
  local fallback="$2"
  if mkdir -p "${preferred}" 2>/dev/null && [[ -w "${preferred}" ]]; then
    printf '%s' "${preferred}"
  else
    mkdir -p "${fallback}"
    printf '%s' "${fallback}"
  fi
}

install_all_in_one() {
  echo -e "${BLUE}==============================================================${NC}"
  echo -e "${CYAN}  OPTION 1: INSTALL PANEL + LOCAL NODE (ALL-IN-ONE · MODE=both)${NC}"
  echo -e "${BLUE}==============================================================${NC}"

  install_node20_and_pm2
  install_docker_engine
  if [[ -n "${CLI_CF_TOKEN}" ]]; then
    install_cloudflared
  fi
  ensure_app_checkout

  local VPS_IP
  VPS_IP="$(detect_public_ip)"
  local RAM_MB DISK_MB CPU_CORES
  RAM_MB="$(free -m 2>/dev/null | awk '/^Mem:/ {print $2}' || echo 0)"
  DISK_MB="$(df -Pm / 2>/dev/null | awk 'NR==2 {print $2}' || echo 0)"
  CPU_CORES="$(nproc 2>/dev/null || echo 1)"

  local NODE_SLUG
  NODE_SLUG="$(sanitize_node_slug "${CLI_NODE_NAME:-node-1}")"

  # Stop any conflicting prior TigerCloud PM2 processes before inspecting ports
  if command -v pm2 >/dev/null 2>&1; then
    pm2 delete tigercloud-panel >/dev/null 2>&1 || true
    pm2 delete "tigercloud-daemon-${NODE_SLUG}" >/dev/null 2>&1 || true
  fi
  free_port "${CLI_DAEMON_PORT:-1020}"

  local FINAL_PORT
  FINAL_PORT="$(find_available_port "${CLI_DAEMON_PORT}")"

  echo -e "${GREEN}[+] Auto-detected Host Hardware:${NC}"
  echo -e "    Public IP : ${CYAN}${VPS_IP}${NC}"
  echo -e "    CPU Cores : ${CYAN}${CPU_CORES} vCPU${NC}"
  echo -e "    Total RAM : ${CYAN}${RAM_MB} MB${NC}"
  echo -e "    Total Disk: ${CYAN}${DISK_MB} MB${NC}"
  echo -e "    Node Port : ${CYAN}${FINAL_PORT}${NC} (${NODE_SLUG})"

  local PANEL_PORT
  PANEL_PORT="$(resolve_panel_port "${FINAL_PORT}")"

  local PANEL_DOMAIN="${CLI_DOMAIN}"
  local ENABLE_SSL="n"
  local SSL_EMAIL=""

  if [[ -z "${CLI_MODE}" ]] && has_interactive_tty; then
    echo ""
    prompt_read PANEL_DOMAIN "$(echo -e "${GOLD}Enter Panel Domain (or press Enter to use ${VPS_IP}:${PANEL_PORT}): ${NC}")" ""
    if [[ -n "${PANEL_DOMAIN}" ]]; then
      prompt_read ENABLE_SSL "$(echo -e "${GOLD}Configure free Let's Encrypt SSL with Certbot? (y/N): ${NC}")" "n"
      if [[ "${ENABLE_SSL,,}" == "y" ]]; then
        prompt_read SSL_EMAIL "$(echo -e "${GOLD}Enter email for Let's Encrypt SSL: ${NC}")" ""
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
    APP_URL_VAL="http://${VPS_IP}:${PANEL_PORT}"
  fi

  echo -e "${CYAN}[*] Installing dependencies & building TigerCloud Panel frontend + server...${NC}"
  install_and_build_app "full"

  local EXISTING_JWT=""
  local EXISTING_NODE_TOKEN=""
  if [[ -f "${APP_DIR}/.env" ]] && grep -q '^JWT_SECRET=' "${APP_DIR}/.env"; then
    EXISTING_JWT="$(grep '^JWT_SECRET=' "${APP_DIR}/.env" | cut -d'=' -f2- | tr -d '"')"
  fi
  if [[ -z "${EXISTING_JWT}" ]]; then
    EXISTING_JWT="$(openssl rand -hex 32 2>/dev/null || node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
  fi
  if [[ -f "${APP_DIR}/.env" ]] && grep -q '^NODE_TOKEN=' "${APP_DIR}/.env"; then
    EXISTING_NODE_TOKEN="$(grep '^NODE_TOKEN=' "${APP_DIR}/.env" | cut -d'=' -f2- | tr -d '"')"
  fi
  if [[ -z "${EXISTING_NODE_TOKEN}" ]]; then
    EXISTING_NODE_TOKEN="tc_node_$(openssl rand -hex 24 2>/dev/null || node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")"
  fi

  local NODES_DIR VOLUMES_DIR
  NODES_DIR="$(resolve_writable_dir "${NODES_ENV_BASE}" "${APP_DIR}/data/nodes")"
  VOLUMES_DIR="$(resolve_writable_dir "${VOLUMES_BASE}/${NODE_SLUG}" "${APP_DIR}/data/volumes/${NODE_SLUG}")"
  mkdir -p "${APP_DIR}/data"

  local NODE_ENV_FILE="${NODES_DIR}/${NODE_SLUG}.env"
  local DAEMON_PROC_NAME="tigercloud-daemon-${NODE_SLUG}"

  {
    echo "MODE=panel"
    echo "NODE_ENV=production"
    echo "PORT=${PANEL_PORT}"
    echo "DAEMON_PORT=${FINAL_PORT}"
    echo "JWT_SECRET=\"${EXISTING_JWT}\""
    echo "PANEL_URL=\"http://${VPS_IP}:${PANEL_PORT}\""
    echo "APP_URL=\"${APP_URL_VAL}\""
    echo "SQLITE_JOURNAL_MODE=DELETE"
    echo "UV_THREADPOOL_SIZE=2"
    echo "NODE_SLUG=\"${NODE_SLUG}\""
    echo "AUTO_LOCAL_NODE=true"
    echo "LOCAL_DAEMON_EXTERNAL=true"
    echo "VPS_IP=\"${VPS_IP}\""
    echo "PRIMARY_NODE_NAME=\"Primary-VPS-Node\""
    echo "NODE_TOKEN=\"${EXISTING_NODE_TOKEN}\""
    echo "DATABASE_PATH=\"${APP_DIR}/data/tigercloud.sqlite\""
    echo "DATA_ROOT=\"${APP_DIR}/data\""
    echo "SERVERS_DIR=\"${VOLUMES_DIR}\""
    echo "BACKUPS_DIR=\"${APP_DIR}/data/backups\""
    echo "VOLUMES_DIR=\"${VOLUMES_DIR}\""
    echo "DOCKER_SOCKET=\"/var/run/docker.sock\""
  } > "${INSTALL_DIR}/.env"
  chmod 600 "${INSTALL_DIR}/.env"

  {
    echo "MODE=daemon"
    echo "NODE_ENV=production"
    echo "NODE_SLUG=${NODE_SLUG}"
    echo "PANEL_URL=http://127.0.0.1:${PANEL_PORT}"
    echo "NODE_TOKEN=${EXISTING_NODE_TOKEN}"
    echo "DAEMON_PORT=${FINAL_PORT}"
    echo "VOLUMES_DIR=${VOLUMES_DIR}"
    echo "DOCKER_SOCKET=/var/run/docker.sock"
    if [[ -n "${CLI_CF_TOKEN}" ]]; then
      echo "CLOUDFLARED_TOKEN=${CLI_CF_TOKEN}"
    fi
  } > "${NODE_ENV_FILE}"
  chmod 600 "${NODE_ENV_FILE}"

  if [[ -n "${PANEL_DOMAIN}" ]]; then
    configure_nginx_optional "${NGINX_SERVER_NAME}" "${ENABLE_SSL}" "${SSL_EMAIL}" "${PANEL_PORT}"
  fi

  open_ufw_ports "${PANEL_PORT}/tcp" "${FINAL_PORT}/tcp" "25565:25600/tcp" "25565:25600/udp"

  # Free chosen Panel & Daemon ports before launching PM2
  free_port "${PANEL_PORT}"
  free_port "${FINAL_PORT}"

  local PANEL_ENV_ARGS=(
    "MODE=panel"
    "NODE_ENV=production"
    "PORT=${PANEL_PORT}"
    "AUTO_LOCAL_NODE=true"
    "LOCAL_DAEMON_EXTERNAL=true"
    "NODE_SLUG=${NODE_SLUG}"
    "NODE_TOKEN=${EXISTING_NODE_TOKEN}"
    "VPS_IP=${VPS_IP}"
    "DAEMON_PORT=${FINAL_PORT}"
    "PANEL_URL=http://${VPS_IP}:${PANEL_PORT}"
    "DATA_ROOT=${APP_DIR}/data"
    "SERVERS_DIR=${VOLUMES_DIR}"
    "BACKUPS_DIR=${APP_DIR}/data/backups"
    "VOLUMES_DIR=${VOLUMES_DIR}"
  )

  start_managed_service "tigercloud-panel" "${INSTALL_DIR}/.env" "${PANEL_ENV_ARGS[@]}"

  echo -e "${CYAN}[*] Verifying TigerCloud Panel (Port ${PANEL_PORT}) startup...${NC}"
  verify_or_fallback_service "tigercloud-panel" "${INSTALL_DIR}/.env" "http://127.0.0.1:${PANEL_PORT}/api/health" "${PANEL_ENV_ARGS[@]}"
  echo -e "${GREEN}✅ TigerCloud Panel is LIVE at http://${VPS_IP}:${PANEL_PORT}${NC}"

  local DAEMON_ENV_ARGS=(
    "MODE=daemon"
    "NODE_ENV=production"
    "NODE_SLUG=${NODE_SLUG}"
    "PANEL_URL=http://127.0.0.1:${PANEL_PORT}"
    "NODE_TOKEN=${EXISTING_NODE_TOKEN}"
    "DAEMON_PORT=${FINAL_PORT}"
    "DAEMON_ENV_FILE=${NODE_ENV_FILE}"
    "VOLUMES_DIR=${VOLUMES_DIR}"
  )
  if [[ -n "${CLI_CF_TOKEN}" ]]; then
    DAEMON_ENV_ARGS+=("CLOUDFLARED_TOKEN=${CLI_CF_TOKEN}")
  fi

  start_managed_service "${DAEMON_PROC_NAME}" "${NODE_ENV_FILE}" "${DAEMON_ENV_ARGS[@]}"

  echo -e "${CYAN}[*] Verifying ${DAEMON_PROC_NAME} (Port ${FINAL_PORT}) startup & Panel registration...${NC}"
  verify_or_fallback_service "${DAEMON_PROC_NAME}" "${NODE_ENV_FILE}" "http://127.0.0.1:${FINAL_PORT}/health" "${DAEMON_ENV_ARGS[@]}"

  # Confirm the local node daemon has completed WebSocket registration with the Panel
  local node_wait=0
  local NODE_CONNECTED=0
  while (( node_wait < 8 )); do
    NODE_CONNECTED="$(curl -fsS --max-time 2 "http://127.0.0.1:${PANEL_PORT}/api/health" 2>/dev/null | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{try{const j=JSON.parse(d);console.log(Number(j.connectedNodes)||0);}catch{console.log(0);}})" 2>/dev/null || echo 0)"
    if (( NODE_CONNECTED >= 1 )); then
      break
    fi
    sleep 2
    node_wait=$((node_wait + 1))
  done

  echo ""
  echo -e "${GREEN}==============================================================${NC}"
  echo -e "${GREEN}  ✅ TigerCloud Panel is LIVE at http://${VPS_IP}:${PANEL_PORT}${NC}"
  echo -e "${GREEN}==============================================================${NC}"
  echo -e "  Panel URL   : ${CYAN}http://${VPS_IP}:${PANEL_PORT}${NC} (${APP_URL_VAL})"
  echo -e "  Panel Port  : ${CYAN}Port ${PANEL_PORT}${NC} (Bound to 0.0.0.0:${PANEL_PORT})"
  if (( NODE_CONNECTED >= 1 )); then
    echo -e "  Node #1     : ${GREEN}Primary-VPS-Node ONLINE${NC} (${CPU_CORES} vCPU · ${RAM_MB} MB RAM · ${DISK_MB} MB Disk · Connected)"
  else
    echo -e "  Node #1     : ${GOLD}Primary-VPS-Node RUNNING${NC} (${CPU_CORES} vCPU · ${RAM_MB} MB RAM · ${DISK_MB} MB Disk · Handshaking)"
  fi
  echo -e "  Daemon Port : ${CYAN}Port ${FINAL_PORT}${NC} (${DAEMON_PROC_NAME} · PM2/nohup supervised)"
  echo -e "  Node Config : ${CYAN}${NODE_ENV_FILE}${NC}"
  echo -e "  Volumes Dir : ${CYAN}${VOLUMES_DIR}${NC}"
  echo -e "  First User  : Register at ${CYAN}${APP_URL_VAL}/register${NC} to claim ${GOLD}OWNER${NC} role."
  echo -e "  Logs        : ${DIM}pm2 logs tigercloud-panel${NC} & ${DIM}pm2 logs ${DAEMON_PROC_NAME}${NC}"
  echo ""
}

install_panel_only() {
  echo -e "${BLUE}==============================================================${NC}"
  echo -e "${CYAN}  OPTION 3: INSTALLING TIGERCLOUD PANEL ONLY (MODE=panel)${NC}"
  echo -e "${BLUE}==============================================================${NC}"

  install_node20_and_pm2
  if [[ -n "${CLI_CF_TOKEN}" ]]; then
    install_cloudflared
  fi
  ensure_app_checkout

  local VPS_IP
  VPS_IP="$(detect_public_ip)"
  local PANEL_PORT
  PANEL_PORT="$(resolve_panel_port "1020")"
  local PANEL_DOMAIN="${CLI_DOMAIN}"
  local ENABLE_SSL="n"
  local SSL_EMAIL=""

  if [[ -z "${PANEL_DOMAIN}" ]] && has_interactive_tty; then
    prompt_read PANEL_DOMAIN "$(echo -e "${GOLD}Enter Panel Domain or press Enter to use ${VPS_IP}:${PANEL_PORT}: ${NC}")" ""
  fi
  PANEL_DOMAIN="${PANEL_DOMAIN:-_}"

  if [[ "${PANEL_DOMAIN}" != "_" ]] && has_interactive_tty; then
    prompt_read ENABLE_SSL "$(echo -e "${GOLD}Configure free Let's Encrypt SSL with Certbot? (y/N): ${NC}")" "n"
    if [[ "${ENABLE_SSL,,}" == "y" ]]; then
      prompt_read SSL_EMAIL "$(echo -e "${GOLD}Enter email address for Let's Encrypt SSL notifications: ${NC}")" ""
    fi
  fi

  echo -e "${CYAN}[*] Installing Panel dependencies & building production frontend + server...${NC}"
  install_and_build_app "full"

  local EXISTING_JWT=""
  if [[ -f "${APP_DIR}/.env" ]] && grep -q '^JWT_SECRET=' "${APP_DIR}/.env"; then
    EXISTING_JWT="$(grep '^JWT_SECRET=' "${APP_DIR}/.env" | cut -d'=' -f2- | tr -d '"')"
  fi
  if [[ -z "${EXISTING_JWT}" ]]; then
    EXISTING_JWT="$(openssl rand -hex 32 2>/dev/null || node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
  fi

  local SCHEME="http"
  if [[ "${ENABLE_SSL,,}" == "y" && "${PANEL_DOMAIN}" != "_" ]]; then
    SCHEME="https"
  fi
  local APP_URL_VAL="${SCHEME}://${PANEL_DOMAIN}"
  [[ "${PANEL_DOMAIN}" == "_" ]] && APP_URL_VAL="http://${VPS_IP}:${PANEL_PORT}"

  mkdir -p "${INSTALL_DIR}/data"
  cat > "${INSTALL_DIR}/.env" <<EOF
MODE=panel
NODE_ENV=production
PORT=${PANEL_PORT}
DAEMON_PORT=1020
JWT_SECRET="${EXISTING_JWT}"
PANEL_URL="http://${VPS_IP}:${PANEL_PORT}"
APP_URL="${APP_URL_VAL}"
SQLITE_JOURNAL_MODE=DELETE
UV_THREADPOOL_SIZE=2
AUTO_LOCAL_NODE=false
VPS_IP="${VPS_IP}"
DATABASE_PATH="${INSTALL_DIR}/data/tigercloud.sqlite"
DATA_ROOT="${INSTALL_DIR}/data"
EOF
  chmod 600 "${INSTALL_DIR}/.env"

  if [[ "${PANEL_DOMAIN}" != "_" ]]; then
    configure_nginx_optional "${PANEL_DOMAIN}" "${ENABLE_SSL}" "${SSL_EMAIL}" "${PANEL_PORT}"
  fi
  open_ufw_ports "${PANEL_PORT}/tcp" "80/tcp" "443/tcp"

  if command -v pm2 >/dev/null 2>&1; then
    pm2 delete tigercloud-panel >/dev/null 2>&1 || true
    pm2 delete tigercloud-daemon-node-1 >/dev/null 2>&1 || true
  fi
  free_port "${PANEL_PORT}"

  local PANEL_ONLY_ARGS=(
    "MODE=panel"
    "NODE_ENV=production"
    "PORT=${PANEL_PORT}"
    "DAEMON_PORT=1020"
    "PANEL_URL=http://${VPS_IP}:${PANEL_PORT}"
    "AUTO_LOCAL_NODE=false"
  )

  start_managed_service "tigercloud-panel" "${INSTALL_DIR}/.env" "${PANEL_ONLY_ARGS[@]}"
  verify_or_fallback_service "tigercloud-panel" "${INSTALL_DIR}/.env" "http://127.0.0.1:${PANEL_PORT}/api/health" "${PANEL_ONLY_ARGS[@]}"

  echo ""
  echo -e "${GREEN}==============================================================${NC}"
  echo -e "${GREEN}  ✅ TigerCloud Panel is LIVE at http://${VPS_IP}:${PANEL_PORT}${NC}"
  echo -e "${GREEN}==============================================================${NC}"
  echo -e "  Panel URL   : ${CYAN}http://${VPS_IP}:${PANEL_PORT}${NC} (${APP_URL_VAL})"
  echo -e "  Panel Port  : ${CYAN}Port ${PANEL_PORT}${NC} (Bound to 0.0.0.0:${PANEL_PORT})"
  echo -e "  First User  : Register at ${CYAN}${APP_URL_VAL}/register${NC} to claim ${GOLD}OWNER${NC} role."
  echo -e "  Add Nodes   : Create Nodes in Admin -> Nodes and run the 1-line --daemon command."
  echo -e "  Logs        : ${DIM}pm2 logs tigercloud-panel${NC} (or ${DIM}${RUN_DIR}/tigercloud-panel.log${NC})"
  echo ""
}

install_daemon() {
  local INPUT_PANEL_URL="${1:-}"
  local INPUT_NODE_TOKEN="${2:-}"
  local INPUT_DAEMON_PORT="${3:-1020}"
  local INPUT_CF_TOKEN="${4:-}"
  local INPUT_NODE_NAME="${5:-}"

  install_docker_engine
  install_node20_and_pm2
  if [[ -n "${INPUT_CF_TOKEN}" ]]; then
    install_cloudflared
  fi
  ensure_app_checkout

  local NODES_DIR
  NODES_DIR="$(resolve_writable_dir "${NODES_ENV_BASE}" "${APP_DIR}/data/nodes")"

  if [[ -z "${INPUT_PANEL_URL}" ]] && has_interactive_tty; then
    echo ""
    prompt_read INPUT_PANEL_URL "$(echo -e "${GOLD}Enter Panel URL (e.g., https://panel.tigercloud.in): ${NC}")" ""
  fi

  if [[ -z "${INPUT_NODE_TOKEN}" ]] && has_interactive_tty; then
    prompt_read INPUT_NODE_TOKEN "$(echo -e "${GOLD}Enter Node Token (tc_node_...): ${NC}")" ""
  fi

  if [[ -z "${INPUT_NODE_NAME}" ]]; then
    INPUT_NODE_NAME="$(detect_next_node_slug "${NODES_DIR}")"
  fi
  local NODE_SLUG
  NODE_SLUG="$(sanitize_node_slug "${INPUT_NODE_NAME}")"

  INPUT_PANEL_URL="${INPUT_PANEL_URL%/}"
  if [[ -z "${INPUT_PANEL_URL}" || -z "${INPUT_NODE_TOKEN}" ]]; then
    echo -e "${RED}[ERROR] Both --panel and --token are required.${NC}"
    exit 1
  fi

  if [[ -n "${INPUT_CF_TOKEN}" ]] && [[ ! "${INPUT_CF_TOKEN}" =~ ^[A-Za-z0-9._=-]{20,2048}$ ]]; then
    echo -e "${RED}[ERROR] Invalid --cf-token format. Ensure you pasted the exact Cloudflare Tunnel token.${NC}"
    exit 1
  fi

  local PM2_PROC_NAME="tigercloud-daemon-${NODE_SLUG}"
  # Stop prior instance of this same node slug before probing ports so reinstalls reuse the same port cleanly
  if command -v pm2 >/dev/null 2>&1; then
    pm2 delete "${PM2_PROC_NAME}" >/dev/null 2>&1 || true
  fi
  if [[ -f "${RUN_DIR}/${PM2_PROC_NAME}.pid" ]]; then
    local OLD_DAEMON_PID
    OLD_DAEMON_PID="$(cat "${RUN_DIR}/${PM2_PROC_NAME}.pid" 2>/dev/null || true)"
    if [[ -n "${OLD_DAEMON_PID}" ]] && kill -0 "${OLD_DAEMON_PID}" 2>/dev/null; then
      kill "${OLD_DAEMON_PID}" 2>/dev/null || true
      sleep 1
    fi
    rm -f "${RUN_DIR}/${PM2_PROC_NAME}.pid"
  fi

  # Auto-increment Daemon port if requested port is already in use by another Daemon on this machine
  local REQUESTED_PORT="${INPUT_DAEMON_PORT:-1020}"
  local FINAL_PORT
  FINAL_PORT="$(find_available_port "${REQUESTED_PORT}")"
  if [[ "${FINAL_PORT}" != "${REQUESTED_PORT}" ]]; then
    echo -e "${GOLD}[!] Port ${REQUESTED_PORT} is already in use — auto-incremented ${NODE_SLUG} to Port ${FINAL_PORT}.${NC}"
  fi

  local NODE_ENV_FILE="${NODES_DIR}/${NODE_SLUG}.env"
  local NODE_VOLUMES_DIR
  NODE_VOLUMES_DIR="$(resolve_writable_dir "${VOLUMES_BASE}/${NODE_SLUG}" "${APP_DIR}/data/volumes/${NODE_SLUG}")"

  echo -e "${BLUE}==============================================================${NC}"
  echo -e "${CYAN}  EXTERNAL NODE DAEMON: ${PM2_PROC_NAME} (Port ${FINAL_PORT})${NC}"
  echo -e "${BLUE}==============================================================${NC}"

  echo -e "${CYAN}[*] Writing isolated node config to ${NODE_ENV_FILE}...${NC}"
  {
    echo "MODE=daemon"
    echo "NODE_ENV=production"
    echo "NODE_SLUG=${NODE_SLUG}"
    echo "PANEL_URL=${INPUT_PANEL_URL}"
    echo "NODE_TOKEN=${INPUT_NODE_TOKEN}"
    echo "DAEMON_PORT=${FINAL_PORT}"
    echo "VOLUMES_DIR=${NODE_VOLUMES_DIR}"
    echo "DOCKER_SOCKET=/var/run/docker.sock"
    if [[ -n "${INPUT_CF_TOKEN}" ]]; then
      echo "CLOUDFLARED_TOKEN=${INPUT_CF_TOKEN}"
    fi
  } > "${NODE_ENV_FILE}"
  chmod 600 "${NODE_ENV_FILE}"

  open_ufw_ports "${FINAL_PORT}/tcp" "25565:25600/tcp" "25565:25600/udp"

  echo -e "${CYAN}[*] Installing & compiling Daemon runtime...${NC}"
  install_and_build_app "server-only"

  if command -v pm2 >/dev/null 2>&1; then
    pm2 delete "${PM2_PROC_NAME}" >/dev/null 2>&1 || true
  fi

  local SERVICE_ENV_ARGS=(
    "MODE=daemon"
    "NODE_ENV=production"
    "NODE_SLUG=${NODE_SLUG}"
    "PANEL_URL=${INPUT_PANEL_URL}"
    "NODE_TOKEN=${INPUT_NODE_TOKEN}"
    "DAEMON_PORT=${FINAL_PORT}"
    "DAEMON_ENV_FILE=${NODE_ENV_FILE}"
    "VOLUMES_DIR=${NODE_VOLUMES_DIR}"
  )
  if [[ -n "${INPUT_CF_TOKEN}" ]]; then
    SERVICE_ENV_ARGS+=("CLOUDFLARED_TOKEN=${INPUT_CF_TOKEN}")
  fi

  start_managed_service "${PM2_PROC_NAME}" "${NODE_ENV_FILE}" "${SERVICE_ENV_ARGS[@]}"

  echo -e "${CYAN}[*] Verifying ${PM2_PROC_NAME} (Port ${FINAL_PORT}) startup & handshake...${NC}"
  verify_or_fallback_service "${PM2_PROC_NAME}" "${NODE_ENV_FILE}" "http://127.0.0.1:${FINAL_PORT}/health" "${SERVICE_ENV_ARGS[@]}"

  echo ""
  echo -e "${GREEN}==============================================================${NC}"
  echo -e "${GREEN}  ${PM2_PROC_NAME} listening on Port ${FINAL_PORT} (Direct HTTP/WS Auto-Reconnect)${NC}"
  echo -e "${GREEN}==============================================================${NC}"
  echo -e "  Panel URL   : ${CYAN}${INPUT_PANEL_URL}${NC}"
  echo -e "  Node Slug   : ${GOLD}${NODE_SLUG}${NC}"
  echo -e "  PM2 Process : ${CYAN}${PM2_PROC_NAME}${NC}"
  echo -e "  Config File : ${CYAN}${NODE_ENV_FILE}${NC}"
  echo -e "  Volumes Dir : ${CYAN}${NODE_VOLUMES_DIR}${NC}"
  if [[ -n "${INPUT_CF_TOKEN}" ]]; then
    echo -e "  CF Tunnel   : ${GOLD}Enabled silently in background (-> http://127.0.0.1:${FINAL_PORT})${NC}"
  fi
  echo -e "  Health Check: ${CYAN}http://127.0.0.1:${FINAL_PORT}/health${NC}"
  echo -e "  Admin Panel : Node status turns ${GREEN}LIVE / ONLINE${NC} within 3 seconds."
  echo -e "  Logs        : ${DIM}pm2 logs ${PM2_PROC_NAME}${NC} (or ${DIM}${RUN_DIR}/${PM2_PROC_NAME}.log${NC})"
  echo ""
}

install_docker_compose() {
  echo -e "${BLUE}==============================================================${NC}"
  echo -e "${CYAN}  OPTION 4: DOCKER COMPOSE VPS DEPLOYMENT (PANEL + LOCAL NODE)${NC}"
  echo -e "${BLUE}==============================================================${NC}"

  install_docker_engine
  ensure_app_checkout

  if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
    echo -e "${RED}[ERROR] Docker Engine must be running on this VPS to deploy via Docker Compose.${NC}"
    exit 1
  fi

  local COMPOSE_CMD=""
  if docker compose version >/dev/null 2>&1; then
    COMPOSE_CMD="docker compose"
  elif command -v docker-compose >/dev/null 2>&1; then
    COMPOSE_CMD="docker-compose"
  else
    echo -e "${CYAN}[*] Installing docker-compose-plugin...${NC}"
    if command -v apt-get >/dev/null 2>&1; then
      run_privileged apt-get update -y || true
      run_privileged apt-get install -y docker-compose-plugin || run_privileged apt-get install -y docker-compose || true
    elif command -v dnf >/dev/null 2>&1; then
      run_privileged dnf install -y docker-compose-plugin || true
    elif command -v apk >/dev/null 2>&1; then
      run_privileged apk add --no-cache docker-cli-compose || true
    fi

    if docker compose version >/dev/null 2>&1; then
      COMPOSE_CMD="docker compose"
    elif command -v docker-compose >/dev/null 2>&1; then
      COMPOSE_CMD="docker-compose"
    else
      echo -e "${RED}[ERROR] Docker Compose plugin is not available. Install docker-compose-plugin and retry.${NC}"
      exit 1
    fi
  fi

  if [[ ! -f "${APP_DIR}/docker-compose.yml" || ! -f "${APP_DIR}/Dockerfile" ]]; then
    echo -e "${RED}[ERROR] Dockerfile / docker-compose.yml missing in ${APP_DIR}.${NC}"
    exit 1
  fi

  local VPS_IP
  VPS_IP="$(detect_public_ip)"
  local PANEL_PORT
  PANEL_PORT="$(resolve_panel_port "1020")"

  run_privileged mkdir -p /var/lib/tigercloud/data /var/lib/tigercloud/volumes /var/lib/tigercloud/backups
  run_privileged chmod -R 755 /var/lib/tigercloud

  local EXISTING_JWT=""
  if [[ -f "${APP_DIR}/.env" ]] && grep -q '^JWT_SECRET=' "${APP_DIR}/.env"; then
    EXISTING_JWT="$(grep '^JWT_SECRET=' "${APP_DIR}/.env" | cut -d'=' -f2- | tr -d '"')"
  fi
  if [[ -z "${EXISTING_JWT}" ]]; then
    EXISTING_JWT="$(openssl rand -hex 32 2>/dev/null || node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
  fi

  local APP_URL_VAL="http://${VPS_IP}:${PANEL_PORT}"
  if [[ -n "${CLI_DOMAIN}" ]]; then
    APP_URL_VAL="http://${CLI_DOMAIN}"
  fi

  {
    echo "MODE=both"
    echo "NODE_ENV=production"
    echo "PORT=${PANEL_PORT}"
    echo "DAEMON_PORT=1020"
    echo "AUTO_LOCAL_NODE=true"
    echo "VPS_IP=\"${VPS_IP}\""
    echo "PRIMARY_NODE_NAME=\"Primary-VPS-Node\""
    echo "APP_URL=\"${APP_URL_VAL}\""
    echo "JWT_SECRET=\"${EXISTING_JWT}\""
  } > "${APP_DIR}/.env"
  chmod 600 "${APP_DIR}/.env"

  open_ufw_ports "${PANEL_PORT}/tcp" "1020/tcp" "25565:25600/tcp" "25565:25600/udp"

  echo -e "${CYAN}[*] Building & starting TigerCloud container stack via ${COMPOSE_CMD}...${NC}"
  cd "${APP_DIR}"
  run_privileged ${COMPOSE_CMD} up -d --build

  echo -e "${CYAN}[*] Waiting for TigerCloud Panel container healthcheck on port ${PANEL_PORT}...${NC}"
  local dc_attempts=0
  local dc_healthy=false
  while (( dc_attempts < 30 )); do
    if curl -fsS --max-time 2 "http://127.0.0.1:${PANEL_PORT}/api/health" >/dev/null 2>&1; then
      dc_healthy=true
      break
    fi
    sleep 1
    dc_attempts=$((dc_attempts + 1))
  done
  if [[ "${dc_healthy}" != "true" ]]; then
    echo -e "${RED}[ERROR] Docker container failed to answer http://127.0.0.1:${PANEL_PORT}/api/health. Recent container logs:${NC}"
    run_privileged ${COMPOSE_CMD} logs --tail=30 || true
    exit 1
  fi
  echo -e "${GREEN}✅ ONLINE — Container health check passed on http://127.0.0.1:${PANEL_PORT}/api/health${NC}"

  echo ""
  echo -e "${GREEN}==============================================================${NC}"
  echo -e "${GREEN}  TigerCloud Docker Compose Stack Deployed & Running!${NC}"
  echo -e "${GREEN}==============================================================${NC}"
  echo -e "  Panel URL   : ${CYAN}http://${VPS_IP}:${PANEL_PORT}${NC}"
  echo -e "  Daemon Port : ${CYAN}Port 1020${NC} (Primary-VPS-Node · Host Network + Docker Socket)"
  echo -e "  Data Root   : ${CYAN}/var/lib/tigercloud/data${NC}"
  echo -e "  Server Files: ${CYAN}/var/lib/tigercloud/volumes${NC}"
  echo -e "  Backups Dir : ${CYAN}/var/lib/tigercloud/backups${NC}"
  echo -e "  First User  : Register at ${CYAN}http://${VPS_IP}:${PANEL_PORT}/register${NC} to claim ${GOLD}OWNER${NC} role."
  echo -e "  Manage      : ${DIM}cd ${APP_DIR} && ${COMPOSE_CMD} logs -f${NC}"
  echo ""
}

install_playit_agent() {
  echo -e "${CYAN}[*] Installing Playit.gg official APT repository & agent...${NC}"
  run_privileged apt-get update -y
  run_privileged apt-get install -y curl gpg
  curl -SsL https://playit-cloud.github.io/ppa/key.gpg | run_privileged gpg --dearmor -o /etc/apt/trusted.gpg.d/playit.gpg
  echo "deb [signed-by=/etc/apt/trusted.gpg.d/playit.gpg] https://playit-cloud.github.io/ppa/data ./" \
    | run_privileged tee /etc/apt/sources.list.d/playit-cloud.list >/dev/null
  run_privileged apt-get update -y
  run_privileged apt-get install -y playit
  echo -e "${GREEN}[+] Playit.gg installed: $(command -v playit).${NC}"
}

show_status() {
  echo -e "${CYAN}[*] PM2 Services Status:${NC}"
  if command -v pm2 >/dev/null 2>&1; then
    pm2 list || true
  else
    echo "PM2 not installed"
  fi
  echo ""
  echo -e "${CYAN}[*] Background (nohup) Processes:${NC}"
  if [[ -d "${RUN_DIR}" ]] && ls "${RUN_DIR}"/*.pid >/dev/null 2>&1; then
    for pf in "${RUN_DIR}"/*.pid; do
      local pname pid
      pname="$(basename "${pf}" .pid)"
      pid="$(cat "${pf}" 2>/dev/null || true)"
      if [[ -n "${pid}" ]] && kill -0 "${pid}" 2>/dev/null; then
        echo -e "  ${GREEN}ONLINE${NC}  ${pname} (PID ${pid})"
      else
        echo -e "  ${RED}STOPPED${NC} ${pname}"
      fi
    done
  else
    echo "No background nohup PIDs tracked"
  fi
  echo ""
  echo -e "${CYAN}[*] Docker Status:${NC}"
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    echo "Docker Engine: active ($(docker --version))"
    docker ps --filter "name=tigercloud" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}" || true
  else
    echo "Docker Engine: inactive / not available"
  fi
  echo ""
  echo -e "${CYAN}[*] Cloudflared Status:${NC}"
  command -v cloudflared >/dev/null 2>&1 && cloudflared --version || echo "cloudflared not installed"
  echo ""
}

main_menu() {
  if ! has_interactive_tty; then
    echo -e "${GOLD}[!] Non-interactive shell detected — running All-in-One Panel + Local Node installer automatically...${NC}"
    install_all_in_one
    return 0
  fi

  local _pause=""
  while true; do
    print_banner
    echo -e "  ${CYAN}1)${NC} Install ${GOLD}Panel + Local Node (All-in-One)${NC}  (PM2 + Docker · Ports 3000 & 1020)"
    echo -e "  ${CYAN}2)${NC} Install ${GOLD}External Daemon Node${NC}             (Add 1 or many isolated Nodes · Port 1020/1021/...)"
    echo -e "  ${CYAN}3)${NC} Install ${GOLD}Panel Only${NC}                       (Web Panel without Local Daemon)"
    echo -e "  ${CYAN}4)${NC} Deploy via ${GOLD}Docker Compose${NC}                (Containerized Panel + Local Node on Docker VPS)"
    echo -e "  ${CYAN}5)${NC} Install ${GOLD}Playit.gg Agent${NC}                  (Optional Zero-Port-Forward Tunnels)"
    echo -e "  ${CYAN}6)${NC} Check Service Status"
    echo -e "  ${CYAN}0)${NC} Exit"
    echo ""
    local CHOICE=""
    prompt_read CHOICE "$(echo -e "${GOLD}Select an option [0-6]: ${NC}")" ""

    case "${CHOICE}" in
      1) install_all_in_one; prompt_read _pause "Press Enter to return to menu..." "" ;;
      2) install_daemon; prompt_read _pause "Press Enter to return to menu..." "" ;;
      3) install_panel_only; prompt_read _pause "Press Enter to return to menu..." "" ;;
      4) install_docker_compose; prompt_read _pause "Press Enter to return to menu..." "" ;;
      5) install_playit_agent; prompt_read _pause "Press Enter to return to menu..." "" ;;
      6) show_status; prompt_read _pause "Press Enter to return to menu..." "" ;;
      0) echo -e "${CYAN}Goodbye!${NC}"; exit 0 ;;
      *) echo -e "${RED}Invalid selection. Choose 0–6.${NC}"; sleep 1 ;;
    esac
  done
}

parse_args "$@"

# Always install/update required dependencies first before running any install mode or menu
if [[ "${CLI_MODE}" != "status" ]]; then
  bootstrap_dependencies
fi

case "${CLI_MODE}" in
  all)
    install_all_in_one
    ;;
  panel-only)
    install_panel_only
    ;;
  docker)
    install_docker_compose
    ;;
  daemon)
    install_daemon "${CLI_PANEL_URL}" "${CLI_NODE_TOKEN}" "${CLI_DAEMON_PORT}" "${CLI_CF_TOKEN}" "${CLI_NODE_NAME}"
    ;;
  playit)
    install_playit_agent
    ;;
  status)
    show_status
    ;;
  *)
    main_menu
    ;;
esac
