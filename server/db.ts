import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { determineInitialRole, ThemeId, UserRole, validateTheme } from './security';

export interface DbUser {
  id: number;
  username: string;
  email: string;
  password_hash: string;
  role: UserRole;
  is_owner: number;
  totp_enabled: number;
  totp_secret: string | null;
  totp_temp_secret: string | null;
  theme?: string;
  created_at: string;
}

export interface PublicUser {
  id: number;
  username: string;
  email: string;
  role: UserRole;
  is_owner: boolean;
  totp_enabled: boolean;
  theme: ThemeId;
  created_at: string;
  server_count?: number;
}

export interface DbLocation {
  id: number;
  short_code: string;
  description: string;
  created_at: string;
  node_count?: number;
  server_count?: number;
}

export interface DbNode {
  id: number;
  name: string;
  location_id: number | null;
  location: string;
  fqdn: string;
  scheme: 'https' | 'http';
  memory_mb: number;
  memory_overallocate: number;
  disk_mb: number;
  disk_overallocate: number;
  daemon_port: number;
  sftp_port: number;
  daemon_token: string;
  subdomain: string;
  cloudflared_token: string;
  description: string;
  created_at: string;
}

export interface DbNodeAllocation {
  id: number;
  node_id: number;
  ip: string;
  port: number;
  alias: string;
  notes: string;
  server_id: number | null;
  is_primary: number;
}

export interface EggVariableDef {
  name: string;
  description: string;
  env_variable: string;
  default_value: string;
  rules: string;
}

export interface DbNest {
  id: number;
  name: string;
  description: string;
  author: string;
  created_at: string;
}

export interface DbEgg {
  id: number;
  nest_id: number;
  uuid: string;
  slug: string;
  name: string;
  description: string;
  author: string;
  docker_image: string;
  docker_images_json: string;
  startup_command: string;
  stop_command?: string;
  log_config_json?: string;
  config_files_json: string;
  variables_json: string;
  default_files_json: string;
  default_port: number;
  default_memory_mb: number;
  default_cpu_percent: number;
  default_disk_mb: number;
  created_at: string;
}

export interface DbServer {
  id: number;
  uuid: string;
  name: string;
  description: string;
  owner_id: number;
  node_id: number;
  egg_id: number | null;
  ip_address: string;
  port: number;
  memory_mb: number;
  swap_mb?: number;
  io_weight?: number;
  cpu_percent: number;
  disk_mb: number;
  allocation_limit?: number;
  database_limit: number;
  backup_limit: number;
  egg: string;
  docker_image: string;
  java_version: string;
  server_jar: string;
  startup_flags: string;
  startup_command: string;
  env_vars_json: string;
  status: string;
  suspended: number;
  created_at: string;
}

export interface DbDatabaseHost {
  id: number;
  name: string;
  host: string;
  port: number;
  username: string;
  password: string;
  max_databases: number;
  node_id: number | null;
  created_at: string;
}

export interface DbMount {
  id: number;
  uuid: string;
  name: string;
  description: string;
  source_path: string;
  target_path: string;
  read_only: number;
  user_mountable: number;
  created_at: string;
}

export interface ServerWithMeta extends DbServer {
  owner_username?: string;
  node_name?: string;
  node_fqdn?: string;
  node_subdomain?: string;
  node_location?: string;
  node_sftp_port?: number;
  join_address?: string;
  egg_name?: string;
  nest_name?: string;
  user_permissions?: string[];
}

export const DATA_ROOT = process.env.DATA_ROOT
  ? path.resolve(process.env.DATA_ROOT)
  : path.resolve(process.cwd(), 'data');
export const SERVERS_FS_ROOT = process.env.SERVERS_DIR
  ? path.resolve(process.env.SERVERS_DIR)
  : path.join(DATA_ROOT, 'servers');
export const BACKUPS_FS_ROOT = process.env.BACKUPS_DIR
  ? path.resolve(process.env.BACKUPS_DIR)
  : path.join(DATA_ROOT, 'backups');

function ensureDir(dir: string) {
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  } catch (err) {
    console.warn(`[TigerCloud DB] Directory check warning (${dir}):`, err);
  }
}

export function getServerFilesDir(serverUuid: string): string {
  const safeUuid = serverUuid.replace(/[^a-zA-Z0-9_-]/g, '');
  const dir = path.join(SERVERS_FS_ROOT, safeUuid);
  ensureDir(dir);
  return dir;
}

export function getServerBackupsDir(serverUuid: string): string {
  const safeUuid = serverUuid.replace(/[^a-zA-Z0-9_-]/g, '');
  const dir = path.join(BACKUPS_FS_ROOT, safeUuid);
  ensureDir(dir);
  return dir;
}

