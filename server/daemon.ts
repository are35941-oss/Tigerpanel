import Docker from 'dockerode';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import WebSocket, { WebSocketServer } from 'ws';
import { calculateDirectorySizeBytes } from './archive';
import { CloudflaredManager } from './cloudflared';
import { DEFAULT_DAEMON_PORT, resolveSafeServerPath, safeTokenEqual, sanitizeNodeSlug } from './security';
import { getHostHardwareSpecs } from './systemSpecs';

export interface DaemonConfig {
  panelUrl: string;
  nodeToken: string;
  nodeSlug: string;
  daemonPort: number;
  volumesDir: string;
  dockerSocket: string;
  cloudflaredToken: string;
}

export interface DaemonAgentHandle {
  port: number;
  nodeSlug: string;
  nodeToken: string;
  stop: () => Promise<void>;
}

interface ManagedContainer {
  serverId: number;
  uuid: string;
  containerId: string;
  stream?: NodeJS.ReadWriteStream;
  memoryLimitMb: number;
  cpuLimitPct: number;
  diskLimitMb: number;
  lastNet?: { ts: number; rx: number; tx: number };
}

function loadDaemonConfig(overrides?: Partial<DaemonConfig>): DaemonConfig {
  const initialSlug = sanitizeNodeSlug(overrides?.nodeSlug ?? process.env.NODE_SLUG, 'node-1');

  // Automatically load isolated per-node .env (saved by setup.sh --daemon --name=<slug>) without any manual config.yml
  const envCandidates = overrides?.panelUrl && overrides?.nodeToken
    ? []
    : ([
        process.env.DAEMON_ENV_FILE,
        `/opt/tigercloud/nodes/${initialSlug}.env`,
        path.resolve(process.cwd(), 'data', 'nodes', `${initialSlug}.env`),
        path.resolve(process.cwd(), '.env.daemon'),
        path.resolve(process.cwd(), '.env'),
        '/opt/tigercloud/.env',
        '/etc/tigercloud/.env.daemon',
      ].filter(Boolean) as string[]);

  let envCfg: Record<string, string> = {};
  for (const candidate of envCandidates) {
    if (fs.existsSync(candidate)) {
      try {
        envCfg = { ...envCfg, ...dotenv.parse(fs.readFileSync(candidate, 'utf8')) };
        console.log(`[TigerCloud Daemon] Loaded config from ${candidate}`);
        break;
      } catch (err) {
        console.error(`[TigerCloud Daemon] Failed to parse ${candidate}:`, err);
      }
    }
  }

  const nodeSlug = sanitizeNodeSlug(overrides?.nodeSlug ?? process.env.NODE_SLUG ?? envCfg.NODE_SLUG, initialSlug);
  const panelUrl = String(overrides?.panelUrl ?? process.env.PANEL_URL ?? envCfg.PANEL_URL ?? '')
    .trim()
    .replace(/\/+$/, '');
  const nodeToken = String(overrides?.nodeToken ?? process.env.NODE_TOKEN ?? envCfg.NODE_TOKEN ?? '').trim();
  const parsedPort = Number(overrides?.daemonPort ?? process.env.DAEMON_PORT ?? envCfg.DAEMON_PORT ?? DEFAULT_DAEMON_PORT);
  const daemonPort =
    Number.isInteger(parsedPort) && parsedPort >= DEFAULT_DAEMON_PORT && parsedPort <= 65535
      ? parsedPort
      : DEFAULT_DAEMON_PORT;
  const volumesDir = String(
    overrides?.volumesDir ??
      process.env.VOLUMES_DIR ??
      envCfg.VOLUMES_DIR ??
      `/var/lib/tigercloud/volumes/${nodeSlug}`
  );
  const dockerSocket = String(
    overrides?.dockerSocket ?? process.env.DOCKER_SOCKET ?? envCfg.DOCKER_SOCKET ?? '/var/run/docker.sock'
  );
  const cloudflaredToken = String(
    overrides?.cloudflaredToken ?? process.env.CLOUDFLARED_TOKEN ?? envCfg.CLOUDFLARED_TOKEN ?? ''
  ).trim();

  if (!panelUrl || !nodeToken) {
    throw new Error(
      'TigerCloud Daemon requires PANEL_URL and NODE_TOKEN. Run: bash setup.sh --daemon --panel="https://YOUR_PANEL_URL" --token="tc_node_..." --port="1020" --name="node-1"'
    );
  }

  return { panelUrl, nodeToken, nodeSlug, daemonPort, volumesDir, dockerSocket, cloudflaredToken };
}

