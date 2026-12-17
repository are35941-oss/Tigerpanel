// PM2 Ecosystem Configuration for TigerCloud Panel & Multi-Node Daemons (ESM wrapper)
// Reads .env so custom PORT and settings persist across PM2 restarts.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appDir = __dirname;

function loadEnvFile(filePath) {
  const parsed = {};
  try {
    if (!fs.existsSync(filePath)) return parsed;
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      parsed[key] = val;
    }
  } catch {
    // Ignore unreadable .env and fall back to process.env / defaults
  }
  return parsed;
}

const dotEnv = loadEnvFile(path.join(appDir, '.env'));
const compiledServer = path.join(appDir, 'dist', 'server', 'server.mjs');
const useCompiled = fs.existsSync(compiledServer);
const tsxBin = path.join(appDir, 'node_modules', '.bin', 'tsx');
const nodeSlug =
  (process.env.NODE_SLUG || dotEnv.NODE_SLUG || 'node-1').replace(/[^a-zA-Z0-9_-]/g, '') || 'node-1';

const daemonEnvFile = process.env.DAEMON_ENV_FILE || `/opt/tigercloud/nodes/${nodeSlug}.env`;
const daemonDotEnv = loadEnvFile(daemonEnvFile);

const panelPort = String(process.env.PORT || dotEnv.PORT || '3000');
const daemonPort = String(process.env.DAEMON_PORT || daemonDotEnv.DAEMON_PORT || dotEnv.DAEMON_PORT || '1020');

export default {
  apps: [
    {
      name: 'tigercloud-panel',
      script: useCompiled ? compiledServer : tsxBin,
      ...(useCompiled ? {} : { args: 'server.ts' }),
      cwd: __dirname,
      interpreter: useCompiled ? 'node' : 'none',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_restarts: 10,
      restart_delay: 5000,
      exp_backoff_restart_delay: 3000,
      min_uptime: '10s',
      kill_timeout: 4000,
      env: {
        ...dotEnv,
        NODE_ENV: 'production',
        UV_THREADPOOL_SIZE: process.env.UV_THREADPOOL_SIZE || '2',
        NODE_OPTIONS: process.env.NODE_OPTIONS || '--max-old-space-size=768',
        SQLITE_JOURNAL_MODE: process.env.SQLITE_JOURNAL_MODE || dotEnv.SQLITE_JOURNAL_MODE || 'DELETE',
        MODE: process.env.MODE || dotEnv.MODE || 'panel',
        PORT: panelPort,
        DAEMON_PORT: daemonPort,
      },
    },
    {
      name: `tigercloud-daemon-${nodeSlug}`,
      script: useCompiled ? compiledServer : tsxBin,
      ...(useCompiled ? {} : { args: 'server.ts' }),
      cwd: __dirname,
      interpreter: useCompiled ? 'node' : 'none',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_restarts: 10,
      restart_delay: 5000,
      exp_backoff_restart_delay: 3000,
      min_uptime: '10s',
      kill_timeout: 4000,
      env: {
        ...daemonDotEnv,
        NODE_ENV: 'production',
        UV_THREADPOOL_SIZE: process.env.UV_THREADPOOL_SIZE || '2',
        NODE_OPTIONS: process.env.NODE_OPTIONS || '--max-old-space-size=512',
        SQLITE_JOURNAL_MODE: process.env.SQLITE_JOURNAL_MODE || daemonDotEnv.SQLITE_JOURNAL_MODE || 'DELETE',
        MODE: 'daemon',
        NODE_SLUG: nodeSlug,
        DAEMON_PORT: daemonPort,
        DAEMON_ENV_FILE: daemonEnvFile,
        VOLUMES_DIR:
          process.env.VOLUMES_DIR || daemonDotEnv.VOLUMES_DIR || `/var/lib/tigercloud/volumes/${nodeSlug}`,
      },
    },
  ],
};
