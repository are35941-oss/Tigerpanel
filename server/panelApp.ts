import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { DATA_ROOT } from './db';
import { createAuthMiddleware } from './middleware';
import { createAdminRouter } from './routes/admin';
import { createAiBuilderRouter } from './routes/aiBuilder';
import { createAuthAndAccountRouter } from './routes/authAndAccount';
import { createClientServersRouter } from './routes/clientServers';
import { createMinecraftToolsRouter } from './routes/minecraftTools';
import { ServerRuntimeManager } from './runtime';
import { TunnelManager } from './tunnels';

export function resolveJwtSecret(): string {
  const fromEnv = process.env.JWT_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 16) {
    return fromEnv;
  }
  const secretFile = path.join(DATA_ROOT, '.jwt_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const saved = fs.readFileSync(secretFile, 'utf8').trim();
      if (saved.length >= 32) return saved;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(path.dirname(secretFile), { recursive: true });
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

export interface PanelStartOptions {
  mode: string;
  port: number;
  appRoot: string;
  isCompiledBundle: boolean;
}

export async function startPanelServer({ mode, port, appRoot, isCompiledBundle }: PanelStartOptions) {
  const host = '0.0.0.0';
  const jwtSecret = resolveJwtSecret();

  const app = express();
  app.set('trust proxy', 1);
  // Allow base64 file uploads up to 15 MB
  app.use(express.json({ limit: '15mb' }));

  const runtime = new ServerRuntimeManager(jwtSecret, appRoot);
  const tunnels = new TunnelManager();
  const auth = createAuthMiddleware(jwtSecret);

  app.get('/api/health', (_req, res) => {
    try {
      const engine = runtime.getEngineInfo();
      res.status(200).json({
        status: 'ok',
        mode,
        port,
        engine: engine.mode,
        dockerAvailable: engine.dockerAvailable,
        connectedNodes: engine.connectedNodes,
        uptimeSec: Math.floor(process.uptime()),
      });
    } catch {
      res.status(200).json({
        status: 'ok',
        mode,
        port,
        engine: 'offline',
        dockerAvailable: false,
        connectedNodes: 0,
        uptimeSec: Math.floor(process.uptime()),
      });
    }
  });

  app.use('/api', createAuthAndAccountRouter(runtime, auth));
  app.use('/api', createClientServersRouter(runtime, tunnels, auth));
  app.use('/api', createMinecraftToolsRouter(runtime, tunnels, auth));
  app.use('/api/ai', createAiBuilderRouter(runtime, auth));
  app.use('/api/admin', createAdminRouter(runtime, tunnels, auth));

  // Unmatched API endpoints return JSON 404 instead of SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const isProd = process.env.NODE_ENV === 'production' || isCompiledBundle;
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = fs.existsSync(path.resolve(appRoot, 'dist', 'index.html'))
      ? path.resolve(appRoot, 'dist')
      : path.resolve(process.cwd(), 'dist');
    const indexHtml = path.join(distDir, 'index.html');

    app.use(express.static(distDir, { index: 'index.html' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        return next();
      }
      if (fs.existsSync(indexHtml)) {
        return res.sendFile(indexHtml);
      }
      return res
        .status(503)
        .send('TigerCloud Panel frontend build missing (dist/index.html). Run: npm run build');
    });
  }

  // Catch malformed JSON payloads or unexpected route errors cleanly so connections never drop empty
  app.use(
    (
      err: Error & { status?: number; type?: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (res.headersSent) return;
      const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
      const message =
        err?.type === 'entity.parse.failed'
          ? 'Malformed JSON request body.'
          : status >= 500
            ? 'Internal server error.'
            : err?.message || 'Request failed.';
      res.status(status).json({ error: message });
    }
  );

  const httpServer = http.createServer(app);
  runtime.attachWebSocket(httpServer);

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `[TigerCloud Panel] ERROR: Port ${port} is already in use (EADDRINUSE). Stop the conflicting process or change PORT in .env.`
      );
      process.exit(1);
      return;
    }
    console.error(`[TigerCloud Panel] HTTP server error on ${host}:${port}:`, err);
  });

  httpServer.listen(port, host, () => {
    console.log(
      `[TigerCloud Panel] Mode=${mode} listening on http://${host}:${port} (Engine: ${runtime.getEngineInfo().mode})`
    );
    runtime.setPanelListenPort(port);
    runtime
      .bootstrapLocalNodeOnStartup(mode)
      .catch((err) => {
        console.warn('[TigerCloud Panel] Local node bootstrap warning:', err);
      });
  });

  const handleShutdown = () => {
    tunnels.shutdown();
    runtime.shutdown();
    httpServer.close(() => process.exit(0));
    httpServer.closeAllConnections?.();
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGTERM', handleShutdown);
  process.on('SIGINT', handleShutdown);
}