export function toPublicUser(user: DbUser & { server_count?: number }): PublicUser {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    is_owner: Boolean(user.is_owner),
    totp_enabled: Boolean(user.totp_enabled),
    theme: validateTheme(user.theme) ?? 'cyber',
    created_at: user.created_at,
    ...(typeof user.server_count === 'number' ? { server_count: user.server_count } : {}),
  };
}

export function generateDaemonToken(): string {
  return 'tc_node_' + crypto.randomBytes(24).toString('hex');
}

export function generateServerUuid(): string {
  return crypto.randomBytes(4).toString('hex');
}

export function generateLongUuid(): string {
  return crypto.randomUUID();
}

ensureDir(DATA_ROOT);
ensureDir(SERVERS_FS_ROOT);
ensureDir(BACKUPS_FS_ROOT);

const dbFilePath = process.env.DATABASE_PATH
  ? path.resolve(process.cwd(), process.env.DATABASE_PATH)
  : path.join(DATA_ROOT, 'tigercloud.db');

function openDatabaseWithFallback(filePath: string): Database.Database {
  try {
    ensureDir(path.dirname(filePath));
    return new Database(filePath);
  } catch (err) {
    console.error(`[TigerCloud DB] Failed to open SQLite database at ${filePath}:`, err);
    const fallbackPath = path.join(os.tmpdir(), 'tigercloud-fallback.db');
    try {
      console.warn(`[TigerCloud DB] Falling back to temporary SQLite database at ${fallbackPath}`);
      return new Database(fallbackPath);
    } catch (fallbackErr) {
      console.error('[TigerCloud DB] Falling back to in-memory SQLite database:', fallbackErr);
      return new Database(':memory:');
    }
  }
}

function isContainerEnvironment(): boolean {
  try {
    if (fs.existsSync('/.dockerenv') || fs.existsSync('/run/.containerenv')) return true;
    const envVar = String(process.env.container ?? '').trim().toLowerCase();
    if (envVar === 'lxc' || envVar === 'docker' || envVar === 'podman' || envVar === 'systemd-nspawn') {
      return true;
    }
    if (fs.existsSync('/proc/1/environ')) {
      const p1 = fs.readFileSync('/proc/1/environ', 'utf8');
      if (p1.includes('container=lxc') || p1.includes('container=docker') || p1.includes('container=podman')) {
        return true;
      }
    }
  } catch {
    // Ignore probe errors
  }
  return false;
}

export const db = openDatabaseWithFallback(dbFilePath);
try {
  // Disable memory-mapped I/O so LXC/overlayfs/FUSE container filesystems never raise SIGBUS
  db.pragma('mmap_size = 0');
} catch {
  // Ignore if unsupported
}
try {
  db.pragma('busy_timeout = 5000');
} catch {
  // Ignore if unsupported
}
const envJournal = String(process.env.SQLITE_JOURNAL_MODE || '').trim().toUpperCase();
const defaultJournal = isContainerEnvironment() ? 'DELETE' : 'WAL';
const desiredJournal = envJournal === 'DELETE' || envJournal === 'TRUNCATE' || envJournal === 'WAL' ? envJournal : defaultJournal;
try {
  // In LXC/Docker containers, DELETE mode avoids WAL -shm shared-memory mmap that can trigger SIGBUS core dumps
  db.pragma(`journal_mode = ${desiredJournal}`);
  db.pragma('synchronous = NORMAL');
} catch (err) {
  console.warn('[TigerCloud DB] Journal pragma warning (falling back to DELETE journal mode):', err);
  try {
    db.pragma('journal_mode = DELETE');
  } catch {
    // Continue with SQLite default
  }
}
try {
  db.pragma('foreign_keys = ON');
} catch (err) {
  console.warn('[TigerCloud DB] foreign_keys pragma warning:', err);
}

// Helper for safe additive column migrations on existing SQLite DBs
function ensureColumn(table: string, column: string, definition: string) {
  try {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  } catch (err) {
    console.warn(`[TigerCloud DB] Column migration skipped (${table}.${column}):`, err);
  }
}

