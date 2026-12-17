import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { Router } from 'express';
import fs from 'node:fs';
import net from 'node:net';
import tls from 'node:tls';
import {
  AiProviderType,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_OPENAI_MODEL,
  fetchAvailableAiModels,
  getStoredAiConfig,
  testAiConnection,
  validateExternalAiBaseUrl,
} from '../aiBuilder';
import {
  db,
  DbDatabaseHost,
  DbEgg,
  DbMount,
  DbNode,
  DbNodeAllocation,
  DbServer,
  DbUser,
  generateDaemonToken,
  generateLongUuid,
  generateServerUuid,
  getEggBySlugOrId,
  getPanelSetting,
  getServerBackupsDir,
  getServerFilesDir,
  provisionDefaultServerFiles,
  ServerWithMeta,
  setPanelSetting,
  toPublicUser,
} from '../db';
import type { AuthedRequest } from '../middleware';
import type { ServerRuntimeManager } from '../runtime';

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

import {
  buildStartupCommand,
  canDeleteUser,
  canModifyUserRole,
  computeJoinAddress,
  computeNodeEndpointUrl,
  DEFAULT_DAEMON_PORT,
  findNextAvailableDaemonPort,
  generateApplicationApiKey,
  maskSecretToken,
  normalizeApplicationApiPermissions,
  parsePortRange,
  UserRole,
  validateCloudflaredToken,
  validateDaemonPort,
  validateEmail,
  validateFqdn,
  validateLogoUrl,
  validatePassword,
  validatePort,
  validateSafeMountPath,
  validateSubdomain,
  validateTheme,
  validateUsername,
} from '../security';
import type { TunnelManager } from '../tunnels';

