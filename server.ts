import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { startDaemonAgent } from './server/daemon';
import { createAuthMiddleware } from './server/middleware';
import { createAdminRouter } from './server/routes/admin';
import { createAuthAndAccountRouter } from './server/routes/authAndAccount';
import { createClientServersRouter } from './server/routes/clientServers';
import { createMinecraftToolsRouter } from './server/routes/minecraftTools';
import { ServerRuntimeManager } from './server/runtime';
import { TunnelManager } from './server/tunnels';

const MODE = String(process.env.MODE || 'panel').trim().toLowerCase();
const PORT = Number(process.env.PORT) || 3000;
const JWT_SECRET =
  process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
    ? process.env.JWT_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

async function startPanelServer() {
  const app = express();
  app.set('trust proxy', 1);
  // Allow base64 file uploads up to 15 MB
  app.use(express.json({ limit: '15mb' }));

  const runtime = new ServerRuntimeManager(JWT_SECRET);
  const tunnels = new TunnelManager();
  const auth = createAuthMiddleware(JWT_SECRET);

  app.use('/api', createAuthAndAccountRouter(runtime, auth));
  app.use('/api', createClientServersRouter(runtime, tunnels, auth));
  app.use('/api', createMinecraftToolsRouter(runtime, tunnels, auth));
  app.use('/api/admin', createAdminRouter(runtime, tunnels, auth));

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
    console.log(
      `[TigerCloud Panel] Mode=${MODE} listening on http://0.0.0.0:${PORT} (Engine: ${runtime.getEngineInfo().mode})`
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