try {
  db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'USER',
    is_owner INTEGER NOT NULL DEFAULT 0,
    totp_enabled INTEGER NOT NULL DEFAULT 0,
    totp_secret TEXT,
    totp_temp_secret TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS api_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    identifier TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL,
    allowed_ips TEXT NOT NULL DEFAULT '',
    last_used_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS locations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    short_code TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS nodes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    location_id INTEGER,
    location TEXT NOT NULL,
    fqdn TEXT NOT NULL UNIQUE,
    scheme TEXT NOT NULL DEFAULT 'https',
    memory_mb INTEGER NOT NULL DEFAULT 32768,
    memory_overallocate INTEGER NOT NULL DEFAULT 0,
    disk_mb INTEGER NOT NULL DEFAULT 512000,
    disk_overallocate INTEGER NOT NULL DEFAULT 0,
    daemon_port INTEGER NOT NULL DEFAULT 1020,
    sftp_port INTEGER NOT NULL DEFAULT 2022,
    daemon_token TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS node_allocations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    node_id INTEGER NOT NULL,
    ip TEXT NOT NULL,
    port INTEGER NOT NULL,
    alias TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    server_id INTEGER,
    is_primary INTEGER NOT NULL DEFAULT 0,
    UNIQUE(node_id, ip, port),
    FOREIGN KEY (node_id) REFERENCES nodes(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS nests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    author TEXT NOT NULL DEFAULT 'support@tigercloud.io',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS eggs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nest_id INTEGER NOT NULL,
    uuid TEXT NOT NULL UNIQUE,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    author TEXT NOT NULL DEFAULT 'support@tigercloud.io',
    docker_image TEXT NOT NULL,
    docker_images_json TEXT NOT NULL DEFAULT '[]',
    startup_command TEXT NOT NULL,
    config_files_json TEXT NOT NULL DEFAULT '{}',
    variables_json TEXT NOT NULL DEFAULT '[]',
    default_files_json TEXT NOT NULL DEFAULT '{}',
    default_port INTEGER NOT NULL DEFAULT 25565,
    default_memory_mb INTEGER NOT NULL DEFAULT 2048,
    default_cpu_percent INTEGER NOT NULL DEFAULT 100,
    default_disk_mb INTEGER NOT NULL DEFAULT 10240,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (nest_id) REFERENCES nests(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS servers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    owner_id INTEGER NOT NULL,
    node_id INTEGER NOT NULL,
    egg_id INTEGER,
    ip_address TEXT NOT NULL,
    port INTEGER NOT NULL,
    memory_mb INTEGER NOT NULL DEFAULT 2048,
    cpu_percent INTEGER NOT NULL DEFAULT 100,
    disk_mb INTEGER NOT NULL DEFAULT 10240,
    database_limit INTEGER NOT NULL DEFAULT 3,
    backup_limit INTEGER NOT NULL DEFAULT 5,
    egg TEXT NOT NULL DEFAULT 'minecraft-paper',
    docker_image TEXT NOT NULL,
    java_version TEXT NOT NULL DEFAULT 'Java 21 (Temurin)',
    server_jar TEXT NOT NULL DEFAULT 'server.jar',
    startup_flags TEXT NOT NULL DEFAULT '',
    startup_command TEXT NOT NULL DEFAULT '',
    env_vars_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'offline',
    suspended INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (node_id) REFERENCES nodes(id) ON DELETE RESTRICT,
    FOREIGN KEY (egg_id) REFERENCES eggs(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS server_databases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id INTEGER NOT NULL,
    name TEXT NOT NULL UNIQUE,
    username TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    host TEXT NOT NULL DEFAULT '127.0.0.1',
    port INTEGER NOT NULL DEFAULT 3306,
    remote TEXT NOT NULL DEFAULT '%',
    max_connections INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS server_schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    cron_minute TEXT NOT NULL DEFAULT '0',
    cron_hour TEXT NOT NULL DEFAULT '*/6',
    cron_day_of_month TEXT NOT NULL DEFAULT '*',
    cron_month TEXT NOT NULL DEFAULT '*',
    cron_day_of_week TEXT NOT NULL DEFAULT '*',
    is_active INTEGER NOT NULL DEFAULT 1,
    only_when_online INTEGER NOT NULL DEFAULT 1,
    last_run_at TEXT,
    next_run_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS schedule_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    schedule_id INTEGER NOT NULL,
    sequence_id INTEGER NOT NULL DEFAULT 1,
    action TEXT NOT NULL,
    payload TEXT NOT NULL DEFAULT '',
    time_offset_sec INTEGER NOT NULL DEFAULT 0,
    continue_on_failure INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (schedule_id) REFERENCES server_schedules(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS server_subusers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    permissions_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(server_id, user_id),
    FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS server_backups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id INTEGER NOT NULL,
    uuid TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    filename TEXT NOT NULL,
    bytes INTEGER NOT NULL DEFAULT 0,
    checksum TEXT NOT NULL DEFAULT '',
    is_locked INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'completed',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS server_tunnels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id INTEGER NOT NULL UNIQUE,
    provider TEXT NOT NULL CHECK(provider IN ('playit', 'pinggy')),
    auth_token TEXT NOT NULL DEFAULT '',
    public_address TEXT NOT NULL DEFAULT '',
    claim_url TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS panel_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS application_api_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    identifier TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    memo TEXT NOT NULL,
    permissions_json TEXT NOT NULL DEFAULT '{}',
    last_used_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS database_hosts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    host TEXT NOT NULL,
    port INTEGER NOT NULL DEFAULT 3306,
    username TEXT NOT NULL,
    password TEXT NOT NULL DEFAULT '',
    max_databases INTEGER NOT NULL DEFAULT 0,
    node_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (node_id) REFERENCES nodes(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS mounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    source_path TEXT NOT NULL,
    target_path TEXT NOT NULL,
    read_only INTEGER NOT NULL DEFAULT 0,
    user_mountable INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS mount_eggs (
    mount_id INTEGER NOT NULL,
    egg_id INTEGER NOT NULL,
    PRIMARY KEY (mount_id, egg_id),
    FOREIGN KEY (mount_id) REFERENCES mounts(id) ON DELETE CASCADE,
    FOREIGN KEY (egg_id) REFERENCES eggs(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS mount_nodes (
    mount_id INTEGER NOT NULL,
    node_id INTEGER NOT NULL,
    PRIMARY KEY (mount_id, node_id),
    FOREIGN KEY (mount_id) REFERENCES mounts(id) ON DELETE CASCADE,
    FOREIGN KEY (node_id) REFERENCES nodes(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS server_mounts (
    server_id INTEGER NOT NULL,
    mount_id INTEGER NOT NULL,
    PRIMARY KEY (server_id, mount_id),
    FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE,
    FOREIGN KEY (mount_id) REFERENCES mounts(id) ON DELETE CASCADE
  );
`);
} catch (err) {
  console.error('[TigerCloud DB] Schema initialization warning:', err);
}

// Ensure additive columns for existing SQLite databases created before v2.2
ensureColumn('nodes', 'last_heartbeat_at', 'TEXT');
ensureColumn('nodes', 'subdomain', "TEXT NOT NULL DEFAULT ''");
ensureColumn('nodes', 'cloudflared_token', "TEXT NOT NULL DEFAULT ''");

// Safe additive migrations in case DB existed from earlier turn
ensureColumn('users', 'totp_enabled', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'totp_secret', 'TEXT');
ensureColumn('users', 'totp_temp_secret', 'TEXT');
ensureColumn('users', 'theme', "TEXT NOT NULL DEFAULT 'cyber'");
ensureColumn('nodes', 'location_id', 'INTEGER');
ensureColumn('nodes', 'memory_overallocate', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('nodes', 'disk_overallocate', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('nodes', 'sftp_port', 'INTEGER NOT NULL DEFAULT 2022');
ensureColumn('servers', 'egg_id', 'INTEGER');
ensureColumn('servers', 'swap_mb', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('servers', 'io_weight', 'INTEGER NOT NULL DEFAULT 500');
ensureColumn('servers', 'allocation_limit', 'INTEGER NOT NULL DEFAULT 2');
ensureColumn('servers', 'database_limit', 'INTEGER NOT NULL DEFAULT 3');
ensureColumn('servers', 'backup_limit', 'INTEGER NOT NULL DEFAULT 5');
ensureColumn('servers', 'env_vars_json', "TEXT NOT NULL DEFAULT '{}'");
ensureColumn('servers', 'suspended', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('eggs', 'stop_command', "TEXT NOT NULL DEFAULT 'stop'");
ensureColumn('eggs', 'log_config_json', "TEXT NOT NULL DEFAULT '{}'");
ensureColumn('server_databases', 'database_host_id', 'INTEGER');

export function getPanelSetting(key: string): string {
  try {
    const row = db.prepare('SELECT value FROM panel_settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return row?.value ?? '';
  } catch (err) {
    console.warn(`[TigerCloud DB] Failed to read setting "${key}":`, err);
    return '';
  }
}

export function setPanelSetting(key: string, value: string): void {
  try {
    db.prepare(
      `INSERT INTO panel_settings (key, value, updated_at)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    ).run(key, value);
  } catch (err) {
    console.warn(`[TigerCloud DB] Failed to persist setting "${key}":`, err);
  }
}

// ============================================================================
// DEFAULT RUNTIME TEMPLATES (Nests & Eggs only)
// Users, Nodes, Locations, and Servers start 100% empty on fresh installs.
// ============================================================================

try {
const nestCount = (db.prepare('SELECT COUNT(*) as c FROM nests').get() as { c: number }).c;
if (nestCount === 0) {
  const insNest = db.prepare('INSERT INTO nests (name, description, author) VALUES (?, ?, ?)');
  const mcNestId = Number(insNest.run('Minecraft', 'High-performance Minecraft Java servers and proxies', 'support@tigercloud.io').lastInsertRowid);
  const botNestId = Number(insNest.run('Discord Bots', 'Managed Node.js and Python bot runtimes', 'support@tigercloud.io').lastInsertRowid);
  const genNestId = Number(insNest.run('Generic', 'General-purpose Ubuntu/Debian Linux containers', 'support@tigercloud.io').lastInsertRowid);

  const insEgg = db.prepare(`
    INSERT INTO eggs (
      nest_id, uuid, slug, name, description, author, docker_image, docker_images_json,
      startup_command, config_files_json, variables_json, default_files_json,
      default_port, default_memory_mb, default_cpu_percent, default_disk_mb
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const mcBaseVars = (jar: string, ver: string): EggVariableDef[] => [
    { name: 'Server Jar File', description: 'JAR filename executed on startup', env_variable: 'SERVER_JARFILE', default_value: jar, rules: 'required|string' },
    { name: 'Minecraft Version', description: 'Target Minecraft release version', env_variable: 'MINECRAFT_VERSION', default_value: ver, rules: 'required|string' },
    { name: 'Startup Flags', description: 'Additional JVM garbage collection flags', env_variable: 'STARTUP_FLAGS', default_value: '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200', rules: 'nullable|string' },
  ];

  const mcDefaultFiles = (jar: string, label: string): Record<string, string> => ({
    'eula.txt': '# Agreeing to Minecraft EULA\neula=true\n',
    'server.properties': [
      `# TigerCloud Panel — ${label}`,
      'server-port=25565',
      'gamemode=survival',
      'difficulty=normal',
      'max-players=40',
      'view-distance=10',
      'simulation-distance=8',
      'online-mode=true',
      `motd=\\u00A7bTigerCloud\\u00A7r \\u00A77| ${label}`,
    ].join('\n') + '\n',
    'config/paper-global.yml': 'chunk-loading-basic:\n  player-max-chunk-load-rate: 100.0\ntimings:\n  enabled: false\n',
    'start.sh': `#!/usr/bin/env bash\njava -Xms256M -Xmx4096M -jar ${jar} nogui\n`,
  });

  const javaImages = JSON.stringify([
    'eclipse-temurin:21-jre',
    'eclipse-temurin:17-jre',
    'ghcr.io/pterodactyl/yolks:java_21',
    'ghcr.io/pterodactyl/yolks:java_17',
  ]);

  const mcConfigParser = JSON.stringify({
    'server.properties': { parser: 'properties', find: { 'server-port': '{{SERVER_PORT}}' } },
  });

  insEgg.run(
    mcNestId, generateLongUuid(), 'minecraft-paper', 'Paper',
    'High-performance Spigot/Paper Minecraft server', 'support@tigercloud.io',
    'eclipse-temurin:21-jre', javaImages,
    'java -Xms128M -Xmx{{MAX_RAM}}M {{STARTUP_FLAGS}} -jar {{SERVER_JARFILE}} nogui',
    mcConfigParser, JSON.stringify(mcBaseVars('paper-1.21.4.jar', '1.21.4')),
    JSON.stringify(mcDefaultFiles('paper-1.21.4.jar', 'Paper 1.21.4')),
    25565, 4096, 200, 20480
  );

  insEgg.run(
    mcNestId, generateLongUuid(), 'minecraft-purpur', 'Purpur',
    'Drop-in Paper fork with extensive gameplay customization', 'support@tigercloud.io',
    'eclipse-temurin:21-jre', javaImages,
    'java -Xms128M -Xmx{{MAX_RAM}}M {{STARTUP_FLAGS}} -jar {{SERVER_JARFILE}} nogui',
    mcConfigParser, JSON.stringify(mcBaseVars('purpur-1.21.4.jar', '1.21.4')),
    JSON.stringify(mcDefaultFiles('purpur-1.21.4.jar', 'Purpur 1.21.4')),
    25565, 4096, 200, 20480
  );

  insEgg.run(
    mcNestId, generateLongUuid(), 'minecraft-vanilla', 'Vanilla',
    'Official Mojang Vanilla Minecraft server', 'support@tigercloud.io',
    'eclipse-temurin:21-jre', javaImages,
    'java -Xms128M -Xmx{{MAX_RAM}}M {{STARTUP_FLAGS}} -jar {{SERVER_JARFILE}} nogui',
    mcConfigParser, JSON.stringify(mcBaseVars('server.jar', '1.21.4')),
    JSON.stringify(mcDefaultFiles('server.jar', 'Vanilla 1.21.4')),
    25565, 2048, 150, 15360
  );

  insEgg.run(
    mcNestId, generateLongUuid(), 'minecraft-forge', 'Forge Modded',
    'Minecraft Forge server for modded survival packs', 'support@tigercloud.io',
    'eclipse-temurin:17-jre', javaImages,
    'java -Xms256M -Xmx{{MAX_RAM}}M {{STARTUP_FLAGS}} -jar {{SERVER_JARFILE}} nogui',
    mcConfigParser, JSON.stringify(mcBaseVars('forge-1.20.1.jar', '1.20.1')),
    JSON.stringify({
      ...mcDefaultFiles('forge-1.20.1.jar', 'Forge 1.20.1'),
      'mods/README.txt': 'Upload Forge .jar mods into this directory and restart.\n',
    }),
    25566, 6144, 300, 30720
  );

  insEgg.run(
    mcNestId, generateLongUuid(), 'minecraft-velocity', 'Velocity Proxy',
    'Modern high-throughput Minecraft network proxy', 'support@tigercloud.io',
    'eclipse-temurin:21-jre', javaImages,
    'java -Xms128M -Xmx{{MAX_RAM}}M {{STARTUP_FLAGS}} -jar {{SERVER_JARFILE}}',
    JSON.stringify({ 'velocity.toml': { parser: 'toml', find: { bind: '0.0.0.0:{{SERVER_PORT}}' } } }),
    JSON.stringify(mcBaseVars('velocity-3.4.0.jar', '3.4.0')),
    JSON.stringify({
      'velocity.toml': 'config-version = "2.7"\nbind = "0.0.0.0:25577"\nmotd = "<#00F0FF>TigerCloud Network Edge"\nshow-max-players = 500\nonline-mode = true\nplayer-info-forwarding-mode = "modern"\n\n[servers]\nlobby = "127.0.0.1:25565"\ntry = ["lobby"]\n',
      'forwarding.secret': 'tc_forwarding_replace_me\n',
    }),
    25577, 1024, 100, 5120
  );

  insEgg.run(
    botNestId, generateLongUuid(), 'nodejs-bot', 'Node.js Bot',
    'Node.js 20 Alpine runtime for Discord bots and APIs', 'support@tigercloud.io',
    'node:20-alpine', JSON.stringify(['node:20-alpine', 'node:22-alpine']),
    'node {{STARTUP_FLAGS}} {{SERVER_JARFILE}}',
    '{}',
    JSON.stringify([
      { name: 'Entrypoint File', description: 'Main JS/TS file to execute', env_variable: 'SERVER_JARFILE', default_value: 'index.js', rules: 'required|string' },
      { name: 'Node Flags', description: 'Extra Node CLI arguments', env_variable: 'STARTUP_FLAGS', default_value: '--max-old-space-size=512', rules: 'nullable|string' },
    ]),
    JSON.stringify({
      'package.json': JSON.stringify({ name: 'tigercloud-discord-bot', version: '1.0.0', main: 'index.js' }, null, 2) + '\n',
      'index.js': 'console.log("[TigerCloud Bot] Node.js 20 Discord bot started.");\n',
      'config.json': JSON.stringify({ prefix: '!', status: 'TigerCloud Panel' }, null, 2) + '\n',
    }),
    8080, 512, 50, 4096
  );

  insEgg.run(
    botNestId, generateLongUuid(), 'python-bot', 'Python Bot',
    'Python 3.11 Slim runtime for discord.py bots and automation', 'support@tigercloud.io',
    'python:3.11-slim', JSON.stringify(['python:3.11-slim', 'python:3.12-slim']),
    'python3 {{STARTUP_FLAGS}} {{SERVER_JARFILE}}',
    '{}',
    JSON.stringify([
      { name: 'Main Python File', description: 'Python script to execute', env_variable: 'SERVER_JARFILE', default_value: 'bot.py', rules: 'required|string' },
      { name: 'Python Flags', description: 'Extra Python flags', env_variable: 'STARTUP_FLAGS', default_value: '-u', rules: 'nullable|string' },
    ]),
    JSON.stringify({
      'requirements.txt': 'discord.py>=2.3.0\npython-dotenv>=1.0.0\n',
      'bot.py': 'print("[TigerCloud Bot] Python 3.11 runtime active.")\n',
    }),
    8081, 512, 50, 4096
  );

  insEgg.run(
    genNestId, generateLongUuid(), 'ubuntu-generic', 'Ubuntu / Debian Container',
    'Generic Linux shell container for custom services', 'support@tigercloud.io',
    'ubuntu:22.04', JSON.stringify(['ubuntu:22.04', 'debian:12-slim']),
    '/bin/bash {{SERVER_JARFILE}}',
    '{}',
    JSON.stringify([
      { name: 'Boot Script', description: 'Shell script to invoke on startup', env_variable: 'SERVER_JARFILE', default_value: 'run.sh', rules: 'required|string' },
    ]),
    JSON.stringify({
      'run.sh': '#!/usr/bin/env bash\necho "[TigerCloud] Generic Linux container booted."\n',
    }),
    9000, 1024, 100, 10240
  );
}

// Idempotently ensure Voice Servers nest and Bungeecord / Voice eggs exist even on upgraded databases
{
  const mcNest = db.prepare("SELECT id FROM nests WHERE name = 'Minecraft'").get() as { id: number } | undefined;
  if (mcNest) {
    const hasBungee = db.prepare("SELECT id FROM eggs WHERE slug = 'minecraft-bungeecord'").get();
    if (!hasBungee) {
      db.prepare(`
        INSERT OR IGNORE INTO eggs (
          nest_id, uuid, slug, name, description, author, docker_image, docker_images_json,
          startup_command, stop_command, config_files_json, variables_json, default_files_json,
          default_port, default_memory_mb, default_cpu_percent, default_disk_mb
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        mcNest.id,
        generateLongUuid(),
        'minecraft-bungeecord',
        'Bungeecord',
        'Classic SpigotMC Bungeecord proxy for linking multiple Minecraft servers',
        'support@tigercloud.io',
        'eclipse-temurin:21-jre',
        JSON.stringify(['eclipse-temurin:21-jre', 'eclipse-temurin:17-jre']),
        'java -Xms128M -Xmx{{MAX_RAM}}M {{STARTUP_FLAGS}} -jar {{SERVER_JARFILE}}',
        'end',
        JSON.stringify({ 'config.yml': { parser: 'yaml', find: { 'listeners[0].host': '0.0.0.0:{{SERVER_PORT}}' } } }),
        JSON.stringify([
          { name: 'Bungeecord Jar File', description: 'Proxy JAR filename executed on startup', env_variable: 'SERVER_JARFILE', default_value: 'BungeeCord.jar', rules: 'required|string' },
          { name: 'Startup Flags', description: 'Optional JVM flags', env_variable: 'STARTUP_FLAGS', default_value: '', rules: 'nullable|string' },
        ]),
        JSON.stringify({
          'config.yml': 'listeners:\n- host: 0.0.0.0:25577\n  motd: "&bTigerCloud Bungeecord Proxy"\n  max_players: 250\nservers:\n  lobby:\n    address: 127.0.0.1:25565\n    restricted: false\n',
        }),
        25577, 1024, 100, 5120
      );
    }
  }

  let voiceNest = db.prepare("SELECT id FROM nests WHERE name = 'Voice Servers'").get() as { id: number } | undefined;
  if (!voiceNest) {
    const info = db
      .prepare('INSERT INTO nests (name, description, author) VALUES (?, ?, ?)')
      .run('Voice Servers', 'Low-latency VoIP communication servers (TeamSpeak 3, Mumble)', 'support@tigercloud.io');
    voiceNest = { id: Number(info.lastInsertRowid) };
  }

  const hasTs3 = db.prepare("SELECT id FROM eggs WHERE slug = 'voice-teamspeak3'").get();
  if (!hasTs3) {
    db.prepare(`
      INSERT OR IGNORE INTO eggs (
        nest_id, uuid, slug, name, description, author, docker_image, docker_images_json,
        startup_command, stop_command, config_files_json, variables_json, default_files_json,
        default_port, default_memory_mb, default_cpu_percent, default_disk_mb
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      voiceNest.id,
      generateLongUuid(),
      'voice-teamspeak3',
      'TeamSpeak 3 Server',
      'Crystal-clear TeamSpeak 3 voice communications server',
      'support@tigercloud.io',
      'ghcr.io/pterodactyl/yolks:voice_ts3',
      JSON.stringify(['ghcr.io/pterodactyl/yolks:voice_ts3', 'teamspeak:latest']),
      './ts3server default_voice_port={{SERVER_PORT}} query_port={{QUERY_PORT}} filetransfer_port={{FILE_TRANSFER}} license_accepted=1',
      '^C',
      '{}',
      JSON.stringify([
        { name: 'ServerQuery Port', description: 'TCP port for TS3 ServerQuery admin console', env_variable: 'QUERY_PORT', default_value: '10011', rules: 'required|integer' },
        { name: 'File Transfer Port', description: 'TCP port for channel file transfers', env_variable: 'FILE_TRANSFER', default_value: '30033', rules: 'required|integer' },
      ]),
      JSON.stringify({
        'ts3server.ini': 'voice_ip=0.0.0.0\ndefault_voice_port=9987\n',
      }),
      9987, 512, 100, 4096
    );
  }

  const hasMumble = db.prepare("SELECT id FROM eggs WHERE slug = 'voice-mumble'").get();
  if (!hasMumble) {
    db.prepare(`
      INSERT OR IGNORE INTO eggs (
        nest_id, uuid, slug, name, description, author, docker_image, docker_images_json,
        startup_command, stop_command, config_files_json, variables_json, default_files_json,
        default_port, default_memory_mb, default_cpu_percent, default_disk_mb
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      voiceNest.id,
      generateLongUuid(),
      'voice-mumble',
      'Mumble Server (Murmur)',
      'Open-source, low-latency, high-quality encrypted voice chat server',
      'support@tigercloud.io',
      'mumblevoip/mumble-server:latest',
      JSON.stringify(['mumblevoip/mumble-server:latest', 'ghcr.io/pterodactyl/yolks:voice_mumble']),
      'murmurd -fg -ini murmur.ini',
      '^C',
      JSON.stringify({ 'murmur.ini': { parser: 'ini', find: { port: '{{SERVER_PORT}}', users: '{{MAX_USERS}}' } } }),
      JSON.stringify([
        { name: 'Max Users', description: 'Maximum concurrent connected voice users', env_variable: 'MAX_USERS', default_value: '100', rules: 'required|integer' },
        { name: 'Server Password', description: 'Optional join password for private rooms', env_variable: 'SERVER_PASSWORD', default_value: '', rules: 'nullable|string' },
      ]),
      JSON.stringify({
        'murmur.ini': 'port=64738\nusers=100\nwelcometext="Welcome to TigerCloud Mumble Voice"\n',
      }),
      64738, 256, 50, 2048
    );
  }
}
} catch (err) {
  console.warn('[TigerCloud DB] Default nest/egg seed warning:', err);
}

export function getEggBySlugOrId(eggKey: string | number): DbEgg | undefined {
  if (typeof eggKey === 'number' || /^\d+$/.test(String(eggKey))) {
    const byId = db.prepare('SELECT * FROM eggs WHERE id = ?').get(Number(eggKey)) as DbEgg | undefined;
    if (byId) return byId;
  }
  return (
    (db.prepare('SELECT * FROM eggs WHERE slug = ?').get(String(eggKey)) as DbEgg | undefined) ??
    (db.prepare('SELECT * FROM eggs ORDER BY id ASC LIMIT 1').get() as DbEgg | undefined)
  );
}

export function provisionDefaultServerFiles(serverUuid: string, eggKey: string | number, port: number) {
  const egg = getEggBySlugOrId(eggKey);
  const rootDir = getServerFilesDir(serverUuid);
  if (!egg) return;

  let files: Record<string, string> = {};
  try {
    files = JSON.parse(egg.default_files_json || '{}');
  } catch {
    files = {};
  }

  for (const [relPath, rawContent] of Object.entries(files)) {
    const fullPath = path.join(rootDir, relPath);
    ensureDir(path.dirname(fullPath));
    const content = rawContent.replace(/25565|25577|25566/g, (m) =>
      relPath.endsWith('server.properties') || relPath.endsWith('velocity.toml') ? String(port) : m
    );
    fs.writeFileSync(fullPath, content, 'utf8');
  }
}

/**
 * Atomically registers a new user inside a SQLite transaction.
 * CRITICAL RULE: If users count === 0, assigns role='OWNER' and is_owner=1.
 * No fake/demo servers or nodes are created — database starts clean.
 */
export const registerUserTransaction = db.transaction(
  (username: string, email: string, passwordHash: string): DbUser => {
    const { count } = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
    const { role, is_owner } = determineInitialRole(count);

    const result = db
      .prepare(
        `INSERT INTO users (username, email, password_hash, role, is_owner)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(username.trim(), email.trim().toLowerCase(), passwordHash, role, is_owner ? 1 : 0);

    const newUserId = Number(result.lastInsertRowid);
    return db.prepare('SELECT * FROM users WHERE id = ?').get(newUserId) as DbUser;
  }
);
