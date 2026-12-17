import crypto from 'node:crypto';
import path from 'node:path';

export type UserRole = 'OWNER' | 'ADMIN' | 'USER';

export interface RoleAssignment {
  role: UserRole;
  is_owner: boolean;
}

export const ALL_SUBUSER_PERMISSIONS = [
  'console.read',
  'console.write',
  'power.control',
  'files.read',
  'files.write',
  'database.manage',
  'schedule.manage',
  'subuser.manage',
  'backup.manage',
  'network.manage',
  'startup.edit',
  'settings.edit',
] as const;

export type SubuserPermission = (typeof ALL_SUBUSER_PERMISSIONS)[number];

/**
 * CRITICAL OWNER RULE:
 * If the database has 0 users on registration, automatically assign OWNER and is_owner: true.
 * Every subsequent user gets USER and is_owner: false by default.
 */
export function determineInitialRole(existingUserCount: number): RoleAssignment {
  if (existingUserCount === 0) {
    return { role: 'OWNER', is_owner: true };
  }
  return { role: 'USER', is_owner: false };
}

export function isPrivilegedRole(role: string): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function canModifyUserRole(
  actorRole: UserRole,
  actorId: number,
  targetId: number,
  targetIsOwner: boolean,
  newRole: UserRole
): { allowed: boolean; reason?: string } {
  if (!isPrivilegedRole(actorRole)) {
    return { allowed: false, reason: 'Administrator access required.' };
  }
  if (targetIsOwner) {
    return { allowed: false, reason: 'The primary OWNER account role cannot be modified.' };
  }
  if (actorId === targetId) {
    return { allowed: false, reason: 'You cannot change your own role.' };
  }
  if (newRole === 'OWNER') {
    return { allowed: false, reason: 'OWNER role can only be assigned to the first registered user.' };
  }
  if (newRole !== 'ADMIN' && newRole !== 'USER') {
    return { allowed: false, reason: 'Invalid target role.' };
  }
  return { allowed: true };
}

export function canDeleteUser(
  actorRole: UserRole,
  actorId: number,
  targetId: number,
  targetIsOwner: boolean
): { allowed: boolean; reason?: string } {
  if (!isPrivilegedRole(actorRole)) {
    return { allowed: false, reason: 'Administrator access required.' };
  }
  if (targetIsOwner) {
    return { allowed: false, reason: 'The primary OWNER account cannot be deleted.' };
  }
  if (actorId === targetId) {
    return { allowed: false, reason: 'You cannot delete your own account.' };
  }
  return { allowed: true };
}

export function hasServerPermission(
  actor: { id: number; role: UserRole },
  serverOwnerId: number,
  subuserPermissions: string[] | null,
  required?: SubuserPermission
): boolean {
  if (isPrivilegedRole(actor.role) || actor.id === serverOwnerId) {
    return true;
  }
  if (!subuserPermissions) return false;
  if (!required) return subuserPermissions.length > 0;
  return subuserPermissions.includes(required);
}

/**
 * Resolves a user-supplied relative path strictly within baseDir.
 * Prevents path traversal (../, absolute paths, null bytes, sibling prefix bypass).
 */
export function resolveSafeServerPath(baseDir: string, userRelativePath: string): string {
  if (typeof userRelativePath !== 'string') {
    throw new Error('Invalid path.');
  }
  if (userRelativePath.includes('\0')) {
    throw new Error('Invalid characters in path.');
  }
  const normalizedBase = path.resolve(baseDir);
  const cleaned = userRelativePath.replace(/^\/+/, '');
  const resolved = path.resolve(normalizedBase, cleaned);

  if (resolved !== normalizedBase && !resolved.startsWith(normalizedBase + path.sep)) {
    throw new Error('Path traversal attempt blocked.');
  }
  return resolved;
}

export function validateUsername(username: string): string | null {
  const trimmed = username.trim();
  if (trimmed.length < 3 || trimmed.length > 24) {
    return 'Username must be between 3 and 24 characters.';
  }
  if (!/^[a-zA-Z0-9_.-]+$/.test(trimmed)) {
    return 'Username may only contain letters, numbers, underscores, dots, and hyphens.';
  }
  return null;
}

export function validateEmail(email: string): string | null {
  const trimmed = email.trim();
  if (trimmed.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return 'Please enter a valid email address.';
  }
  return null;
}

