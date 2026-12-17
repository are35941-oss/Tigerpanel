# TigerCloud Panel

A full-stack, Pterodactyl-compatible game server control panel & multi-node Docker orchestration suite built with React, TypeScript, Tailwind CSS, Node.js, Express, SQLite (`better-sqlite3`), Dockerode, WebSockets (`ws`), and a zero-systemd PM2 / `nohup` installer.

Repository: `https://github.com/are35941-oss/Tigerpanel`

---

## Key Features

- **First-User Owner Bootstrap**: On a clean database (`users.count === 0`), the very first registered account automatically receives `role: 'OWNER'` and `is_owner: true` with full Admin Control Center access.
- **One-Click 5-Theme Live Switcher**: Instant CSS-variable theme engine in the top navbar & Account Settings persisted to `localStorage` and SQLite (`users.theme`):
  1. **TigerCloud Cyber** (Default)
  2. **Pterodactyl Classic Dark**
  3. **Emerald Matrix**
  4. **Royal Gold & Midnight**
  5. **Arctic Clean Light**
- **Complete Pterodactyl Admin Control Center (`/admin`)**:
  - **Administration**: Overview (Version check & Cluster Telemetry), Settings (General Branding, Mail/SMTP + Test Email, Advanced & Cloudflared), Application API (`ptla_...` granular keys).
  - **Management**: Database Hosts (MySQL/MariaDB), Locations, Nodes (5-tab Detail View + Port/Allocation Pool + 1-line setup command), Servers (6-tab Server Manager), Users (Create/Edit/Promote/2FA).
  - **Service Management**: Mounts (Shared Host Volume Bindings) & Nests/Eggs (Full PTDL_v2 JSON Import/Export + Variables Editor).
- **Real Client Server Workspace**:
  - Live WebSocket container Console (`stdout`/`stderr`/`stdin`), live Recharts CPU/RAM/Disk/Network telemetry, real `minecraft-server-util` player query, File Manager, Backups (`tar.gz`), Schedules, Subusers, Databases, Startup, Versions & Plugins, and Cloudflared/Playit Tunnels.
- **Zero-Systemd Multi-Node Architecture**: Runs seamlessly on standard Ubuntu/Debian VPS, Docker containers, GitHub Codespaces, and Proot using PM2 (`ecosystem.config.js`) with automatic `nohup` fallback. Default Daemon Port is `1020` (auto-increments `1021`, `1022`, ... for multiple isolated Daemons on the same machine).

---

## One-Command VPS / Container Installation (`setup.sh`)

### 1. All-in-One: Install Panel + Primary Local Node (Recommended)
Auto-detects your host's exact CPU cores, RAM, Disk, and Public IP, registers `Primary-VPS-Node` automatically on Port `1020`, and starts both Panel (`:3000`) and Local Daemon (`:1020`):

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/are35941-oss/Tigerpanel/main/setup.sh) --all
```

### 2. Connect an External Multi-Node Daemon (No `config.yml` Needed)
Create a Node in **Admin -> Nodes**, then copy and run the generated 1-line command on the target VPS/container:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/are35941-oss/Tigerpanel/main/setup.sh) \
  --daemon \
  --panel="https://YOUR_PANEL_URL" \
  --token="tc_node_YOUR_TOKEN" \
  --port="1020" \
  --name="node-1"
```

### 3. Install Panel Only (Without Local Daemon)

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/are35941-oss/Tigerpanel/main/setup.sh) --panel-only
```

### 4. Interactive Installer Menu

```bash
git clone https://github.com/are35941-oss/Tigerpanel.git
cd Tigerpanel
bash setup.sh
```

---

## Docker VPS Deployment (`docker compose`)

TigerCloud includes a production `Dockerfile` and `docker-compose.yml` configured with `network_mode: host`, host Docker socket forwarding (`/var/run/docker.sock`), and identical host/container volume paths (`/var/lib/tigercloud`) so game server containers created inside the Panel bind VPS ports directly and share files with the File Manager.

### Option A: Automated via `setup.sh --docker`
Installs Docker Engine + Compose plugin if needed, prompts for your Panel port, configures `.env`, opens UFW ports (`PANEL_PORT`, `1020`, `25565:25600` TCP/UDP), and builds & launches the stack:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/are35941-oss/Tigerpanel/main/setup.sh) --docker
```

### Option B: Manual `docker compose`

```bash
git clone https://github.com/are35941-oss/Tigerpanel.git
cd Tigerpanel
mkdir -p /var/lib/tigercloud/data /var/lib/tigercloud/volumes /var/lib/tigercloud/backups
docker compose up -d --build
```

Then open `http://<YOUR_VPS_IP>:3000/register` (or your custom `PORT`) to create the initial **OWNER** account.

Healthcheck endpoint: `GET /api/health`

---

## Local Development

```bash
git clone https://github.com/are35941-oss/Tigerpanel.git
cd Tigerpanel
npm install
npm run dev
```

Open `http://localhost:3000` and register the first account to claim the **OWNER** role.

---

## Managing Services (Zero-Systemd)

```bash
pm2 list
pm2 logs tigercloud-panel
pm2 logs tigercloud-daemon-node-1
bash setup.sh --status
```
