import 'dotenv/config';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import path from 'node:path';
import { EGG_PRESETS, getEggPreset } from './server/consoleParser';
import {
  db,
  DbNode,
  DbServer,
  DbUser,
  generateDaemonToken,
  generateServerUuid,
  getServerFilesDir,
  provisionDefaultServerFiles,
  registerUserTransaction,
  ServerWithMeta,
  toPublicUser,
} from './server/db';
import { ServerRuntimeManager } from './server/runtime';
import {
  buildStartupCommand,
  canDeleteUser,
  canModifyUserRole,
  isPrivilegedRole,
  resolveSafeServerPath,
  UserRole,
  validateEmail,
  validateFqdn,
  validatePassword,
  validatePort,
  validateUsername,
} from './server/security';

const PORT = Number(process.env.PORT) || 3000;
const JWT_SECRET =
  process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
    ? process.env.JWT_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

interface AuthedRequest extends Request {
  user?: DbUser;
}

function signToken(user: DbUser): string {
  return jwt.sign({ userId: user.id, role: user.role }, JWT_SECRET, { expiresIn: '24h' });
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { userId: number };
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(decoded.userId) as DbUser | undefined;
    if (!user) {
      res.status(401).json({ error: 'Account no longer exists.' });
      return;
    }
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session token.' });
  }
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user || !isPrivilegedRole(req.user.role)) {
    res.status(403).json({ error: 'Administrator or Owner privileges required.' });
    return;
  }
  next();
}