export function validatePassword(password: string): string | null {
  if (typeof password !== 'string' || password.length < 6) {
    return 'Password must be at least 6 characters long.';
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  return null;
}

export const DEFAULT_DAEMON_PORT = 1020;

export function validatePort(port: number): boolean {
  return Number.isInteger(port) && port >= 1024 && port <= 65535;
}

export function validateDaemonPort(port: number): boolean {
  return Number.isInteger(port) && port >= DEFAULT_DAEMON_PORT && port <= 65535;
}

export function findNextAvailableDaemonPort(usedPorts: number[], startPort = DEFAULT_DAEMON_PORT): number {
  const used = new Set(usedPorts.filter((p) => Number.isInteger(p) && p >= DEFAULT_DAEMON_PORT));
  let candidate = Math.max(DEFAULT_DAEMON_PORT, startPort);
  while (used.has(candidate) && candidate < 65535) {
    candidate += 1;
  }
  return candidate;
}

export function sanitizeNodeSlug(input: string | null | undefined, fallback = 'node-1'): string {
  const cleaned = String(input ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

export function computeNodeEndpointUrl(
  scheme: string | null | undefined,
  subdomain: string | null | undefined,
  fqdn: string | null | undefined,
  daemonPort: number | null | undefined
): string {
  const proto = scheme === 'http' ? 'http' : 'https';
  const host = String(subdomain ?? '').trim() || String(fqdn ?? '').trim();
  const port = Number.isInteger(daemonPort) && Number(daemonPort) > 0 ? Number(daemonPort) : DEFAULT_DAEMON_PORT;
  return `${proto}://${host}:${port}`;
}

export function validateFqdn(fqdn: string): boolean {
  const trimmed = fqdn.trim();
  if (!trimmed || trimmed.length > 253) return false;
  return /^[a-zA-Z0-9.-]+$/.test(trimmed) && !trimmed.startsWith('-') && !trimmed.endsWith('-');
}

/**
 * Parses a port expression like "25565", "25565-25575", or "25565, 25570-25575"
 * into a deduplicated, sorted array of valid ports (capped at 100 ports per batch).
 */
export function parsePortRange(expr: string, maxPorts = 100): number[] {
  const trimmed = String(expr ?? '').trim();
  if (!trimmed) throw new Error('Port or port range is required.');

  const result = new Set<number>();
  const parts = trimmed.split(',').map((s) => s.trim()).filter(Boolean);

  for (const part of parts) {
    if (part.includes('-')) {
      const [startStr, endStr] = part.split('-').map((s) => s.trim());
      const start = Number(startStr);
      const end = Number(endStr);
      if (!validatePort(start) || !validatePort(end) || end < start) {
        throw new Error(`Invalid port range "${part}". Ports must be between 1024 and 65535.`);
      }
      if (end - start + 1 > maxPorts) {
        throw new Error(`Range "${part}" exceeds the maximum of ${maxPorts} ports per batch.`);
      }
      for (let p = start; p <= end; p++) {
        result.add(p);
        if (result.size > maxPorts) {
          throw new Error(`Total ports cannot exceed ${maxPorts} per batch.`);
        }
      }
    } else {
      const port = Number(part);
      if (!validatePort(port)) {
        throw new Error(`Invalid port "${part}". Ports must be between 1024 and 65535.`);
      }
      result.add(port);
      if (result.size > maxPorts) {
        throw new Error(`Total ports cannot exceed ${maxPorts} per batch.`);
      }
    }
  }

  return Array.from(result).sort((a, b) => a - b);
}

/**
 * Generates a Pterodactyl-compatible Client API key (ptlc_...) and its SHA-256 hash.
 */
export function generateClientApiKey(): { fullKey: string; identifier: string; keyHash: string } {
  const token = crypto.randomBytes(24).toString('hex');
  const fullKey = `ptlc_${token}`;
  const identifier = fullKey.slice(0, 13);
  const keyHash = hashApiKey(fullKey);
  return { fullKey, identifier, keyHash };
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

export interface StartupCommandInput {
  egg: string;
  javaVersion: string;
  memoryMb: number;
  serverJar: string;
  startupFlags: string;
  port: number;
  template?: string;
  envVars?: Record<string, string>;
}

/**
 * Interpolates {{VAR}} placeholders in Pterodactyl-style startup commands,
 * falling back to sensible runtime commands when no template is supplied.
 */
export function buildStartupCommand(input: StartupCommandInput): string {
  const mem = Math.max(256, Math.floor(input.memoryMb));
  const jar = input.serverJar.trim() || 'server.jar';
  const flags = input.startupFlags.trim();

  const vars: Record<string, string> = {
    SERVER_MEMORY: String(mem),
    MAX_RAM: String(mem),
    SERVER_PORT: String(input.port),
    SERVER_JARFILE: jar,
    STARTUP_FLAGS: flags,
    JAVA_VERSION: input.javaVersion,
    ...(input.envVars ?? {}),
  };

  if (input.template && input.template.trim().length > 0) {
    return input.template
      .replace(/\{\{\s*([A-Z0-9_]+)\s*\}\}/g, (_match, key: string) => vars[key] ?? '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  if (input.egg === 'nodejs-bot') {
    return `node ${flags ? flags + ' ' : ''}${jar}`.trim();
  }
  if (input.egg === 'python-bot') {
    return `python3 ${flags ? flags + ' ' : ''}${jar}`.trim();
  }
  if (input.egg === 'ubuntu-generic') {
    return `/bin/bash ${jar}`.trim();
  }
  if (input.egg === 'rust-dedicated') {
    return `./RustDedicated -batchmode +server.port ${input.port} ${flags}`.trim();
  }
  if (input.egg === 'cs2-dedicated') {
    return `./game/bin/linuxsteamrt64/cs2 -dedicated +ip 0.0.0.0 -port ${input.port} ${flags}`.trim();
  }

  const javaBin = input.javaVersion.toLowerCase().includes('21')
    ? '/opt/java/temurin-21/bin/java'
    : input.javaVersion.toLowerCase().includes('17')
      ? '/opt/java/temurin-17/bin/java'
      : input.javaVersion.toLowerCase().includes('11')
        ? '/opt/java/temurin-11/bin/java'
        : 'java';

  return `${javaBin} -Xms256M -Xmx${mem}M ${flags ? flags + ' ' : ''}-jar ${jar} nogui`.trim();
}

export function safeTokenEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function validateMinecraftVersion(version: string): boolean {
  return /^[0-9]+(\.[0-9]+){1,2}(-[a-zA-Z0-9._-]+)?$/.test(version.trim());
}

export function sanitizePluginFilename(rawName: string): string {
  const base = path.basename(rawName.trim()).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!base || base === '.' || base === '..') {
    throw new Error('Invalid plugin filename.');
  }
  return base.toLowerCase().endsWith('.jar') ? base : `${base}.jar`;
}

export function validatePinggyToken(token: string): boolean {
  const trimmed = token.trim();
  if (!trimmed) return true;
  return /^[a-zA-Z0-9_+.-]{1,64}$/.test(trimmed);
}

/**
 * Validates an optional custom domain / subdomain (e.g. node1.tigercloud.in).
 * Empty string is allowed (clears subdomain).
 */
export function validateSubdomain(raw: string): boolean {
  const value = raw.trim().toLowerCase();
  if (!value) return true;
  if (value.length > 253) return false;
  return /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(value);
}

/**
 * Validates an optional Cloudflare Tunnel token (JWT/base64url token from Zero Trust).
 * Rejects whitespace, leading dashes, or shell metacharacters.
 */
export function validateCloudflaredToken(raw: string): boolean {
  const value = raw.trim();
  if (!value) return true;
  if (value.startsWith('-')) return false;
  return /^[A-Za-z0-9._=-]{20,2048}$/.test(value);
}

/**
 * Masks a stored secret token for safe admin UI preview (never returns full credential).
 */
export function maskSecretToken(raw: string): string {
  const value = raw.trim();
  if (!value) return '';
  if (value.length <= 12) return '••••••••';
  return `${value.slice(0, 6)}••••••${value.slice(-4)}`;
}

/**
 * Computes the player-facing server join address:
 * <node_subdomain>:<port> when a custom subdomain is configured, otherwise <ip>:<port>.
 */
export function computeJoinAddress(
  nodeSubdomain: string | null | undefined,
  ipAddress: string,
  port: number
): string {
  const host = (nodeSubdomain ?? '').trim() || ipAddress.trim();
  return `${host}:${port}`;
}

export const VALID_THEMES = ['cyber', 'pterodactyl', 'emerald', 'royal', 'light'] as const;
export type ThemeId = (typeof VALID_THEMES)[number];

export function validateTheme(raw: unknown): ThemeId | null {
  const value = String(raw ?? '').trim().toLowerCase();
  if ((VALID_THEMES as readonly string[]).includes(value)) {
    return value as ThemeId;
  }
  return null;
}

export const APPLICATION_API_RESOURCES = ['servers', 'nodes', 'users', 'locations', 'eggs'] as const;
export type ApplicationApiResource = (typeof APPLICATION_API_RESOURCES)[number];
export type ApplicationApiLevel = 'none' | 'read' | 'read_write';
export type ApplicationApiPermissions = Record<ApplicationApiResource, ApplicationApiLevel>;

export function normalizeApplicationApiPermissions(raw: unknown): ApplicationApiPermissions {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const result = {} as ApplicationApiPermissions;
  for (const res of APPLICATION_API_RESOURCES) {
    const val = String(src[res] ?? 'none').toLowerCase();
    result[res] = val === 'read_write' ? 'read_write' : val === 'read' ? 'read' : 'none';
  }
  return result;
}

/**
 * Generates a Pterodactyl-compatible Application API key (ptla_...) and its SHA-256 hash.
 */
export function generateApplicationApiKey(): { fullKey: string; identifier: string; keyHash: string } {
  const token = crypto.randomBytes(24).toString('hex');
  const fullKey = `ptla_${token}`;
  const identifier = fullKey.slice(0, 13);
  const keyHash = hashApiKey(fullKey);
  return { fullKey, identifier, keyHash };
}

/**
 * Checks whether an Application API key has permission to invoke a given /api/admin/* path and HTTP method.
 */
export function checkApplicationApiPermission(
  permissions: ApplicationApiPermissions,
  adminSubPath: string,
  method: string
): { allowed: boolean; resource?: ApplicationApiResource; reason?: string } {
  const cleanPath = adminSubPath.replace(/^\/+/, '').toLowerCase();
  const isReadMethod = method.toUpperCase() === 'GET' || method.toUpperCase() === 'HEAD';

  let resource: ApplicationApiResource | null = null;
  if (cleanPath.startsWith('servers')) resource = 'servers';
  else if (cleanPath.startsWith('nodes') || cleanPath.startsWith('database-hosts') || cleanPath.startsWith('mounts')) resource = 'nodes';
  else if (cleanPath.startsWith('users')) resource = 'users';
  else if (cleanPath.startsWith('locations')) resource = 'locations';
  else if (cleanPath.startsWith('nests') || cleanPath.startsWith('eggs')) resource = 'eggs';
  else if (cleanPath.startsWith('overview')) {
    const hasAnyRead = APPLICATION_API_RESOURCES.some((r) => permissions[r] !== 'none');
    return hasAnyRead
      ? { allowed: true }
      : { allowed: false, reason: 'Application API key lacks read permissions.' };
  } else {
    // Settings & Application API key management require interactive session JWT (not ptla_ self-escalation)
    return { allowed: false, reason: 'This administrative endpoint requires an interactive admin session.' };
  }

  const level = permissions[resource] ?? 'none';
  if (level === 'none') {
    return { allowed: false, resource, reason: `Application API key lacks "${resource}" permission.` };
  }
  if (!isReadMethod && level !== 'read_write') {
    return { allowed: false, resource, reason: `Application API key requires Read & Write access for "${resource}".` };
  }
  return { allowed: true, resource };
}

const BLOCKED_MOUNT_PREFIXES = ['/etc/shadow', '/etc/passwd', '/root/.ssh', '/proc', '/sys', '/dev'];

export function validateSafeMountPath(rawPath: string): { valid: boolean; normalized?: string; error?: string } {
  const trimmed = String(rawPath ?? '').trim();
  if (!trimmed || trimmed.includes('\0') || trimmed.length > 240) {
    return { valid: false, error: 'Mount path must be a non-empty absolute path (max 240 chars).' };
  }
  if (!trimmed.startsWith('/')) {
    return { valid: false, error: 'Mount path must be an absolute POSIX path starting with "/".' };
  }
  if (trimmed.split('/').includes('..')) {
    return { valid: false, error: 'Mount path cannot contain parent directory traversal ("..").' };
  }
  const normalized = path.posix.normalize(trimmed);
  if (normalized === '/' || BLOCKED_MOUNT_PREFIXES.some((p) => normalized === p || normalized.startsWith(p + '/'))) {
    return { valid: false, error: `Mount path "${normalized}" is restricted for host security.` };
  }
  return { valid: true, normalized };
}

const SAFE_RASTER_DATA_IMAGE_RE =
  /^data:image\/(png|jpeg|jpg|webp|gif|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/]+={0,2}$/;

export function validateLogoUrl(raw: string): boolean {
  const value = String(raw ?? '').trim();
  if (!value) return true;
  if (value.startsWith('data:')) {
    if (value.length > 750_000) return false;
    return SAFE_RASTER_DATA_IMAGE_RE.test(value);
  }
  if (value.length > 512) return false;
  if (value.startsWith('/')) return !value.startsWith('//');
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}



