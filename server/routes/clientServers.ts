import crypto from 'node:crypto';
import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  createTarGzArchive,
  createZipArchive,
  extractArchiveSafely,
} from '../archive';
import {
  db,
  DbNodeAllocation,
  DbUser,
  getEggBySlugOrId,
  getServerBackupsDir,
  getServerFilesDir,
  provisionDefaultServerFiles,
  ServerWithMeta,
} from '../db';
import type { AuthedRequest } from '../middleware';
import type { ServerRuntimeManager } from '../runtime';
import {
  ALL_SUBUSER_PERMISSIONS,
  buildStartupCommand,
  computeJoinAddress,
  isPrivilegedRole,
  resolveSafeServerPath,
  SubuserPermission,
} from '../security';
import type { TunnelManager } from '../tunnels';

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function createClientServersRouter(
  runtime: ServerRuntimeManager,
  tunnels: TunnelManager,
  auth: {
    requireAuth: (req: AuthedRequest, res: import('express').Response, next: import('express').NextFunction) => void;
    getAuthorizedServer: (
      req: AuthedRequest,
      res: import('express').Response,
      perm?: SubuserPermission
    ) => ServerWithMeta | null;
  }
) {
  const router = Router();

  // =========================================================================
  // SERVER LIST & DETAILS
  // =========================================================================

  router.get('/servers', auth.requireAuth, (req: AuthedRequest, res) => {
    const scopeAll = req.query.scope === 'all' && isPrivilegedRole(req.user!.role);

    const rows = (scopeAll
      ? db
          .prepare(
            `SELECT s.*, u.username AS owner_username, n.name AS node_name, n.fqdn AS node_fqdn,
                    n.subdomain AS node_subdomain, n.location AS node_location, n.sftp_port AS node_sftp_port,
                    e.name AS egg_name, ns.name AS nest_name
             FROM servers s
             JOIN users u ON u.id = s.owner_id
             JOIN nodes n ON n.id = s.node_id
             LEFT JOIN eggs e ON e.id = s.egg_id
             LEFT JOIN nests ns ON ns.id = e.nest_id
             ORDER BY s.id DESC`
          )
          .all()
      : db
          .prepare(
            `SELECT DISTINCT s.*, u.username AS owner_username, n.name AS node_name, n.fqdn AS node_fqdn,
                    n.subdomain AS node_subdomain, n.location AS node_location, n.sftp_port AS node_sftp_port,
                    e.name AS egg_name, ns.name AS nest_name
             FROM servers s
             JOIN users u ON u.id = s.owner_id
             JOIN nodes n ON n.id = s.node_id
             LEFT JOIN eggs e ON e.id = s.egg_id
             LEFT JOIN nests ns ON ns.id = e.nest_id
             LEFT JOIN server_subusers su ON su.server_id = s.id AND su.user_id = ?
             WHERE s.owner_id = ? OR su.user_id IS NOT NULL
             ORDER BY s.id DESC`
          )
          .all(req.user!.id, req.user!.id)) as ServerWithMeta[];

    const enriched = rows.map((srv) => {
      const live = runtime.getLiveSnapshot(srv);
      const tunnel = tunnels.getTunnelStatus(srv.id);
      return {
        ...srv,
        join_address: computeJoinAddress(srv.node_subdomain, srv.ip_address, srv.port),
        suspended: Boolean(srv.suspended),
        status: live.status,
        uptimeSec: live.uptimeSec,
        playersOnline: live.playersOnline,
        playersMax: live.playersMax,
        playerList: live.playerList,
        liveStats: live.stats,
        nodeConnected: live.nodeConnected,
        engineMode: live.engineMode,
        activeTunnel: tunnel,
      };
    });

    res.json({ servers: enriched });
  });

  router.get('/servers/:id', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res);
    if (!srv) return;
    const live = runtime.getLiveSnapshot(srv);
    const tunnel = tunnels.getTunnelStatus(srv.id);
    const eggDef = srv.egg_id ? getEggBySlugOrId(srv.egg_id) : getEggBySlugOrId(srv.egg);

    res.json({
      server: {
        ...srv,
        join_address: computeJoinAddress(srv.node_subdomain, srv.ip_address, srv.port),
        suspended: Boolean(srv.suspended),
        status: live.status,
        uptimeSec: live.uptimeSec,
        playersOnline: live.playersOnline,
        playersMax: live.playersMax,
        playerList: live.playerList,
        liveStats: live.stats,
        nodeConnected: live.nodeConnected,
        engineMode: live.engineMode,
        activeTunnel: tunnel,
        egg_variables: eggDef ? safeJsonParse(eggDef.variables_json, []) : [],
        egg_docker_images: eggDef ? safeJsonParse(eggDef.docker_images_json, [srv.docker_image]) : [srv.docker_image],
        egg_startup_template: eggDef?.startup_command ?? '',
      },
    });
  });

  router.post('/servers/:id/power', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'power.control');
    if (!srv) return;

    const signal = String(req.body?.signal ?? '');
    if (!['start', 'stop', 'restart', 'kill'].includes(signal)) {
      return res.status(400).json({ error: 'Invalid power signal.' });
    }
    if (srv.suspended && (signal === 'start' || signal === 'restart')) {
      return res.status(403).json({ error: 'Server is suspended and cannot be started.' });
    }

    runtime.triggerPowerAction(srv.id, signal as 'start' | 'stop' | 'restart' | 'kill');
    const live = runtime.getLiveSnapshot(srv);
    return res.json({ status: live.status, signal });
  });

  // =========================================================================
  // TAB 2: FULL FILE MANAGER (Browse, Create, Upload, Download, Rename, Bulk Delete, Archive/Unarchive)
  // =========================================================================

  router.get('/servers/:id/files', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'files.read');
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
        .sort((a, b) => (a.isDirectory !== b.isDirectory ? (a.isDirectory ? -1 : 1) : a.name.localeCompare(b.name)));

      const currentPath = path.relative(baseDir, targetDir).split(path.sep).join('/');
      return res.json({ currentPath, entries });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid path.' });
    }
  });

  router.get('/servers/:id/files/content', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'files.read');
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
      if (stat.size > 2_097_152) {
        return res.status(413).json({ error: 'File exceeds 2 MB editor size limit.' });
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

  router.get('/servers/:id/files/download', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'files.read');
    if (!srv) return;
    try {
      const baseDir = getServerFilesDir(srv.uuid);
      const relPath = String(req.query.path ?? '');
      if (!relPath) return res.status(400).json({ error: 'File path is required.' });
      const fullPath = resolveSafeServerPath(baseDir, relPath);
      if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        return res.status(404).json({ error: 'File not found.' });
      }
      res.download(fullPath, path.basename(fullPath));
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid path.' });
    }
  });

  router.post('/servers/:id/files', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'files.write');
    if (!srv) return;
    try {
      const baseDir = getServerFilesDir(srv.uuid);
      const relPath = String(req.body?.path ?? '').trim();
      const type = String(req.body?.type ?? 'file');
      const content = typeof req.body?.content === 'string' ? req.body.content : '';
      if (!relPath) return res.status(400).json({ error: 'Path is required.' });
      const fullPath = resolveSafeServerPath(baseDir, relPath);
      if (fullPath === path.resolve(baseDir)) {
        return res.status(400).json({ error: 'Cannot overwrite server root.' });
      }
      if (fs.existsSync(fullPath)) {
        return res.status(409).json({ error: 'An item already exists at that path.' });
      }
      if (type === 'directory') {
        fs.mkdirSync(fullPath, { recursive: true });
      } else {
        fs.mkdirSync(path.dirname(fullPath), { recursive: true });
        fs.writeFileSync(fullPath, content, 'utf8');
      }
      return res.status(201).json({ path: path.relative(baseDir, fullPath).split(path.sep).join('/'), type });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create entry.' });
    }
  });

  router.post('/servers/:id/files/upload', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'files.write');
    if (!srv) return;
    try {
      const baseDir = getServerFilesDir(srv.uuid);
      const directory = String(req.body?.directory ?? '').trim();
      const filename = path.basename(String(req.body?.filename ?? '').trim());
      const contentBase64 = String(req.body?.contentBase64 ?? '');

      if (!filename || filename === '.' || filename === '..') {
        return res.status(400).json({ error: 'Valid filename is required.' });
      }
      const relTarget = directory ? `${directory}/${filename}` : filename;
      const fullPath = resolveSafeServerPath(baseDir, relTarget);
      const buffer = Buffer.from(contentBase64, 'base64');
      if (buffer.length > 10 * 1024 * 1024) {
        return res.status(413).json({ error: 'Uploaded file exceeds 10 MB limit.' });
      }
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, buffer);
      return res.status(201).json({
        path: path.relative(baseDir, fullPath).split(path.sep).join('/'),
        size: buffer.length,
      });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Upload failed.' });
    }
  });

  router.put('/servers/:id/files', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'files.write');
    if (!srv) return;
    try {
      const baseDir = getServerFilesDir(srv.uuid);
      const relPath = String(req.body?.path ?? '').trim();
      const content = typeof req.body?.content === 'string' ? req.body.content : '';
      if (!relPath) return res.status(400).json({ error: 'File path is required.' });
      const fullPath = resolveSafeServerPath(baseDir, relPath);
      if (fullPath === path.resolve(baseDir)) return res.status(400).json({ error: 'Cannot write to root.' });
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isDirectory()) {
        return res.status(400).json({ error: 'Target is a directory.' });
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
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Save failed.' });
    }
  });

  router.post('/servers/:id/files/rename', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'files.write');
    if (!srv) return;
    try {
      const baseDir = getServerFilesDir(srv.uuid);
      const from = String(req.body?.from ?? '').trim();
      const to = String(req.body?.to ?? '').trim();
      if (!from || !to) return res.status(400).json({ error: 'Source and target paths are required.' });
      const srcAbs = resolveSafeServerPath(baseDir, from);
      const dstAbs = resolveSafeServerPath(baseDir, to);
      if (srcAbs === path.resolve(baseDir) || dstAbs === path.resolve(baseDir)) {
        return res.status(400).json({ error: 'Cannot rename root directory.' });
      }
      if (!fs.existsSync(srcAbs)) return res.status(404).json({ error: 'Source entry not found.' });
      if (fs.existsSync(dstAbs)) return res.status(409).json({ error: 'Target path already exists.' });
      fs.mkdirSync(path.dirname(dstAbs), { recursive: true });
      fs.renameSync(srcAbs, dstAbs);
      return res.json({ from, to: path.relative(baseDir, dstAbs).split(path.sep).join('/') });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Rename failed.' });
    }
  });

  router.post('/servers/:id/files/bulk-delete', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'files.write');
    if (!srv) return;
    try {
      const baseDir = getServerFilesDir(srv.uuid);
      const paths = Array.isArray(req.body?.paths) ? (req.body.paths as string[]) : [];
      if (paths.length === 0) return res.status(400).json({ error: 'Select at least one item to delete.' });

      let deletedCount = 0;
      for (const rel of paths) {
        const full = resolveSafeServerPath(baseDir, String(rel));
        if (full !== path.resolve(baseDir) && fs.existsSync(full)) {
          fs.rmSync(full, { recursive: true, force: true });
          deletedCount += 1;
        }
      }
      return res.json({ deletedCount });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Bulk delete failed.' });
    }
  });

  router.post('/servers/:id/files/archive', auth.requireAuth, async (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'files.write');
    if (!srv) return;
    try {
      const baseDir = getServerFilesDir(srv.uuid);
      const paths = Array.isArray(req.body?.paths) ? (req.body.paths as string[]) : [];
      const directory = String(req.body?.directory ?? '').trim();
      const format = req.body?.format === 'zip' ? 'zip' : 'tar.gz';
      if (paths.length === 0) return res.status(400).json({ error: 'Select at least one file or folder to archive.' });

      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const archiveName = `archive-${stamp}.${format}`;
      const relArchive = directory ? `${directory}/${archiveName}` : archiveName;
      const outAbs = resolveSafeServerPath(baseDir, relArchive);

      const meta =
        format === 'zip'
          ? await createZipArchive(baseDir, paths, outAbs)
          : await createTarGzArchive(baseDir, paths, outAbs);

      return res.status(201).json({ path: relArchive, ...meta });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Archive creation failed.' });
    }
  });

  router.post('/servers/:id/files/unarchive', auth.requireAuth, async (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'files.write');
    if (!srv) return;
    try {
      const baseDir = getServerFilesDir(srv.uuid);
      const relPath = String(req.body?.path ?? '').trim();
      if (!relPath) return res.status(400).json({ error: 'Archive path is required.' });
      const archiveAbs = resolveSafeServerPath(baseDir, relPath);
      if (!fs.existsSync(archiveAbs) || fs.statSync(archiveAbs).isDirectory()) {
        return res.status(404).json({ error: 'Archive file not found.' });
      }
      const destDir = path.dirname(archiveAbs);
      await extractArchiveSafely(archiveAbs, destDir);
      return res.json({ extracted: relPath });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Extraction failed.' });
    }
  });

  router.delete('/servers/:id/files', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'files.write');
    if (!srv) return;
    try {
      const baseDir = getServerFilesDir(srv.uuid);
      const relPath = String(req.query.path ?? req.body?.path ?? '').trim();
      if (!relPath) return res.status(400).json({ error: 'Path is required.' });
      const fullPath = resolveSafeServerPath(baseDir, relPath);
      if (fullPath === path.resolve(baseDir)) return res.status(400).json({ error: 'Cannot delete server root.' });
      if (!fs.existsSync(fullPath)) return res.status(404).json({ error: 'Entry not found.' });
      fs.rmSync(fullPath, { recursive: true, force: true });
      return res.json({ deleted: relPath });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Delete failed.' });
    }
  });

  // =========================================================================
  // TAB 3: DATABASES (MySQL/MariaDB Credentials & Password Rotation)
  // =========================================================================

  router.get('/servers/:id/databases', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'database.manage');
    if (!srv) return;
    const databases = db
      .prepare('SELECT * FROM server_databases WHERE server_id = ? ORDER BY id DESC')
      .all(srv.id);
    return res.json({ databases, limit: srv.database_limit });
  });

  router.post('/servers/:id/databases', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'database.manage');
    if (!srv) return;

    const countRow = db
      .prepare('SELECT COUNT(*) as c FROM server_databases WHERE server_id = ?')
      .get(srv.id) as { c: number };
    if (countRow.c >= srv.database_limit) {
      return res.status(409).json({ error: `Database limit (${srv.database_limit}) reached for this server.` });
    }

    const rawName = String(req.body?.name ?? '').trim().replace(/[^a-zA-Z0-9_]/g, '');
    const remote = String(req.body?.remote ?? '%').trim() || '%';
    if (rawName.length < 2 || rawName.length > 32) {
      return res.status(400).json({ error: 'Database name must be 2–32 alphanumeric/underscore characters.' });
    }

    const dbName = `s${srv.id}_${rawName.toLowerCase()}`;
    const username = `u${srv.id}_${crypto.randomBytes(4).toString('hex')}`;
    const password = crypto.randomBytes(16).toString('base64url');

    const dbHost = (db
      .prepare('SELECT * FROM database_hosts WHERE node_id = ? OR node_id IS NULL ORDER BY CASE WHEN node_id = ? THEN 0 ELSE 1 END, id ASC LIMIT 1')
      .get(srv.node_id, srv.node_id) as { id: number; host: string; port: number } | undefined);

    const host = dbHost?.host ?? srv.node_fqdn ?? '127.0.0.1';
    const port = dbHost?.port ?? 3306;
    const hostId = dbHost?.id ?? null;

    try {
      const info = db
        .prepare(
          `INSERT INTO server_databases (server_id, name, username, password, host, port, remote, database_host_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(srv.id, dbName, username, password, host, port, remote, hostId);
      const created = db.prepare('SELECT * FROM server_databases WHERE id = ?').get(Number(info.lastInsertRowid));
      return res.status(201).json({ database: created });
    } catch {
      return res.status(409).json({ error: 'A database with that name already exists.' });
    }
  });

  router.post('/servers/:id/databases/:dbId/rotate-password', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'database.manage');
    if (!srv) return;
    const dbId = Number(req.params.dbId);
    const newPass = crypto.randomBytes(16).toString('base64url');
    const info = db
      .prepare('UPDATE server_databases SET password = ? WHERE id = ? AND server_id = ?')
      .run(newPass, dbId, srv.id);
    if (info.changes === 0) return res.status(404).json({ error: 'Database not found.' });
    const updated = db.prepare('SELECT * FROM server_databases WHERE id = ?').get(dbId);
    return res.json({ database: updated });
  });

  router.delete('/servers/:id/databases/:dbId', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'database.manage');
    if (!srv) return;
    const dbId = Number(req.params.dbId);
    const info = db.prepare('DELETE FROM server_databases WHERE id = ? AND server_id = ?').run(dbId, srv.id);
    if (info.changes === 0) return res.status(404).json({ error: 'Database not found.' });
    return res.json({ deletedId: dbId });
  });

  // =========================================================================
  // TAB 4: SCHEDULES & CHAINED SEQUENTIAL TASKS
  // =========================================================================

  router.get('/servers/:id/schedules', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'schedule.manage');
    if (!srv) return;
    const schedules = db
      .prepare('SELECT * FROM server_schedules WHERE server_id = ? ORDER BY id DESC')
      .all(srv.id) as Array<Record<string, unknown> & { id: number }>;

    const withTasks = schedules.map((s) => ({
      ...s,
      is_active: Boolean(s.is_active),
      only_when_online: Boolean(s.only_when_online),
      tasks: db
        .prepare('SELECT * FROM schedule_tasks WHERE schedule_id = ? ORDER BY sequence_id ASC, id ASC')
        .all(s.id),
    }));
    return res.json({ schedules: withTasks });
  });

  router.post('/servers/:id/schedules', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'schedule.manage');
    if (!srv) return;
    const name = String(req.body?.name ?? '').trim();
    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({ error: 'Schedule name must be 2–80 characters.' });
    }
    const cronMinute = String(req.body?.cron_minute ?? '0').trim() || '0';
    const cronHour = String(req.body?.cron_hour ?? '*/6').trim() || '*';
    const cronDom = String(req.body?.cron_day_of_month ?? '*').trim() || '*';
    const cronMonth = String(req.body?.cron_month ?? '*').trim() || '*';
    const cronDow = String(req.body?.cron_day_of_week ?? '*').trim() || '*';
    const isActive = req.body?.is_active === false ? 0 : 1;
    const onlyWhenOnline = req.body?.only_when_online === false ? 0 : 1;

    const info = db
      .prepare(
        `INSERT INTO server_schedules (
          server_id, name, cron_minute, cron_hour, cron_day_of_month, cron_month, cron_day_of_week,
          is_active, only_when_online, next_run_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+6 hours'))`
      )
      .run(srv.id, name, cronMinute, cronHour, cronDom, cronMonth, cronDow, isActive, onlyWhenOnline);

    const created = db.prepare('SELECT * FROM server_schedules WHERE id = ?').get(Number(info.lastInsertRowid));
    return res.status(201).json({ schedule: { ...(created as object), tasks: [] } });
  });

  router.patch('/servers/:id/schedules/:scheduleId', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'schedule.manage');
    if (!srv) return;
    const sid = Number(req.params.scheduleId);
    const existing = db
      .prepare('SELECT * FROM server_schedules WHERE id = ? AND server_id = ?')
      .get(sid, srv.id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: 'Schedule not found.' });

    const isActive =
      req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : Number(existing.is_active);
    const onlyOnline =
      req.body?.only_when_online !== undefined ? (req.body.only_when_online ? 1 : 0) : Number(existing.only_when_online);
    const name = req.body?.name ? String(req.body.name).trim() : String(existing.name);

    db.prepare('UPDATE server_schedules SET name = ?, is_active = ?, only_when_online = ? WHERE id = ?').run(
      name,
      isActive,
      onlyOnline,
      sid
    );
    return res.json({ updatedId: sid });
  });

  router.post('/servers/:id/schedules/:scheduleId/run', auth.requireAuth, async (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'schedule.manage');
    if (!srv) return;
    const sid = Number(req.params.scheduleId);
    const exists = db.prepare('SELECT id FROM server_schedules WHERE id = ? AND server_id = ?').get(sid, srv.id);
    if (!exists) return res.status(404).json({ error: 'Schedule not found.' });

    try {
      const result = await runtime.runScheduleNow(sid);
      return res.json({ message: `Executed schedule (${result.executedTasks} task(s) queued).`, ...result });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Run failed.' });
    }
  });

  router.delete('/servers/:id/schedules/:scheduleId', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'schedule.manage');
    if (!srv) return;
    const sid = Number(req.params.scheduleId);
    const info = db.prepare('DELETE FROM server_schedules WHERE id = ? AND server_id = ?').run(sid, srv.id);
    if (info.changes === 0) return res.status(404).json({ error: 'Schedule not found.' });
    return res.json({ deletedId: sid });
  });

  router.post('/servers/:id/schedules/:scheduleId/tasks', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'schedule.manage');
    if (!srv) return;
    const sid = Number(req.params.scheduleId);
    const exists = db.prepare('SELECT id FROM server_schedules WHERE id = ? AND server_id = ?').get(sid, srv.id);
    if (!exists) return res.status(404).json({ error: 'Schedule not found.' });

    const action = String(req.body?.action ?? '');
    if (!['command', 'power', 'backup'].includes(action)) {
      return res.status(400).json({ error: 'Action must be command, power, or backup.' });
    }
    const payload = String(req.body?.payload ?? '').trim().slice(0, 300);
    const timeOffsetSec = Math.max(0, Math.min(300, Number(req.body?.time_offset_sec ?? 0) || 0));

    const maxSeq = db
      .prepare('SELECT COALESCE(MAX(sequence_id), 0) as m FROM schedule_tasks WHERE schedule_id = ?')
      .get(sid) as { m: number };

    const info = db
      .prepare(
        `INSERT INTO schedule_tasks (schedule_id, sequence_id, action, payload, time_offset_sec)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(sid, maxSeq.m + 1, action, payload, timeOffsetSec);

    const task = db.prepare('SELECT * FROM schedule_tasks WHERE id = ?').get(Number(info.lastInsertRowid));
    return res.status(201).json({ task });
  });

  router.delete('/servers/:id/schedules/:scheduleId/tasks/:taskId', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'schedule.manage');
    if (!srv) return;
    const sid = Number(req.params.scheduleId);
    const tid = Number(req.params.taskId);
    const exists = db.prepare('SELECT id FROM server_schedules WHERE id = ? AND server_id = ?').get(sid, srv.id);
    if (!exists) return res.status(404).json({ error: 'Schedule not found.' });

    db.prepare('DELETE FROM schedule_tasks WHERE id = ? AND schedule_id = ?').run(tid, sid);
    return res.json({ deletedId: tid });
  });

  // =========================================================================
  // TAB 5: USERS (SUBUSERS WITH GRANULAR PERMISSIONS)
  // =========================================================================

  router.get('/servers/:id/subusers', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'subuser.manage');
    if (!srv) return;
    const rows = db
      .prepare(
        `SELECT su.id, su.server_id, su.user_id, su.permissions_json, su.created_at,
                u.username, u.email, u.role
         FROM server_subusers su
         JOIN users u ON u.id = su.user_id
         WHERE su.server_id = ?
         ORDER BY su.id DESC`
      )
      .all(srv.id) as Array<Record<string, unknown> & { permissions_json: string }>;

    const subusers = rows.map((r) => ({
      ...r,
      permissions: safeJsonParse(r.permissions_json, []),
    }));
    return res.json({ subusers, availablePermissions: ALL_SUBUSER_PERMISSIONS });
  });

  router.post('/servers/:id/subusers', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'subuser.manage');
    if (!srv) return;

    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const rawPerms = Array.isArray(req.body?.permissions) ? (req.body.permissions as string[]) : [];
    const validPerms = rawPerms.filter((p): p is SubuserPermission =>
      (ALL_SUBUSER_PERMISSIONS as readonly string[]).includes(p)
    );

    if (!email) return res.status(400).json({ error: 'User email is required.' });
    if (validPerms.length === 0) return res.status(400).json({ error: 'Select at least one permission.' });

    const target = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as DbUser | undefined;
    if (!target) {
      return res.status(404).json({ error: 'No registered user found with that email address.' });
    }
    if (target.id === srv.owner_id) {
      return res.status(400).json({ error: 'The server owner already has full access.' });
    }

    try {
      const info = db
        .prepare('INSERT INTO server_subusers (server_id, user_id, permissions_json) VALUES (?, ?, ?)')
        .run(srv.id, target.id, JSON.stringify(validPerms));
      return res.status(201).json({
        subuser: {
          id: Number(info.lastInsertRowid),
          server_id: srv.id,
          user_id: target.id,
          username: target.username,
          email: target.email,
          role: target.role,
          permissions: validPerms,
        },
      });
    } catch {
      return res.status(409).json({ error: 'That user is already a subuser on this server.' });
    }
  });

  router.patch('/servers/:id/subusers/:subuserId', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'subuser.manage');
    if (!srv) return;
    const subId = Number(req.params.subuserId);
    const rawPerms = Array.isArray(req.body?.permissions) ? (req.body.permissions as string[]) : [];
    const validPerms = rawPerms.filter((p): p is SubuserPermission =>
      (ALL_SUBUSER_PERMISSIONS as readonly string[]).includes(p)
    );
    if (validPerms.length === 0) return res.status(400).json({ error: 'At least one permission is required.' });

    const info = db
      .prepare('UPDATE server_subusers SET permissions_json = ? WHERE id = ? AND server_id = ?')
      .run(JSON.stringify(validPerms), subId, srv.id);
    if (info.changes === 0) return res.status(404).json({ error: 'Subuser not found.' });
    return res.json({ id: subId, permissions: validPerms });
  });

  router.delete('/servers/:id/subusers/:subuserId', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'subuser.manage');
    if (!srv) return;
    const subId = Number(req.params.subuserId);
    db.prepare('DELETE FROM server_subusers WHERE id = ? AND server_id = ?').run(subId, srv.id);
    return res.json({ deletedId: subId });
  });

  // =========================================================================
  // TAB 6: BACKUPS (Real .tar.gz creation, SHA-256 checksum, Lock, Download, Restore)
  // =========================================================================

  router.get('/servers/:id/backups', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'backup.manage');
    if (!srv) return;
    const rows = db
      .prepare('SELECT * FROM server_backups WHERE server_id = ? ORDER BY id DESC')
      .all(srv.id) as Array<Record<string, unknown>>;
    return res.json({
      backups: rows.map((b) => ({ ...b, is_locked: Boolean(b.is_locked) })),
      limit: srv.backup_limit,
    });
  });

  router.post('/servers/:id/backups', auth.requireAuth, async (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'backup.manage');
    if (!srv) return;

    const countRow = db
      .prepare('SELECT COUNT(*) as c FROM server_backups WHERE server_id = ?')
      .get(srv.id) as { c: number };
    if (countRow.c >= srv.backup_limit) {
      return res.status(409).json({ error: `Backup limit (${srv.backup_limit}) reached. Delete an unlocked backup first.` });
    }

    const name = String(req.body?.name ?? '').trim() || `Backup ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
    const isLocked = req.body?.is_locked ? 1 : 0;

    try {
      const backupUuid = crypto.randomUUID().slice(0, 12);
      const filename = `backup-${backupUuid}.tar.gz`;
      const outAbs = path.join(getServerBackupsDir(srv.uuid), filename);
      const { bytes, checksum } = await createTarGzArchive(getServerFilesDir(srv.uuid), [], outAbs);

      const info = db
        .prepare(
          `INSERT INTO server_backups (server_id, uuid, name, filename, bytes, checksum, is_locked, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'completed')`
        )
        .run(srv.id, backupUuid, name, filename, bytes, checksum, isLocked);

      const created = db.prepare('SELECT * FROM server_backups WHERE id = ?').get(Number(info.lastInsertRowid)) as Record<
        string,
        unknown
      >;
      return res.status(201).json({ backup: { ...created, is_locked: Boolean(created.is_locked) } });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Backup creation failed.' });
    }
  });

  router.patch('/servers/:id/backups/:backupId/lock', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'backup.manage');
    if (!srv) return;
    const bid = Number(req.params.backupId);
    const existing = db
      .prepare('SELECT * FROM server_backups WHERE id = ? AND server_id = ?')
      .get(bid, srv.id) as { id: number; is_locked: number } | undefined;
    if (!existing) return res.status(404).json({ error: 'Backup not found.' });

    const nextLocked = existing.is_locked ? 0 : 1;
    db.prepare('UPDATE server_backups SET is_locked = ? WHERE id = ?').run(nextLocked, bid);
    return res.json({ id: bid, is_locked: Boolean(nextLocked) });
  });

  router.post('/servers/:id/backups/:backupId/restore', auth.requireAuth, async (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'backup.manage');
    if (!srv) return;
    const bid = Number(req.params.backupId);
    const backup = db
      .prepare('SELECT * FROM server_backups WHERE id = ? AND server_id = ?')
      .get(bid, srv.id) as { filename: string; name: string } | undefined;
    if (!backup) return res.status(404).json({ error: 'Backup not found.' });

    const archiveAbs = path.join(getServerBackupsDir(srv.uuid), backup.filename);
    if (!fs.existsSync(archiveAbs)) {
      return res.status(404).json({ error: 'Backup archive file is missing on disk.' });
    }

    try {
      const truncate = Boolean(req.body?.truncate);
      const workDir = getServerFilesDir(srv.uuid);
      if (truncate) {
        for (const entry of fs.readdirSync(workDir)) {
          fs.rmSync(path.join(workDir, entry), { recursive: true, force: true });
        }
      }
      await extractArchiveSafely(archiveAbs, workDir);
      runtime.appendLog(srv.id, 'system', `[TigerCloud Wings] Restored server files from backup "${backup.name}".`);
      return res.json({ message: `Restored server from backup "${backup.name}".` });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Restore failed.' });
    }
  });

  router.get('/servers/:id/backups/:backupId/download', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'backup.manage');
    if (!srv) return;
    const bid = Number(req.params.backupId);
    const backup = db
      .prepare('SELECT * FROM server_backups WHERE id = ? AND server_id = ?')
      .get(bid, srv.id) as { filename: string } | undefined;
    if (!backup) return res.status(404).json({ error: 'Backup not found.' });

    const archiveAbs = path.join(getServerBackupsDir(srv.uuid), backup.filename);
    if (!fs.existsSync(archiveAbs)) return res.status(404).json({ error: 'Archive missing on disk.' });
    res.download(archiveAbs, backup.filename);
  });

  router.delete('/servers/:id/backups/:backupId', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'backup.manage');
    if (!srv) return;
    const bid = Number(req.params.backupId);
    const backup = db
      .prepare('SELECT * FROM server_backups WHERE id = ? AND server_id = ?')
      .get(bid, srv.id) as { filename: string; is_locked: number } | undefined;
    if (!backup) return res.status(404).json({ error: 'Backup not found.' });
    if (backup.is_locked) {
      return res.status(403).json({ error: 'Unlock this backup before deleting it.' });
    }

    const archiveAbs = path.join(getServerBackupsDir(srv.uuid), backup.filename);
    if (fs.existsSync(archiveAbs)) fs.rmSync(archiveAbs, { force: true });
    db.prepare('DELETE FROM server_backups WHERE id = ?').run(bid);
    return res.json({ deletedId: bid });
  });

  // =========================================================================
  // TAB 7: NETWORK ALLOCATIONS
  // =========================================================================

  router.get('/servers/:id/network', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'network.manage');
    if (!srv) return;
    const allocations = db
      .prepare('SELECT * FROM node_allocations WHERE server_id = ? ORDER BY is_primary DESC, port ASC')
      .all(srv.id) as DbNodeAllocation[];
    const availableCount = (
      db
        .prepare('SELECT COUNT(*) as c FROM node_allocations WHERE node_id = ? AND server_id IS NULL')
        .get(srv.node_id) as { c: number }
    ).c;

    return res.json({
      allocations: allocations.map((a) => ({ ...a, is_primary: Boolean(a.is_primary) })),
      availableOnNode: availableCount,
    });
  });

  router.post('/servers/:id/network', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'network.manage');
    if (!srv) return;

    const free = db
      .prepare('SELECT * FROM node_allocations WHERE node_id = ? AND server_id IS NULL ORDER BY port ASC LIMIT 1')
      .get(srv.node_id) as DbNodeAllocation | undefined;
    if (!free) {
      return res.status(409).json({ error: 'No unassigned port allocations remain on this node.' });
    }

    db.prepare('UPDATE node_allocations SET server_id = ?, is_primary = 0 WHERE id = ?').run(srv.id, free.id);
    const updated = db.prepare('SELECT * FROM node_allocations WHERE id = ?').get(free.id) as DbNodeAllocation;
    return res.status(201).json({ allocation: { ...updated, is_primary: Boolean(updated.is_primary) } });
  });

  router.patch('/servers/:id/network/:allocId', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'network.manage');
    if (!srv) return;
    const allocId = Number(req.params.allocId);
    const alloc = db
      .prepare('SELECT * FROM node_allocations WHERE id = ? AND server_id = ?')
      .get(allocId, srv.id) as DbNodeAllocation | undefined;
    if (!alloc) return res.status(404).json({ error: 'Allocation not found.' });

    if (req.body?.notes !== undefined) {
      const notes = String(req.body.notes).trim().slice(0, 160);
      db.prepare('UPDATE node_allocations SET notes = ? WHERE id = ?').run(notes, allocId);
    }

    if (req.body?.set_primary === true) {
      db.transaction(() => {
        db.prepare('UPDATE node_allocations SET is_primary = 0 WHERE server_id = ?').run(srv.id);
        db.prepare('UPDATE node_allocations SET is_primary = 1 WHERE id = ?').run(allocId);
        db.prepare('UPDATE servers SET ip_address = ?, port = ? WHERE id = ?').run(alloc.ip, alloc.port, srv.id);
      })();
    }

    const updated = db.prepare('SELECT * FROM node_allocations WHERE id = ?').get(allocId) as DbNodeAllocation;
    return res.json({ allocation: { ...updated, is_primary: Boolean(updated.is_primary) } });
  });

  router.delete('/servers/:id/network/:allocId', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'network.manage');
    if (!srv) return;
    const allocId = Number(req.params.allocId);
    const alloc = db
      .prepare('SELECT * FROM node_allocations WHERE id = ? AND server_id = ?')
      .get(allocId, srv.id) as DbNodeAllocation | undefined;
    if (!alloc) return res.status(404).json({ error: 'Allocation not found.' });
    if (alloc.is_primary) {
      return res.status(400).json({ error: 'Cannot remove the primary allocation. Set another port as primary first.' });
    }
    db.prepare('UPDATE node_allocations SET server_id = NULL, is_primary = 0, notes = "" WHERE id = ?').run(allocId);
    return res.json({ deletedId: allocId });
  });

  // =========================================================================
  // TAB 8: STARTUP & SETTINGS
  // =========================================================================

  router.patch('/servers/:id/startup', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'startup.edit');
    if (!srv) return;

    const javaVersion = String(req.body?.java_version ?? srv.java_version).trim().slice(0, 80);
    const dockerImage = String(req.body?.docker_image ?? srv.docker_image).trim().slice(0, 160);
    const envVars: Record<string, string> =
      req.body?.env_vars && typeof req.body.env_vars === 'object'
        ? Object.fromEntries(
            Object.entries(req.body.env_vars as Record<string, unknown>).map(([k, v]) => [
              String(k).replace(/[^A-Z0-9_]/gi, '').toUpperCase(),
              String(v ?? '').slice(0, 400),
            ])
          )
        : safeJsonParse<Record<string, string>>(srv.env_vars_json, {});

    const serverJar = String(req.body?.server_jar ?? envVars.SERVER_JARFILE ?? srv.server_jar).trim().slice(0, 120);
    const startupFlags = String(req.body?.startup_flags ?? envVars.STARTUP_FLAGS ?? srv.startup_flags).trim().slice(0, 600);
    envVars.SERVER_JARFILE = serverJar;
    envVars.STARTUP_FLAGS = startupFlags;

    if (!serverJar || /[\r\n;&|]/.test(serverJar)) {
      return res.status(400).json({ error: 'Invalid server executable / JAR filename.' });
    }
    if (/[\r\n;&|]/.test(startupFlags)) {
      return res.status(400).json({ error: 'Startup flags cannot contain shell operators.' });
    }

    const eggDef = srv.egg_id ? getEggBySlugOrId(srv.egg_id) : getEggBySlugOrId(srv.egg);
    const startupCommand = buildStartupCommand({
      egg: srv.egg,
      javaVersion,
      memoryMb: srv.memory_mb,
      serverJar,
      startupFlags,
      port: srv.port,
      template: eggDef?.startup_command,
      envVars,
    });

    db.prepare(
      `UPDATE servers
       SET java_version = ?, server_jar = ?, startup_flags = ?, docker_image = ?, startup_command = ?, env_vars_json = ?
       WHERE id = ?`
    ).run(javaVersion, serverJar, startupFlags, dockerImage, startupCommand, JSON.stringify(envVars), srv.id);

    const updated = auth.getAuthorizedServer(req, res);
    if (!updated) return;
    return res.json({ server: updated });
  });

  router.patch('/servers/:id/settings', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'settings.edit');
    if (!srv) return;

    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim().slice(0, 280);
    if (name.length < 2 || name.length > 64) {
      return res.status(400).json({ error: 'Server name must be 2–64 characters.' });
    }

    db.prepare('UPDATE servers SET name = ?, description = ? WHERE id = ?').run(name, description, srv.id);
    const updated = auth.getAuthorizedServer(req, res);
    if (!updated) return;
    return res.json({ server: updated });
  });

  router.post('/servers/:id/reinstall', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'settings.edit');
    if (!srv) return;
    runtime.triggerPowerAction(srv.id, 'kill');
    provisionDefaultServerFiles(srv.uuid, srv.egg_id ?? srv.egg, srv.port);
    runtime.appendLog(srv.id, 'system', '[TigerCloud Wings] Server files reinstalled from Egg template.');
    return res.json({ message: 'Server configuration files reinstalled to Egg defaults.' });
  });

  return router;
}