function listenWithAutoIncrement(
  server: http.Server,
  startPort: number,
  maxAttempts = 50
): Promise<{ boundPort: number | null; error?: string }> {
  return new Promise((resolve) => {
    let currentPort = startPort;
    let attempts = 0;

    const cleanup = () => {
      server.removeListener('error', onError);
      server.removeListener('listening', onListening);
    };

    const onListening = () => {
      cleanup();
      resolve({ boundPort: currentPort });
    };

    const onError = (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE' && attempts < maxAttempts && currentPort < 65535) {
        attempts += 1;
        const prevPort = currentPort;
        currentPort += 1;
        console.warn(
          `[TigerCloud Daemon] Port ${prevPort} already in use — auto-incrementing Daemon listener to Port ${currentPort}...`
        );
        server.listen(currentPort, '0.0.0.0');
        return;
      }
      cleanup();
      resolve({ boundPort: null, error: err.code || err.message });
    };

    server.on('error', onError);
    server.on('listening', onListening);
    server.listen(currentPort, '0.0.0.0');
  });
}

export async function startDaemonAgent(overrides?: Partial<DaemonConfig>): Promise<DaemonAgentHandle> {
  const config = loadDaemonConfig(overrides);
  try {
    fs.mkdirSync(config.volumesDir, { recursive: true });
  } catch {
    config.volumesDir = path.resolve(process.cwd(), 'data', 'volumes', config.nodeSlug);
    fs.mkdirSync(config.volumesDir, { recursive: true });
  }

  let docker: Docker | null = null;
  let dockerAvailable = false;
  let dockerVersion = '';

  try {
    if (fs.existsSync(config.dockerSocket)) {
      const client = new Docker({ socketPath: config.dockerSocket });
      await client.ping();
      const ver = await client.version().catch(() => ({ Version: 'live' }));
      docker = client;
      dockerAvailable = true;
      dockerVersion = String(ver.Version || 'live');
      console.log(`[TigerCloud Daemon:${config.nodeSlug}] Docker Engine connected (v${dockerVersion})`);
    } else {
      console.warn(`[TigerCloud Daemon:${config.nodeSlug}] Docker socket not found at ${config.dockerSocket}`);
    }
  } catch (err) {
    console.warn(`[TigerCloud Daemon:${config.nodeSlug}] Docker Engine unreachable:`, err);
  }

  const managed = new Map<number, ManagedContainer>();
  let ws: WebSocket | null = null;
  let stopped = false;
  let reconnectTimer: NodeJS.Timeout | null = null;
  let reconnectAttempt = 0;
  let isAlive = false;

  const sendToPanel = (payload: Record<string, unknown>) => {
    if (!stopped && ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(payload));
      } catch {
        // Ignore transient write errors on closing WebSocket
      }
    }
  };

  const cloudflared = new CloudflaredManager('Daemon', (cfStatus) => {
    sendToPanel({
      type: 'cloudflared_status',
      cloudflared: {
        active: cfStatus.active,
        status: cfStatus.status,
        binaryInstalled: cfStatus.binaryInstalled,
        errorMessage: cfStatus.errorMessage,
      },
    });
  });

  if (config.cloudflaredToken) {
    cloudflared.start(config.cloudflaredToken);
  }

  const getVolumeDir = (uuid: string) => {
    const safeUuid = uuid.replace(/[^a-zA-Z0-9_-]/g, '');
    const dir = path.join(config.volumesDir, safeUuid);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  };

  const handlePowerCommand = async (msg: Record<string, unknown>) => {
    const signal = String(msg.signal ?? '');
    const srv = msg.server as {
      id: number;
      uuid: string;
      name: string;
      docker_image: string;
      startup_command: string;
      memory_mb: number;
      cpu_percent: number;
      disk_mb: number;
      port: number;
    };
    if (!srv || !srv.id || !srv.uuid) return;

    if (!docker || !dockerAvailable) {
      sendToPanel({
        type: 'console',
        serverId: srv.id,
        level: 'error',
        text: '[TigerCloud Daemon] Docker Engine is not running on this VPS node.',
      });
      sendToPanel({ type: 'status', serverId: srv.id, status: 'offline' });
      return;
    }

    const containerName = `tigercloud-${srv.uuid}`;

    if (signal === 'kill') {
      const entry = managed.get(srv.id);
      if (entry) {
        await docker.getContainer(entry.containerId).kill().catch(() => {});
        managed.delete(srv.id);
      } else {
        await docker.getContainer(containerName).kill().catch(() => {});
      }
      sendToPanel({ type: 'console', serverId: srv.id, level: 'error', text: '[Daemon] Container killed (SIGKILL).' });
      sendToPanel({ type: 'status', serverId: srv.id, status: 'offline' });
      return;
    }

    if (signal === 'stop') {
      const entry = managed.get(srv.id);
      const target = entry ? docker.getContainer(entry.containerId) : docker.getContainer(containerName);
      sendToPanel({ type: 'console', serverId: srv.id, level: 'system', text: '[Daemon] Stopping container gracefully...' });
      await target.stop({ t: 10 }).catch(() => {});
      managed.delete(srv.id);
      sendToPanel({ type: 'status', serverId: srv.id, status: 'offline' });
      return;
    }

    if (signal === 'restart') {
      await handlePowerCommand({ ...msg, signal: 'stop' });
      await handlePowerCommand({ ...msg, signal: 'start' });
      return;
    }

    if (signal === 'start') {
      try {
        try {
          await docker.getImage(srv.docker_image).inspect();
        } catch {
          sendToPanel({
            type: 'console',
            serverId: srv.id,
            level: 'system',
            text: `[Daemon] Pulling Docker image ${srv.docker_image}...`,
          });
          const pullStream = await docker.pull(srv.docker_image);
          await new Promise<void>((resolve, reject) => {
            docker!.modem.followProgress(pullStream, (err: Error | null) => (err ? reject(err) : resolve()));
          });
        }

        await docker.getContainer(containerName).remove({ force: true }).catch(() => {});
        const volDir = getVolumeDir(srv.uuid);

        const container = await docker.createContainer({
          name: containerName,
          Image: srv.docker_image,
          Cmd: ['/bin/sh', '-c', srv.startup_command],
          WorkingDir: '/home/container',
          OpenStdin: true,
          StdinOnce: false,
          Tty: true,
          HostConfig: {
            Binds: [`${volDir}:/home/container`],
            Memory: srv.memory_mb * 1024 * 1024,
            NanoCpus: Math.round((srv.cpu_percent / 100) * 1e9),
            PortBindings: {
              [`${srv.port}/tcp`]: [{ HostPort: String(srv.port) }],
              [`${srv.port}/udp`]: [{ HostPort: String(srv.port) }],
            },
          },
        });

        const stream = await container.attach({
          stream: true,
          stdin: true,
          stdout: true,
          stderr: true,
        });

        stream.on('data', (chunk: Buffer) => {
          const lines = chunk.toString('utf8').split(/\r?\n/).filter(Boolean);
          for (const line of lines) {
            sendToPanel({ type: 'console', serverId: srv.id, level: 'info', text: line });
          }
        });

        managed.set(srv.id, {
          serverId: srv.id,
          uuid: srv.uuid,
          containerId: container.id,
          stream,
          memoryLimitMb: srv.memory_mb,
          cpuLimitPct: srv.cpu_percent,
          diskLimitMb: srv.disk_mb,
        });

        await container.start();
        sendToPanel({ type: 'status', serverId: srv.id, status: 'online' });
        sendToPanel({
          type: 'console',
          serverId: srv.id,
          level: 'system',
          text: `[Daemon] Container ${containerName} running on port ${srv.port} (${container.id.slice(0, 12)}).`,
        });

        container
          .wait()
          .then((res: { StatusCode?: number }) => {
            if (managed.get(srv.id)?.containerId === container.id) {
              managed.delete(srv.id);
              sendToPanel({
                type: 'console',
                serverId: srv.id,
                level: 'system',
                text: `[Daemon] Process exited with code ${res?.StatusCode ?? 0}.`,
              });
              sendToPanel({ type: 'status', serverId: srv.id, status: 'offline' });
            }
          })
          .catch(() => {});
      } catch (err: unknown) {
        sendToPanel({
          type: 'console',
          serverId: srv.id,
          level: 'error',
          text: `[Daemon] Start failed: ${err instanceof Error ? err.message : 'unknown error'}`,
        });
        sendToPanel({ type: 'status', serverId: srv.id, status: 'offline' });
      }
    }
  };

  // Connect outbound WebSocket to Panel (/ws/daemon) with automatic 3-second reconnect
  const wsUrl = config.panelUrl.replace(/^http/i, 'ws') + '/ws/daemon';

  const scheduleReconnect = (reason: string) => {
    if (stopped || reconnectTimer) return;
    const delayMs = 3000;
    reconnectAttempt += 1;
    console.warn(
      `[TigerCloud Daemon:${config.nodeSlug}] ${reason}. Auto-reconnecting in 3s (attempt #${reconnectAttempt})...`
    );
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connectToPanel();
    }, delayMs);
  };

  const connectToPanel = () => {
    if (stopped) return;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    console.log(`[TigerCloud Daemon:${config.nodeSlug}] Connecting to Panel at ${wsUrl}...`);
    const sock = new WebSocket(wsUrl);
    ws = sock;
    isAlive = false;

    sock.on('pong', () => {
      isAlive = true;
    });

    sock.on('open', () => {
      if (stopped) {
        sock.close();
        return;
      }
      isAlive = true;
      const specs = getHostHardwareSpecs();
      const cf = cloudflared.getStatus();
      sock.send(
        JSON.stringify({
          type: 'daemon_auth',
          token: config.nodeToken,
          nodeSlug: config.nodeSlug,
          daemonPort: config.daemonPort,
          hostname: specs.hostname,
          osPlatform: specs.osPlatform,
          dockerAvailable,
          dockerVersion,
          cpuCount: specs.cpuCount,
          cpuLoadPercent: specs.cpuLoadPercent,
          loadAvg1m: specs.loadAvg1m,
          memTotalMb: specs.memTotalMb,
          memFreeMb: specs.memFreeMb,
          memUsedMb: specs.memUsedMb,
          diskTotalMb: specs.diskTotalMb,
          diskFreeMb: specs.diskFreeMb,
          diskUsedMb: specs.diskUsedMb,
          runningContainers: managed.size,
          agentVersion: '2.4.0',
          cloudflared: {
            active: cf.active,
            status: cf.status,
            binaryInstalled: cf.binaryInstalled,
            errorMessage: cf.errorMessage,
          },
        })
      );
    });

    sock.on('message', (raw) => {
      isAlive = true;
      try {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'auth_ok') {
          reconnectAttempt = 0;
          console.log(
            `[TigerCloud Daemon:${config.nodeSlug}] Authenticated as Node "${msg.nodeName}" (#${msg.nodeId}, Port ${config.daemonPort}) — LIVE!`
          );
          if (typeof msg.cloudflaredToken === 'string') {
            const effectiveToken = msg.cloudflaredToken.trim() || config.cloudflaredToken;
            cloudflared.syncToken(effectiveToken);
          }
        } else if (msg.type === 'cloudflared_update') {
          const nextToken = typeof msg.token === 'string' ? msg.token.trim() : '';
          config.cloudflaredToken = nextToken;
          cloudflared.syncToken(nextToken);
        } else if (msg.type === 'auth_error') {
          console.error(`[TigerCloud Daemon:${config.nodeSlug}] Auth rejected: ${msg.message}`);
        } else if (msg.type === 'power') {
          handlePowerCommand(msg).catch((err) => console.error(`[Daemon:${config.nodeSlug}] Power error:`, err));
        } else if (msg.type === 'command') {
          const entry = managed.get(Number(msg.serverId));
          if (entry?.stream) {
            entry.stream.write(`${String(msg.command ?? '')}\n`);
          }
        }
      } catch {
        // Ignore malformed messages
      }
    });

    sock.on('close', () => {
      if (ws === sock) {
        ws = null;
      }
      isAlive = false;
      if (stopped) return;
      scheduleReconnect('Disconnected from Panel');
    });

    sock.on('error', (err) => {
      if (!stopped) {
        console.error(`[TigerCloud Daemon:${config.nodeSlug}] WebSocket error: ${err.message}`);
      }
      try {
        if (sock.readyState === WebSocket.CONNECTING || sock.readyState === WebSocket.OPEN) {
          sock.terminate();
        }
      } catch {
        // ignore
      }
    });
  };

  // Watchdog ping every 15s to detect half-open TCP drops and self-heal automatically
  const pingWatchdogTimer = setInterval(() => {
    if (stopped || !ws || ws.readyState !== WebSocket.OPEN) return;
    if (!isAlive) {
      console.warn(`[TigerCloud Daemon:${config.nodeSlug}] Panel heartbeat timed out — forcing reconnect...`);
      try {
        ws.terminate();
      } catch {
        // ignore
      }
      return;
    }
    isAlive = false;
    try {
      ws.ping();
    } catch {
      // ignore
    }
  }, 15_000);

  // Fast heartbeat every 3s so Admin Panel reflects exact live RAM, Disk & CPU hardware capacity
  const heartbeatTimer = setInterval(() => {
    const specs = getHostHardwareSpecs();
    const cf = cloudflared.getStatus();
    sendToPanel({
      type: 'heartbeat',
      dockerAvailable,
      cpuCount: specs.cpuCount,
      cpuLoadPercent: specs.cpuLoadPercent,
      loadAvg1m: specs.loadAvg1m,
      memTotalMb: specs.memTotalMb,
      memFreeMb: specs.memFreeMb,
      memUsedMb: specs.memUsedMb,
      diskTotalMb: specs.diskTotalMb,
      diskFreeMb: specs.diskFreeMb,
      diskUsedMb: specs.diskUsedMb,
      runningContainers: managed.size,
      cloudflared: {
        active: cf.active,
        status: cf.status,
        binaryInstalled: cf.binaryInstalled,
        errorMessage: cf.errorMessage,
      },
    });
  }, 3000);

  // Real Docker container stats every 2s
  const statsTimer = setInterval(async () => {
    if (!docker || !dockerAvailable) return;
    for (const entry of managed.values()) {
      try {
        const stats = (await docker.getContainer(entry.containerId).stats({ stream: false })) as unknown as {
          cpu_stats?: { cpu_usage?: { total_usage?: number }; system_cpu_usage?: number; online_cpus?: number };
          precpu_stats?: { cpu_usage?: { total_usage?: number }; system_cpu_usage?: number };
          memory_stats?: { usage?: number };
          networks?: Record<string, { rx_bytes?: number; tx_bytes?: number }>;
        };
        const cpuDelta =
          (stats.cpu_stats?.cpu_usage?.total_usage ?? 0) - (stats.precpu_stats?.cpu_usage?.total_usage ?? 0);
        const sysDelta = (stats.cpu_stats?.system_cpu_usage ?? 0) - (stats.precpu_stats?.system_cpu_usage ?? 0);
        const cpus = stats.cpu_stats?.online_cpus ?? 1;
        const cpuPct = sysDelta > 0 ? Number(((cpuDelta / sysDelta) * cpus * 100).toFixed(1)) : 0;
        const memMb = Math.round((stats.memory_stats?.usage ?? 0) / (1024 * 1024));
        const diskBytes = calculateDirectorySizeBytes(getVolumeDir(entry.uuid));
        const diskMb = Number((diskBytes / (1024 * 1024)).toFixed(2));

        let rx = 0;
        let tx = 0;
        if (stats.networks) {
          for (const iface of Object.values(stats.networks)) {
            rx += iface.rx_bytes ?? 0;
            tx += iface.tx_bytes ?? 0;
          }
        }
        const now = Date.now();
        let netInKbps = 0;
        let netOutKbps = 0;
        if (entry.lastNet && now > entry.lastNet.ts) {
          const dt = (now - entry.lastNet.ts) / 1000;
          netInKbps = Math.max(0, Math.round((rx - entry.lastNet.rx) / dt / 1024));
          netOutKbps = Math.max(0, Math.round((tx - entry.lastNet.tx) / dt / 1024));
        }
        entry.lastNet = { ts: now, rx, tx };

        sendToPanel({
          type: 'stats',
          serverId: entry.serverId,
          stats: { ts: now, cpu: cpuPct, memoryMb: memMb, diskMb, netInKbps, netOutKbps },
        });
      } catch {
        // Ignore transient stat error
      }
    }
  }, 2000);

  // HTTP + WebSocket API server on Port 1020 (default) for direct subdomain:1020 & Cloudflared Tunnel (localhost:1020)
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  app.get('/health', (_req, res) => {
    const cf = cloudflared.getStatus();
    const specs = getHostHardwareSpecs();
    res.json({
      status: 'ok',
      mode: 'daemon',
      nodeSlug: config.nodeSlug,
      daemonPort: config.daemonPort,
      hostname: specs.hostname,
      dockerAvailable,
      dockerVersion,
      volumesDir: config.volumesDir,
      runningContainers: managed.size,
      panelConnected: Boolean(ws && ws.readyState === WebSocket.OPEN),
      hardware: {
        cpuCount: specs.cpuCount,
        cpuLoadPercent: specs.cpuLoadPercent,
        loadAvg1m: specs.loadAvg1m,
        memTotalMb: specs.memTotalMb,
        memFreeMb: specs.memFreeMb,
        memUsedMb: specs.memUsedMb,
        diskTotalMb: specs.diskTotalMb,
        diskFreeMb: specs.diskFreeMb,
        diskUsedMb: specs.diskUsedMb,
      },
      cloudflared: {
        active: cf.active,
        status: cf.status,
        binaryInstalled: cf.binaryInstalled,
        originTarget: `http://127.0.0.1:${config.daemonPort}`,
      },
    });
  });

  app.use('/api', (req, res, next) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!safeTokenEqual(token, config.nodeToken)) {
      return res.status(401).json({ error: 'Invalid daemon token.' });
    }
    return next();
  });

  app.get('/api/volumes/:uuid/files', (req, res) => {
    try {
      const base = getVolumeDir(req.params.uuid);
      const target = resolveSafeServerPath(base, String(req.query.path ?? ''));
      const entries = fs.readdirSync(target, { withFileTypes: true }).map((d) => {
        const full = path.join(target, d.name);
        const st = fs.statSync(full);
        return {
          name: d.name,
          path: path.relative(base, full).split(path.sep).join('/'),
          isDirectory: d.isDirectory(),
          size: d.isDirectory() ? 0 : st.size,
          modifiedAt: st.mtime.toISOString(),
        };
      });
      res.json({ entries });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid path.' });
    }
  });

  const httpServer = http.createServer(app);
  const bindResult = await listenWithAutoIncrement(httpServer, config.daemonPort, 50);
  if (bindResult.boundPort !== null) {
    config.daemonPort = bindResult.boundPort;
    console.log(
      `[TigerCloud Daemon:${config.nodeSlug}] Node Daemon listening on http://0.0.0.0:${config.daemonPort} (Ready for subdomain:${config.daemonPort} or Cloudflared Tunnel)`
    );
    console.log(
      `[TigerCloud Daemon:${config.nodeSlug}] HTTP/WS endpoint: http://0.0.0.0:${config.daemonPort} | Volumes: ${config.volumesDir}`
    );
  } else {
    console.error(
      `[TigerCloud Daemon:${config.nodeSlug}] Port ${config.daemonPort} bind warning (${bindResult.error || 'EADDRINUSE'}); outbound WebSocket to Panel remains active.`
    );
  }

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `[TigerCloud Daemon:${config.nodeSlug}] ERROR: Daemon port ${config.daemonPort} is already in use (EADDRINUSE).`
      );
      return;
    }
    console.error(`[TigerCloud Daemon:${config.nodeSlug}] HTTP server error:`, err);
  });

  const daemonInboundWss = new WebSocketServer({ server: httpServer, path: '/ws' });
  daemonInboundWss.on('error', (err) => {
    console.warn(`[TigerCloud Daemon:${config.nodeSlug}] Inbound WS warning:`, err.message);
  });

  daemonInboundWss.on('connection', (clientSock, req) => {
    clientSock.on('error', () => {});
    const safeClientSend = (payload: Record<string, unknown>) => {
      if (clientSock.readyState === WebSocket.OPEN) {
        try {
          clientSock.send(JSON.stringify(payload));
        } catch {
          // Ignore closed socket
        }
      }
    };

    const authHeader = String(req.headers.authorization || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    let queryToken = '';
    try {
      const parsed = new URL(req.url || '/ws', `http://127.0.0.1:${config.daemonPort}`);
      queryToken = parsed.searchParams.get('token') || '';
    } catch {
      queryToken = '';
    }

    if (!safeTokenEqual(bearer || queryToken, config.nodeToken)) {
      safeClientSend({ type: 'error', message: 'Invalid daemon token.' });
      try {
        clientSock.close(1008, 'Unauthorized');
      } catch {
        // ignore
      }
      return;
    }

    const cf = cloudflared.getStatus();
    safeClientSend({
      type: 'daemon_ready',
      nodeSlug: config.nodeSlug,
      daemonPort: config.daemonPort,
      hostname: os.hostname(),
      dockerAvailable,
      runningContainers: managed.size,
      cloudflared: {
        active: cf.active,
        status: cf.status,
        binaryInstalled: cf.binaryInstalled,
      },
    });

    clientSock.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'ping') {
          safeClientSend({ type: 'pong', ts: Date.now() });
        } else if (msg.type === 'power') {
          handlePowerCommand(msg).catch((err) => console.error(`[Daemon:${config.nodeSlug}] Inbound WS power error:`, err));
        } else if (msg.type === 'command') {
          const entry = managed.get(Number(msg.serverId));
          if (entry?.stream) {
            entry.stream.write(`${String(msg.command ?? '')}\n`);
          }
        }
      } catch {
        // Ignore malformed inbound WebSocket frames
      }
    });
  });

  // Start outbound WebSocket connection to Panel after final daemonPort is bound
  connectToPanel();

  return {
    port: config.daemonPort,
    nodeSlug: config.nodeSlug,
    nodeToken: config.nodeToken,
    stop: async () => {
      stopped = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      clearInterval(pingWatchdogTimer);
      clearInterval(heartbeatTimer);
      clearInterval(statsTimer);
      cloudflared.stop();
      try {
        ws?.close();
      } catch {
        // ignore
      }
      ws = null;
      daemonInboundWss.close();
      await new Promise<void>((resolve) => {
        if (!httpServer.listening) {
          resolve();
          return;
        }
        httpServer.close(() => resolve());
      });
    },
  };
}
