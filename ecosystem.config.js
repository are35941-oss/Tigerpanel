// PM2 Ecosystem Configuration for TigerCloud Panel & Multi-Node Daemons (Zero-Systemd)
// Usage:
//   Panel / All-in-One: pm2 start ecosystem.config.js --only tigercloud-panel
//   Extra Daemon Node:  NODE_SLUG=node-2 DAEMON_PORT=1021 DAEMON_ENV_FILE=/opt/tigercloud/nodes/node-2.env \
//                       pm2 start ecosystem.config.js --only tigercloud-daemon --name tigercloud-daemon-node-2

const path = require('path');

const appDir = __dirname;
const tsxBin = path.join(appDir, 'node_modules', '.bin', 'tsx');
const nodeSlug = (process.env.NODE_SLUG || 'node-1').replace(/[^a-zA-Z0-9_-]/g, '') || 'node-1';

module.exports = {
  apps: [
    {
      name: 'tigercloud-panel',
      script: tsxBin,
      args: 'server.ts',
      cwd: appDir,
      interpreter: 'none',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_restarts: 30,
      restart_delay: 3000,
      env: {
        NODE_ENV: 'production',
        MODE: process.env.MODE || 'both',
        PORT: process.env.PORT || '3000',
        DAEMON_PORT: process.env.DAEMON_PORT || '1020',
      },
    },
    {
      name: `tigercloud-daemon-${nodeSlug}`,
      script: tsxBin,
      args: 'server.ts',
      cwd: appDir,
      interpreter: 'none',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_restarts: 50,
      restart_delay: 3000,
      env: {
        NODE_ENV: 'production',
        MODE: 'daemon',
        NODE_SLUG: nodeSlug,
        DAEMON_PORT: process.env.DAEMON_PORT || '1020',
        DAEMON_ENV_FILE: process.env.DAEMON_ENV_FILE || `/opt/tigercloud/nodes/${nodeSlug}.env`,
        VOLUMES_DIR: process.env.VOLUMES_DIR || `/var/lib/tigercloud/volumes/${nodeSlug}`,
      },
    },
  ],
};
