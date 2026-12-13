import { Router } from 'express';
import { db, getServerFilesDir, ServerWithMeta } from '../db';
import {
  deleteInstalledPlugin,
  fetchAvailableVersions,
  installPluginJar,
  installServerVersionJar,
  listInstalledPlugins,
  MinecraftSoftware,
  PluginSource,
  searchPlugins,
} from '../minecraftTools';
import type { AuthedRequest } from '../middleware';
import type { ServerRuntimeManager } from '../runtime';
import { buildStartupCommand, SubuserPermission } from '../security';
import type { TunnelManager, TunnelProvider } from '../tunnels';

export function createMinecraftToolsRouter(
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
  // REAL MINECRAFT SERVER QUERY (minecraft-server-util)
  // =========================================================================

  router.get('/servers/:id/query', auth.requireAuth, async (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'console.read');
    if (!srv) return;
    try {
      const result = await runtime.queryMinecraftServer(srv);
      return res.json({ query: result });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Query failed.' });
    }
  });

  // =========================================================================
  // VERSION CHANGER (PaperMC, Purpur, Mojang Vanilla)
  // =========================================================================

  router.get('/servers/:id/versions', auth.requireAuth, async (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'files.read');
    if (!srv) return;

    const rawSoftware = String(req.query.software ?? 'paper').toLowerCase();
    const software: MinecraftSoftware =
      rawSoftware === 'purpur' ? 'purpur' : rawSoftware === 'vanilla' ? 'vanilla' : 'paper';

    try {
      const catalog = await fetchAvailableVersions(software);
      return res.json(catalog);
    } catch (err: unknown) {
      return res.status(502).json({
        error: `Failed to fetch ${software} versions from official API: ${
          err instanceof Error ? err.message : 'upstream unreachable'
        }`,
      });
    }
  });

  router.post('/servers/:id/versions/install', auth.requireAuth, async (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'files.write');
    if (!srv) return;

    const rawSoftware = String(req.body?.software ?? 'paper').toLowerCase();
    const software: MinecraftSoftware =
      rawSoftware === 'purpur' ? 'purpur' : rawSoftware === 'vanilla' ? 'vanilla' : 'paper';
    const version = String(req.body?.version ?? '').trim();
    const wipeExisting = Boolean(req.body?.wipeExisting);

    if (!version) {
      return res.status(400).json({ error: 'Select a Minecraft version to install.' });
    }

    try {
      // Stop running container before replacing server.jar
      runtime.triggerPowerAction(srv.id, 'stop');

      const serverDir = getServerFilesDir(srv.uuid);
      const installed = await installServerVersionJar({
        serverDir,
        software,
        version,
        wipeExisting,
      });

      // Ensure startup command points to server.jar
      const envVars = JSON.parse(srv.env_vars_json || '{}') as Record<string, string>;
      envVars.SERVER_JARFILE = installed.targetFile;
      const nextStartup = buildStartupCommand({
        egg: srv.egg,
        javaVersion: srv.java_version,
        memoryMb: srv.memory_mb,
        serverJar: installed.targetFile,
        startupFlags: srv.startup_flags,
        port: srv.port,
        envVars,
      });

      db.prepare(
        'UPDATE servers SET server_jar = ?, startup_command = ?, env_vars_json = ? WHERE id = ?'
      ).run(installed.targetFile, nextStartup, JSON.stringify(envVars), srv.id);

      runtime.appendLog(
        srv.id,
        'system',
        `[Version Changer] Installed ${installed.buildLabel} (${(installed.bytes / (1024 * 1024)).toFixed(
          2
        )} MB) to ${installed.targetFile} (SHA-256: ${installed.sha256.slice(0, 12)}…).`
      );

      return res.json({ installed });
    } catch (err: unknown) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to install server JAR.',
      });
    }
  });

  // =========================================================================
  // PLUGIN INSTALLER (Modrinth & Hangar Official APIs)
  // =========================================================================

  router.get('/servers/:id/plugins/search', auth.requireAuth, async (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'files.read');
    if (!srv) return;

    const source: PluginSource = String(req.query.source ?? 'modrinth').toLowerCase() === 'hangar' ? 'hangar' : 'modrinth';
    const query = String(req.query.q ?? '').trim();
    const mcVersion = String(req.query.mcVersion ?? '').trim() || undefined;

    try {
      const results = await searchPlugins({ source, query, mcVersion });
      return res.json({ source, results });
    } catch (err: unknown) {
      return res.status(502).json({
        error: `Failed to query ${source} API: ${err instanceof Error ? err.message : 'upstream error'}`,
      });
    }
  });

  router.get('/servers/:id/plugins/installed', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'files.read');
    if (!srv) return;
    const plugins = listInstalledPlugins(getServerFilesDir(srv.uuid));
    return res.json({ plugins });
  });

  router.post('/servers/:id/plugins/install', auth.requireAuth, async (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'files.write');
    if (!srv) return;

    const source: PluginSource = String(req.body?.source ?? 'modrinth').toLowerCase() === 'hangar' ? 'hangar' : 'modrinth';
    const projectId = String(req.body?.projectId ?? '').trim();
    const slug = String(req.body?.slug ?? '').trim() || undefined;
    const mcVersion = String(req.body?.mcVersion ?? '').trim() || undefined;

    if (!projectId) {
      return res.status(400).json({ error: 'Plugin projectId is required.' });
    }

    try {
      const installed = await installPluginJar({
        serverDir: getServerFilesDir(srv.uuid),
        source,
        projectId,
        slug,
        mcVersion,
      });

      runtime.appendLog(
        srv.id,
        'system',
        `[Plugin Installer] Downloaded ${installed.filename} (v${installed.versionNumber}, ${(
          installed.bytes / 1024
        ).toFixed(1)} KB) from ${source} into /plugins/.`
      );

      return res.status(201).json({ installed });
    } catch (err: unknown) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'Plugin installation failed.',
      });
    }
  });

  router.delete('/servers/:id/plugins/:filename', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'files.write');
    if (!srv) return;

    try {
      const deleted = deleteInstalledPlugin(getServerFilesDir(srv.uuid), String(req.params.filename ?? ''));
      runtime.appendLog(srv.id, 'system', `[Plugin Installer] Removed plugin /plugins/${deleted}.`);
      return res.json({ deleted });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to delete plugin.' });
    }
  });

  // =========================================================================
  // TUNNEL MANAGER (Playit.gg & Pinggy.io)
  // =========================================================================

  router.get('/servers/:id/tunnels', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'network.manage');
    if (!srv) return;
    return res.json({ tunnel: tunnels.getTunnelStatus(srv.id) });
  });

  router.post('/servers/:id/tunnels/start', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'network.manage');
    if (!srv) return;

    const rawProvider = String(req.body?.provider ?? '').toLowerCase();
    if (rawProvider !== 'playit' && rawProvider !== 'pinggy') {
      return res.status(400).json({ error: 'Provider must be "playit" or "pinggy".' });
    }
    const provider: TunnelProvider = rawProvider;
    const authToken = String(req.body?.authToken ?? '').trim();

    try {
      const tunnel = tunnels.startTunnel({
        serverId: srv.id,
        port: srv.port,
        provider,
        authToken,
        onLog: (line) => runtime.appendLog(srv.id, 'system', line),
      });
      return res.json({ tunnel });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to start tunnel.' });
    }
  });

  router.post('/servers/:id/tunnels/stop', auth.requireAuth, (req: AuthedRequest, res) => {
    const srv = auth.getAuthorizedServer(req, res, 'network.manage');
    if (!srv) return;
    tunnels.stopTunnel(srv.id);
    runtime.appendLog(srv.id, 'system', '[Tunnel] Tunnel stopped by user.');
    return res.json({ tunnel: tunnels.getTunnelStatus(srv.id) });
  });

  return router;
}
