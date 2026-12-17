import fs from 'node:fs';
import { Router } from 'express';
import {
  AI_CONFIG_MISSING_ERROR,
  generateSmpBuildPlan,
  getStoredAiConfig,
  mergeServerPropertiesFile,
  writeVelocityConfigSummary,
} from '../aiBuilder';
import { db, getEggBySlugOrId, getServerFilesDir, ServerWithMeta } from '../db';
import { installPluginJar, installServerVersionJar, searchPlugins } from '../minecraftTools';
import type { AuthedRequest } from '../middleware';
import type { ServerRuntimeManager } from '../runtime';
import {
  buildStartupCommand,
  hasServerPermission,
  resolveSafeServerPath,
  SubuserPermission,
} from '../security';

export function createAiBuilderRouter(
  runtime: ServerRuntimeManager,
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

  // Safe non-secret status for logged-in server owners/users
  router.get('/status', auth.requireAuth, (_req: AuthedRequest, res) => {
    const cfg = getStoredAiConfig();
    return res.json({
      enabled: cfg.enabled,
      configured: cfg.configured,
      provider: cfg.provider,
      model: cfg.model,
    });
  });

  // Generate & execute AI SMP Build Plan with live NDJSON progress stream
  router.post('/build-smp', auth.requireAuth, async (req: AuthedRequest, res) => {
    const aiConfig = getStoredAiConfig();
    if (!aiConfig.enabled || !aiConfig.configured) {
      return res.status(403).json({ error: AI_CONFIG_MISSING_ERROR });
    }

    const serverId = Number(req.body?.serverId);
    if (!Number.isInteger(serverId) || serverId <= 0) {
      return res.status(400).json({ error: 'Valid serverId is required.' });
    }

    const prompt = String(req.body?.prompt ?? '').trim();
    if (prompt.length < 4) {
      return res.status(400).json({ error: 'Describe the server or SMP setup you want AI to build.' });
    }

    const previewOnly = Boolean(req.body?.previewOnly);

    // Reuse existing authorized server guard on req.params.id
    req.params.id = String(serverId);
    const srv = auth.getAuthorizedServer(req, res, 'files.write');
    if (!srv) return;

    if (
      !hasServerPermission(
        { id: req.user!.id, role: req.user!.role },
        srv.owner_id,
        srv.user_permissions ?? null,
        'startup.edit'
      )
    ) {
      return res.status(403).json({ error: 'Missing required permission: startup.edit.' });
    }

    res.status(200);
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const emit = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(JSON.stringify(payload) + '\n');
      }
    };

    try {
      emit({
        type: 'step',
        step: 'planning',
        status: 'running',
        message: 'Generating AI SMP build plan...',
      });

      const plan = await generateSmpBuildPlan({
        config: aiConfig,
        prompt,
        serverName: srv.name,
        memoryMb: srv.memory_mb,
        assignedPort: srv.port,
      });

      emit({ type: 'plan', plan });
      emit({
        type: 'step',
        step: 'planning',
        status: 'done',
        message: `AI plan ready: ${plan.software.toUpperCase()} ${plan.version} (${plan.plugins.length} plugin${
          plan.plugins.length === 1 ? '' : 's'
        }).`,
      });

      if (previewOnly) {
        emit({
          type: 'done',
          previewOnly: true,
          message: 'Build plan generated.',
          plan,
        });
        res.end();
        return;
      }

      emit({
        type: 'step',
        step: 'stop',
        status: 'running',
        message: 'Stopping server before applying build...',
      });
      runtime.triggerPowerAction(srv.id, 'stop');
      emit({
        type: 'step',
        step: 'stop',
        status: 'done',
        message: 'Server stopped cleanly.',
      });

      const serverDir = getServerFilesDir(srv.uuid);

      // 1. Download exact server.jar
      const softwareLabel =
        plan.software === 'velocity'
          ? 'Velocity'
          : plan.software === 'purpur'
            ? 'Purpur'
            : plan.software === 'vanilla'
              ? 'Vanilla'
              : 'Paper';

      emit({
        type: 'step',
        step: 'jar',
        status: 'running',
        message: `Downloading ${softwareLabel} ${plan.version}...`,
      });

      const installedJar = await installServerVersionJar({
        serverDir,
        software: plan.software,
        version: plan.version,
      });

      // Update server startup command & metadata in SQLite
      let envVars: Record<string, string> = {};
      try {
        envVars = JSON.parse(srv.env_vars_json || '{}') as Record<string, string>;
      } catch {
        envVars = {};
      }
      envVars.SERVER_JARFILE = installedJar.targetFile;
      envVars.MINECRAFT_VERSION = plan.version;
      envVars.STARTUP_FLAGS = plan.startupFlags;

      const eggDef = srv.egg_id ? getEggBySlugOrId(srv.egg_id) : getEggBySlugOrId(srv.egg);
      const nextStartup =
        plan.software === 'velocity'
          ? `java -Xms128M -Xmx${Math.max(256, Math.floor(srv.memory_mb))}M ${plan.startupFlags} -jar ${installedJar.targetFile}`
          : buildStartupCommand({
              egg: srv.egg === 'minecraft-velocity' ? 'minecraft-paper' : srv.egg,
              javaVersion: srv.java_version,
              memoryMb: srv.memory_mb,
              serverJar: installedJar.targetFile,
              startupFlags: plan.startupFlags,
              port: srv.port,
              template:
                srv.egg === 'minecraft-velocity' ? undefined : eggDef?.startup_command,
              envVars,
            });

      db.prepare(
        'UPDATE servers SET server_jar = ?, startup_flags = ?, startup_command = ?, env_vars_json = ? WHERE id = ?'
      ).run(
        installedJar.targetFile,
        plan.startupFlags,
        nextStartup,
        JSON.stringify(envVars),
        srv.id
      );

      emit({
        type: 'step',
        step: 'jar',
        status: 'done',
        message: `Installed ${installedJar.buildLabel} (${(installedJar.bytes / (1024 * 1024)).toFixed(2)} MB).`,
      });

      // 2. Search and install plugins into /plugins
      const installedPlugins: Array<{
        requested: string;
        filename: string;
        versionNumber: string;
        source: string;
      }> = [];
      const failedPlugins: Array<{ requested: string; reason: string }> = [];

      const preferredLoaders =
        plan.software === 'velocity' ? ['velocity'] : ['paper', 'purpur', 'spigot', 'bukkit'];

      for (const pluginName of plan.plugins) {
        emit({
          type: 'step',
          step: 'plugin',
          plugin: pluginName,
          status: 'running',
          message: `Installing ${pluginName}...`,
        });

        try {
          const mcFilter = plan.software === 'velocity' ? undefined : plan.version;
          let hits = await searchPlugins({
            source: 'modrinth',
            query: pluginName,
            mcVersion: mcFilter,
            limit: 8,
          });
          if (hits.length === 0 && mcFilter) {
            hits = await searchPlugins({
              source: 'modrinth',
              query: pluginName,
              limit: 8,
            });
          }
          if (hits.length === 0) {
            hits = await searchPlugins({
              source: 'hangar',
              query: pluginName,
              limit: 6,
            });
          }

          if (hits.length === 0) {
            throw new Error('No matching plugin found on Modrinth or Hangar.');
          }

          const needle = pluginName.toLowerCase().replace(/[^a-z0-9]/g, '');
          const chosen =
            hits.find(
              (h) =>
                h.name.toLowerCase().replace(/[^a-z0-9]/g, '') === needle ||
                h.slug.toLowerCase().replace(/[^a-z0-9]/g, '') === needle
            ) ?? hits[0];

          const dl = await installPluginJar({
            serverDir,
            source: chosen.source,
            projectId: chosen.id,
            slug: chosen.slug,
            mcVersion: mcFilter,
            preferredLoaders,
          });

          installedPlugins.push({
            requested: pluginName,
            filename: dl.filename,
            versionNumber: dl.versionNumber,
            source: chosen.source,
          });

          emit({
            type: 'step',
            step: 'plugin',
            plugin: pluginName,
            status: 'done',
            filename: dl.filename,
            message: `Installed ${pluginName} -> ${dl.filename} (${dl.versionNumber}).`,
          });
        } catch (err: unknown) {
          const reason = err instanceof Error ? err.message : 'Download failed';
          failedPlugins.push({ requested: pluginName, reason });
          emit({
            type: 'step',
            step: 'plugin',
            plugin: pluginName,
            status: 'warn',
            message: `Skipped ${pluginName}: ${reason}`,
          });
        }
      }

      // 3. Write eula.txt & server.properties (and velocity.toml for Velocity)
      emit({
        type: 'step',
        step: 'config',
        status: 'running',
        message:
          plan.software === 'velocity'
            ? 'Configuring eula.txt & velocity.toml...'
            : 'Configuring server.properties & eula.txt...',
      });

      const eulaPath = resolveSafeServerPath(serverDir, 'eula.txt');
      fs.writeFileSync(
        eulaPath,
        '# By changing the setting below to TRUE you are indicating your agreement to Mojang EULA (https://aka.ms/MinecraftEULA).\neula=true\n',
        'utf8'
      );

      if (plan.software === 'velocity') {
        writeVelocityConfigSummary(serverDir, plan.serverProperties, srv.port);
      } else {
        mergeServerPropertiesFile(serverDir, plan.serverProperties, srv.port);
      }

      emit({
        type: 'step',
        step: 'config',
        status: 'done',
        message:
          plan.software === 'velocity'
            ? 'Configured velocity.toml & forwarding.secret.'
            : 'Configured server.properties & eula.txt.',
      });

      runtime.appendLog(
        srv.id,
        'system',
        `[AI SMP Builder] Built ${installedJar.buildLabel} with ${installedPlugins.length} plugin(s) installed${
          failedPlugins.length ? ` (${failedPlugins.length} skipped)` : ''
        }.`
      );

      emit({
        type: 'done',
        message: 'Done! Your server is built and ready to start.',
        plan,
        installedJar,
        installedPlugins,
        failedPlugins,
      });
      res.end();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'AI SMP build failed.';
      emit({ type: 'error', message: msg });
      res.end();
    }
  });

  return router;
}
