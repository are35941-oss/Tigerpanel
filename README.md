# TigerCloud Panel

A full-stack game server management control panel modeled after Pterodactyl Panel. Built with React, TypeScript, Tailwind CSS, Node.js, Express, SQLite (`better-sqlite3`), JWT + `bcryptjs` authentication, and real-time `ws` WebSocket consoles.

## Key Features

- **First-User Owner Bootstrap**: When registering on an empty database (`users` count === 0), the first account automatically receives `role: 'OWNER'` and `is_owner: true` with a gold `OWNER` badge and full Admin Dashboard access. Every subsequent account defaults to `role: 'USER'`.
- **Client Dashboard**: Server overview with Online/Offline status, copyable `IP:Port`, live RAM/CPU usage bars, search/status filters, and quick Start/Restart/Stop power controls.
- **Server Management Workspace**:
  - **Console**: Real-time WebSocket terminal (`/ws/console`) supporting live output streaming, interactive commands (`help`, `tps`, `list`, `say`, `op`, `save-all`, `stop`), command history, power actions, and live CPU/RAM SVG telemetry graphs.
  - **File Manager**: Real filesystem browser confined per server UUID (`data/servers/<uuid>/`) supporting creating, editing, saving, and deleting files and directories.
  - **Startup**: Live startup command preview, Java/Runtime version selector, Docker image, `server.jar` entrypoint, and JVM flags (including Aikar's Flags preset).
  - **Settings**: Server rename/description, SFTP connection panel, UUID metadata, and Server Reinstall.
- **Admin Dashboard** (`OWNER` & `ADMIN` only):
  - **User Management**: View registered accounts, promote/demote roles, and delete non-owner users.
  - **VPS Node Management**: Add/edit/delete nodes with FQDN, RAM/Disk capacity bars, daemon port, and rotatable daemon authentication tokens.
  - **Create Server**: Provision custom game server instances with RAM, CPU, Disk, Port, Node, and Egg/Docker image presets assigned to any registered user.

---

## Quick Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. On first launch, register the initial account to claim the `OWNER` role.

---

## Ubuntu / Debian VPS Deployment Guide

Tested on **Ubuntu 22.04 LTS**, **Ubuntu 24.04 LTS**, and **Debian 12 (Bookworm)**.

### Option A: Automated Installation (`setup.sh`)

```bash
chmod +x setup.sh
sudo ./setup.sh --domain panel.yourdomain.com --email admin@yourdomain.com
```

### Option B: Step-by-Step Manual Deployment

#### 1. Update System & Install Build Dependencies

`better-sqlite3` compiles a native SQLite addon, so build tools and Python 3 are required.

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git build-essential python3 nginx certbot python3-certbot-nginx ufw
```

#### 2. Install Node.js 20 LTS

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
node -v && npm -v
```

#### 3. Clone & Build TigerCloud Panel

```bash
sudo mkdir -p /opt/tigercloud-panel
sudo chown -R $USER:$USER /opt/tigercloud-panel
cd /opt/tigercloud-panel

# Copy or clone your repository into /opt/tigercloud-panel
npm ci
npm run build
```

#### 4. Configure Environment Variables

Generate a cryptographically secure `JWT_SECRET` and create `.env`:

```bash
cat <<EOF > /opt/tigercloud-panel/.env
NODE_ENV=production
PORT=3000
JWT_SECRET=$(openssl rand -hex 32)
DATABASE_PATH=./data/tigercloud.db
EOF
chmod 600 /opt/tigercloud-panel/.env
```

#### 5. Create a Systemd Service

```bash
sudo tee /etc/systemd/system/tigercloud-panel.service > /dev/null <<'EOF'
[Unit]
Description=TigerCloud Game Server Control Panel
After=network.target

[Service]
Type=simple
User=www-data
Group=www-data
WorkingDirectory=/opt/tigercloud-panel
EnvironmentFile=/opt/tigercloud-panel/.env
ExecStart=/usr/bin/npx tsx /opt/tigercloud-panel/server.ts
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF

sudo mkdir -p /opt/tigercloud-panel/data/servers
sudo chown -R www-data:www-data /opt/tigercloud-panel/data
sudo systemctl daemon-reload
sudo systemctl enable --now tigercloud-panel
sudo systemctl status tigercloud-panel
```

#### 6. Configure Nginx Reverse Proxy (with WebSocket Upgrade Support)

Replace `panel.yourdomain.com` with your domain:

```bash
sudo tee /etc/nginx/sites-available/tigercloud-panel > /dev/null <<'EOF'
server {
    listen 80;
    server_name panel.yourdomain.com;

    client_max_body_size 50M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # WebSocket live console proxy
    location /ws/console {
        proxy_pass http://127.0.0.1:3000/ws/console;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 86400s;
    }
}
EOF

sudo ln -sf /etc/nginx/sites-available/tigercloud-panel /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

#### 7. Enable HTTPS with Let's Encrypt & Configure UFW Firewall

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw --force enable

sudo certbot --nginx -d panel.yourdomain.com --non-interactive --agree-tos -m admin@yourdomain.com
```

#### 8. First Login & Owner Claim

Visit `https://panel.yourdomain.com/register` immediately after installation. The first account you register will automatically become the **OWNER** with full administrative privileges.