export function createAdminRouter(
  runtime: ServerRuntimeManager,
  tunnels: TunnelManager,
  auth: {
    requireAuth: (req: AuthedRequest, res: import('express').Response, next: import('express').NextFunction) => void;
    requireAdmin: (req: AuthedRequest, res: import('express').Response, next: import('express').NextFunction) => void;
  }
) {
  const router = Router();
  router.use(auth.requireAuth, auth.requireAdmin);

  // =========================================================================
  // 1. OVERVIEW
  // =========================================================================

  router.get('/overview', (_req, res) => {
    const usersCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    const locationsCount = (db.prepare('SELECT COUNT(*) as c FROM locations').get() as { c: number }).c;
    const nestsCount = (db.prepare('SELECT COUNT(*) as c FROM nests').get() as { c: number }).c;
    const eggsCount = (db.prepare('SELECT COUNT(*) as c FROM eggs').get() as { c: number }).c;
    const nodes = db.prepare('SELECT * FROM nodes').all() as DbNode[];
    const servers = db.prepare('SELECT * FROM servers').all() as DbServer[];

    let onlineServers = 0;
    let suspendedServers = 0;
    let allocatedRamMb = 0;
    let allocatedDiskMb = 0;
    for (const s of servers) {
      const live = runtime.getLiveSnapshot(s);
      if (live.status === 'online') onlineServers += 1;
      if (s.suspended) suspendedServers += 1;
      allocatedRamMb += s.memory_mb;
      allocatedDiskMb += s.disk_mb;
    }

    const totalRamMb = nodes.reduce((sum, n) => sum + n.memory_mb, 0);
    const totalDiskMb = nodes.reduce((sum, n) => sum + n.disk_mb, 0);
    const onlineNodes = nodes.filter((n) => runtime.isNodeConnected(n.id)).length;

    const mountsCount = (db.prepare('SELECT COUNT(*) as c FROM mounts').get() as { c: number }).c;
    const databaseHostsCount = (db.prepare('SELECT COUNT(*) as c FROM database_hosts').get() as { c: number }).c;
    const apiKeysCount = (db.prepare('SELECT COUNT(*) as c FROM application_api_keys').get() as { c: number }).c;

    res.json({
      usersCount,
      locationsCount,
      nodesCount: nodes.length,
      onlineNodes,
      nestsCount,
      eggsCount,
      mountsCount,
      databaseHostsCount,
      apiKeysCount,
      serversCount: servers.length,
      onlineServers,
      suspendedServers,
      totalRamMb,
      allocatedRamMb,
      totalDiskMb,
      allocatedDiskMb,
      engine: runtime.getEngineInfo(),
      panelVersion: 'TigerCloud Panel v1.0.0',
      upToDate: true,
      nodeRuntime: process.version,
      uptimeSec: Math.floor(process.uptime()),
    });
  });

  // =========================================================================
  // 2. LOCATIONS
  // =========================================================================

  router.get('/locations', (_req, res) => {
    const locations = db
      .prepare(
        `SELECT l.*,
                COUNT(DISTINCT n.id) AS node_count,
                COUNT(DISTINCT s.id) AS server_count
         FROM locations l
         LEFT JOIN nodes n ON n.location_id = l.id
         LEFT JOIN servers s ON s.node_id = n.id
         GROUP BY l.id
         ORDER BY l.id ASC`
      )
      .all();
    res.json({ locations });
  });

  router.post('/locations', (req, res) => {
    const shortCode = String(req.body?.short_code ?? '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const description = String(req.body?.description ?? '').trim().slice(0, 160);
    if (shortCode.length < 2 || shortCode.length > 20) {
      return res.status(400).json({ error: 'Short code must be 2–20 uppercase letters/numbers/hyphens (e.g. IN-DEL).' });
    }
    if (!description) return res.status(400).json({ error: 'Description is required.' });

    try {
      const info = db
        .prepare('INSERT INTO locations (short_code, description) VALUES (?, ?)')
        .run(shortCode, description);
      const created = db.prepare('SELECT * FROM locations WHERE id = ?').get(Number(info.lastInsertRowid));
      return res.status(201).json({ location: created });
    } catch {
      return res.status(409).json({ error: `Location "${shortCode}" already exists.` });
    }
  });

  router.patch('/locations/:id', (req, res) => {
    const id = Number(req.params.id);
    const shortCode = String(req.body?.short_code ?? '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const description = String(req.body?.description ?? '').trim().slice(0, 160);
    if (!Number.isInteger(id) || shortCode.length < 2 || !description) {
      return res.status(400).json({ error: 'Valid short code and description required.' });
    }
    try {
      db.prepare('UPDATE locations SET short_code = ?, description = ? WHERE id = ?').run(shortCode, description, id);
      const updated = db.prepare('SELECT * FROM locations WHERE id = ?').get(id);
      return res.json({ location: updated });
    } catch {
      return res.status(409).json({ error: 'Short code already exists.' });
    }
  });

  router.delete('/locations/:id', (req, res) => {
    const id = Number(req.params.id);
    const used = db.prepare('SELECT COUNT(*) as c FROM nodes WHERE location_id = ?').get(id) as { c: number };
    if (used.c > 0) {
      return res.status(409).json({ error: `Cannot delete location while ${used.c} node(s) are assigned to it.` });
    }
    db.prepare('DELETE FROM locations WHERE id = ?').run(id);
    return res.json({ deletedId: id });
  });

  // =========================================================================
  // 3. NODES, ALLOCATION RANGE GENERATOR & CONFIG YAML
  // =========================================================================

  const serializeAdminNode = (node: DbNode & Record<string, unknown>) => {
    const rawCf = String(node.cloudflared_token ?? '');
    const rest = { ...node } as Record<string, unknown>;
    delete rest.cloudflared_token;
    const subdomain = String(node.subdomain ?? '');
    const daemonPort = Number(node.daemon_port) || DEFAULT_DAEMON_PORT;
    return {
      ...rest,
      node_slug: `node-${node.id}`,
      subdomain,
      daemon_port: daemonPort,
      endpoint_url: computeNodeEndpointUrl(node.scheme, subdomain, node.fqdn, daemonPort),
      has_cloudflared_token: rawCf.length > 0,
      cloudflared_token_preview: maskSecretToken(rawCf),
      localDaemonActive: runtime.isLocalDaemonActive(node.id),
      daemonStatus: runtime.getNodeDaemonStatus(node.id),
    };
  };

  router.get('/nodes', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT n.*, l.short_code AS location_code,
                COUNT(DISTINCT s.id) AS server_count,
                COALESCE(SUM(s.memory_mb), 0) AS allocated_memory_mb,
                COALESCE(SUM(s.disk_mb), 0) AS allocated_disk_mb,
                (SELECT COUNT(*) FROM node_allocations a WHERE a.node_id = n.id) AS total_allocations,
                (SELECT COUNT(*) FROM node_allocations a WHERE a.node_id = n.id AND a.server_id IS NULL) AS free_allocations
         FROM nodes n
         LEFT JOIN locations l ON l.id = n.location_id
         LEFT JOIN servers s ON s.node_id = n.id
         GROUP BY n.id
         ORDER BY n.id ASC`
      )
      .all() as Array<DbNode & Record<string, unknown>>;

    const usedPorts = rows.map((r) => Number(r.daemon_port) || DEFAULT_DAEMON_PORT);
    const nextDaemonPort = findNextAvailableDaemonPort(usedPorts, DEFAULT_DAEMON_PORT);
    res.json({ nodes: rows.map(serializeAdminNode), next_daemon_port: nextDaemonPort });
  });

  router.post('/nodes', (req, res) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      const locationId = req.body?.location_id ? Number(req.body.location_id) : null;
      let location = String(req.body?.location ?? '').trim();
      if (locationId) {
        const loc = db.prepare('SELECT short_code, description FROM locations WHERE id = ?').get(locationId) as
          | { short_code: string; description: string }
          | undefined;
        if (loc && !location) location = `${loc.short_code} · ${loc.description}`;
      }
      if (!location) location = 'Self-Hosted';

      const fqdn = String(req.body?.fqdn ?? '').trim().toLowerCase();
      const subdomain = String(req.body?.subdomain ?? '').trim().toLowerCase();
      const cloudflaredToken = String(req.body?.cloudflared_token ?? '').trim();
      const scheme = req.body?.scheme === 'http' ? 'http' : 'https';
      const memoryMb = Number(req.body?.memory_mb);
      const memoryOver = Math.max(-1, Math.min(200, Number(req.body?.memory_overallocate ?? 0) || 0));
      const diskMb = Number(req.body?.disk_mb);
      const diskOver = Math.max(-1, Math.min(200, Number(req.body?.disk_overallocate ?? 0) || 0));

      const existingPortRows = db.prepare('SELECT daemon_port FROM nodes').all() as Array<{ daemon_port: number }>;
      const usedPorts = existingPortRows.map((r) => Number(r.daemon_port) || DEFAULT_DAEMON_PORT);
      const rawDaemonPort = req.body?.daemon_port;
      const daemonPort =
        rawDaemonPort !== undefined && rawDaemonPort !== null && String(rawDaemonPort).trim() !== ''
          ? Number(rawDaemonPort)
          : findNextAvailableDaemonPort(usedPorts, DEFAULT_DAEMON_PORT);

      const sftpPort = Number(req.body?.sftp_port ?? 2022);
      const description = String(req.body?.description ?? '').trim().slice(0, 240);

      if (name.length < 2 || name.length > 64) return res.status(400).json({ error: 'Node name must be 2–64 characters.' });
      if (!validateFqdn(fqdn)) return res.status(400).json({ error: 'Enter a valid Node IP address or domain name.' });
      if (!validateSubdomain(subdomain)) {
        return res.status(400).json({ error: 'Enter a valid custom subdomain (e.g. node1.tigercloud.in).' });
      }
      if (!validateCloudflaredToken(cloudflaredToken)) {
        return res.status(400).json({ error: 'Invalid Cloudflared Tunnel token format.' });
      }
      if (!Number.isFinite(memoryMb) || memoryMb < 512) return res.status(400).json({ error: 'Total RAM must be at least 512 MB.' });
      if (!Number.isFinite(diskMb) || diskMb < 1024) return res.status(400).json({ error: 'Total Disk must be at least 1024 MB.' });
      if (!validateDaemonPort(daemonPort) || !validatePort(sftpPort)) {
        return res.status(400).json({ error: 'Daemon port must be 1020–65535, and SFTP port must be 1024–65535.' });
      }

      const token = generateDaemonToken();
      const result = db
        .prepare(
          `INSERT INTO nodes (
            name, location_id, location, fqdn, subdomain, cloudflared_token, scheme,
            memory_mb, memory_overallocate, disk_mb, disk_overallocate,
            daemon_port, sftp_port, daemon_token, description
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          name, locationId, location, fqdn, subdomain, cloudflaredToken, scheme,
          Math.round(memoryMb), Math.round(memoryOver), Math.round(diskMb), Math.round(diskOver),
          daemonPort, sftpPort, token, description
        );

      const nodeId = Number(result.lastInsertRowid);

      // Provision initial default game port pool (25565-25585) on this node's IP/domain automatically
      const allocIp = String(req.body?.allocation_ip ?? fqdn).trim() || fqdn;
      const allocRange = String(req.body?.allocation_ports ?? '25565-25585').trim();
      const allocAlias = subdomain || fqdn;
      if (allocIp && allocRange) {
        const ports = parsePortRange(allocRange);
        const ins = db.prepare(
          'INSERT OR IGNORE INTO node_allocations (node_id, ip, port, alias) VALUES (?, ?, ?, ?)'
        );
        for (const p of ports) ins.run(nodeId, allocIp, p, allocAlias);
      }

      const created = db.prepare('SELECT * FROM nodes WHERE id = ?').get(nodeId) as DbNode & Record<string, unknown>;
      return res.status(201).json({ node: serializeAdminNode(created) });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) return res.status(409).json({ error: 'A node with that IP / Domain already exists.' });
      return res.status(400).json({ error: msg || 'Unable to create node.' });
    }
  });

  router.patch('/nodes/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM nodes WHERE id = ?').get(id) as DbNode | undefined;
    if (!existing) return res.status(404).json({ error: 'Node not found.' });

    const name = String(req.body?.name ?? existing.name).trim();
    const locationId = req.body?.location_id !== undefined ? Number(req.body.location_id) || null : existing.location_id;
    const location = String(req.body?.location ?? existing.location).trim();
    const fqdn = String(req.body?.fqdn ?? existing.fqdn).trim().toLowerCase();
    const subdomain =
      req.body?.subdomain !== undefined
        ? String(req.body.subdomain).trim().toLowerCase()
        : String(existing.subdomain ?? '');

    let cloudflaredToken = String(existing.cloudflared_token ?? '');
    let cfTokenChanged = false;
    if (req.body?.clear_cloudflared_token === true) {
      cloudflaredToken = '';
      cfTokenChanged = true;
    } else if (typeof req.body?.cloudflared_token === 'string' && req.body.cloudflared_token.trim().length > 0) {
      cloudflaredToken = req.body.cloudflared_token.trim();
      cfTokenChanged = true;
    }

    const scheme = req.body?.scheme ? (req.body.scheme === 'http' ? 'http' : 'https') : existing.scheme;
    const memoryMb = req.body?.memory_mb !== undefined ? Number(req.body.memory_mb) : existing.memory_mb;
    const memoryOver = req.body?.memory_overallocate !== undefined ? Number(req.body.memory_overallocate) : existing.memory_overallocate;
    const diskMb = req.body?.disk_mb !== undefined ? Number(req.body.disk_mb) : existing.disk_mb;
    const diskOver = req.body?.disk_overallocate !== undefined ? Number(req.body.disk_overallocate) : existing.disk_overallocate;
    const daemonPort = req.body?.daemon_port !== undefined ? Number(req.body.daemon_port) : existing.daemon_port;
    const sftpPort = req.body?.sftp_port !== undefined ? Number(req.body.sftp_port) : existing.sftp_port;
    const description = req.body?.description !== undefined ? String(req.body.description).trim() : existing.description;
    const daemonToken = req.body?.regenerate_token ? generateDaemonToken() : existing.daemon_token;

    if (name.length < 2 || !validateFqdn(fqdn) || !validateDaemonPort(daemonPort) || !validatePort(sftpPort)) {
      return res.status(400).json({ error: 'Invalid node parameters.' });
    }
    if (!validateSubdomain(subdomain)) {
      return res.status(400).json({ error: 'Enter a valid custom subdomain (e.g. node1.tigercloud.in).' });
    }
    if (!validateCloudflaredToken(cloudflaredToken)) {
      return res.status(400).json({ error: 'Invalid Cloudflared Tunnel token format.' });
    }

    try {
      db.prepare(
        `UPDATE nodes
         SET name = ?, location_id = ?, location = ?, fqdn = ?, subdomain = ?, cloudflared_token = ?, scheme = ?,
             memory_mb = ?, memory_overallocate = ?, disk_mb = ?, disk_overallocate = ?,
             daemon_port = ?, sftp_port = ?, daemon_token = ?, description = ?
         WHERE id = ?`
      ).run(
        name, locationId, location, fqdn, subdomain, cloudflaredToken, scheme,
        Math.round(memoryMb), Math.round(memoryOver), Math.round(diskMb), Math.round(diskOver),
        daemonPort, sftpPort, daemonToken, description, id
      );

      // Keep allocation aliases aligned with custom subdomain
      if (subdomain !== String(existing.subdomain ?? '')) {
        db.prepare('UPDATE node_allocations SET alias = ? WHERE node_id = ?').run(subdomain || fqdn, id);
      }

      // Live-sync Cloudflared token to connected Node Daemon immediately
      if (cfTokenChanged) {
        runtime.pushNodeCloudflaredUpdate(id, cloudflaredToken);
      }

      const updated = db.prepare('SELECT * FROM nodes WHERE id = ?').get(id) as DbNode & Record<string, unknown>;
      return res.json({ node: serializeAdminNode(updated) });
    } catch {
      return res.status(409).json({ error: 'IP / Domain already in use.' });
    }
  });

  router.get('/nodes/:id/allocations', (req, res) => {
    const id = Number(req.params.id);
    const allocations = db
      .prepare(
        `SELECT a.*, s.name AS server_name
         FROM node_allocations a
         LEFT JOIN servers s ON s.id = a.server_id
         WHERE a.node_id = ?
         ORDER BY a.ip ASC, a.port ASC`
      )
      .all(id);
    return res.json({ allocations });
  });

  router.post('/nodes/:id/allocations', (req, res) => {
    const id = Number(req.params.id);
    const node = db.prepare('SELECT * FROM nodes WHERE id = ?').get(id) as DbNode | undefined;
    if (!node) return res.status(404).json({ error: 'Node not found.' });

    const ip = String(req.body?.ip ?? node.fqdn).trim() || node.fqdn;
    const portExpr = String(req.body?.ports ?? '').trim();
    const alias = String(req.body?.alias ?? (node.subdomain || node.fqdn)).trim();

    if (!/^[a-zA-Z0-9.:-]+$/.test(ip)) {
      return res.status(400).json({ error: 'Enter a valid IP address or host (e.g. 123.45.67.89 or 0.0.0.0).' });
    }

    try {
      const ports = parsePortRange(portExpr, 100);
      const ins = db.prepare(
        'INSERT OR IGNORE INTO node_allocations (node_id, ip, port, alias) VALUES (?, ?, ?, ?)'
      );
      let createdCount = 0;
      const runTx = db.transaction(() => {
        for (const p of ports) {
          const info = ins.run(id, ip, p, alias);
          if (info.changes > 0) createdCount += 1;
        }
      });
      runTx();
      return res.status(201).json({ createdCount, totalRequested: ports.length });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid port range.' });
    }
  });

  router.delete('/nodes/:id/allocations/:allocId', (req, res) => {
    const id = Number(req.params.id);
    const allocId = Number(req.params.allocId);
    const alloc = db
      .prepare('SELECT * FROM node_allocations WHERE id = ? AND node_id = ?')
      .get(allocId, id) as DbNodeAllocation | undefined;
    if (!alloc) return res.status(404).json({ error: 'Allocation not found.' });
    if (alloc.server_id) {
      return res.status(409).json({ error: 'Cannot delete an allocation currently assigned to a server.' });
    }
    db.prepare('DELETE FROM node_allocations WHERE id = ?').run(allocId);
    return res.json({ deletedId: allocId });
  });

  router.post('/nodes/:id/local-daemon/start', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid node ID.' });
    }
    const result = await runtime.startLocalDaemonForNode(id);
    if (!result.ok) {
      return res.status(400).json({ error: result.error || 'Unable to start local daemon.' });
    }
    // Wait briefly so the outbound WS auth handshake completes before returning
    await new Promise((r) => setTimeout(r, 350));
    const node = db.prepare('SELECT * FROM nodes WHERE id = ?').get(id) as (DbNode & Record<string, unknown>) | undefined;
    return res.json({
      ok: true,
      daemonPort: result.daemonPort,
      node: node ? serializeAdminNode(node) : null,
    });
  });

  router.post('/nodes/:id/local-daemon/stop', async (req, res) => {
    const id = Number(req.params.id);
    if (Number.isInteger(id) && id > 0) {
      await runtime.stopLocalDaemon(id);
    } else {
      await runtime.stopLocalDaemon();
    }
    const node = db.prepare('SELECT * FROM nodes WHERE id = ?').get(id) as (DbNode & Record<string, unknown>) | undefined;
    return res.json({
      ok: true,
      node: node ? serializeAdminNode(node) : null,
    });
  });

  router.get('/nodes/:id/servers', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid node ID.' });
    const rows = db
      .prepare(
        `SELECT s.*, u.username AS owner_username, n.name AS node_name, n.fqdn AS node_fqdn,
                n.subdomain AS node_subdomain, e.name AS egg_name
         FROM servers s
         JOIN users u ON u.id = s.owner_id
         JOIN nodes n ON n.id = s.node_id
         LEFT JOIN eggs e ON e.id = s.egg_id
         WHERE s.node_id = ?
         ORDER BY s.id DESC`
      )
      .all(id) as ServerWithMeta[];

    const servers = rows.map((srv) => {
      const live = runtime.getLiveSnapshot(srv);
      return {
        ...srv,
        join_address: computeJoinAddress(srv.node_subdomain, srv.ip_address, srv.port),
        suspended: Boolean(srv.suspended),
        status: live.status,
        liveStats: live.stats,
      };
    });
    return res.json({ servers });
  });

  router.delete('/nodes/:id', async (req, res) => {
    const id = Number(req.params.id);
    const assigned = db.prepare('SELECT COUNT(*) as c FROM servers WHERE node_id = ?').get(id) as { c: number };
    if (assigned.c > 0) {
      return res.status(409).json({ error: `Cannot delete node while ${assigned.c} server(s) are hosted on it.` });
    }
    if (runtime.isLocalDaemonActive(id)) {
      await runtime.stopLocalDaemon(id);
    }
    db.prepare('DELETE FROM nodes WHERE id = ?').run(id);
    return res.json({ deletedId: id });
  });

  // =========================================================================
  // 4. NESTS & EGGS (Service Templates + Pterodactyl JSON Import/Export)
  // =========================================================================

  router.get('/nests', (_req, res) => {
    const nests = db.prepare('SELECT * FROM nests ORDER BY id ASC').all() as Array<{ id: number }>;
    const eggs = db.prepare('SELECT * FROM eggs ORDER BY id ASC').all() as DbEgg[];

    const hydratedNests = nests.map((n) => ({
      ...n,
      eggs: eggs
        .filter((e) => e.nest_id === n.id)
        .map((e) => ({
          ...e,
          stop_command: e.stop_command || 'stop',
          log_config: safeJsonParse(e.log_config_json, {}),
          docker_images: safeJsonParse(e.docker_images_json, []),
          variables: safeJsonParse(e.variables_json, []),
          config_files: safeJsonParse(e.config_files_json, {}),
        })),
    }));

    return res.json({ nests: hydratedNests });
  });

  router.post('/nests', (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim().slice(0, 240);
    if (name.length < 2 || name.length > 64) return res.status(400).json({ error: 'Nest name must be 2–64 chars.' });
    try {
      const info = db.prepare('INSERT INTO nests (name, description) VALUES (?, ?)').run(name, description);
      return res.status(201).json({ nest: db.prepare('SELECT * FROM nests WHERE id = ?').get(Number(info.lastInsertRowid)) });
    } catch {
      return res.status(409).json({ error: 'A nest with that name already exists.' });
    }
  });

  router.delete('/nests/:id', (req, res) => {
    const id = Number(req.params.id);
    const inUse = db
      .prepare('SELECT COUNT(*) as c FROM servers s JOIN eggs e ON e.id = s.egg_id WHERE e.nest_id = ?')
      .get(id) as { c: number };
    if (inUse.c > 0) {
      return res.status(409).json({ error: `Cannot delete nest while ${inUse.c} server(s) use its eggs.` });
    }
    db.prepare('DELETE FROM nests WHERE id = ?').run(id);
    return res.json({ deletedId: id });
  });

  router.post('/eggs', (req, res) => {
    const nestId = Number(req.body?.nest_id);
    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim().slice(0, 300);
    const dockerImage = String(req.body?.docker_image ?? '').trim();
    const startupCommand = String(req.body?.startup_command ?? '').trim();
    const stopCommand = String(req.body?.stop_command ?? 'stop').trim() || 'stop';
    const variables = Array.isArray(req.body?.variables) ? req.body.variables : [];

    if (!Number.isInteger(nestId) || name.length < 2 || !dockerImage || !startupCommand) {
      return res.status(400).json({ error: 'Nest, Egg name, Docker image, and startup command are required.' });
    }

    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${crypto.randomBytes(2).toString('hex')}`;
    const info = db
      .prepare(
        `INSERT INTO eggs (
          nest_id, uuid, slug, name, description, docker_image, docker_images_json,
          startup_command, stop_command, variables_json, default_port, default_memory_mb, default_cpu_percent, default_disk_mb
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        nestId,
        generateLongUuid(),
        slug,
        name,
        description,
        dockerImage,
        JSON.stringify([dockerImage]),
        startupCommand,
        stopCommand,
        JSON.stringify(variables),
        Number(req.body?.default_port ?? 25565),
        Number(req.body?.default_memory_mb ?? 2048),
        Number(req.body?.default_cpu_percent ?? 100),
        Number(req.body?.default_disk_mb ?? 10240)
      );

    return res.status(201).json({ egg: db.prepare('SELECT * FROM eggs WHERE id = ?').get(Number(info.lastInsertRowid)) });
  });

  router.patch('/eggs/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM eggs WHERE id = ?').get(id) as DbEgg | undefined;
    if (!existing) return res.status(404).json({ error: 'Egg not found.' });

    const name = String(req.body?.name ?? existing.name).trim();
    const description = String(req.body?.description ?? existing.description).trim();
    const dockerImagesArr: string[] = Array.isArray(req.body?.docker_images)
      ? req.body.docker_images.map((s: unknown) => String(s ?? '').trim()).filter(Boolean)
      : safeJsonParse<string[]>(existing.docker_images_json, []);
    const dockerImage = String(req.body?.docker_image ?? dockerImagesArr[0] ?? existing.docker_image).trim();
    const finalImages = dockerImagesArr.length ? dockerImagesArr : [dockerImage];
    if (!finalImages.includes(dockerImage)) finalImages.unshift(dockerImage);

    const startupCommand = String(req.body?.startup_command ?? existing.startup_command).trim();
    const stopCommand = String(req.body?.stop_command ?? existing.stop_command ?? 'stop').trim() || 'stop';

    const variablesJson = Array.isArray(req.body?.variables)
      ? JSON.stringify(req.body.variables)
      : existing.variables_json;
    const configFilesJson =
      req.body?.config_files && typeof req.body.config_files === 'object'
        ? JSON.stringify(req.body.config_files)
        : existing.config_files_json;
    const logConfigJson =
      req.body?.log_config && typeof req.body.log_config === 'object'
        ? JSON.stringify(req.body.log_config)
        : typeof req.body?.log_config === 'string'
          ? req.body.log_config
          : existing.log_config_json || '{}';

    if (name.length < 2 || !dockerImage || !startupCommand) {
      return res.status(400).json({ error: 'Egg name, Docker image, and startup command are required.' });
    }

    db.prepare(
      `UPDATE eggs
       SET name = ?, description = ?, docker_image = ?, docker_images_json = ?,
           startup_command = ?, stop_command = ?, variables_json = ?,
           config_files_json = ?, log_config_json = ?
       WHERE id = ?`
    ).run(
      name,
      description,
      dockerImage,
      JSON.stringify(finalImages),
      startupCommand,
      stopCommand,
      variablesJson,
      configFilesJson,
      logConfigJson,
      id
    );

    const updated = db.prepare('SELECT * FROM eggs WHERE id = ?').get(id) as DbEgg;
    return res.json({
      egg: {
        ...updated,
        stop_command: updated.stop_command || 'stop',
        log_config: safeJsonParse(updated.log_config_json, {}),
        docker_images: safeJsonParse(updated.docker_images_json, []),
        variables: safeJsonParse(updated.variables_json, []),
        config_files: safeJsonParse(updated.config_files_json, {}),
      },
    });
  });

  router.get('/eggs/:id/export', (req, res) => {
    const id = Number(req.params.id);
    const egg = db.prepare('SELECT * FROM eggs WHERE id = ?').get(id) as DbEgg | undefined;
    if (!egg) return res.status(404).json({ error: 'Egg not found.' });

    const dockerImages = safeJsonParse<string[]>(egg.docker_images_json, []);
    const dockerMap: Record<string, string> = {};
    for (const img of dockerImages.length ? dockerImages : [egg.docker_image]) {
      dockerMap[img] = img;
    }

    const ptdlJson = {
      _comment: 'Exported from TigerCloud Panel (Pterodactyl PTDL_v2 Compatible)',
      meta: { version: 'PTDL_v2', update_url: null },
      exported_at: new Date().toISOString(),
      name: egg.name,
      author: egg.author,
      description: egg.description,
      docker_images: dockerMap,
      startup: egg.startup_command,
      config: {
        files: egg.config_files_json,
        startup: '{}',
        logs: egg.log_config_json || '{}',
        stop: egg.stop_command || 'stop',
      },
      variables: safeJsonParse(egg.variables_json, []),
    };
    return res.json(ptdlJson);
  });

  router.post('/eggs/import', (req, res) => {
    const nestId = Number(req.body?.nest_id);
    const rawEgg = req.body?.egg_json;
    if (!Number.isInteger(nestId)) return res.status(400).json({ error: 'Select a target Nest for import.' });

    let parsed: Record<string, unknown>;
    try {
      parsed = typeof rawEgg === 'string' ? JSON.parse(rawEgg) : rawEgg;
    } catch {
      return res.status(400).json({ error: 'Invalid JSON format in Egg file.' });
    }

    const name = String(parsed?.name ?? '').trim();
    const startup = String(parsed?.startup ?? parsed?.startup_command ?? '').trim();
    if (!name || !startup) {
      return res.status(400).json({ error: 'Egg JSON must contain "name" and "startup" fields.' });
    }

    let images: string[] = [];
    if (parsed.docker_images && typeof parsed.docker_images === 'object' && !Array.isArray(parsed.docker_images)) {
      images = Object.values(parsed.docker_images as Record<string, string>).filter(Boolean);
    } else if (Array.isArray(parsed.docker_images)) {
      images = parsed.docker_images.map(String);
    } else if (typeof parsed.image === 'string') {
      images = [parsed.image];
    }
    const primaryImage = images[0] || 'eclipse-temurin:21-jre';
    const variables = Array.isArray(parsed.variables) ? parsed.variables : [];
    const cfgObj = parsed.config && typeof parsed.config === 'object' ? (parsed.config as Record<string, unknown>) : {};
    const configFiles = cfgObj.files
      ? typeof cfgObj.files === 'string'
        ? cfgObj.files
        : JSON.stringify(cfgObj.files)
      : '{}';
    const logConfig = cfgObj.logs
      ? typeof cfgObj.logs === 'string'
        ? cfgObj.logs
        : JSON.stringify(cfgObj.logs)
      : '{}';
    const stopCommand = typeof cfgObj.stop === 'string' && cfgObj.stop.trim() ? cfgObj.stop.trim() : 'stop';

    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${crypto.randomBytes(2).toString('hex')}`;
    const info = db
      .prepare(
        `INSERT INTO eggs (
          nest_id, uuid, slug, name, description, author, docker_image, docker_images_json,
          startup_command, stop_command, config_files_json, log_config_json, variables_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        nestId,
        generateLongUuid(),
        slug,
        name,
        String(parsed.description ?? '').slice(0, 300),
        String(parsed.author ?? 'imported@tigercloud.io'),
        primaryImage,
        JSON.stringify(images.length ? images : [primaryImage]),
        startup,
        stopCommand,
        configFiles,
        logConfig,
        JSON.stringify(variables)
      );

    return res.status(201).json({ egg: db.prepare('SELECT * FROM eggs WHERE id = ?').get(Number(info.lastInsertRowid)) });
  });

  router.delete('/eggs/:id', (req, res) => {
    const id = Number(req.params.id);
    const inUse = db.prepare('SELECT COUNT(*) as c FROM servers WHERE egg_id = ?').get(id) as { c: number };
    if (inUse.c > 0) {
      return res.status(409).json({ error: `Cannot delete egg while ${inUse.c} server(s) depend on it.` });
    }
    db.prepare('DELETE FROM eggs WHERE id = ?').run(id);
    return res.json({ deletedId: id });
  });

  // =========================================================================
  // 5. SERVERS MANAGEMENT (Create, Suspend/Unsuspend, Transfer Node, Force Delete)
  // =========================================================================

  router.get('/servers', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT s.*, u.username AS owner_username, n.name AS node_name, n.fqdn AS node_fqdn,
                n.subdomain AS node_subdomain, n.location AS node_location, e.name AS egg_name, ns.name AS nest_name
         FROM servers s
         JOIN users u ON u.id = s.owner_id
         JOIN nodes n ON n.id = s.node_id
         LEFT JOIN eggs e ON e.id = s.egg_id
         LEFT JOIN nests ns ON ns.id = e.nest_id
         ORDER BY s.id DESC`
      )
      .all() as ServerWithMeta[];

    const enriched = rows.map((srv) => {
      const live = runtime.getLiveSnapshot(srv);
      return {
        ...srv,
        join_address: computeJoinAddress(srv.node_subdomain, srv.ip_address, srv.port),
        suspended: Boolean(srv.suspended),
        status: live.status,
        liveStats: live.stats,
      };
    });
    res.json({ servers: enriched });
  });

  router.post('/servers', (req, res) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      const description = String(req.body?.description ?? '').trim().slice(0, 280);
      const ownerId = Number(req.body?.owner_id);
      const nodeId = Number(req.body?.node_id);
      const eggKey = req.body?.egg_id ?? req.body?.egg ?? 'minecraft-paper';
      const eggDef = getEggBySlugOrId(eggKey);
      if (!eggDef) return res.status(404).json({ error: 'Selected Egg does not exist.' });

      const memoryMb = Number(req.body?.memory_mb ?? eggDef.default_memory_mb);
      const cpuPercent = Number(req.body?.cpu_percent ?? eggDef.default_cpu_percent);
      const diskMb = Number(req.body?.disk_mb ?? eggDef.default_disk_mb);
      const databaseLimit = Math.max(0, Math.min(50, Number(req.body?.database_limit ?? 3) || 0));
      const backupLimit = Math.max(0, Math.min(50, Number(req.body?.backup_limit ?? 5) || 0));
      const allocationId = req.body?.allocation_id ? Number(req.body.allocation_id) : null;
      let port = Number(req.body?.port ?? eggDef.default_port);

      if (name.length < 2 || name.length > 64) return res.status(400).json({ error: 'Server name must be 2–64 chars.' });
      if (!Number.isInteger(ownerId) || !Number.isInteger(nodeId)) {
        return res.status(400).json({ error: 'Valid owner and target node are required.' });
      }
      if (!Number.isFinite(memoryMb) || memoryMb < 256 || !Number.isFinite(cpuPercent) || cpuPercent < 25 || !Number.isFinite(diskMb) || diskMb < 512) {
        return res.status(400).json({ error: 'Invalid RAM, CPU, or Disk limits.' });
      }

      const allNodes = db.prepare('SELECT * FROM nodes').all() as DbNode[];
      const onlineNodes = allNodes.filter((n) => runtime.isNodeConnected(n.id));
      if (onlineNodes.length === 0) {
        return res.status(400).json({ error: 'No online nodes available. Add and connect a node first.' });
      }

      const owner = db.prepare('SELECT id FROM users WHERE id = ?').get(ownerId);
      if (!owner) return res.status(404).json({ error: 'Owner user not found.' });
      const node = db.prepare('SELECT * FROM nodes WHERE id = ?').get(nodeId) as DbNode | undefined;
      if (!node) return res.status(404).json({ error: 'Target node not found.' });
      if (!runtime.isNodeConnected(node.id)) {
        return res.status(400).json({
          error: `Node "${node.name}" is currently offline. Connect its Daemon first or pick an online node.`,
        });
      }

      let ipAddress = node.fqdn;
      let chosenAlloc: DbNodeAllocation | undefined;

      if (allocationId) {
        chosenAlloc = db
          .prepare('SELECT * FROM node_allocations WHERE id = ? AND node_id = ? AND server_id IS NULL')
          .get(allocationId, nodeId) as DbNodeAllocation | undefined;
        if (!chosenAlloc) return res.status(409).json({ error: 'Selected allocation is unavailable.' });
        ipAddress = chosenAlloc.ip;
        port = chosenAlloc.port;
      } else {
        if (!validatePort(port)) return res.status(400).json({ error: 'Port must be 1024–65535.' });
        const conflict = db.prepare('SELECT id FROM servers WHERE node_id = ? AND port = ?').get(nodeId, port);
        if (conflict) return res.status(409).json({ error: `Port ${port} is already in use on ${node.name}.` });
        const matchingFree = db
          .prepare('SELECT * FROM node_allocations WHERE node_id = ? AND port = ? AND server_id IS NULL')
          .get(nodeId, port) as DbNodeAllocation | undefined;
        if (matchingFree) {
          chosenAlloc = matchingFree;
          ipAddress = matchingFree.ip;
        }
      }

      const dockerImage = String(req.body?.docker_image ?? eggDef.docker_image).trim();
      const vars = safeJsonParse<Array<{ env_variable: string; default_value: string }>>(eggDef.variables_json, []);
      const envVars: Record<string, string> = {};
      for (const v of vars) envVars[v.env_variable] = v.default_value;

      const serverJar = String(req.body?.server_jar ?? envVars.SERVER_JARFILE ?? 'server.jar').trim();
      const startupFlags = String(req.body?.startup_flags ?? envVars.STARTUP_FLAGS ?? '').trim();
      const javaVersion = String(req.body?.java_version ?? 'Java 21 (Temurin)').trim();
      envVars.SERVER_JARFILE = serverJar;
      envVars.STARTUP_FLAGS = startupFlags;

      const startupCommand = buildStartupCommand({
        egg: eggDef.slug,
        javaVersion,
        memoryMb,
        serverJar,
        startupFlags,
        port,
        template: eggDef.startup_command,
        envVars,
      });

      const uuid = generateServerUuid();
      const result = db
        .prepare(
          `INSERT INTO servers (
            uuid, name, description, owner_id, node_id, egg_id, ip_address, port,
            memory_mb, cpu_percent, disk_mb, database_limit, backup_limit,
            egg, docker_image, java_version, server_jar, startup_flags, startup_command, env_vars_json, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'offline')`
        )
        .run(
          uuid, name, description, ownerId, nodeId, eggDef.id, ipAddress, port,
          Math.round(memoryMb), Math.round(cpuPercent), Math.round(diskMb), databaseLimit, backupLimit,
          eggDef.slug, dockerImage, javaVersion, serverJar, startupFlags, startupCommand, JSON.stringify(envVars)
        );
      const serverId = Number(result.lastInsertRowid);

      if (chosenAlloc) {
        db.prepare('UPDATE node_allocations SET server_id = ?, is_primary = 1 WHERE id = ?').run(serverId, chosenAlloc.id);
      } else {
        db.prepare(
          'INSERT OR IGNORE INTO node_allocations (node_id, ip, port, alias, server_id, is_primary) VALUES (?, ?, ?, ?, ?, 1)'
        ).run(nodeId, ipAddress, port, node.fqdn, serverId);
      }

      provisionDefaultServerFiles(uuid, eggDef.id, port);

      const created = db
        .prepare(
          `SELECT s.*, u.username AS owner_username, n.name AS node_name, n.fqdn AS node_fqdn,
                  n.subdomain AS node_subdomain, e.name AS egg_name
           FROM servers s
           JOIN users u ON u.id = s.owner_id
           JOIN nodes n ON n.id = s.node_id
           LEFT JOIN eggs e ON e.id = s.egg_id
           WHERE s.id = ?`
        )
        .get(serverId) as ServerWithMeta;

      runtime.ensureState(created);
      return res.status(201).json({
        server: {
          ...created,
          join_address: computeJoinAddress(created.node_subdomain, created.ip_address, created.port),
        },
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to provision server.' });
    }
  });

  router.post('/servers/:id/suspend', (req, res) => {
    const id = Number(req.params.id);
    const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as DbServer | undefined;
    if (!srv) return res.status(404).json({ error: 'Server not found.' });
    runtime.triggerPowerAction(id, 'kill');
    db.prepare('UPDATE servers SET suspended = 1 WHERE id = ?').run(id);
    return res.json({ id, suspended: true });
  });

  router.post('/servers/:id/unsuspend', (req, res) => {
    const id = Number(req.params.id);
    const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as DbServer | undefined;
    if (!srv) return res.status(404).json({ error: 'Server not found.' });
    db.prepare('UPDATE servers SET suspended = 0 WHERE id = ?').run(id);
    return res.json({ id, suspended: false });
  });

  router.post('/servers/:id/transfer', (req, res) => {
    const id = Number(req.params.id);
    const targetNodeId = Number(req.body?.target_node_id);
    const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as DbServer | undefined;
    if (!srv) return res.status(404).json({ error: 'Server not found.' });
    if (!Number.isInteger(targetNodeId) || targetNodeId === srv.node_id) {
      return res.status(400).json({ error: 'Select a different target node.' });
    }
    const targetNode = db.prepare('SELECT * FROM nodes WHERE id = ?').get(targetNodeId) as DbNode | undefined;
    if (!targetNode) return res.status(404).json({ error: 'Target node not found.' });

    const freeAlloc = db
      .prepare('SELECT * FROM node_allocations WHERE node_id = ? AND server_id IS NULL ORDER BY port ASC LIMIT 1')
      .get(targetNodeId) as DbNodeAllocation | undefined;

    const newIp = freeAlloc?.ip ?? targetNode.fqdn;
    const newPort = freeAlloc?.port ?? srv.port;

    runtime.triggerPowerAction(id, 'stop');
    db.transaction(() => {
      db.prepare('UPDATE node_allocations SET server_id = NULL, is_primary = 0 WHERE server_id = ?').run(id);
      if (freeAlloc) {
        db.prepare('UPDATE node_allocations SET server_id = ?, is_primary = 1 WHERE id = ?').run(id, freeAlloc.id);
      } else {
        db.prepare(
          'INSERT OR IGNORE INTO node_allocations (node_id, ip, port, alias, server_id, is_primary) VALUES (?, ?, ?, ?, ?, 1)'
        ).run(targetNodeId, newIp, newPort, targetNode.fqdn, id);
      }
      db.prepare('UPDATE servers SET node_id = ?, ip_address = ?, port = ? WHERE id = ?').run(
        targetNodeId,
        newIp,
        newPort,
        id
      );
    })();

    runtime.appendLog(id, 'system', `[TigerCloud Wings] Server transferred to node ${targetNode.name} (${newIp}:${newPort}).`);
    return res.json({ message: `Transferred server to ${targetNode.name} (${newIp}:${newPort}).` });
  });

  router.delete('/servers/:id', (req, res) => {
    const id = Number(req.params.id);
    const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as DbServer | undefined;
    if (!srv) return res.status(404).json({ error: 'Server not found.' });

    tunnels.stopTunnel(srv.id);
    runtime.removeServerState(srv.id);
    db.prepare('UPDATE node_allocations SET server_id = NULL, is_primary = 0 WHERE server_id = ?').run(srv.id);

    const workDir = getServerFilesDir(srv.uuid);
    if (fs.existsSync(workDir)) fs.rmSync(workDir, { recursive: true, force: true });
    const backupDir = getServerBackupsDir(srv.uuid);
    if (fs.existsSync(backupDir)) fs.rmSync(backupDir, { recursive: true, force: true });

    db.prepare('DELETE FROM servers WHERE id = ?').run(srv.id);
    return res.json({ deletedId: srv.id });
  });

  // Server Admin Manage Tabs: Details, Build Config, Startup, Reinstall, Mounts, Databases
  router.patch('/servers/:id/details', (req, res) => {
    const id = Number(req.params.id);
    const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as DbServer | undefined;
    if (!srv) return res.status(404).json({ error: 'Server not found.' });

    const name = String(req.body?.name ?? srv.name).trim();
    const description = String(req.body?.description ?? srv.description).trim().slice(0, 280);
    const ownerId = req.body?.owner_id !== undefined ? Number(req.body.owner_id) : srv.owner_id;

    if (name.length < 2 || name.length > 64) return res.status(400).json({ error: 'Server name must be 2–64 chars.' });
    const owner = db.prepare('SELECT id FROM users WHERE id = ?').get(ownerId);
    if (!owner) return res.status(404).json({ error: 'Selected owner user not found.' });

    db.prepare('UPDATE servers SET name = ?, description = ?, owner_id = ? WHERE id = ?').run(name, description, ownerId, id);
    const updated = db.prepare('SELECT * FROM servers WHERE id = ?').get(id);
    return res.json({ server: updated });
  });

  router.patch('/servers/:id/build', (req, res) => {
    const id = Number(req.params.id);
    const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as DbServer | undefined;
    if (!srv) return res.status(404).json({ error: 'Server not found.' });

    const cpuPercent = req.body?.cpu_percent !== undefined ? Number(req.body.cpu_percent) : srv.cpu_percent;
    const memoryMb = req.body?.memory_mb !== undefined ? Number(req.body.memory_mb) : srv.memory_mb;
    const swapMb = req.body?.swap_mb !== undefined ? Number(req.body.swap_mb) : (srv.swap_mb ?? 0);
    const diskMb = req.body?.disk_mb !== undefined ? Number(req.body.disk_mb) : srv.disk_mb;
    const ioWeight = req.body?.io_weight !== undefined ? Number(req.body.io_weight) : (srv.io_weight ?? 500);
    const allocationLimit = req.body?.allocation_limit !== undefined ? Number(req.body.allocation_limit) : (srv.allocation_limit ?? 2);
    const databaseLimit = req.body?.database_limit !== undefined ? Number(req.body.database_limit) : srv.database_limit;
    const backupLimit = req.body?.backup_limit !== undefined ? Number(req.body.backup_limit) : srv.backup_limit;

    if (!Number.isFinite(cpuPercent) || cpuPercent < 0 || !Number.isFinite(memoryMb) || memoryMb < 128 || !Number.isFinite(diskMb) || diskMb < 256) {
      return res.status(400).json({ error: 'Invalid CPU, RAM, or Disk build limits.' });
    }
    if (!Number.isFinite(ioWeight) || ioWeight < 10 || ioWeight > 1000) {
      return res.status(400).json({ error: 'Block IO Weight must be between 10 and 1000.' });
    }

    db.prepare(
      `UPDATE servers
       SET cpu_percent = ?, memory_mb = ?, swap_mb = ?, disk_mb = ?, io_weight = ?,
           allocation_limit = ?, database_limit = ?, backup_limit = ?
       WHERE id = ?`
    ).run(
      Math.round(cpuPercent),
      Math.round(memoryMb),
      Math.max(-1, Math.round(swapMb)),
      Math.round(diskMb),
      Math.round(ioWeight),
      Math.max(1, Math.round(allocationLimit)),
      Math.max(0, Math.round(databaseLimit)),
      Math.max(0, Math.round(backupLimit)),
      id
    );

    const updated = db.prepare('SELECT * FROM servers WHERE id = ?').get(id);
    return res.json({ server: updated });
  });

  router.patch('/servers/:id/startup', (req, res) => {
    const id = Number(req.params.id);
    const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as DbServer | undefined;
    if (!srv) return res.status(404).json({ error: 'Server not found.' });

    const dockerImage = String(req.body?.docker_image ?? srv.docker_image).trim();
    const startupCommand = String(req.body?.startup_command ?? srv.startup_command).trim();
    const serverJar = String(req.body?.server_jar ?? srv.server_jar).trim();
    const startupFlags = String(req.body?.startup_flags ?? srv.startup_flags).trim();
    const envVars =
      req.body?.env_vars && typeof req.body.env_vars === 'object'
        ? JSON.stringify(req.body.env_vars)
        : srv.env_vars_json;

    if (!dockerImage || !startupCommand) {
      return res.status(400).json({ error: 'Docker image and startup command are required.' });
    }

    db.prepare(
      `UPDATE servers
       SET docker_image = ?, startup_command = ?, server_jar = ?, startup_flags = ?, env_vars_json = ?
       WHERE id = ?`
    ).run(dockerImage, startupCommand, serverJar, startupFlags, envVars, id);

    const updated = db.prepare('SELECT * FROM servers WHERE id = ?').get(id);
    return res.json({ server: updated });
  });

  router.post('/servers/:id/reinstall', (req, res) => {
    const id = Number(req.params.id);
    const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as DbServer | undefined;
    if (!srv) return res.status(404).json({ error: 'Server not found.' });

    runtime.triggerPowerAction(id, 'stop');
    provisionDefaultServerFiles(srv.uuid, srv.egg_id ?? srv.egg, srv.port);
    runtime.appendLog(id, 'system', '[TigerCloud Admin] Server files re-provisioned from Egg template.');
    return res.json({ message: `Server "${srv.name}" reinstalled from its Egg template.` });
  });

  router.get('/servers/:id/databases', (req, res) => {
    const id = Number(req.params.id);
    const databases = db.prepare('SELECT * FROM server_databases WHERE server_id = ? ORDER BY id DESC').all(id);
    return res.json({ databases });
  });

  router.post('/servers/:id/databases', (req, res) => {
    const id = Number(req.params.id);
    const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(id) as DbServer | undefined;
    if (!srv) return res.status(404).json({ error: 'Server not found.' });

    const rawName = String(req.body?.name ?? '').trim().replace(/[^a-zA-Z0-9_]/g, '');
    const remote = String(req.body?.remote ?? '%').trim() || '%';
    const hostId = req.body?.database_host_id ? Number(req.body.database_host_id) : null;
    if (rawName.length < 2 || rawName.length > 32) {
      return res.status(400).json({ error: 'Database name must be 2–32 alphanumeric/underscore characters.' });
    }

    const dbHost = hostId
      ? (db.prepare('SELECT * FROM database_hosts WHERE id = ?').get(hostId) as DbDatabaseHost | undefined)
      : (db.prepare('SELECT * FROM database_hosts WHERE node_id = ? OR node_id IS NULL ORDER BY id ASC LIMIT 1').get(srv.node_id) as DbDatabaseHost | undefined);

    const dbName = `s${srv.id}_${rawName.toLowerCase()}`;
    const username = `u${srv.id}_${crypto.randomBytes(4).toString('hex')}`;
    const password = crypto.randomBytes(16).toString('base64url');
    const host = dbHost?.host ?? srv.ip_address ?? '127.0.0.1';
    const port = dbHost?.port ?? 3306;

    try {
      const info = db
        .prepare(
          `INSERT INTO server_databases (server_id, name, username, password, host, port, remote, database_host_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(srv.id, dbName, username, password, host, port, remote, dbHost?.id ?? null);
      return res.status(201).json({ database: db.prepare('SELECT * FROM server_databases WHERE id = ?').get(Number(info.lastInsertRowid)) });
    } catch {
      return res.status(409).json({ error: 'A database with that name already exists.' });
    }
  });

  router.delete('/servers/:id/databases/:dbId', (req, res) => {
    const id = Number(req.params.id);
    const dbId = Number(req.params.dbId);
    db.prepare('DELETE FROM server_databases WHERE id = ? AND server_id = ?').run(dbId, id);
    return res.json({ deletedId: dbId });
  });

  router.get('/servers/:id/mounts', (req, res) => {
    const id = Number(req.params.id);
    const attached = db
      .prepare(
        `SELECT m.* FROM mounts m
         JOIN server_mounts sm ON sm.mount_id = m.id
         WHERE sm.server_id = ?
         ORDER BY m.name ASC`
      )
      .all(id) as DbMount[];
    return res.json({
      mounts: attached.map((m) => ({
        ...m,
        read_only: Boolean(m.read_only),
        user_mountable: Boolean(m.user_mountable),
      })),
    });
  });

  router.post('/servers/:id/mounts', (req, res) => {
    const id = Number(req.params.id);
    const mountId = Number(req.body?.mount_id);
    if (!Number.isInteger(id) || !Number.isInteger(mountId)) {
      return res.status(400).json({ error: 'Valid server and mount ID required.' });
    }
    db.prepare('INSERT OR IGNORE INTO server_mounts (server_id, mount_id) VALUES (?, ?)').run(id, mountId);
    return res.status(201).json({ server_id: id, mount_id: mountId });
  });

  router.delete('/servers/:id/mounts/:mountId', (req, res) => {
    const id = Number(req.params.id);
    const mountId = Number(req.params.mountId);
    db.prepare('DELETE FROM server_mounts WHERE server_id = ? AND mount_id = ?').run(id, mountId);
    return res.json({ deletedMountId: mountId });
  });

  // =========================================================================
  // 6. USERS MANAGEMENT (Create, Edit, Roles, Reset Password, Delete)
  // =========================================================================

  router.get('/users', (_req, res) => {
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

  router.post('/users', async (req: AuthedRequest, res) => {
    try {
      const username = String(req.body?.username ?? '').trim();
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');
      const roleReq = String(req.body?.role ?? 'USER').toUpperCase();
      const role: UserRole = roleReq === 'ADMIN' ? 'ADMIN' : 'USER';

      const uErr = validateUsername(username);
      if (uErr) return res.status(400).json({ error: uErr });
      const eErr = validateEmail(email);
      if (eErr) return res.status(400).json({ error: eErr });
      const pErr = validatePassword(password);
      if (pErr) return res.status(400).json({ error: pErr });

      const existing = db.prepare('SELECT id FROM users WHERE username = ? OR email = ?').get(username, email);
      if (existing) return res.status(409).json({ error: 'Username or email is already registered.' });

      const hash = await bcrypt.hash(password, 12);
      const defaultTheme = validateTheme(getPanelSetting('default_theme')) ?? 'cyber';
      const info = db
        .prepare('INSERT INTO users (username, email, password_hash, role, is_owner, theme) VALUES (?, ?, ?, ?, 0, ?)')
        .run(username, email, hash, role, defaultTheme);
      const created = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid)) as DbUser;
      return res.status(201).json({ user: toPublicUser({ ...created, server_count: 0 }) });
    } catch {
      return res.status(500).json({ error: 'Unable to create user.' });
    }
  });

  router.patch('/users/:id', (req: AuthedRequest, res) => {
    const targetId = Number(req.params.id);
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser | undefined;
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const username = req.body?.username !== undefined ? String(req.body.username).trim() : target.username;
    const email = req.body?.email !== undefined ? String(req.body.email).trim().toLowerCase() : target.email;

    const uErr = validateUsername(username);
    if (uErr) return res.status(400).json({ error: uErr });
    const eErr = validateEmail(email);
    if (eErr) return res.status(400).json({ error: eErr });

    if (target.is_owner && !req.user!.is_owner) {
      return res.status(403).json({ error: 'Only the OWNER can edit the OWNER profile.' });
    }

    let nextRole: UserRole = target.role;
    if (req.body?.role !== undefined && String(req.body.role) !== target.role) {
      const requestedRole = String(req.body.role) as UserRole;
      const check = canModifyUserRole(req.user!.role, req.user!.id, target.id, Boolean(target.is_owner), requestedRole);
      if (!check.allowed) return res.status(403).json({ error: check.reason });
      nextRole = requestedRole;
    }

    try {
      db.prepare('UPDATE users SET username = ?, email = ?, role = ? WHERE id = ?').run(username, email, nextRole, target.id);
      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(target.id) as DbUser;
      return res.json({ user: toPublicUser(updated) });
    } catch {
      return res.status(409).json({ error: 'Username or email is already taken by another user.' });
    }
  });

  router.patch('/users/:id/role', (req: AuthedRequest, res) => {
    const targetId = Number(req.params.id);
    const newRole = String(req.body?.role ?? '') as UserRole;
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser | undefined;
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const check = canModifyUserRole(req.user!.role, req.user!.id, target.id, Boolean(target.is_owner), newRole);
    if (!check.allowed) return res.status(403).json({ error: check.reason });

    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(newRole, target.id);
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(target.id) as DbUser;
    return res.json({ user: toPublicUser(updated) });
  });

  router.post('/users/:id/reset-password', async (req: AuthedRequest, res) => {
    const targetId = Number(req.params.id);
    const newPassword = String(req.body?.new_password ?? '');
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser | undefined;
    if (!target) return res.status(404).json({ error: 'User not found.' });
    if (target.is_owner && !req.user!.is_owner) {
      return res.status(403).json({ error: 'Only the OWNER can reset the OWNER password.' });
    }
    const pErr = validatePassword(newPassword);
    if (pErr) return res.status(400).json({ error: pErr });

    const hash = await bcrypt.hash(newPassword, 12);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, target.id);
    return res.json({ message: `Password reset for ${target.username}.` });
  });

  router.delete('/users/:id', (req: AuthedRequest, res) => {
    const targetId = Number(req.params.id);
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser | undefined;
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const check = canDeleteUser(req.user!.role, req.user!.id, target.id, Boolean(target.is_owner));
    if (!check.allowed) return res.status(403).json({ error: check.reason });

    const ownedServers = db.prepare('SELECT id, uuid FROM servers WHERE owner_id = ?').all(target.id) as Array<{
      id: number;
      uuid: string;
    }>;
    for (const s of ownedServers) {
      runtime.removeServerState(s.id);
      db.prepare('UPDATE node_allocations SET server_id = NULL, is_primary = 0 WHERE server_id = ?').run(s.id);
      const dir = getServerFilesDir(s.uuid);
      if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
      const bdir = getServerBackupsDir(s.uuid);
      if (fs.existsSync(bdir)) fs.rmSync(bdir, { recursive: true, force: true });
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(target.id);
    return res.json({ deletedId: target.id });
  });

  // =========================================================================
  // 7. APPLICATION API KEYS (ptla_... Admin Automation Tokens)
  // =========================================================================

  router.get('/api-keys', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT k.id, k.identifier, k.memo, k.permissions_json, k.last_used_at, k.created_at,
                u.username AS creator_username
         FROM application_api_keys k
         JOIN users u ON u.id = k.user_id
         ORDER BY k.id DESC`
      )
      .all() as Array<{
        id: number;
        identifier: string;
        memo: string;
        permissions_json: string;
        last_used_at: string | null;
        created_at: string;
        creator_username: string;
      }>;

    const keys = rows.map((r) => ({
      id: r.id,
      identifier: r.identifier,
      memo: r.memo,
      permissions: normalizeApplicationApiPermissions(safeJsonParse(r.permissions_json, {})),
      last_used_at: r.last_used_at,
      created_at: r.created_at,
      creator_username: r.creator_username,
    }));
    return res.json({ keys });
  });

  router.post('/api-keys', (req: AuthedRequest, res) => {
    const memo = String(req.body?.memo ?? '').trim();
    if (memo.length < 2 || memo.length > 100) {
      return res.status(400).json({ error: 'Memo/description must be between 2 and 100 characters.' });
    }
    const permissions = normalizeApplicationApiPermissions(req.body?.permissions);
    const { fullKey, identifier, keyHash } = generateApplicationApiKey();

    const info = db
      .prepare(
        `INSERT INTO application_api_keys (user_id, identifier, key_hash, memo, permissions_json)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(req.user!.id, identifier, keyHash, memo, JSON.stringify(permissions));

    const created = db
      .prepare(
        `SELECT k.id, k.identifier, k.memo, k.permissions_json, k.last_used_at, k.created_at,
                u.username AS creator_username
         FROM application_api_keys k
         JOIN users u ON u.id = k.user_id
         WHERE k.id = ?`
      )
      .get(Number(info.lastInsertRowid)) as {
        id: number;
        identifier: string;
        memo: string;
        permissions_json: string;
        last_used_at: string | null;
        created_at: string;
        creator_username: string;
      };

    return res.status(201).json({
      apiKey: {
        id: created.id,
        identifier: created.identifier,
        memo: created.memo,
        permissions,
        last_used_at: created.last_used_at,
        created_at: created.created_at,
        creator_username: created.creator_username,
      },
      plainTextToken: fullKey,
    });
  });

  router.delete('/api-keys/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid key ID.' });
    const info = db.prepare('DELETE FROM application_api_keys WHERE id = ?').run(id);
    if (info.changes === 0) return res.status(404).json({ error: 'Application API key not found.' });
    return res.json({ deletedId: id });
  });

  // =========================================================================
  // 8. DATABASE HOSTS (MySQL / MariaDB Provisioning Hosts)
  // =========================================================================

  const serializeDbHost = (row: DbDatabaseHost & { node_name?: string | null; database_count?: number }) => ({
    id: row.id,
    name: row.name,
    host: row.host,
    port: row.port,
    username: row.username,
    has_password: Boolean(row.password),
    max_databases: row.max_databases,
    node_id: row.node_id,
    node_name: row.node_name ?? null,
    database_count: Number(row.database_count ?? 0),
    created_at: row.created_at,
  });

  router.get('/database-hosts', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT dh.*, n.name AS node_name,
                (SELECT COUNT(*) FROM server_databases sd WHERE sd.database_host_id = dh.id) AS database_count
         FROM database_hosts dh
         LEFT JOIN nodes n ON n.id = dh.node_id
         ORDER BY dh.id ASC`
      )
      .all() as Array<DbDatabaseHost & { node_name?: string | null; database_count?: number }>;
    return res.json({ hosts: rows.map(serializeDbHost) });
  });

  router.post('/database-hosts', (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    const host = String(req.body?.host ?? '').trim();
    const port = Number(req.body?.port ?? 3306);
    const username = String(req.body?.username ?? '').trim();
    const password = String(req.body?.password ?? '');
    const maxDatabases = Math.max(0, Number(req.body?.max_databases ?? 0) || 0);
    const nodeId = req.body?.node_id ? Number(req.body.node_id) : null;

    if (name.length < 2 || name.length > 64) return res.status(400).json({ error: 'Database host name must be 2–64 chars.' });
    if (!validateFqdn(host)) return res.status(400).json({ error: 'Enter a valid MySQL/MariaDB host IP or domain.' });
    if (!Number.isInteger(port) || port < 1 || port > 65535) return res.status(400).json({ error: 'Port must be 1–65535.' });
    if (username.length < 1 || username.length > 64) return res.status(400).json({ error: 'Database admin username is required.' });

    try {
      const info = db
        .prepare(
          `INSERT INTO database_hosts (name, host, port, username, password, max_databases, node_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(name, host, port, username, password, Math.round(maxDatabases), nodeId);
      const created = db
        .prepare(
          `SELECT dh.*, n.name AS node_name, 0 AS database_count
           FROM database_hosts dh
           LEFT JOIN nodes n ON n.id = dh.node_id
           WHERE dh.id = ?`
        )
        .get(Number(info.lastInsertRowid)) as DbDatabaseHost & { node_name?: string | null; database_count?: number };
      return res.status(201).json({ host: serializeDbHost(created) });
    } catch {
      return res.status(409).json({ error: 'A database host with that name already exists.' });
    }
  });

  router.patch('/database-hosts/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM database_hosts WHERE id = ?').get(id) as DbDatabaseHost | undefined;
    if (!existing) return res.status(404).json({ error: 'Database host not found.' });

    const name = String(req.body?.name ?? existing.name).trim();
    const host = String(req.body?.host ?? existing.host).trim();
    const port = req.body?.port !== undefined ? Number(req.body.port) : existing.port;
    const username = String(req.body?.username ?? existing.username).trim();
    const password =
      typeof req.body?.password === 'string' && req.body.password.length > 0
        ? req.body.password
        : existing.password;
    const maxDatabases = req.body?.max_databases !== undefined ? Math.max(0, Number(req.body.max_databases) || 0) : existing.max_databases;
    const nodeId = req.body?.node_id !== undefined ? (req.body.node_id ? Number(req.body.node_id) : null) : existing.node_id;

    if (name.length < 2 || !validateFqdn(host) || !Number.isInteger(port) || port < 1 || port > 65535 || !username) {
      return res.status(400).json({ error: 'Invalid database host parameters.' });
    }

    try {
      db.prepare(
        `UPDATE database_hosts
         SET name = ?, host = ?, port = ?, username = ?, password = ?, max_databases = ?, node_id = ?
         WHERE id = ?`
      ).run(name, host, port, username, password, Math.round(maxDatabases), nodeId, id);
      const updated = db
        .prepare(
          `SELECT dh.*, n.name AS node_name,
                  (SELECT COUNT(*) FROM server_databases sd WHERE sd.database_host_id = dh.id) AS database_count
           FROM database_hosts dh
           LEFT JOIN nodes n ON n.id = dh.node_id
           WHERE dh.id = ?`
        )
        .get(id) as DbDatabaseHost & { node_name?: string | null; database_count?: number };
      return res.json({ host: serializeDbHost(updated) });
    } catch {
      return res.status(409).json({ error: 'A database host with that name already exists.' });
    }
  });

  router.delete('/database-hosts/:id', (req, res) => {
    const id = Number(req.params.id);
    const used = db.prepare('SELECT COUNT(*) as c FROM server_databases WHERE database_host_id = ?').get(id) as { c: number };
    if (used.c > 0) {
      return res.status(409).json({ error: `Cannot delete host while ${used.c} server database(s) depend on it.` });
    }
    db.prepare('DELETE FROM database_hosts WHERE id = ?').run(id);
    return res.json({ deletedId: id });
  });

  // =========================================================================
  // 9. MOUNTS (Shared Host Directory Mounts for Eggs, Nodes, & Servers)
  // =========================================================================

  const hydrateMount = (m: DbMount) => {
    const eggIds = (db.prepare('SELECT egg_id FROM mount_eggs WHERE mount_id = ?').all(m.id) as Array<{ egg_id: number }>).map(
      (r) => r.egg_id
    );
    const nodeIds = (db.prepare('SELECT node_id FROM mount_nodes WHERE mount_id = ?').all(m.id) as Array<{ node_id: number }>).map(
      (r) => r.node_id
    );
    const serverCount = (db.prepare('SELECT COUNT(*) as c FROM server_mounts WHERE mount_id = ?').get(m.id) as { c: number }).c;
    return {
      ...m,
      read_only: Boolean(m.read_only),
      user_mountable: Boolean(m.user_mountable),
      egg_ids: eggIds,
      node_ids: nodeIds,
      server_count: serverCount,
    };
  };

  router.get('/mounts', (_req, res) => {
    const rows = db.prepare('SELECT * FROM mounts ORDER BY id DESC').all() as DbMount[];
    return res.json({ mounts: rows.map(hydrateMount) });
  });

  router.post('/mounts', (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim().slice(0, 240);
    const sourceCheck = validateSafeMountPath(String(req.body?.source_path ?? ''));
    const targetCheck = validateSafeMountPath(String(req.body?.target_path ?? ''));
    const readOnly = req.body?.read_only ? 1 : 0;
    const userMountable = req.body?.user_mountable ? 1 : 0;

    if (name.length < 2 || name.length > 64) return res.status(400).json({ error: 'Mount name must be 2–64 characters.' });
    if (!sourceCheck.valid) return res.status(400).json({ error: `Source: ${sourceCheck.error}` });
    if (!targetCheck.valid) return res.status(400).json({ error: `Target: ${targetCheck.error}` });

    try {
      const info = db
        .prepare(
          `INSERT INTO mounts (uuid, name, description, source_path, target_path, read_only, user_mountable)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(generateLongUuid(), name, description, sourceCheck.normalized!, targetCheck.normalized!, readOnly, userMountable);
      const mountId = Number(info.lastInsertRowid);

      const eggIds: number[] = Array.isArray(req.body?.egg_ids) ? req.body.egg_ids.map(Number).filter(Number.isInteger) : [];
      const nodeIds: number[] = Array.isArray(req.body?.node_ids) ? req.body.node_ids.map(Number).filter(Number.isInteger) : [];
      for (const eid of eggIds) db.prepare('INSERT OR IGNORE INTO mount_eggs (mount_id, egg_id) VALUES (?, ?)').run(mountId, eid);
      for (const nid of nodeIds) db.prepare('INSERT OR IGNORE INTO mount_nodes (mount_id, node_id) VALUES (?, ?)').run(mountId, nid);

      const created = db.prepare('SELECT * FROM mounts WHERE id = ?').get(mountId) as DbMount;
      return res.status(201).json({ mount: hydrateMount(created) });
    } catch {
      return res.status(409).json({ error: 'A mount with that name already exists.' });
    }
  });

  router.patch('/mounts/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM mounts WHERE id = ?').get(id) as DbMount | undefined;
    if (!existing) return res.status(404).json({ error: 'Mount not found.' });

    const name = String(req.body?.name ?? existing.name).trim();
    const description = String(req.body?.description ?? existing.description).trim().slice(0, 240);
    const sourceCheck = validateSafeMountPath(String(req.body?.source_path ?? existing.source_path));
    const targetCheck = validateSafeMountPath(String(req.body?.target_path ?? existing.target_path));
    const readOnly = req.body?.read_only !== undefined ? (req.body.read_only ? 1 : 0) : existing.read_only;
    const userMountable = req.body?.user_mountable !== undefined ? (req.body.user_mountable ? 1 : 0) : existing.user_mountable;

    if (name.length < 2 || !sourceCheck.valid || !targetCheck.valid) {
      return res.status(400).json({ error: sourceCheck.error || targetCheck.error || 'Invalid mount fields.' });
    }

    try {
      db.prepare(
        `UPDATE mounts SET name = ?, description = ?, source_path = ?, target_path = ?, read_only = ?, user_mountable = ? WHERE id = ?`
      ).run(name, description, sourceCheck.normalized!, targetCheck.normalized!, readOnly, userMountable, id);

      if (Array.isArray(req.body?.egg_ids)) {
        db.prepare('DELETE FROM mount_eggs WHERE mount_id = ?').run(id);
        for (const eid of req.body.egg_ids.map(Number).filter(Number.isInteger)) {
          db.prepare('INSERT OR IGNORE INTO mount_eggs (mount_id, egg_id) VALUES (?, ?)').run(id, eid);
        }
      }
      if (Array.isArray(req.body?.node_ids)) {
        db.prepare('DELETE FROM mount_nodes WHERE mount_id = ?').run(id);
        for (const nid of req.body.node_ids.map(Number).filter(Number.isInteger)) {
          db.prepare('INSERT OR IGNORE INTO mount_nodes (mount_id, node_id) VALUES (?, ?)').run(id, nid);
        }
      }

      const updated = db.prepare('SELECT * FROM mounts WHERE id = ?').get(id) as DbMount;
      return res.json({ mount: hydrateMount(updated) });
    } catch {
      return res.status(409).json({ error: 'A mount with that name already exists.' });
    }
  });

  router.delete('/mounts/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM mounts WHERE id = ?').run(id);
    return res.json({ deletedId: id });
  });

  // =========================================================================
  // 10. PANEL SETTINGS (General, Mail/SMTP, Advanced/Tunnels)
  // =========================================================================

  const serializePanelSettings = () => {
    const cfToken = getPanelSetting('panel_cloudflared_token');
    const smtpPass = getPanelSetting('smtp_password');
    const defaultPortRaw = Number(getPanelSetting('default_daemon_port'));
    const aiCfg = getStoredAiConfig();
    return {
      // General
      panel_name: getPanelSetting('panel_name') || 'TigerCloud Panel',
      panel_logo_url: getPanelSetting('panel_logo_url') || '',
      default_theme: validateTheme(getPanelSetting('default_theme')) ?? 'cyber',
      registration_enabled: getPanelSetting('registration_enabled') !== 'false',
      // Mail / SMTP
      smtp_host: getPanelSetting('smtp_host') || '',
      smtp_port: Number(getPanelSetting('smtp_port')) || 587,
      smtp_username: getPanelSetting('smtp_username') || '',
      has_smtp_password: smtpPass.length > 0,
      smtp_encryption: (getPanelSetting('smtp_encryption') || 'tls') as 'tls' | 'ssl' | 'none',
      smtp_from_address: getPanelSetting('smtp_from_address') || 'noreply@tigercloud.io',
      smtp_from_name: getPanelSetting('smtp_from_name') || 'TigerCloud Panel',
      // Advanced / Tunnels
      panel_domain: getPanelSetting('panel_domain') || '',
      default_daemon_port: Number.isInteger(defaultPortRaw) && defaultPortRaw >= 1020 ? defaultPortRaw : DEFAULT_DAEMON_PORT,
      tunnels_enabled: getPanelSetting('tunnels_enabled') !== 'false',
      has_cloudflared_token: cfToken.length > 0,
      cloudflared_token_preview: maskSecretToken(cfToken),
      cloudflared: runtime.panelCloudflared.getStatus(),
      // AI & SMP Builder (never exposes full API key)
      ai_enabled: aiCfg.enabled,
      ai_provider: aiCfg.provider,
      ai_model: aiCfg.model,
      ai_base_url: aiCfg.baseUrl,
      has_ai_api_key: aiCfg.configured,
      ai_api_key_preview: maskSecretToken(aiCfg.apiKey),
      ai_last_tested_ok: aiCfg.lastTestedOk,
    };
  };

  router.get('/settings', (_req, res) => {
    return res.json({ settings: serializePanelSettings() });
  });

  router.patch('/settings', (req, res) => {
    // General Tab
    if (req.body?.panel_name !== undefined) {
      const name = String(req.body.panel_name).trim().slice(0, 64);
      if (name.length < 2) return res.status(400).json({ error: 'Panel Name must be at least 2 characters.' });
      setPanelSetting('panel_name', name);
    }
    if (req.body?.panel_logo_url !== undefined) {
      const logoUrl = String(req.body.panel_logo_url).trim();
      if (!validateLogoUrl(logoUrl)) {
        return res.status(400).json({
          error:
            'Panel Icon must be an uploaded PNG, JPG, WebP, GIF, or ICO image (under 512 KB) or a valid https://, http://, or / URL.',
        });
      }
      setPanelSetting('panel_logo_url', logoUrl);
    }
    if (req.body?.default_theme !== undefined) {
      const validTheme = validateTheme(req.body.default_theme);
      if (!validTheme) return res.status(400).json({ error: 'Invalid default theme.' });
      setPanelSetting('default_theme', validTheme);
    }
    if (req.body?.registration_enabled !== undefined) {
      setPanelSetting('registration_enabled', req.body.registration_enabled ? 'true' : 'false');
    }

    // Mail / SMTP Tab
    if (req.body?.smtp_host !== undefined) {
      const smtpHost = String(req.body.smtp_host).trim();
      if (smtpHost && !validateFqdn(smtpHost)) return res.status(400).json({ error: 'Enter a valid SMTP hostname.' });
      setPanelSetting('smtp_host', smtpHost);
    }
    if (req.body?.smtp_port !== undefined) {
      const smtpPort = Number(req.body.smtp_port);
      if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
        return res.status(400).json({ error: 'SMTP port must be between 1 and 65535.' });
      }
      setPanelSetting('smtp_port', String(smtpPort));
    }
    if (req.body?.smtp_username !== undefined) {
      setPanelSetting('smtp_username', String(req.body.smtp_username).trim().slice(0, 120));
    }
    if (req.body?.clear_smtp_password === true) {
      setPanelSetting('smtp_password', '');
    } else if (typeof req.body?.smtp_password === 'string' && req.body.smtp_password.length > 0) {
      setPanelSetting('smtp_password', req.body.smtp_password);
    }
    if (req.body?.smtp_encryption !== undefined) {
      const enc = String(req.body.smtp_encryption).toLowerCase();
      setPanelSetting('smtp_encryption', enc === 'ssl' ? 'ssl' : enc === 'none' ? 'none' : 'tls');
    }
    if (req.body?.smtp_from_address !== undefined) {
      const addr = String(req.body.smtp_from_address).trim();
      if (addr) {
        const err = validateEmail(addr);
        if (err) return res.status(400).json({ error: `From address: ${err}` });
      }
      setPanelSetting('smtp_from_address', addr);
    }
    if (req.body?.smtp_from_name !== undefined) {
      setPanelSetting('smtp_from_name', String(req.body.smtp_from_name).trim().slice(0, 80));
    }

    // Advanced / Tunnels Tab
    if (req.body?.panel_domain !== undefined) {
      const panelDomain = String(req.body.panel_domain).trim().toLowerCase();
      if (!validateSubdomain(panelDomain)) {
        return res.status(400).json({ error: 'Enter a valid Panel custom domain (e.g. panel.tigercloud.in).' });
      }
      setPanelSetting('panel_domain', panelDomain);
    }
    if (req.body?.default_daemon_port !== undefined) {
      const dPort = Number(req.body.default_daemon_port);
      if (!validateDaemonPort(dPort)) {
        return res.status(400).json({ error: 'Default Daemon Port must be between 1020 and 65535.' });
      }
      setPanelSetting('default_daemon_port', String(dPort));
    }
    if (req.body?.tunnels_enabled !== undefined) {
      setPanelSetting('tunnels_enabled', req.body.tunnels_enabled ? 'true' : 'false');
    }

    if (req.body?.clear_cloudflared_token === true) {
      setPanelSetting('panel_cloudflared_token', '');
      runtime.panelCloudflared.stop();
    } else if (typeof req.body?.cloudflared_token === 'string' && req.body.cloudflared_token.trim().length > 0) {
      const nextToken = req.body.cloudflared_token.trim();
      if (!validateCloudflaredToken(nextToken)) {
        return res.status(400).json({ error: 'Invalid Cloudflared Tunnel token format.' });
      }
      setPanelSetting('panel_cloudflared_token', nextToken);
      runtime.panelCloudflared.start(nextToken);
    }

    // AI & SMP Builder Tab
    if (req.body?.ai_provider !== undefined) {
      const prov = String(req.body.ai_provider).trim().toLowerCase();
      setPanelSetting('ai_provider', prov === 'openai' ? 'openai' : 'gemini');
    }
    if (req.body?.ai_base_url !== undefined) {
      const check = validateExternalAiBaseUrl(String(req.body.ai_base_url));
      if (!check.valid) {
        return res.status(400).json({ error: check.error || 'Invalid AI Base URL.' });
      }
      setPanelSetting('ai_base_url', check.normalized || DEFAULT_OPENAI_BASE_URL);
    }
    if (req.body?.ai_model !== undefined) {
      const model = String(req.body.ai_model).trim().slice(0, 120);
      if (model && !/^[a-zA-Z0-9._:/-]+$/.test(model)) {
        return res.status(400).json({ error: 'Model name contains invalid characters.' });
      }
      setPanelSetting('ai_model', model);
    }
    if (req.body?.clear_ai_api_key === true) {
      setPanelSetting('ai_api_key', '');
      setPanelSetting('ai_enabled', 'false');
      setPanelSetting('ai_last_tested_ok', 'false');
    } else if (typeof req.body?.ai_api_key === 'string' && req.body.ai_api_key.trim().length > 0) {
      const nextKey = req.body.ai_api_key.trim();
      if (nextKey.length < 8 || nextKey.length > 512 || /[\r\n\0\s]/.test(nextKey)) {
        return res.status(400).json({ error: 'Invalid AI API Key format.' });
      }
      setPanelSetting('ai_api_key', nextKey);
      setPanelSetting('ai_last_tested_ok', 'false');
    }
    if (req.body?.ai_enabled !== undefined) {
      const wantEnabled = Boolean(req.body.ai_enabled);
      const storedKey = getPanelSetting('ai_api_key').trim();
      if (wantEnabled && !storedKey) {
        return res.status(400).json({ error: 'Save an AI API Key before enabling the AI SMP Builder.' });
      }
      setPanelSetting('ai_enabled', wantEnabled && storedKey.length > 0 ? 'true' : 'false');
    }

    return res.json({ settings: serializePanelSettings() });
  });

  router.post('/settings/ai/models', async (req, res) => {
    const provRaw = String(req.body?.ai_provider ?? (getPanelSetting('ai_provider') || 'gemini')).trim().toLowerCase();
    const provider: AiProviderType = provRaw === 'openai' ? 'openai' : 'gemini';

    const baseUrlRaw =
      req.body?.ai_base_url !== undefined
        ? String(req.body.ai_base_url)
        : getPanelSetting('ai_base_url') || DEFAULT_OPENAI_BASE_URL;
    const baseCheck = validateExternalAiBaseUrl(baseUrlRaw);
    if (!baseCheck.valid) {
      return res.status(400).json({ ok: false, error: baseCheck.error || 'Invalid AI Base URL.' });
    }
    const baseUrl = baseCheck.normalized || DEFAULT_OPENAI_BASE_URL;

    const submittedKey = typeof req.body?.ai_api_key === 'string' ? req.body.ai_api_key.trim() : '';
    const apiKey = submittedKey || getPanelSetting('ai_api_key').trim();
    if (!apiKey) {
      return res.status(400).json({ ok: false, error: 'Enter or save an AI API Key first to fetch models.' });
    }
    if (submittedKey && (submittedKey.length < 8 || submittedKey.length > 512 || /[\r\n\0\s]/.test(submittedKey))) {
      return res.status(400).json({ ok: false, error: 'Invalid AI API Key format.' });
    }

    try {
      const models = await fetchAvailableAiModels({ provider, apiKey, baseUrl });
      return res.json({
        ok: true,
        provider,
        models,
        count: models.length,
      });
    } catch (err: unknown) {
      return res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to fetch AI models from API key.',
      });
    }
  });

  router.post('/settings/ai/test', async (req, res) => {
    const provRaw = String(req.body?.ai_provider ?? (getPanelSetting('ai_provider') || 'gemini')).trim().toLowerCase();
    const provider: AiProviderType = provRaw === 'openai' ? 'openai' : 'gemini';

    const baseUrlRaw =
      req.body?.ai_base_url !== undefined
        ? String(req.body.ai_base_url)
        : getPanelSetting('ai_base_url') || DEFAULT_OPENAI_BASE_URL;
    const baseCheck = validateExternalAiBaseUrl(baseUrlRaw);
    if (!baseCheck.valid) {
      return res.status(400).json({ ok: false, error: baseCheck.error || 'Invalid AI Base URL.' });
    }
    const baseUrl = baseCheck.normalized || DEFAULT_OPENAI_BASE_URL;

    const rawModel =
      req.body?.ai_model !== undefined ? String(req.body.ai_model).trim() : getPanelSetting('ai_model').trim();
    const model = rawModel || (provider === 'openai' ? DEFAULT_OPENAI_MODEL : DEFAULT_GEMINI_MODEL);
    if (!/^[a-zA-Z0-9._:/-]{1,120}$/.test(model)) {
      return res.status(400).json({ ok: false, error: 'Model name contains invalid characters.' });
    }

    const submittedKey = typeof req.body?.ai_api_key === 'string' ? req.body.ai_api_key.trim() : '';
    const apiKey = submittedKey || getPanelSetting('ai_api_key').trim();
    if (!apiKey) {
      return res.status(400).json({ ok: false, error: 'Enter an AI API Key before saving and testing.' });
    }
    if (submittedKey && (submittedKey.length < 8 || submittedKey.length > 512 || /[\r\n\0\s]/.test(submittedKey))) {
      return res.status(400).json({ ok: false, error: 'Invalid AI API Key format.' });
    }

    setPanelSetting('ai_provider', provider);
    setPanelSetting('ai_model', model);
    setPanelSetting('ai_base_url', baseUrl);
    if (submittedKey) {
      setPanelSetting('ai_api_key', submittedKey);
    }

    try {
      const result = await testAiConnection({ provider, apiKey, model, baseUrl });
      const models = await fetchAvailableAiModels({ provider, apiKey, baseUrl }).catch(() => []);
      setPanelSetting('ai_last_tested_ok', 'true');
      const enableAfterTest = req.body?.ai_enabled === undefined ? true : Boolean(req.body.ai_enabled);
      setPanelSetting('ai_enabled', enableAfterTest ? 'true' : 'false');
      return res.json({
        ok: true,
        message: result.message,
        model: result.model,
        latencyMs: result.latencyMs,
        models,
        settings: serializePanelSettings(),
      });
    } catch (err: unknown) {
      setPanelSetting('ai_last_tested_ok', 'false');
      if (req.body?.ai_enabled === false) {
        setPanelSetting('ai_enabled', 'false');
      }
      const msg = err instanceof Error ? err.message : 'AI connection check failed.';
      return res.status(400).json({
        ok: false,
        error: msg,
        settings: serializePanelSettings(),
      });
    }
  });

  router.post('/settings/mail/test', async (req: AuthedRequest, res) => {
    const smtpHost = String(req.body?.smtp_host ?? getPanelSetting('smtp_host')).trim();
    const smtpPort = Number(req.body?.smtp_port ?? (Number(getPanelSetting('smtp_port')) || 587));
    const encryption = String(req.body?.smtp_encryption ?? (getPanelSetting('smtp_encryption') || 'tls')).toLowerCase();
    const recipient = String(req.body?.to ?? req.user?.email ?? '').trim();

    if (!smtpHost || !validateFqdn(smtpHost)) {
      return res.status(400).json({ error: 'Configure a valid SMTP host before testing.' });
    }
    if (smtpHost === '169.254.169.254' || smtpHost.startsWith('169.254.')) {
      return res.status(400).json({ error: 'SMTP host address is blocked.' });
    }
    if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
      return res.status(400).json({ error: 'Invalid SMTP port.' });
    }

    const startTime = Date.now();
    try {
      const banner = await new Promise<string>((resolve, reject) => {
        let settled = false;
        const finish = (err: Error | null, msg?: string) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          socket.destroy();
          if (err) reject(err);
          else resolve(msg || 'Connected');
        };

        const socket =
          encryption === 'ssl'
            ? tls.connect({ host: smtpHost, port: smtpPort, servername: smtpHost, rejectUnauthorized: false })
            : net.createConnection({ host: smtpHost, port: smtpPort });

        const timer = setTimeout(() => {
          finish(new Error(`Timed out connecting to ${smtpHost}:${smtpPort} after 4.5s.`));
        }, 4500);

        socket.on('error', (err) => finish(err));
        socket.once('data', (chunk) => {
          const line = chunk.toString('utf8').trim().split('\n')[0] || '220 Ready';
          socket.write('QUIT\r\n');
          finish(null, line);
        });
      });

      const latencyMs = Date.now() - startTime;
      return res.json({
        ok: true,
        message: `SMTP handshake succeeded with ${smtpHost}:${smtpPort} in ${latencyMs}ms (${banner.slice(0, 80)}). Ready to deliver to ${recipient}.`,
        latencyMs,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'SMTP connection failed.';
      return res.status(400).json({
        ok: false,
        error: `SMTP test failed for ${smtpHost}:${smtpPort}: ${msg}`,
      });
    }
  });

  router.post('/settings/cloudflared/restart', (_req, res) => {
    const cfToken = getPanelSetting('panel_cloudflared_token');
    if (!cfToken) {
      return res.status(400).json({ error: 'Save a Panel Cloudflared Tunnel token first.' });
    }
    runtime.panelCloudflared.stop();
    runtime.panelCloudflared.start(cfToken);
    return res.json({ settings: serializePanelSettings() });
  });

  router.post('/settings/cloudflared/stop', (_req, res) => {
    runtime.panelCloudflared.stop();
    return res.json({ settings: serializePanelSettings() });
  });

  return router;
}
