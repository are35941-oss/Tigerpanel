import path from 'node:path';

export type UserRole = 'OWNER' | 'ADMIN' | 'USER';

export interface RoleAssignment {
  role: UserRole;
  is_owner: boolean;
}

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

export function validatePort(port: number): boolean {
  return Number.isInteger(port) && port >= 1024 && port <= 65535;
}

export function validateFqdn(fqdn: string): boolean {
  const trimmed = fqdn.trim();
  if (!trimmed || trimmed.length > 253) return false;
  return /^[a-zA-Z0-9.-]+$/.test(trimmed) && !trimmed.startsWith('-') && !trimmed.endsWith('-');
}

export interface StartupCommandInput {
  egg: string;
  javaVersion: string;
  memoryMb: number;
  serverJar: string;
  startupFlags: string;
  port: number;
}

export function buildStartupCommand(input: StartupCommandInput): string {
  const mem = Math.max(256, Math.floor(input.memoryMb));
  const jar = input.serverJar.trim() || 'server.jar';
  const flags = input.startupFlags.trim();

  if (input.egg === 'nodejs-bot') {
    return `node ${flags ? flags + ' ' : ''}${jar}`.trim();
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
