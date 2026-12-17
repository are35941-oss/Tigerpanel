import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Global runtime guards so transient network/WebSocket/query rejections never crash-loop PM2
process.on('uncaughtException', (err) => {
  console.error('[TigerCloud] Uncaught exception (process kept alive):', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[TigerCloud] Unhandled promise rejection (process kept alive):', reason);
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveAppRoot(fromDir: string): string {
  const candidates = [
    fromDir,
    path.resolve(fromDir, '..'),
    path.resolve(fromDir, '..', '..'),
    process.cwd(),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      return dir;
    }
  }
  return process.cwd();
}

const APP_ROOT = resolveAppRoot(__dirname);
const IS_COMPILED_BUNDLE = path.basename(__filename).endsWith('.mjs');

// Clear empty-string environment placeholders so dotenv.config can populate values from .env
for (const key of [
  'MODE',
  'PORT',
  'DAEMON_PORT',
  'DATABASE_PATH',
  'DATA_ROOT',
  'SERVERS_DIR',
  'BACKUPS_DIR',
  'VOLUMES_DIR',
  'JWT_SECRET',
  'PANEL_URL',
  'NODE_TOKEN',
  'DAEMON_ENV_FILE',
]) {
  if (process.env[key] !== undefined && process.env[key]?.trim() === '') {
    delete process.env[key];
  }
}

// Load .env explicitly from project root (__dirname / APP_ROOT) with fallback to process.cwd() BEFORE dynamically importing panel/db modules.
// When running a dedicated multi-node daemon with DAEMON_ENV_FILE, load that isolated node file instead of Panel .env.
const preMode = String(process.env.MODE || 'panel').trim().toLowerCase();
const daemonEnvFile = process.env.DAEMON_ENV_FILE?.trim();
const appRootEnv = path.resolve(APP_ROOT, '.env');
const cwdEnv = path.resolve(process.cwd(), '.env');

if (preMode === 'daemon' && daemonEnvFile && fs.existsSync(daemonEnvFile)) {
  dotenv.config({ path: daemonEnvFile, override: false, quiet: true });
} else if (fs.existsSync(appRootEnv)) {
  dotenv.config({ path: appRootEnv, override: false, quiet: true });
} else if (fs.existsSync(cwdEnv)) {
  dotenv.config({ path: cwdEnv, override: false, quiet: true });
}

const MODE = String(process.env.MODE || 'panel').trim().toLowerCase();
const parsedPort = Number.parseInt(String(process.env.PORT ?? '3000').trim(), 10);
const PORT = Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535 ? parsedPort : 3000;

async function main() {
  if (MODE === 'daemon') {
    const { startDaemonAgent } = await import('./server/daemon');
    await startDaemonAgent();
    return;
  }

  const { startPanelServer } = await import('./server/panelApp');
  await startPanelServer({
    mode: MODE,
    port: PORT,
    appRoot: APP_ROOT,
    isCompiledBundle: IS_COMPILED_BUNDLE,
  });
}

main().catch((err) => {
  console.error(`[TigerCloud ${MODE.toUpperCase()}] Fatal startup error:`, err);
  process.exit(1);
});