function getAuthorizedServer(req: AuthedRequest, res: Response): ServerWithMeta | null {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid server ID.' });
    return null;
  }
  const server = db
    .prepare(
      `SELECT s.*, u.username AS owner_username, n.name AS node_name, n.fqdn AS node_fqdn, n.location AS node_location
       FROM servers s
       JOIN users u ON u.id = s.owner_id
       JOIN nodes n ON n.id = s.node_id
       WHERE s.id = ?`
    )
    .get(id) as ServerWithMeta | undefined;

  if (!server) {
    res.status(404).json({ error: 'Server not found.' });
    return null;
  }
  if (!req.user || (server.owner_id !== req.user.id && !isPrivilegedRole(req.user.role))) {
    res.status(403).json({ error: 'You do not have permission to access this server.' });
    return null;
  }
  return server;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  const runtime = new ServerRuntimeManager(JWT_SECRET);

  // =========================================================================
  // AUTH ROUTES
  // =========================================================================

  app.get('/api/auth/status', (_req, res) => {
    const row = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
    res.json({
      hasUsers: row.count > 0,
      requiresFirstOwner: row.count === 0,
    });
  });

  app.post('/api/auth/register', async (req, res) => {
    try {
      const username = String(req.body?.username ?? '').trim();
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');

      const uErr = validateUsername(username);
      if (uErr) return res.status(400).json({ error: uErr });
      const eErr = validateEmail(email);
      if (eErr) return res.status(400).json({ error: eErr });
      const pErr = validatePassword(password);
      if (pErr) return res.status(400).json({ error: pErr });

      const existing = db
        .prepare('SELECT id FROM users WHERE username = ? OR email = ?')
        .get(username, email);
      if (existing) {
        return res.status(409).json({ error: 'An account with that username or email already exists.' });
      }

      const passwordHash = await bcrypt.hash(password, 12);
      const user = registerUserTransaction(username, email, passwordHash);

      // Hydrate any newly provisioned starter servers into runtime manager
      const ownedServers = db.prepare('SELECT * FROM servers WHERE owner_id = ?').all(user.id) as DbServer[];
      for (const s of ownedServers) {
        runtime.ensureState(s);
      }

      const token = signToken(user);
      return res.status(201).json({
        token,
        user: toPublicUser(user),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Registration failed.';
      if (msg.includes('UNIQUE')) {
        return res.status(409).json({ error: 'Username or email is already registered.' });
      }
      return res.status(500).json({ error: 'Unable to complete registration.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const identifier = String(req.body?.identifier ?? req.body?.email ?? '').trim();
      const password = String(req.body?.password ?? '');

      if (!identifier || !password) {
        return res.status(400).json({ error: 'Email or username and password are required.' });
      }

      const user = db
        .prepare('SELECT * FROM users WHERE email = ? OR username = ?')
        .get(identifier.toLowerCase(), identifier) as DbUser | undefined;

      if (!user) {
        return res.status(401).json({ error: 'Invalid credentials.' });
      }

      const valid = await bcrypt.compare(password, user.password_hash);
      if (!valid) {
        return res.status(401).json({ error: 'Invalid credentials.' });
      }

      const token = signToken(user);
      return res.json({
        token,
        user: toPublicUser(user),
      });
    } catch {
      return res.status(500).json({ error: 'Unable to sign in right now.' });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: toPublicUser(req.user!) });
  });

  // =========================================================================
  // CLIENT SERVER ROUTES
  // =========================================================================

  app.get('/api/eggs', requireAuth, (_req, res) => {
    res.json({ eggs: EGG_PRESETS });
  });

  app.get('/api/servers', requireAuth, (req: AuthedRequest, res) => {
    const scopeAll = req.query.scope === 'all' && isPrivilegedRole(req.user!.role);
    const rows = (scopeAll
      ? db
          .prepare(
            `SELECT s.*, u.username AS owner_username, n.name AS node_name, n.fqdn AS node_fqdn, n.location AS node_location
             FROM servers s
             JOIN users u ON u.id = s.owner_id
             JOIN nodes n ON n.id = s.node_id
             ORDER BY s.id DESC`
          )
          .all()
      : db
          .prepare(
            `SELECT s.*, u.username AS owner_username, n.name AS node_name, n.fqdn AS node_fqdn, n.location AS node_location
             FROM servers s
             JOIN users u ON u.id = s.owner_id
             JOIN nodes n ON n.id = s.node_id
             WHERE s.owner_id = ?
             ORDER BY s.id DESC`
          )
          .all(req.user!.id)) as ServerWithMeta[];

    const enriched = rows.map((srv) => {
      const live = runtime.getLiveSnapshot(srv);
      return {
        ...srv,
        status: live.status,
        uptimeSec: live.uptimeSec,
        playersOnline: live.playersOnline,
        liveStats: live.stats,
      };
    });

    res.json({ servers: enriched });
  });

  app.get('/api/servers/:id', requireAuth, (req: AuthedRequest, res) => {
    const srv = getAuthorizedServer(req, res);
    if (!srv) return;
    const live = runtime.getLiveSnapshot(srv);
    res.json({
      server: {
        ...srv,
        status: live.status,
        uptimeSec: live.uptimeSec,
        playersOnline: live.playersOnline,
        liveStats: live.stats,
      },
    });
  });

  app.post('/api/servers/:id/power', requireAuth, (req: AuthedRequest, res) => {
    const srv = getAuthorizedServer(req, res);
    if (!srv) return;

    const signal = String(req.body?.signal ?? '');
    if (!['start', 'stop', 'restart', 'kill'].includes(signal)) {
      return res.status(400).json({ error: 'Invalid power signal. Use start, stop, restart, or kill.' });
    }

    runtime.triggerPowerAction(srv.id, signal as 'start' | 'stop' | 'restart' | 'kill');
    const live = runtime.getLiveSnapshot(srv);
    return res.json({ status: live.status, signal });
  });

  app.patch('/api/servers/:id/startup', requireAuth, (req: AuthedRequest, res) => {
    const srv = getAuthorizedServer(req, res);
    if (!srv) return;

    const javaVersion = String(req.body?.java_version ?? srv.java_version).trim().slice(0, 80);
    const serverJar = String(req.body?.server_jar ?? srv.server_jar).trim().slice(0, 120);
    const startupFlags = String(req.body?.startup_flags ?? srv.startup_flags).trim().slice(0, 600);
    const dockerImage = String(req.body?.docker_image ?? srv.docker_image).trim().slice(0, 160);

    if (!serverJar || /[\r\n;&|]/.test(serverJar)) {
      return res.status(400).json({ error: 'Invalid server executable / JAR filename.' });
    }
    if (/[\r\n;&|]/.test(startupFlags)) {
      return res.status(400).json({ error: 'Startup flags cannot contain shell control operators.' });
    }

    const startupCommand = buildStartupCommand({
      egg: srv.egg,
      javaVersion,
      memoryMb: srv.memory_mb,
      serverJar,
      startupFlags,
      port: srv.port,
    });

    db.prepare(
      `UPDATE servers
       SET java_version = ?, server_jar = ?, startup_flags = ?, docker_image = ?, startup_command = ?
       WHERE id = ?`
    ).run(javaVersion, serverJar, startupFlags, dockerImage, startupCommand, srv.id);

    const updated = getAuthorizedServer(req, res);
    if (!updated) return;
    return res.json({ server: updated });
  });

  app.patch('/api/servers/:id/settings', requireAuth, (req: AuthedRequest, res) => {
    const srv = getAuthorizedServer(req, res);
    if (!srv) return;

    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim().slice(0, 280);

    if (name.length < 2 || name.length > 64) {
      return res.status(400).json({ error: 'Server name must be between 2 and 64 characters.' });
    }

    db.prepare('UPDATE servers SET name = ?, description = ? WHERE id = ?').run(name, description, srv.id);
    const updated = getAuthorizedServer(req, res);
    if (!updated) return;
    return res.json({ server: updated });
  });

  app.post('/api/servers/:id/reinstall', requireAuth, (req: AuthedRequest, res) => {
    const srv = getAuthorizedServer(req, res);
    if (!srv) return;

    runtime.triggerPowerAction(srv.id, 'kill');
    provisionDefaultServerFiles(srv.uuid, srv.egg, srv.port);
    return res.json({ message: 'Server configuration files reinstalled to egg defaults.' });
  });

  // =========================================================================
  // FILE MANAGER ROUTES (Strictly Confined Per Server UUID)
  // =========================================================================

  app.get('/api/servers/:id/files', requireAuth, (req: AuthedRequest, res) => {
    const srv = getAuthorizedServer(req, res);
    if (!srv) return;

    try {
      const baseDir = getServerFilesDir(srv.uuid);
      const relPath = String(req.query.path ?? '');
      const targetDir = resolveSafeServerPath(baseDir, relPath);

      if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
        return res.status(404).json({ error: 'Directory not found.' });
      }

      const dirents = fs.readdirSync(targetDir, { withFileTypes: true });
      const entries = dirents
        .map((d) => {
          const full = path.join(targetDir, d.name);
          const stat = fs.statSync(full);
          const entryRel = path.relative(baseDir, full).split(path.sep).join('/');
          return {
            name: d.name,
            path: entryRel,
            isDirectory: d.isDirectory(),
            size: d.isDirectory() ? 0 : stat.size,
            modifiedAt: stat.mtime.toISOString(),
          };
        })
        .sort((a, b) => {
          if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
          return a.name.localeCompare(b.name);
        });

      const currentPath = path.relative(baseDir, targetDir).split(path.sep).join('/');
      return res.json({ currentPath, entries });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid path.' });
    }
  });

  app.get('/api/servers/:id/files/content', requireAuth, (req: AuthedRequest, res) => {
    const srv = getAuthorizedServer(req, res);
    if (!srv) return;

    try {
      const baseDir = getServerFilesDir(srv.uuid);
      const relPath = String(req.query.path ?? '');
      if (!relPath) return res.status(400).json({ error: 'File path is required.' });
      const fullPath = resolveSafeServerPath(baseDir, relPath);

      if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        return res.status(404).json({ error: 'File not found.' });
      }
      const stat = fs.statSync(fullPath);
      if (stat.size > 1_048_576) {
        return res.status(413).json({ error: 'File exceeds 1 MB editor size limit.' });
      }

      const content = fs.readFileSync(fullPath, 'utf8');
      return res.json({
        path: path.relative(baseDir, fullPath).split(path.sep).join('/'),
        content,
        size: stat.size,
        modifiedAt: stat.mtime.toISOString(),
      });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid file path.' });
    }
  });

  app.post('/api/servers/:id/files', requireAuth, (req: AuthedRequest, res) => {
    const srv = getAuthorizedServer(req, res);
    if (!srv) return;

    try {
      const baseDir = getServerFilesDir(srv.uuid);
      const relPath = String(req.body?.path ?? '').trim();
      const type = String(req.body?.type ?? 'file');
      const content = typeof req.body?.content === 'string' ? req.body.content : '';

      if (!relPath) return res.status(400).json({ error: 'Path is required.' });
      const fullPath = resolveSafeServerPath(baseDir, relPath);
      if (fullPath === path.resolve(baseDir)) {
        return res.status(400).json({ error: 'Cannot overwrite server root directory.' });
      }

      if (fs.existsSync(fullPath)) {
        return res.status(409).json({ error: 'A file or folder already exists at that path.' });
      }

      if (type === 'directory') {
        fs.mkdirSync(fullPath, { recursive: true });
      } else {
        fs.mkdirSync(path.dirname(fullPath), { recursive: true });
        fs.writeFileSync(fullPath, content, 'utf8');
      }

      return res.status(201).json({
        path: path.relative(baseDir, fullPath).split(path.sep).join('/'),
        type,
      });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create entry.' });
    }
  });

  app.put('/api/servers/:id/files', requireAuth, (req: AuthedRequest, res) => {
    const srv = getAuthorizedServer(req, res);
    if (!srv) return;

    try {
      const baseDir = getServerFilesDir(srv.uuid);
      const relPath = String(req.body?.path ?? '').trim();
      const content = typeof req.body?.content === 'string' ? req.body.content : '';

      if (!relPath) return res.status(400).json({ error: 'File path is required.' });
      const fullPath = resolveSafeServerPath(baseDir, relPath);
      if (fullPath === path.resolve(baseDir)) {
        return res.status(400).json({ error: 'Cannot write content to root directory.' });
      }
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isDirectory()) {
        return res.status(400).json({ error: 'Target path is a directory.' });
      }

      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content, 'utf8');
      const stat = fs.statSync(fullPath);

      return res.json({
        path: path.relative(baseDir, fullPath).split(path.sep).join('/'),
        size: stat.size,
        modifiedAt: stat.mtime.toISOString(),
      });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save file.' });
    }
  });

  app.delete('/api/servers/:id/files', requireAuth, (req: AuthedRequest, res) => {
    const srv = getAuthorizedServer(req, res);
    if (!srv) return;

    try {
      const baseDir = getServerFilesDir(srv.uuid);
      const relPath = String(req.query.path ?? req.body?.path ?? '').trim();
      if (!relPath) return res.status(400).json({ error: 'Path is required.' });
      const fullPath = resolveSafeServerPath(baseDir, relPath);
      if (fullPath === path.resolve(baseDir)) {
        return res.status(400).json({ error: 'Cannot delete the server root directory.' });
      }
      if (!fs.existsSync(fullPath)) {
        return res.status(404).json({ error: 'File or directory not found.' });
      }

      fs.rmSync(fullPath, { recursive: true, force: true });
      return res.json({ deleted: relPath });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to delete entry.' });
    }
  });

  // =========================================================================
  // ADMIN ROUTES (Restricted to OWNER & ADMIN)
  // =========================================================================

  app.get('/api/admin/overview', requireAuth, requireAdmin, (_req, res) => {
    const usersCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    const nodes = db.prepare('SELECT * FROM nodes').all() as DbNode[];
    const servers = db.prepare('SELECT * FROM servers').all() as DbServer[];

    let onlineServers = 0;
    let allocatedRamMb = 0;
    let allocatedDiskMb = 0;
    for (const s of servers) {
      const live = runtime.getLiveSnapshot(s);
      if (live.status === 'online') onlineServers += 1;
      allocatedRamMb += s.memory_mb;
      allocatedDiskMb += s.disk_mb;
    }

    const totalRamMb = nodes.reduce((sum, n) => sum + n.memory_mb, 0);
    const totalDiskMb = nodes.reduce((sum, n) => sum + n.disk_mb, 0);

    res.json({
      usersCount,
      nodesCount: nodes.length,
      serversCount: servers.length,
      onlineServers,
      totalRamMb,
      allocatedRamMb,
      totalDiskMb,
      allocatedDiskMb,
    });
  });

  app.get('/api/admin/users', requireAuth, requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT u.*, COUNT(s.id) AS server_count
         FROM users u
         LEFT JOIN servers s ON s.owner_id = u.id
         GROUP BY u.id
         ORDER BY u.is_owner DESC, u.id ASC`
      )
      .all() as Array<DbUser & { server_count: number }>;

    res.json({ users: rows.map(toPublicUser) });
  });

  app.patch('/api/admin/users/:id/role', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const targetId = Number(req.params.id);
    const newRole = String(req.body?.role ?? '') as UserRole;
    if (!Number.isInteger(targetId)) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }

    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser | undefined;
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const check = canModifyUserRole(req.user!.role, req.user!.id, target.id, Boolean(target.is_owner), newRole);
    if (!check.allowed) {
      return res.status(403).json({ error: check.reason });
    }

    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(newRole, target.id);
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(target.id) as DbUser;
    return res.json({ user: toPublicUser(updated) });
  });

  app.delete('/api/admin/users/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId)) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }

    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser | undefined;
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const check = canDeleteUser(req.user!.role, req.user!.id, target.id, Boolean(target.is_owner));
    if (!check.allowed) {
      return res.status(403).json({ error: check.reason });
    }

    const ownedServers = db.prepare('SELECT id, uuid FROM servers WHERE owner_id = ?').all(target.id) as Array<{
      id: number;
      uuid: string;
    }>;
    for (const s of ownedServers) {
      runtime.removeServerState(s.id);
      const dir = getServerFilesDir(s.uuid);
      if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(target.id);
    return res.json({ deletedId: target.id });
  });

  app.get('/api/admin/nodes', requireAuth, requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT n.*,
                COUNT(s.id) AS server_count,
                COALESCE(SUM(s.memory_mb), 0) AS allocated_memory_mb,
                COALESCE(SUM(s.disk_mb), 0) AS allocated_disk_mb
         FROM nodes n
         LEFT JOIN servers s ON s.node_id = n.id
         GROUP BY n.id
         ORDER BY n.id ASC`
      )
      .all();

    res.json({ nodes: rows });
  });

  app.post('/api/admin/nodes', requireAuth, requireAdmin, (req, res) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      const location = String(req.body?.location ?? '').trim();
      const fqdn = String(req.body?.fqdn ?? '').trim().toLowerCase();
      const scheme = req.body?.scheme === 'http' ? 'http' : 'https';
      const memoryMb = Number(req.body?.memory_mb);
      const diskMb = Number(req.body?.disk_mb);
      const daemonPort = Number(req.body?.daemon_port ?? 8080);
      const description = String(req.body?.description ?? '').trim().slice(0, 240);
      const customToken = String(req.body?.daemon_token ?? '').trim();

      if (name.length < 2 || name.length > 64) {
        return res.status(400).json({ error: 'Node name must be between 2 and 64 characters.' });
      }
      if (!location) {
        return res.status(400).json({ error: 'Location is required.' });
      }
      if (!validateFqdn(fqdn)) {
        return res.status(400).json({ error: 'Please provide a valid FQDN (e.g. us-west-01.tigercloud.io).' });
      }
      if (!Number.isFinite(memoryMb) || memoryMb < 512) {
        return res.status(400).json({ error: 'Memory limit must be at least 512 MB.' });
      }
      if (!Number.isFinite(diskMb) || diskMb < 1024) {
        return res.status(400).json({ error: 'Disk limit must be at least 1024 MB.' });
      }
      if (!validatePort(daemonPort)) {
        return res.status(400).json({ error: 'Daemon port must be between 1024 and 65535.' });
      }

      const token = customToken.length >= 16 ? customToken : generateDaemonToken();
      const result = db
        .prepare(
          `INSERT INTO nodes (name, location, fqdn, scheme, memory_mb, disk_mb, daemon_port, daemon_token, description)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(name, location, fqdn, scheme, Math.round(memoryMb), Math.round(diskMb), daemonPort, token, description);

      const created = db.prepare('SELECT * FROM nodes WHERE id = ?').get(Number(result.lastInsertRowid));
      return res.status(201).json({ node: created });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        return res.status(409).json({ error: 'A node with that FQDN already exists.' });
      }
      return res.status(500).json({ error: 'Unable to create node.' });
    }
  });

  app.patch('/api/admin/nodes/:id', requireAuth, requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid node ID.' });

    const existing = db.prepare('SELECT * FROM nodes WHERE id = ?').get(id) as DbNode | undefined;
    if (!existing) return res.status(404).json({ error: 'Node not found.' });

    const name = String(req.body?.name ?? existing.name).trim();
    const location = String(req.body?.location ?? existing.location).trim();
    const fqdn = String(req.body?.fqdn ?? existing.fqdn).trim().toLowerCase();
    const scheme = req.body?.scheme ? (req.body.scheme === 'http' ? 'http' : 'https') : existing.scheme;
    const memoryMb = req.body?.memory_mb !== undefined ? Number(req.body.memory_mb) : existing.memory_mb;
    const diskMb = req.body?.disk_mb !== undefined ? Number(req.body.disk_mb) : existing.disk_mb;
    const daemonPort = req.body?.daemon_port !== undefined ? Number(req.body.daemon_port) : existing.daemon_port;
    const description =
      req.body?.description !== undefined ? String(req.body.description).trim().slice(0, 240) : existing.description;
    const daemonToken = req.body?.regenerate_token
      ? generateDaemonToken()
      : req.body?.daemon_token && String(req.body.daemon_token).trim().length >= 16
        ? String(req.body.daemon_token).trim()
        : existing.daemon_token;

    if (name.length < 2 || !validateFqdn(fqdn) || !validatePort(daemonPort) || memoryMb < 512 || diskMb < 1024) {
      return res.status(400).json({ error: 'Invalid node parameters.' });
    }

    try {
      db.prepare(
        `UPDATE nodes
         SET name = ?, location = ?, fqdn = ?, scheme = ?, memory_mb = ?, disk_mb = ?, daemon_port = ?, daemon_token = ?, description = ?
         WHERE id = ?`
      ).run(name, location, fqdn, scheme, Math.round(memoryMb), Math.round(diskMb), daemonPort, daemonToken, description, id);

      const updated = db.prepare('SELECT * FROM nodes WHERE id = ?').get(id);
      return res.json({ node: updated });
    } catch {
      return res.status(409).json({ error: 'FQDN already in use by another node.' });
    }
  });

  app.delete('/api/admin/nodes/:id', requireAuth, requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid node ID.' });

    const assigned = db.prepare('SELECT COUNT(*) as c FROM servers WHERE node_id = ?').get(id) as { c: number };
    if (assigned.c > 0) {
      return res
        .status(409)
        .json({ error: `Cannot delete node while ${assigned.c} server(s) are still hosted on it.` });
    }

    db.prepare('DELETE FROM nodes WHERE id = ?').run(id);
    return res.json({ deletedId: id });
  });

  app.get('/api/admin/servers', requireAuth, requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT s.*, u.username AS owner_username, n.name AS node_name, n.fqdn AS node_fqdn, n.location AS node_location
         FROM servers s
         JOIN users u ON u.id = s.owner_id
         JOIN nodes n ON n.id = s.node_id
         ORDER BY s.id DESC`
      )
      .all() as ServerWithMeta[];

    const enriched = rows.map((srv) => {
      const live = runtime.getLiveSnapshot(srv);
      return { ...srv, status: live.status, liveStats: live.stats };
    });
    res.json({ servers: enriched });
  });

  app.post('/api/admin/servers', requireAuth, requireAdmin, (req, res) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      const description = String(req.body?.description ?? '').trim().slice(0, 280);
      const ownerId = Number(req.body?.owner_id);
      const nodeId = Number(req.body?.node_id);
      const eggId = String(req.body?.egg ?? 'minecraft-paper');
      const preset = getEggPreset(eggId);

      const memoryMb = Number(req.body?.memory_mb ?? preset.defaultMemoryMb);
      const cpuPercent = Number(req.body?.cpu_percent ?? preset.defaultCpuPercent);
      const diskMb = Number(req.body?.disk_mb ?? preset.defaultDiskMb);
      const port = Number(req.body?.port ?? preset.defaultPort);
      const dockerImage = String(req.body?.docker_image ?? preset.dockerImage).trim();
      const javaVersion = String(req.body?.java_version ?? preset.javaVersion).trim();
      const serverJar = String(req.body?.server_jar ?? preset.serverJar).trim();
      const startupFlags = String(req.body?.startup_flags ?? preset.startupFlags).trim();

      if (name.length < 2 || name.length > 64) {
        return res.status(400).json({ error: 'Server name must be between 2 and 64 characters.' });
      }
      if (!Number.isInteger(ownerId)) return res.status(400).json({ error: 'Select a valid server owner.' });
      if (!Number.isInteger(nodeId)) return res.status(400).json({ error: 'Select a valid target node.' });
      if (!Number.isFinite(memoryMb) || memoryMb < 256) {
        return res.status(400).json({ error: 'RAM must be at least 256 MB.' });
      }
      if (!Number.isFinite(cpuPercent) || cpuPercent < 25) {
        return res.status(400).json({ error: 'CPU limit must be at least 25%.' });
      }
      if (!Number.isFinite(diskMb) || diskMb < 512) {
        return res.status(400).json({ error: 'Disk limit must be at least 512 MB.' });
      }
      if (!validatePort(port)) {
        return res.status(400).json({ error: 'Port must be an integer between 1024 and 65535.' });
      }

      const owner = db.prepare('SELECT id FROM users WHERE id = ?').get(ownerId);
      if (!owner) return res.status(404).json({ error: 'Selected owner user does not exist.' });

      const node = db.prepare('SELECT * FROM nodes WHERE id = ?').get(nodeId) as DbNode | undefined;
      if (!node) return res.status(404).json({ error: 'Selected node does not exist.' });

      const portConflict = db
        .prepare('SELECT id FROM servers WHERE node_id = ? AND port = ?')
        .get(nodeId, port);
      if (portConflict) {
        return res.status(409).json({ error: `Port ${port} is already allocated on node ${node.name}.` });
      }

      const uuid = generateServerUuid();
      const ipAddress = `198.51.100.${10 + (node.id * 7 + (port % 150)) % 220}`;
      const startupCommand = buildStartupCommand({
        egg: preset.id,
        javaVersion,
        memoryMb,
        serverJar,
        startupFlags,
        port,
      });

      const result = db
        .prepare(
          `INSERT INTO servers (
            uuid, name, description, owner_id, node_id, ip_address, port,
            memory_mb, cpu_percent, disk_mb, egg, docker_image,
            java_version, server_jar, startup_flags, startup_command, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'offline')`
        )
        .run(
          uuid,
          name,
          description,
          ownerId,
          nodeId,
          ipAddress,
          port,
          Math.round(memoryMb),
          Math.round(cpuPercent),
          Math.round(diskMb),
          preset.id,
          dockerImage,
          javaVersion,
          serverJar,
          startupFlags,
          startupCommand
        );

      provisionDefaultServerFiles(uuid, preset.id, port);

      const created = db
        .prepare(
          `SELECT s.*, u.username AS owner_username, n.name AS node_name, n.fqdn AS node_fqdn, n.location AS node_location
           FROM servers s
           JOIN users u ON u.id = s.owner_id
           JOIN nodes n ON n.id = s.node_id
           WHERE s.id = ?`
        )
        .get(Number(result.lastInsertRowid)) as ServerWithMeta;

      runtime.ensureState(created);
      return res.status(201).json({ server: created });
    } catch {
      return res.status(500).json({ error: 'Failed to provision server.' });
    }
  });

  app.delete('/api/admin/servers/:id', requireAuth, requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid server ID.' });

    const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as DbServer | undefined;
    if (!srv) return res.status(404).json({ error: 'Server not found.' });

    runtime.removeServerState(srv.id);
    const dir = getServerFilesDir(srv.uuid);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    db.prepare('DELETE FROM servers WHERE id = ?').run(srv.id);
    return res.json({ deletedId: srv.id });
  });

  // =========================================================================
  // VITE MIDDLEWARE (DEV) OR STATIC DIST (PROD)
  // =========================================================================

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  runtime.attachWebSocket(httpServer);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[TigerCloud Panel] Server listening on http://0.0.0.0:${PORT}`);
  });

  const handleShutdown = () => {
    runtime.shutdown();
    httpServer.close(() => process.exit(0));
  };
  process.on('SIGTERM', handleShutdown);
  process.on('SIGINT', handleShutdown);
}

startServer().catch((err) => {
  console.error('[TigerCloud Panel] Fatal startup error:', err);
  process.exit(1);
});
