import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { Router } from 'express';
import fs from 'node:fs';
import {
  db,
  DbEgg,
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
import {
  buildStartupCommand,
  canDeleteUser,
  canModifyUserRole,
  computeJoinAddress,
  computeNodeEndpointUrl,
  DEFAULT_DAEMON_PORT,
  maskSecretToken,
  parsePortRange,
  UserRole,
  validateCloudflaredToken,
  validateDaemonPort,
  validateFqdn,
  validatePassword,
  validatePort,
  validateSubdomain,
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

    res.json({
      usersCount,
      locationsCount,
      nodesCount: nodes.length,
      onlineNodes,
      nestsCount,
      eggsCount,
      serversCount: servers.length,
      onlineServers,
      suspendedServers,
      totalRamMb,
      allocatedRamMb,
      totalDiskMb,
      allocatedDiskMb,
      engine: runtime.getEngineInfo(),
      panelVersion: 'TigerCloud Panel v2.1.0',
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
        `SELECT l.*, COUNT(n.id) AS node_count
         FROM locations l
         LEFT JOIN nodes n ON n.location_id = l.id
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
      subdomain,
      daemon_port: daemonPort,
      endpoint_url: computeNodeEndpointUrl(node.scheme, subdomain, node.fqdn, daemonPort),
      has_cloudflared_token: rawCf.length > 0,
      cloudflared_token_preview: maskSecretToken(rawCf),
      localDaemonActive: runtime.getLocalDaemonNodeId() === node.id,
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

    res.json({ nodes: rows.map(serializeAdminNode) });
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
      const daemonPort = Number(req.body?.daemon_port ?? DEFAULT_DAEMON_PORT);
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
        return res.status(400).json({ error: 'Daemon port must be 1020 (default) or 1024–65535, and SFTP port must be 1024–65535.' });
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
    if (runtime.getLocalDaemonNodeId() === id || !Number.isInteger(id)) {
      await runtime.stopLocalDaemon();
    }
    const node = db.prepare('SELECT * FROM nodes WHERE id = ?').get(id) as (DbNode & Record<string, unknown>) | undefined;
    return res.json({
      ok: true,
      node: node ? serializeAdminNode(node) : null,
    });
  });

  router.delete('/nodes/:id', async (req, res) => {
    const id = Number(req.params.id);
    const assigned = db.prepare('SELECT COUNT(*) as c FROM servers WHERE node_id = ?').get(id) as { c: number };
    if (assigned.c > 0) {
      return res.status(409).json({ error: `Cannot delete node while ${assigned.c} server(s) are hosted on it.` });
    }
    if (runtime.getLocalDaemonNodeId() === id) {
      await runtime.stopLocalDaemon();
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
          docker_images: JSON.parse(e.docker_images_json || '[]'),
          variables: JSON.parse(e.variables_json || '[]'),
          config_files: JSON.parse(e.config_files_json || '{}'),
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
    const variables = Array.isArray(req.body?.variables) ? req.body.variables : [];

    if (!Number.isInteger(nestId) || name.length < 2 || !dockerImage || !startupCommand) {
      return res.status(400).json({ error: 'Nest, Egg name, Docker image, and startup command are required.' });
    }

    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${crypto.randomBytes(2).toString('hex')}`;
    const info = db
      .prepare(
        `INSERT INTO eggs (
          nest_id, uuid, slug, name, description, docker_image, docker_images_json,
          startup_command, variables_json, default_port, default_memory_mb, default_cpu_percent, default_disk_mb
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
    const dockerImage = String(req.body?.docker_image ?? existing.docker_image).trim();
    const startupCommand = String(req.body?.startup_command ?? existing.startup_command).trim();
    const variablesJson = Array.isArray(req.body?.variables)
      ? JSON.stringify(req.body.variables)
      : existing.variables_json;
    const configFilesJson =
      req.body?.config_files && typeof req.body.config_files === 'object'
        ? JSON.stringify(req.body.config_files)
        : existing.config_files_json;

    db.prepare(
      `UPDATE eggs SET name = ?, description = ?, docker_image = ?, startup_command = ?, variables_json = ?, config_files_json = ?
       WHERE id = ?`
    ).run(name, description, dockerImage, startupCommand, variablesJson, configFilesJson, id);

    return res.json({ egg: db.prepare('SELECT * FROM eggs WHERE id = ?').get(id) });
  });

  router.get('/eggs/:id/export', (req, res) => {
    const id = Number(req.params.id);
    const egg = db.prepare('SELECT * FROM eggs WHERE id = ?').get(id) as DbEgg | undefined;
    if (!egg) return res.status(404).json({ error: 'Egg not found.' });

    const dockerImages = JSON.parse(egg.docker_images_json || '[]') as string[];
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
        logs: '{}',
        stop: 'stop',
      },
      variables: JSON.parse(egg.variables_json || '[]'),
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
    const configFiles =
      parsed.config && typeof parsed.config === 'object' && (parsed.config as Record<string, unknown>).files
        ? String((parsed.config as Record<string, unknown>).files)
        : '{}';

    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${crypto.randomBytes(2).toString('hex')}`;
    const info = db
      .prepare(
        `INSERT INTO eggs (
          nest_id, uuid, slug, name, description, author, docker_image, docker_images_json,
          startup_command, config_files_json, variables_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
        configFiles,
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
      const vars = JSON.parse(eggDef.variables_json || '[]') as Array<{ env_variable: string; default_value: string }>;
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

    const newIp = freeAlloc?.ip ?? `198.51.100.${20 + targetNodeId * 5}`;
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

  // =========================================================================
  // 6. USERS MANAGEMENT (Roles, Reset Password, Delete)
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
  // 7. PANEL SETTINGS & PANEL CLOUDFLARED TUNNEL
  // =========================================================================

  const serializePanelSettings = () => {
    const cfToken = getPanelSetting('panel_cloudflared_token');
    const panelDomain = getPanelSetting('panel_domain');
    return {
      panel_domain: panelDomain,
      has_cloudflared_token: cfToken.length > 0,
      cloudflared_token_preview: maskSecretToken(cfToken),
      cloudflared: runtime.panelCloudflared.getStatus(),
    };
  };

  router.get('/settings', (_req, res) => {
    return res.json({ settings: serializePanelSettings() });
  });

  router.patch('/settings', (req, res) => {
    const panelDomain =
      req.body?.panel_domain !== undefined
        ? String(req.body.panel_domain).trim().toLowerCase()
        : getPanelSetting('panel_domain');

    if (!validateSubdomain(panelDomain)) {
      return res.status(400).json({ error: 'Enter a valid Panel custom domain (e.g. panel.tigercloud.in).' });
    }

    setPanelSetting('panel_domain', panelDomain);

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

    return res.json({ settings: serializePanelSettings() });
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
