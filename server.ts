import dotenv from 'dotenv';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { startDaemonAgent } from './server/daemon';
import { DATA_ROOT } from './server/db';
import { createAuthMiddleware } from './server/middleware';
import { createAdminRouter } from './server/routes/admin';
import { createAuthAndAccountRouter } from './server/routes/authAndAccount';
import { createClientServersRouter } from './server/routes/clientServers';
import { createMinecraftToolsRouter } from './server/routes/minecraftTools';
import { ServerRuntimeManager } from './server/runtime';
import { TunnelManager } from './server/tunnels';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from current working directory and app root before reading PORT/MODE
dotenv.config();
const appRootEnv = path.resolve(__dirname, '.env');
if (fs.existsSync(appRootEnv)) {
  dotenv.config({ path: appRootEnv, override: false });
}

function resolveJwtSecret(): string {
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

const MODE = String(process.env.MODE || 'panel').trim().toLowerCase();
const parsedPort = Number.parseInt(String(process.env.PORT ?? '3000').trim(), 10);
const PORT = Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535 ? parsedPort : 3000;
const HOST = '0.0.0.0';
const JWT_SECRET = resolveJwtSecret();

async function startPanelServer() {
  const app = express();
  app.set('trust proxy', 1);
  // Allow base64 file uploads up to 15 MB
  app.use(express.json({ limit: '15mb' }));

  const runtime = new ServerRuntimeManager(JWT_SECRET);
  const tunnels = new TunnelManager();
  const auth = createAuthMiddleware(JWT_SECRET);

  app.get('/api/health', (_req, res) => {
    const engine = runtime.getEngineInfo();
    res.json({
      status: 'ok',
      mode: MODE,
      port: PORT,
      engine: engine.mode,
      dockerAvailable: engine.dockerAvailable,
      connectedNodes: engine.connectedNodes,
      uptimeSec: Math.floor(process.uptime()),
    });
  });

  app.use('/api', createAuthAndAccountRouter(runtime, auth));
  app.use('/api', createClientServersRouter(runtime, tunnels, auth));
  app.use('/api', createMinecraftToolsRouter(runtime, tunnels, auth));
  app.use('/api/admin', createAdminRouter(runtime, tunnels, auth));

  // Unmatched API endpoints return JSON 404 instead of SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = fs.existsSync(path.resolve(__dirname, 'dist', 'index.html'))
      ? path.resolve(__dirname, 'dist')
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

  httpServer.listen(PORT, HOST, () => {
    console.log(
      `[TigerCloud Panel] Mode=${MODE} listening on http://${HOST}:${PORT} (Engine: ${runtime.getEngineInfo().mode})`
    );
    runtime.setPanelListenPort(PORT);
    runtime
      .bootstrapLocalNodeOnStartup(MODE)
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

async function main() {
  if (MODE === 'daemon') {
    await startDaemonAgent();
    return;
  }
  await startPanelServer();
}

main().catch((err) => {
  console.error(`[TigerCloud ${MODE.toUpperCase()}] Fatal startup error:`, err);
  process.exit(1);
});
