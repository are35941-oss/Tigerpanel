import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { db, DbUser, ServerWithMeta } from './db';
import {
  ALL_SUBUSER_PERMISSIONS,
  ApplicationApiPermissions,
  checkApplicationApiPermission,
  hashApiKey,
  hasServerPermission,
  isPrivilegedRole,
  normalizeApplicationApiPermissions,
  SubuserPermission,
} from './security';

export interface AuthedRequest extends Request {
  user?: DbUser;
  appApiPermissions?: ApplicationApiPermissions;
}

export function createAuthMiddleware(jwtSecret: string) {
  function signToken(user: DbUser): string {
    return jwt.sign({ userId: user.id, role: user.role }, jwtSecret, { expiresIn: '24h' });
  }

  function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const token = header.slice('Bearer '.length).trim();

    // Support Pterodactyl Application API keys (ptla_...) for admin automation
    if (token.startsWith('ptla_')) {
      const keyHash = hashApiKey(token);
      const keyRow = db
        .prepare('SELECT id, user_id, permissions_json FROM application_api_keys WHERE key_hash = ?')
        .get(keyHash) as { id: number; user_id: number; permissions_json: string } | undefined;
      if (!keyRow) {
        res.status(401).json({ error: 'Invalid or revoked Application API key.' });
        return;
      }
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(keyRow.user_id) as DbUser | undefined;
      if (!user || !isPrivilegedRole(user.role)) {
        res.status(403).json({ error: 'Application API key owner no longer holds admin privileges.' });
        return;
      }
      db.prepare("UPDATE application_api_keys SET last_used_at = datetime('now') WHERE id = ?").run(keyRow.id);
      let parsedPerms: unknown = {};
      try {
        parsedPerms = JSON.parse(keyRow.permissions_json || '{}');
      } catch {
        parsedPerms = {};
      }
      req.user = user;
      req.appApiPermissions = normalizeApplicationApiPermissions(parsedPerms);
      next();
      return;
    }

    // Support both Pterodactyl-style Client API keys (ptlc_...) and session JWTs
    if (token.startsWith('ptlc_')) {
      const keyHash = hashApiKey(token);
      const keyRow = db
        .prepare('SELECT id, user_id FROM api_keys WHERE key_hash = ?')
        .get(keyHash) as { id: number; user_id: number } | undefined;
      if (!keyRow) {
        res.status(401).json({ error: 'Invalid or revoked API key.' });
        return;
      }
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(keyRow.user_id) as DbUser | undefined;
      if (!user) {
        res.status(401).json({ error: 'Account no longer exists.' });
        return;
      }
      db.prepare("UPDATE api_keys SET last_used_at = datetime('now') WHERE id = ?").run(keyRow.id);
      req.user = user;
      next();
      return;
    }

    try {
      const decoded = jwt.verify(token, jwtSecret) as { userId: number };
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
    if (req.appApiPermissions) {
      const check = checkApplicationApiPermission(req.appApiPermissions, req.path, req.method);
      if (!check.allowed) {
        res.status(403).json({ error: check.reason ?? 'Insufficient Application API permissions.' });
        return;
      }
    }
    next();
  }

  function getAuthorizedServer(
    req: AuthedRequest,
    res: Response,
    requiredPerm?: SubuserPermission
  ): ServerWithMeta | null {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid server ID.' });
      return null;
    }

    const server = db
      .prepare(
        `SELECT s.*, u.username AS owner_username,
                n.name AS node_name, n.fqdn AS node_fqdn, n.subdomain AS node_subdomain,
                n.location AS node_location, n.sftp_port AS node_sftp_port,
                e.name AS egg_name, ns.name AS nest_name
         FROM servers s
         JOIN users u ON u.id = s.owner_id
         JOIN nodes n ON n.id = s.node_id
         LEFT JOIN eggs e ON e.id = s.egg_id
         LEFT JOIN nests ns ON ns.id = e.nest_id
         WHERE s.id = ?`
      )
      .get(id) as ServerWithMeta | undefined;

    if (!server) {
      res.status(404).json({ error: 'Server not found.' });
      return null;
    }

    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return null;
    }

    const isOwnerOrAdmin = server.owner_id === req.user.id || isPrivilegedRole(req.user.role);
    let permissions: string[] | null = null;
    if (isOwnerOrAdmin) {
      permissions = [...ALL_SUBUSER_PERMISSIONS];
    } else {
      const subRow = db
        .prepare('SELECT permissions_json FROM server_subusers WHERE server_id = ? AND user_id = ?')
        .get(server.id, req.user.id) as { permissions_json: string } | undefined;
      if (subRow) {
        try {
          permissions = JSON.parse(subRow.permissions_json || '[]');
        } catch {
          permissions = [];
        }
      }
    }

    if (!hasServerPermission({ id: req.user.id, role: req.user.role }, server.owner_id, permissions, requiredPerm)) {
      res.status(403).json({
        error: requiredPerm
          ? `Missing required permission: ${requiredPerm}.`
          : 'You do not have permission to access this server.',
      });
      return null;
    }

    server.user_permissions = permissions ?? [];
    return server;
  }

  return { signToken, requireAuth, requireAdmin, getAuthorizedServer };
}
