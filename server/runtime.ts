import Docker from 'dockerode';
import { status as mcStatus } from 'minecraft-server-util';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { WebSocket, WebSocketServer } from 'ws';
import { calculateDirectorySizeBytes, createTarGzArchive } from './archive';
import { CloudflaredManager, CloudflaredState } from './cloudflared';
import {
  createOfflineQueryResult,
  createZeroTelemetryPoint,
  MinecraftQueryResult,
  TelemetryPoint,
} from './consoleParser';
import {
  db,
  DbNode,
  DbServer,
  DbUser,
  generateDaemonToken,
  getPanelSetting,
  getServerBackupsDir,
  getServerFilesDir,
  SERVERS_FS_ROOT,
  setPanelSetting,
} from './db';
import { DaemonAgentHandle, startDaemonAgent } from './daemon';
import {
  DEFAULT_DAEMON_PORT,
  findNextAvailableDaemonPort,
  hashApiKey,
  hasServerPermission,
  safeTokenEqual,
  validateDaemonPort,
  validateFqdn,
} from './security';
import { getHostHardwareSpecs, upsertEnvFileVars } from './systemSpecs';

export interface ConsoleLogEntry {
  id: string;
  ts: string;
  level: 'info' | 'warn' | 'error' | 'system' | 'input';
  text: string;
}

export interface ConnectedDaemon {
  nodeId: number;
  nodeName: string;
  socket: WebSocket;
  hostname: string;
  osPlatform: string;
  dockerAvailable: boolean;
  dockerVersion: string;
  cpuCount: number;
  cpuLoadPercent: number;
  loadAvg1m: number;
  memTotalMb: number;
  memFreeMb: number;
  memUsedMb: number;
  diskTotalMb: number;
  diskFreeMb: number;
  diskUsedMb: number;
  runningContainers: number;
  connectedAt: number;
  lastHeartbeatAt: number;
  agentVersion: string;
  cloudflaredActive: boolean;
  cloudflaredStatus: CloudflaredState;
  cloudflaredBinaryInstalled: boolean;
  cloudflaredError: string | null;
}

export interface ServerRuntimeState {
  serverId: number;
  status: 'offline' | 'starting' | 'online' | 'stopping';
  startedAt: number | null;
  logs: ConsoleLogEntry[];
  history: TelemetryPoint[];
  timers: NodeJS.Timeout[];
  dockerContainerId?: string;
  dockerStream?: NodeJS.ReadWriteStream;
  lastNetSample?: { ts: number; rxBytes: number; txBytes: number };
  lastQuery?: MinecraftQueryResult;
}

interface AuthedSocket extends WebSocket {
  userId?: number;
  userRole?: DbUser['role'];
  serverId?: number;
  permissions?: string[] | null;
  isAuthenticated?: boolean;
}

interface DaemonSocket extends WebSocket {
  nodeId?: number;
  isDaemonAuthed?: boolean;
}

const MAX_LOGS = 400;
const MAX_HISTORY = 30;

function formatClock(date = new Date()): string {
  return date.toTimeString().slice(0, 8);
}

let logSeq = 0;
function makeLog(level: ConsoleLogEntry['level'], text: string): ConsoleLogEntry {
  logSeq += 1;
  return {
    id: `${Date.now()}-${logSeq}`,
    ts: formatClock(),
    level,
    text,
  };
}

export class ServerRuntimeManager {
  private states = new Map<number, ServerRuntimeState>();
  private rooms = new Map<number, Set<AuthedSocket>>();
  private connectedDaemons = new Map<number, ConnectedDaemon>();
  private consoleWss: WebSocketServer | null = null;
  private daemonWss: WebSocketServer | null = null;
  private telemetryInterval: NodeJS.Timeout | null = null;
  private scheduleInterval: NodeJS.Timeout | null = null;
  private jwtSecret: string;
  private docker: Docker | null = null;
  public dockerAvailable = false;
  public dockerInfoText = 'Local Docker socket not detected — connect a VPS Node Daemon via setup.sh (Option 2).';
  public panelCloudflared = new CloudflaredManager('Panel');
  private localDaemonHandles = new Map<number, DaemonAgentHandle>();
  private panelListenPort = 3000;
  private appRoot: string;

  constructor(jwtSecret: string, appRoot = process.cwd()) {
    this.jwtSecret = jwtSecret;
    this.appRoot = appRoot;
    this.probeDockerDaemon();
    this.hydrateFromDb();
    try {
      const savedPanelCfToken = getPanelSetting('panel_cloudflared_token');
      if (savedPanelCfToken) {
        this.panelCloudflared.start(savedPanelCfToken);
      }
    } catch (err) {
      console.warn('[TigerCloud Panel] Saved cloudflared token check warning:', err);
    }
  }

  private safeWsSend(sock: WebSocket | null | undefined, payload: unknown): boolean {
    if (!sock || sock.readyState !== WebSocket.OPEN) return false;
    try {
      sock.send(typeof payload === 'string' ? payload : JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  public setPanelListenPort(port: number) {
    this.panelListenPort = port;
  }

  public isLocalDaemonActive(nodeId: number): boolean {
    return this.localDaemonHandles.has(nodeId);
  }

  public getLocalDaemonNodeIds(): number[] {
    return Array.from(this.localDaemonHandles.keys());
  }

  public getLocalDaemonNodeId(): number | null {
    const first = this.localDaemonHandles.keys().next();
    return first.done ? null : first.value;
  }

  public ensureAutoLocalNode(mode = 'panel'): DbNode | null {
    const autoFlag = String(process.env.AUTO_LOCAL_NODE ?? '').trim().toLowerCase();
    const explicitlyEnabled = autoFlag === 'true' || autoFlag === '1' || mode === 'both';

    // Fresh Panel-only installs start cleanly with 0 Nodes and 0 Servers unless All-in-One (MODE=both / AUTO_LOCAL_NODE=true) is requested.
    if (!explicitlyEnabled) {
      return null;
    }

    try {
      const existingCount = (db.prepare('SELECT COUNT(*) AS c FROM nodes').get() as { c: number }).c;
      const specs = getHostHardwareSpecs();
      const totalRamMb = Math.max(512, specs.memTotalMb || 2048);
      const totalDiskMb = Math.max(1024, specs.diskTotalMb || 20480);
      const rawVpsIp = String(process.env.VPS_IP ?? '').trim().toLowerCase();
      const fqdn = validateFqdn(rawVpsIp) ? rawVpsIp : '127.0.0.1';
      const nodeName = String(process.env.PRIMARY_NODE_NAME ?? '').trim() || 'Primary-VPS-Node';
      const parsedDaemonPort = Number(process.env.DAEMON_PORT || DEFAULT_DAEMON_PORT);
      const daemonPort = validateDaemonPort(parsedDaemonPort) ? parsedDaemonPort : DEFAULT_DAEMON_PORT;
      const envToken = String(process.env.NODE_TOKEN ?? '').trim();
      const validEnvToken = /^tc_node_[a-z0-9_-]{16,128}$/i.test(envToken) ? envToken : '';
      const externalDaemon =
        String(process.env.LOCAL_DAEMON_EXTERNAL ?? '').trim().toLowerCase() === 'true' ||
        String(process.env.LOCAL_DAEMON_EXTERNAL ?? '').trim() === '1';

      // If AUTO_LOCAL_NODE=true / MODE=both and a primary node already exists, sync its hardware specs & reuse it
      if (existingCount > 0) {
        const savedLocalId = Number(getPanelSetting('local_daemon_node_id'));
        let existingNode: DbNode | undefined;
        if (Number.isInteger(savedLocalId) && savedLocalId > 0) {
          existingNode = db.prepare('SELECT * FROM nodes WHERE id = ?').get(savedLocalId) as DbNode | undefined;
        }
        if (!existingNode && validEnvToken) {
          const allNodes = db.prepare('SELECT * FROM nodes').all() as DbNode[];
          existingNode = allNodes.find((n) => safeTokenEqual(n.daemon_token, validEnvToken));
        }
        if (!existingNode) {
          existingNode = db
            .prepare('SELECT * FROM nodes WHERE name = ? OR fqdn = ? ORDER BY id ASC LIMIT 1')
            .get(nodeName, fqdn) as DbNode | undefined;
        }
        if (!existingNode) {
          existingNode = db.prepare('SELECT * FROM nodes ORDER BY id ASC LIMIT 1').get() as DbNode | undefined;
        }
        if (existingNode) {
          if (validEnvToken && !safeTokenEqual(existingNode.daemon_token, validEnvToken)) {
            db.prepare('UPDATE nodes SET memory_mb = ?, disk_mb = ?, daemon_port = ?, daemon_token = ? WHERE id = ?').run(
              totalRamMb,
              totalDiskMb,
              daemonPort,
              validEnvToken,
              existingNode.id
            );
          } else {
            db.prepare('UPDATE nodes SET memory_mb = ?, disk_mb = ?, daemon_port = ? WHERE id = ?').run(
              totalRamMb,
              totalDiskMb,
              daemonPort,
              existingNode.id
            );
          }
          const refreshed = db.prepare('SELECT * FROM nodes WHERE id = ?').get(existingNode.id) as DbNode;
          if (!externalDaemon) {
            this.persistLocalNodeEnv(refreshed.daemon_token, daemonPort, fqdn, explicitlyEnabled);
          }
          return refreshed;
        }
      }

      const token = validEnvToken || generateDaemonToken();
      const description = `Auto-detected VPS Node (${specs.cpuCount} vCPU · ${totalRamMb} MB RAM · ${totalDiskMb} MB Disk · ${specs.hostname})`;
      const insertInfo = db
        .prepare(
          `INSERT INTO nodes (
            name, location_id, location, fqdn, subdomain, cloudflared_token, scheme,
            memory_mb, memory_overallocate, disk_mb, disk_overallocate,
            daemon_port, sftp_port, daemon_token, description
          ) VALUES (?, NULL, ?, ?, '', '', 'http', ?, 0, ?, 0, ?, 2022, ?, ?)`
        )
        .run(nodeName, 'Primary VPS', fqdn, totalRamMb, totalDiskMb, daemonPort, token, description);

      const nodeId = Number(insertInfo.lastInsertRowid);

      // Pre-populate default game server port pool (25565-25600)
      const allocStmt = db.prepare(
        'INSERT OR IGNORE INTO node_allocations (node_id, ip, port, alias) VALUES (?, ?, ?, ?)'
      );
      const seedPorts = db.transaction(() => {
        for (let port = 25565; port <= 25600; port += 1) {
          allocStmt.run(nodeId, fqdn, port, fqdn);
        }
      });
      seedPorts();

      if (!externalDaemon) {
        setPanelSetting('local_daemon_node_id', String(nodeId));
        this.persistLocalNodeEnv(token, daemonPort, fqdn, explicitlyEnabled);
      }

      const created = db.prepare('SELECT * FROM nodes WHERE id = ?').get(nodeId) as DbNode;
      console.log(
        `[TigerCloud Panel] Auto-created Primary Local Node "${created.name}" (#${created.id}, ${fqdn}:${daemonPort}, ${specs.cpuCount} vCPU, ${totalRamMb} MB RAM, ${totalDiskMb} MB Disk, Ports 25565-25600).`
      );
      return created;
    } catch (err) {
      console.warn('[TigerCloud Panel] Local node auto-create warning:', err);
      return null;
    }
  }

  private persistLocalNodeEnv(nodeToken: string, daemonPort: number, vpsIp: string, forceWrite: boolean) {
    const localEnvPath = path.resolve(this.appRoot, '.env');
    const shouldWriteLocal = forceWrite || fs.existsSync(localEnvPath);
    if (shouldWriteLocal) {
      upsertEnvFileVars(localEnvPath, {
        NODE_TOKEN: nodeToken,
        NODE_SLUG: 'node-1',
        DAEMON_PORT: String(daemonPort),
        VPS_IP: vpsIp,
      });
    }
    if (fs.existsSync('/opt/tigercloud')) {
      upsertEnvFileVars('/opt/tigercloud/.env', {
        NODE_TOKEN: nodeToken,
        NODE_SLUG: 'node-1',
        DAEMON_PORT: String(daemonPort),
        VPS_IP: vpsIp,
      });
    }
  }

  private persistLocalDaemonNodeIds() {
    const ids = this.getLocalDaemonNodeIds();
    setPanelSetting('local_daemon_node_ids', ids.join(','));
    setPanelSetting('local_daemon_node_id', ids.length > 0 ? String(ids[0]) : '');
  }

  public async bootstrapLocalNodeOnStartup(mode = 'panel') {
    const autoNode = this.ensureAutoLocalNode(mode);
    const externalDaemon =
      String(process.env.LOCAL_DAEMON_EXTERNAL ?? '').trim().toLowerCase() === 'true' ||
      String(process.env.LOCAL_DAEMON_EXTERNAL ?? '').trim() === '1';

    if (externalDaemon) {
      // Dedicated PM2 process (tigercloud-daemon-node-1) handles the local Daemon on Port 1020
      return;
    }

    const autoFlag = String(process.env.AUTO_LOCAL_NODE ?? '').trim().toLowerCase();
    const shouldConnectAuto = autoFlag === 'true' || autoFlag === '1' || mode === 'both';

    if (autoNode && shouldConnectAuto) {
      await this.startLocalDaemonForNode(autoNode.id);
    }

    await this.autoStartSavedLocalDaemon();
  }

  public async autoStartSavedLocalDaemon() {
    const rawList = getPanelSetting('local_daemon_node_ids');
    const legacySingle = getPanelSetting('local_daemon_node_id');
    const parsedIds = Array.from(
      new Set(
        `${rawList},${legacySingle}`
          .split(',')
          .map((v) => Number(v.trim()))
          .filter((n) => Number.isInteger(n) && n > 0)
      )
    );
    if (parsedIds.length === 0) return;

    const validIds: number[] = [];
    for (const id of parsedIds) {
      const node = db.prepare('SELECT id FROM nodes WHERE id = ?').get(id) as { id: number } | undefined;
      if (!node) continue;
      validIds.push(node.id);
      if (!this.localDaemonHandles.has(node.id)) {
        await this.startLocalDaemonForNode(node.id);
      }
    }
    if (validIds.length !== parsedIds.length) {
      this.persistLocalDaemonNodeIds();
    }
  }

  public async startLocalDaemonForNode(
    nodeId: number
  ): Promise<{ ok: boolean; error?: string; daemonPort?: number; nodeSlug?: string }> {
    const node = db.prepare('SELECT * FROM nodes WHERE id = ?').get(nodeId) as DbNode | undefined;
    if (!node) {
      return { ok: false, error: 'Node not found.' };
    }

    const existingHandle = this.localDaemonHandles.get(node.id);
    if (existingHandle) {
      await existingHandle.stop().catch(() => {});
      this.localDaemonHandles.delete(node.id);
    }

    const usedActivePorts = Array.from(this.localDaemonHandles.values()).map((h) => h.port);
    const preferredPort = Number(node.daemon_port) || DEFAULT_DAEMON_PORT;
    const daemonPort = usedActivePorts.includes(preferredPort)
      ? findNextAvailableDaemonPort(usedActivePorts, preferredPort)
      : preferredPort;
    const nodeSlug = `node-${node.id}`;
    const volumesDir =
      process.env.VOLUMES_DIR?.trim() ||
      (this.localDaemonHandles.size === 0 ? SERVERS_FS_ROOT : path.resolve(SERVERS_FS_ROOT, nodeSlug));

    try {
      const handle = await startDaemonAgent({
        panelUrl: `http://127.0.0.1:${this.panelListenPort}`,
        nodeToken: node.daemon_token,
        nodeSlug,
        daemonPort,
        volumesDir,
        cloudflaredToken: String(node.cloudflared_token ?? '').trim(),
      });
      this.localDaemonHandles.set(node.id, handle);
      if (handle.port !== node.daemon_port) {
        db.prepare('UPDATE nodes SET daemon_port = ? WHERE id = ?').run(handle.port, node.id);
      }
      this.persistLocalDaemonNodeIds();
      return { ok: true, daemonPort: handle.port, nodeSlug: handle.nodeSlug };
    } catch (err: unknown) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to start local daemon.',
      };
    }
  }

  public async stopLocalDaemon(nodeId?: number): Promise<void> {
    const targetIds =
      typeof nodeId === 'number' && Number.isInteger(nodeId)
        ? [nodeId]
        : Array.from(this.localDaemonHandles.keys());

    for (const id of targetIds) {
      const handle = this.localDaemonHandles.get(id);
      if (handle) {
        await handle.stop().catch(() => {});
        this.localDaemonHandles.delete(id);
      }
      const conn = this.connectedDaemons.get(id);
      if (conn) {
        try {
          conn.socket.close();
        } catch {
          // ignore
        }
        this.connectedDaemons.delete(id);
      }
    }
    this.persistLocalDaemonNodeIds();
  }

  private async probeDockerDaemon() {
    try {
      const socketPath = process.env.DOCKER_SOCKET || '/var/run/docker.sock';
      if (!fs.existsSync(socketPath)) {
        this.dockerAvailable = false;
        return;
      }
      const client = new Docker({ socketPath });
      await client.ping();
      const info = await client.version().catch(() => ({ Version: 'live' }));
      this.docker = client;
      this.dockerAvailable = true;
      this.dockerInfoText = `Connected to local Docker Engine v${info.Version || 'live'} (${socketPath})`;
      console.log(`[TigerCloud Panel] ${this.dockerInfoText}`);
    } catch {
      this.docker = null;
      this.dockerAvailable = false;
    }
  }

  public getEngineInfo() {
    const liveNodes = this.connectedDaemons.size;
    return {
      mode: liveNodes > 0 ? 'daemon' : this.dockerAvailable ? 'docker' : 'offline',
      dockerAvailable: this.dockerAvailable || liveNodes > 0,
      connectedNodes: liveNodes,
      dockerInfo:
        liveNodes > 0
          ? `${liveNodes} live Node Daemon(s) connected over WebSocket (/ws/daemon).`
          : this.dockerInfoText,
    };
  }

  public getNodeDaemonStatus(nodeId: number) {
    const d = this.connectedDaemons.get(nodeId);
    if (!d || d.socket.readyState !== WebSocket.OPEN) {
      return {
        isOnline: false,
        connectedAt: null,
        lastHeartbeatAt: null,
        hostname: null,
        dockerAvailable: false,
        cpuCount: 0,
        cpuLoadPercent: 0,
        loadAvg1m: 0,
        memTotalMb: 0,
        memFreeMb: 0,
        memUsedMb: 0,
        diskTotalMb: 0,
        diskFreeMb: 0,
        diskUsedMb: 0,
        runningContainers: 0,
        agentVersion: null,
        cloudflaredActive: false,
        cloudflaredStatus: 'inactive' as CloudflaredState,
        cloudflaredBinaryInstalled: false,
        cloudflaredError: null as string | null,
      };
    }
    return {
      isOnline: true,
      connectedAt: new Date(d.connectedAt).toISOString(),
      lastHeartbeatAt: new Date(d.lastHeartbeatAt).toISOString(),
      hostname: d.hostname,
      dockerAvailable: d.dockerAvailable,
      cpuCount: d.cpuCount,
      cpuLoadPercent: d.cpuLoadPercent,
      loadAvg1m: d.loadAvg1m,
      memTotalMb: d.memTotalMb,
      memFreeMb: d.memFreeMb,
      memUsedMb: d.memUsedMb,
      diskTotalMb: d.diskTotalMb,
      diskFreeMb: d.diskFreeMb,
      diskUsedMb: d.diskUsedMb,
      runningContainers: d.runningContainers,
      agentVersion: d.agentVersion,
      cloudflaredActive: d.cloudflaredActive,
      cloudflaredStatus: d.cloudflaredStatus,
      cloudflaredBinaryInstalled: d.cloudflaredBinaryInstalled,
      cloudflaredError: d.cloudflaredError,
    };
  }

  public pushNodeCloudflaredUpdate(nodeId: number, token: string): boolean {
    const d = this.connectedDaemons.get(nodeId);
    if (!d) return false;
    return this.safeWsSend(d.socket, {
      type: 'cloudflared_update',
      token: token.trim(),
    });
  }

  public isNodeConnected(nodeId: number): boolean {
    const d = this.connectedDaemons.get(nodeId);
    return Boolean(d && d.socket.readyState === WebSocket.OPEN);
  }

  private hydrateFromDb() {
    try {
      // Always start clean as offline until a live Docker container or Node Daemon confirms running state
      db.prepare("UPDATE servers SET status = 'offline' WHERE status != 'offline'").run();
      const servers = db.prepare('SELECT * FROM servers').all() as DbServer[];
      for (const srv of servers) {
        this.ensureState(srv);
      }
    } catch (err) {
      console.warn('[TigerCloud Panel] Startup server hydration warning:', err);
    }
  }

  private getRealDiskUsageMb(serverUuid: string, limitMb: number): number {
    const bytes = calculateDirectorySizeBytes(getServerFilesDir(serverUuid));
    const mb = Number((bytes / (1024 * 1024)).toFixed(2));
    return Math.min(limitMb, Math.max(0, mb));
  }

  public ensureState(srv: DbServer): ServerRuntimeState {
    const existing = this.states.get(srv.id);
    if (existing) return existing;

    const realDiskMb = this.getRealDiskUsageMb(srv.uuid, srv.disk_mb);
    const state: ServerRuntimeState = {
      serverId: srv.id,
      status: 'offline',
      startedAt: null,
      logs: [],
      history: [createZeroTelemetryPoint(realDiskMb)],
      timers: [],
    };
    this.states.set(srv.id, state);
    return state;
  }

  public getLiveSnapshot(srv: DbServer) {
    const state = this.ensureState(srv);
    const realDiskMb = this.getRealDiskUsageMb(srv.uuid, srv.disk_mb);
    const latest =
      state.status === 'offline'
        ? createZeroTelemetryPoint(realDiskMb)
        : state.history[state.history.length - 1] ?? createZeroTelemetryPoint(realDiskMb);

    const nodeOnline = this.isNodeConnected(srv.node_id);
    return {
      status: state.status,
      uptimeSec: state.startedAt ? Math.floor((Date.now() - state.startedAt) / 1000) : 0,
      playersOnline: state.lastQuery?.online ? state.lastQuery.playersOnline : 0,
      playersMax: state.lastQuery?.online ? state.lastQuery.playersMax : 0,
      playerList: state.lastQuery?.online ? state.lastQuery.playerList : [],
      stats: latest,
      nodeConnected: nodeOnline,
      engineMode: nodeOnline ? 'daemon' : this.dockerAvailable ? 'docker' : 'offline',
    };
  }

  /**
   * Real Minecraft Server Query using minecraft-server-util.
   * Never returns fake players; returns 0 / Max and empty player list if offline or unreachable.
   */
  public async queryMinecraftServer(srv: DbServer, overrideHost?: string, overridePort?: number): Promise<MinecraftQueryResult> {
    const state = this.ensureState(srv);

    // Determine real target host/port (check active tunnel address first if passed, else local Docker 127.0.0.1, else server IP)
    let targetHost = overrideHost || srv.ip_address;
    let targetPort = overridePort || srv.port;

    if (!overrideHost && this.dockerAvailable && state.dockerContainerId) {
      targetHost = '127.0.0.1';
    }

    if (!overrideHost) {
      const tunnelRow = db
        .prepare('SELECT public_address FROM server_tunnels WHERE server_id = ?')
        .get(srv.id) as { public_address: string } | undefined;
      if (tunnelRow?.public_address && tunnelRow.public_address.includes(':')) {
        const cleaned = tunnelRow.public_address.replace(/^tcp:\/\//i, '');
        const [tHost, tPortStr] = cleaned.split(':');
        const tPort = Number(tPortStr);
        if (tHost && Number.isInteger(tPort) && tPort > 0) {
          targetHost = tHost;
          targetPort = tPort;
        }
      }
    }

    // If neither running nor reachable via explicit host, still try ping with short timeout
    // so external Minecraft servers bound to this IP:Port can still answer live queries!
    try {
      const response = await mcStatus(targetHost, targetPort, {
        timeout: 2200,
        enableSRV: false,
      });
      const sample = Array.isArray(response.players?.sample)
        ? response.players.sample.map((p) => ({
            name: String(p.name ?? ''),
            id: String(p.id ?? ''),
          }))
        : [];
      const result: MinecraftQueryResult = {
        online: true,
        host: targetHost,
        port: targetPort,
        playersOnline: Number(response.players?.online ?? 0),
        playersMax: Number(response.players?.max ?? 0),
        playerList: sample,
        motd: response.motd?.clean ?? '',
        version: response.version?.name ?? '',
        latencyMs: Math.round(response.roundTripLatency ?? 0),
        checkedAt: Date.now(),
      };
      state.lastQuery = result;
      return result;
    } catch {
      const offline = createOfflineQueryResult(targetHost, targetPort);
      state.lastQuery = offline;
      return offline;
    }
  }

  public attachWebSocket(httpServer: HttpServer) {
    this.consoleWss = new WebSocketServer({ noServer: true });
    this.daemonWss = new WebSocketServer({ noServer: true });
    this.consoleWss.on('error', (err) => {
      console.warn('[TigerCloud Panel] Console WebSocket server warning:', err.message);
    });
    this.daemonWss.on('error', (err) => {
      console.warn('[TigerCloud Panel] Daemon WebSocket server warning:', err.message);
    });

    httpServer.on('upgrade', (request: IncomingMessage, socket, head) => {
      socket.on('error', () => {});
      const pathname = (request.url ?? '').split('?')[0];
      if (pathname === '/ws/console' || /^\/ws\/console\/\d+$/.test(pathname)) {
        this.consoleWss!.handleUpgrade(request, socket, head, (ws) => {
          this.consoleWss!.emit('connection', ws, request);
        });
      } else if (pathname === '/ws/daemon') {
        this.daemonWss!.handleUpgrade(request, socket, head, (ws) => {
          this.daemonWss!.emit('connection', ws, request);
        });
      } else {
        socket.destroy();
      }
    });

    // 1. Browser Client Console WebSockets (/ws/console/:serverId)
    this.consoleWss.on('connection', (ws: AuthedSocket, request: IncomingMessage) => {
      ws.on('error', () => {});
      ws.isAuthenticated = false;
      const pathname = (request.url ?? '').split('?')[0];
      const pathMatch = pathname.match(/^\/ws\/console\/(\d+)$/);
      const urlServerId = pathMatch ? Number(pathMatch[1]) : null;

      const authTimeout = setTimeout(() => {
        if (!ws.isAuthenticated && ws.readyState === WebSocket.OPEN) {
          this.safeWsSend(ws, { type: 'error', message: 'Authentication timeout.' });
          ws.close(4001, 'Auth timeout');
        }
      }, 10_000);

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(String(raw));
          if (msg.type === 'auth') {
            clearTimeout(authTimeout);
            const targetId = Number(msg.serverId ?? urlServerId);
            this.handleWsAuth(ws, msg.token, targetId);
            return;
          }

          if (!ws.isAuthenticated || !ws.serverId || !ws.userId || !ws.userRole) {
            this.safeWsSend(ws, { type: 'error', message: 'Not authenticated.' });
            return;
          }

          const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(ws.serverId) as DbServer | undefined;
          if (!srv) return;

          if (msg.type === 'power' && typeof msg.signal === 'string') {
            if (!hasServerPermission({ id: ws.userId, role: ws.userRole }, srv.owner_id, ws.permissions ?? null, 'power.control')) {
              this.safeWsSend(ws, { type: 'error', message: 'Missing power.control permission.' });
              return;
            }
            this.triggerPowerAction(ws.serverId, msg.signal as 'start' | 'stop' | 'restart' | 'kill');
          } else if (msg.type === 'command' && typeof msg.command === 'string') {
            if (!hasServerPermission({ id: ws.userId, role: ws.userRole }, srv.owner_id, ws.permissions ?? null, 'console.write')) {
              this.safeWsSend(ws, { type: 'error', message: 'Missing console.write permission.' });
              return;
            }
            this.executeCommand(ws.serverId, msg.command);
          }
        } catch {
          this.safeWsSend(ws, { type: 'error', message: 'Invalid WebSocket payload.' });
        }
      });

      ws.on('close', () => {
        clearTimeout(authTimeout);
        if (ws.serverId) {
          this.rooms.get(ws.serverId)?.delete(ws);
        }
      });
    });

    // 2. Remote Node Daemon Agent WebSockets (/ws/daemon)
    this.daemonWss.on('connection', (ws: DaemonSocket) => {
      ws.on('error', () => {});
      ws.isDaemonAuthed = false;

      const authTimeout = setTimeout(() => {
        if (!ws.isDaemonAuthed && ws.readyState === WebSocket.OPEN) {
          this.safeWsSend(ws, { type: 'error', message: 'Daemon authentication timeout.' });
          ws.close(4001, 'Daemon auth timeout');
        }
      }, 10_000);

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(String(raw));
          if (msg.type === 'daemon_auth') {
            clearTimeout(authTimeout);
            this.handleDaemonAuth(ws, msg);
            return;
          }

          if (!ws.isDaemonAuthed || !ws.nodeId) {
            this.safeWsSend(ws, { type: 'error', message: 'Daemon not authenticated.' });
            return;
          }

          this.handleDaemonMessage(ws.nodeId, msg);
        } catch {
          // Ignore malformed frame
        }
      });

      ws.on('close', () => {
        clearTimeout(authTimeout);
        if (ws.nodeId) {
          const active = this.connectedDaemons.get(ws.nodeId);
          if (active && active.socket === ws) {
            this.connectedDaemons.delete(ws.nodeId);
            console.log(`[TigerCloud Panel] Node Daemon disconnected: ${active.nodeName} (Node #${ws.nodeId})`);
            // Mark servers hosted on that disconnected node as offline
            try {
              if (db.open) {
                const nodeServers = db.prepare('SELECT id FROM servers WHERE node_id = ?').all(ws.nodeId) as Array<{ id: number }>;
                for (const s of nodeServers) {
                  this.setStatus(s.id, 'offline');
                  this.appendLog(s.id, 'warn', `[TigerCloud Panel] Lost connection to Node "${active.nodeName}" Daemon.`);
                }
              }
            } catch (err) {
              console.warn('[TigerCloud Panel] Daemon disconnect cleanup warning:', err);
            }
          }
        }
      });
    });

    // Real local Docker container telemetry tick every 2s (only queries live local Docker containers; zeros if offline)
    this.telemetryInterval = setInterval(() => {
      this.broadcastLocalDockerStatsTick().catch(() => {});
    }, 2000);

    // Check active schedules every 30s
    this.scheduleInterval = setInterval(() => {
      this.checkDueSchedules();
    }, 30_000);
  }

  private handleDaemonAuth(ws: DaemonSocket, msg: Record<string, unknown>) {
    try {
      const token = String(msg.token ?? '').trim();
      if (!token) {
        this.safeWsSend(ws, { type: 'auth_error', message: 'NODE_TOKEN is required.' });
        ws.close(4002, 'Missing token');
        return;
      }

      const nodes = db.prepare('SELECT * FROM nodes').all() as DbNode[];
      const matchedNode = nodes.find((n) => safeTokenEqual(n.daemon_token, token));
      if (!matchedNode) {
        this.safeWsSend(ws, { type: 'auth_error', message: 'Invalid Node Authentication Token.' });
        ws.close(4003, 'Invalid token');
        return;
      }

      // Close any stale connection for the same node
      const prev = this.connectedDaemons.get(matchedNode.id);
      if (prev && prev.socket !== ws && prev.socket.readyState === WebSocket.OPEN) {
        try {
          prev.socket.close(4009, 'Replaced by new daemon connection');
        } catch {
          // ignore
        }
      }

      ws.isDaemonAuthed = true;
      ws.nodeId = matchedNode.id;

      const now = Date.now();
      const cfRaw = (msg.cloudflared && typeof msg.cloudflared === 'object'
        ? msg.cloudflared
        : {}) as Record<string, unknown>;
      const cfStatusStr = String(cfRaw.status ?? 'inactive');
      const cfState: CloudflaredState = ['inactive', 'starting', 'active', 'error'].includes(cfStatusStr)
        ? (cfStatusStr as CloudflaredState)
        : 'inactive';

      const memTotalMb = Math.max(0, Math.floor(Number(msg.memTotalMb ?? 0)));
      const memFreeMb = Math.max(0, Math.floor(Number(msg.memFreeMb ?? Math.max(0, memTotalMb - Number(msg.memUsedMb ?? 0)))));
      const memUsedMb = Math.max(0, Math.floor(Number(msg.memUsedMb ?? Math.max(0, memTotalMb - memFreeMb))));
      const diskTotalMb = Math.max(0, Math.floor(Number(msg.diskTotalMb ?? 0)));
      const diskFreeMb = Math.max(0, Math.floor(Number(msg.diskFreeMb ?? Math.max(0, diskTotalMb - Number(msg.diskUsedMb ?? 0)))));
      const diskUsedMb = Math.max(0, Math.floor(Number(msg.diskUsedMb ?? Math.max(0, diskTotalMb - diskFreeMb))));

      this.connectedDaemons.set(matchedNode.id, {
        nodeId: matchedNode.id,
        nodeName: matchedNode.name,
        socket: ws,
        hostname: String(msg.hostname ?? matchedNode.fqdn),
        osPlatform: String(msg.osPlatform ?? 'linux'),
        dockerAvailable: Boolean(msg.dockerAvailable),
        dockerVersion: String(msg.dockerVersion ?? ''),
        cpuCount: Math.max(0, Number(msg.cpuCount ?? 0)),
        cpuLoadPercent: Math.max(0, Number(msg.cpuLoadPercent ?? 0)),
        loadAvg1m: Math.max(0, Number(msg.loadAvg1m ?? 0)),
        memTotalMb,
        memFreeMb,
        memUsedMb,
        diskTotalMb,
        diskFreeMb,
        diskUsedMb,
        runningContainers: Number(msg.runningContainers ?? 0),
        connectedAt: now,
        lastHeartbeatAt: now,
        agentVersion: String(msg.agentVersion ?? '2.3.0'),
        cloudflaredActive: Boolean(cfRaw.active),
        cloudflaredStatus: cfState,
        cloudflaredBinaryInstalled: Boolean(cfRaw.binaryInstalled),
        cloudflaredError: typeof cfRaw.errorMessage === 'string' ? cfRaw.errorMessage : null,
      });

      if (memTotalMb >= 512 && diskTotalMb >= 1024) {
        db.prepare("UPDATE nodes SET memory_mb = ?, disk_mb = ?, last_heartbeat_at = datetime('now') WHERE id = ?").run(
          memTotalMb,
          diskTotalMb,
          matchedNode.id
        );
      } else {
        db.prepare("UPDATE nodes SET last_heartbeat_at = datetime('now') WHERE id = ?").run(matchedNode.id);
      }

      this.safeWsSend(ws, {
        type: 'auth_ok',
        nodeId: matchedNode.id,
        nodeName: matchedNode.name,
        cloudflaredToken: matchedNode.cloudflared_token || '',
      });

      console.log(`[TigerCloud Panel] Node Daemon ONLINE: ${matchedNode.name} (${String(msg.hostname ?? matchedNode.fqdn)})`);
    } catch (err) {
      console.error('[TigerCloud Panel] Daemon auth error:', err);
      this.safeWsSend(ws, { type: 'auth_error', message: 'Internal daemon authentication error.' });
      try {
        ws.close(4500, 'Internal error');
      } catch {
        // ignore
      }
    }
  }

  private handleDaemonMessage(nodeId: number, msg: Record<string, unknown>) {
    const daemon = this.connectedDaemons.get(nodeId);
    if (!daemon) return;

    const applyCloudflaredPayload = (raw: unknown) => {
      if (!raw || typeof raw !== 'object') return;
      const cf = raw as Record<string, unknown>;
      const st = String(cf.status ?? daemon.cloudflaredStatus);
      daemon.cloudflaredActive = Boolean(cf.active);
      daemon.cloudflaredStatus = ['inactive', 'starting', 'active', 'error'].includes(st)
        ? (st as CloudflaredState)
        : daemon.cloudflaredStatus;
      if (typeof cf.binaryInstalled === 'boolean') {
        daemon.cloudflaredBinaryInstalled = cf.binaryInstalled;
      }
      daemon.cloudflaredError = typeof cf.errorMessage === 'string' ? cf.errorMessage : null;
    };

    if (msg.type === 'cloudflared_status') {
      applyCloudflaredPayload(msg.cloudflared);
      return;
    }

    if (msg.type === 'heartbeat') {
      daemon.lastHeartbeatAt = Date.now();
      daemon.dockerAvailable = Boolean(msg.dockerAvailable ?? daemon.dockerAvailable);
      if (msg.cpuCount !== undefined) daemon.cpuCount = Math.max(0, Number(msg.cpuCount));
      if (msg.cpuLoadPercent !== undefined) daemon.cpuLoadPercent = Math.max(0, Number(msg.cpuLoadPercent));
      if (msg.loadAvg1m !== undefined) daemon.loadAvg1m = Math.max(0, Number(msg.loadAvg1m));
      if (msg.memTotalMb !== undefined) daemon.memTotalMb = Math.max(0, Math.floor(Number(msg.memTotalMb)));
      if (msg.memFreeMb !== undefined) daemon.memFreeMb = Math.max(0, Math.floor(Number(msg.memFreeMb)));
      if (msg.memUsedMb !== undefined) {
        daemon.memUsedMb = Math.max(0, Math.floor(Number(msg.memUsedMb)));
      } else if (daemon.memTotalMb > 0) {
        daemon.memUsedMb = Math.max(0, daemon.memTotalMb - daemon.memFreeMb);
      }
      if (msg.diskTotalMb !== undefined) daemon.diskTotalMb = Math.max(0, Math.floor(Number(msg.diskTotalMb)));
      if (msg.diskFreeMb !== undefined) daemon.diskFreeMb = Math.max(0, Math.floor(Number(msg.diskFreeMb)));
      if (msg.diskUsedMb !== undefined) {
        daemon.diskUsedMb = Math.max(0, Math.floor(Number(msg.diskUsedMb)));
      } else if (daemon.diskTotalMb > 0) {
        daemon.diskUsedMb = Math.max(0, daemon.diskTotalMb - daemon.diskFreeMb);
      }
      daemon.runningContainers = Number(msg.runningContainers ?? daemon.runningContainers);
      applyCloudflaredPayload(msg.cloudflared);

      try {
        if (daemon.socket.readyState === WebSocket.OPEN) {
          daemon.socket.send(JSON.stringify({ type: 'heartbeat_ack', ts: Date.now() }));
        }
      } catch {
        // Ignore transient socket send errors
      }

      try {
        if (daemon.memTotalMb >= 512 && daemon.diskTotalMb >= 1024) {
          db.prepare("UPDATE nodes SET memory_mb = ?, disk_mb = ?, last_heartbeat_at = datetime('now') WHERE id = ?").run(
            daemon.memTotalMb,
            daemon.diskTotalMb,
            nodeId
          );
        } else {
          db.prepare("UPDATE nodes SET last_heartbeat_at = datetime('now') WHERE id = ?").run(nodeId);
        }
      } catch (err) {
        console.warn(`[TigerCloud Panel] Heartbeat DB update skipped for node #${nodeId}:`, err);
      }
      return;
    }

    const serverId = Number(msg.serverId);
    if (!Number.isInteger(serverId) || serverId <= 0) return;

    // Verify server belongs to this authenticated node
    const srv = db.prepare('SELECT * FROM servers WHERE id = ? AND node_id = ?').get(serverId, nodeId) as DbServer | undefined;
    if (!srv) return;

    if (msg.type === 'console') {
      const level = (['info', 'warn', 'error', 'system', 'input'].includes(String(msg.level))
        ? String(msg.level)
        : 'info') as ConsoleLogEntry['level'];
      const text = String(msg.text ?? '');
      if (text) this.appendLog(serverId, level, text);
    } else if (msg.type === 'status') {
      const st = String(msg.status ?? 'offline');
      if (['offline', 'starting', 'online', 'stopping'].includes(st)) {
        this.setStatus(serverId, st as ServerRuntimeState['status']);
      }
    } else if (msg.type === 'stats' && msg.stats && typeof msg.stats === 'object') {
      const rawStats = msg.stats as Record<string, unknown>;
      const state = this.ensureState(srv);
      const pt: TelemetryPoint = {
        ts: Number(rawStats.ts ?? Date.now()),
        cpu: Math.max(0, Number(rawStats.cpu ?? 0)),
        memoryMb: Math.max(0, Math.round(Number(rawStats.memoryMb ?? 0))),
        diskMb: Math.max(0, Number(rawStats.diskMb ?? 0)),
        netInKbps: Math.max(0, Number(rawStats.netInKbps ?? 0)),
        netOutKbps: Math.max(0, Number(rawStats.netOutKbps ?? 0)),
      };
      state.history.push(pt);
      if (state.history.length > MAX_HISTORY) {
        state.history.splice(0, state.history.length - MAX_HISTORY);
      }
      this.broadcast(serverId, {
        type: 'stats',
        stats: pt,
        uptimeSec: state.startedAt ? Math.floor((Date.now() - state.startedAt) / 1000) : 0,
      });
    }
  }

  private resolveUserFromToken(token: string): DbUser | undefined {
    if (token.startsWith('ptlc_')) {
      const hash = hashApiKey(token);
      const keyRow = db
        .prepare('SELECT id, user_id FROM api_keys WHERE key_hash = ?')
        .get(hash) as { id: number; user_id: number } | undefined;
      if (!keyRow) return undefined;
      db.prepare("UPDATE api_keys SET last_used_at = datetime('now') WHERE id = ?").run(keyRow.id);
      return db.prepare('SELECT * FROM users WHERE id = ?').get(keyRow.user_id) as DbUser | undefined;
    }
    const payload = jwt.verify(token, this.jwtSecret) as { userId: number };
    return db.prepare('SELECT * FROM users WHERE id = ?').get(payload.userId) as DbUser | undefined;
  }

  private handleWsAuth(ws: AuthedSocket, token: unknown, serverId: number) {
    if (typeof token !== 'string' || !Number.isInteger(serverId) || serverId <= 0) {
      this.safeWsSend(ws, { type: 'error', message: 'Invalid auth payload.' });
      ws.close(4002, 'Invalid payload');
      return;
    }

    try {
      const user = this.resolveUserFromToken(token);
      const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as DbServer | undefined;
      if (!user || !srv) {
        this.safeWsSend(ws, { type: 'error', message: 'User or server not found.' });
        ws.close(4003, 'Not found');
        return;
      }

      const subRow = db
        .prepare('SELECT permissions_json FROM server_subusers WHERE server_id = ? AND user_id = ?')
        .get(srv.id, user.id) as { permissions_json: string } | undefined;
      let perms: string[] | null = null;
      if (subRow) {
        try {
          const parsed = JSON.parse(subRow.permissions_json || '[]');
          perms = Array.isArray(parsed) ? (parsed as string[]) : [];
        } catch {
          perms = [];
        }
      }

      if (!hasServerPermission({ id: user.id, role: user.role }, srv.owner_id, perms, 'console.read')) {
        this.safeWsSend(ws, { type: 'error', message: 'Access denied to server console.' });
        ws.close(4003, 'Forbidden');
        return;
      }

      ws.isAuthenticated = true;
      ws.userId = user.id;
      ws.userRole = user.role;
      ws.serverId = srv.id;
      ws.permissions = perms;

      let room = this.rooms.get(srv.id);
      if (!room) {
        room = new Set();
        this.rooms.set(srv.id, room);
      }
      room.add(ws);

      const state = this.ensureState(srv);
      const nodeOnline = this.isNodeConnected(srv.node_id);

      this.safeWsSend(ws, {
        type: 'init',
        serverId: srv.id,
        status: state.status,
        suspended: Boolean(srv.suspended),
        nodeConnected: nodeOnline,
        engineMode: nodeOnline ? 'daemon' : this.dockerAvailable ? 'docker' : 'offline',
        uptimeSec: state.startedAt ? Math.floor((Date.now() - state.startedAt) / 1000) : 0,
        logs: state.logs,
        history: state.history,
        limits: {
          memoryMb: srv.memory_mb,
          cpuPercent: srv.cpu_percent,
          diskMb: srv.disk_mb,
        },
      });
    } catch {
      this.safeWsSend(ws, { type: 'error', message: 'Invalid or expired authentication token.' });
      try {
        ws.close(4001, 'Unauthorized');
      } catch {
        // ignore
      }
    }
  }

  private broadcast(serverId: number, payload: Record<string, unknown>) {
    const room = this.rooms.get(serverId);
    if (!room || room.size === 0) return;
    const raw = JSON.stringify(payload);
    for (const sock of room) {
      if (sock.readyState === WebSocket.OPEN) {
        try {
          sock.send(raw);
        } catch {
          // Ignore dropped socket
        }
      }
    }
  }

  public appendLog(serverId: number, level: ConsoleLogEntry['level'], text: string) {
    try {
      const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as DbServer | undefined;
      if (!srv) return;
      const state = this.ensureState(srv);
      const entry = makeLog(level, text);
      state.logs.push(entry);
      if (state.logs.length > MAX_LOGS) {
        state.logs.splice(0, state.logs.length - MAX_LOGS);
      }
      this.broadcast(serverId, { type: 'log', entry });
    } catch {
      // Ignore logging error during shutdown/delete
    }
  }

  private setStatus(serverId: number, status: ServerRuntimeState['status']) {
    try {
      const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as DbServer | undefined;
      if (!srv) return;
      const state = this.ensureState(srv);
      state.status = status;

      if (status === 'online') {
        state.startedAt = state.startedAt ?? Date.now();
      } else if (status === 'offline') {
        state.startedAt = null;
        const zeroPt = createZeroTelemetryPoint(this.getRealDiskUsageMb(srv.uuid, srv.disk_mb));
        state.history.push(zeroPt);
        if (state.history.length > MAX_HISTORY) state.history.splice(0, state.history.length - MAX_HISTORY);
        this.broadcast(serverId, { type: 'stats', stats: zeroPt, uptimeSec: 0 });
      }

      db.prepare('UPDATE servers SET status = ? WHERE id = ?').run(status, serverId);
      const nodeOnline = this.isNodeConnected(srv.node_id);
      this.broadcast(serverId, {
        type: 'status',
        status,
        nodeConnected: nodeOnline,
        engineMode: nodeOnline ? 'daemon' : this.dockerAvailable ? 'docker' : 'offline',
        uptimeSec: state.startedAt ? Math.floor((Date.now() - state.startedAt) / 1000) : 0,
      });
    } catch {
      // Ignore status update errors if server deleted or DB closing
    }
  }

  private clearTimers(state: ServerRuntimeState) {
    for (const t of state.timers) {
      clearTimeout(t);
    }
    state.timers = [];
  }

  private async pullImageIfNeeded(docker: Docker, image: string, serverId: number) {
    try {
      await docker.getImage(image).inspect();
      return;
    } catch {
      this.appendLog(serverId, 'system', `[Docker] Pulling container image ${image}...`);
      const stream = await docker.pull(image);
      await new Promise<void>((resolve, reject) => {
        docker.modem.followProgress(stream, (err: Error | null) => {
          if (err) reject(err);
          else resolve();
        });
      });
    }
  }

  private async startLocalDockerContainer(srv: DbServer, state: ServerRuntimeState): Promise<boolean> {
    if (!this.docker) return false;
    try {
      const containerName = `tigercloud-${srv.uuid}`;
      await this.pullImageIfNeeded(this.docker, srv.docker_image, srv.id);

      try {
        await this.docker.getContainer(containerName).remove({ force: true });
      } catch {
        // Container did not previously exist
      }

      const workDir = getServerFilesDir(srv.uuid);
      const container = await this.docker.createContainer({
        name: containerName,
        Image: srv.docker_image,
        Cmd: ['/bin/sh', '-c', srv.startup_command],
        WorkingDir: '/home/container',
        OpenStdin: true,
        StdinOnce: false,
        Tty: true,
        HostConfig: {
          Binds: [`${workDir}:/home/container`],
          Memory: srv.memory_mb * 1024 * 1024,
          NanoCpus: Math.round((srv.cpu_percent / 100) * 1e9),
          PortBindings: {
            [`${srv.port}/tcp`]: [{ HostPort: String(srv.port) }],
          },
        },
      });

      state.dockerContainerId = container.id;
      const stream = await container.attach({
        stream: true,
        stdin: true,
        stdout: true,
        stderr: true,
      });
      state.dockerStream = stream;

      stream.on('data', (chunk: Buffer) => {
        const lines = chunk.toString('utf8').split(/\r?\n/).filter(Boolean);
        for (const line of lines) {
          this.appendLog(srv.id, 'info', line);
        }
      });

      await container.start();
      this.setStatus(srv.id, 'online');
      this.appendLog(srv.id, 'system', `[Docker] Container ${containerName} started (${container.id.slice(0, 12)}).`);

      // Watch for real container exit
      container
        .wait()
        .then((res: { StatusCode?: number }) => {
          if (state.dockerContainerId === container.id) {
            state.dockerContainerId = undefined;
            state.dockerStream = undefined;
            this.appendLog(srv.id, 'system', `[Docker] Container exited with status code ${res?.StatusCode ?? 0}.`);
            this.setStatus(srv.id, 'offline');
          }
        })
        .catch(() => {});

      return true;
    } catch (err: unknown) {
      this.appendLog(
        srv.id,
        'error',
        `[Docker] Failed to start container: ${err instanceof Error ? err.message : 'unknown error'}`
      );
      this.setStatus(srv.id, 'offline');
      return false;
    }
  }

  public triggerPowerAction(serverId: number, signal: 'start' | 'stop' | 'restart' | 'kill') {
    const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as DbServer | undefined;
    if (!srv) return;
    const state = this.ensureState(srv);

    if (srv.suspended && (signal === 'start' || signal === 'restart')) {
      this.appendLog(serverId, 'error', '[TigerCloud Panel] Server is suspended by an administrator and cannot start.');
      return;
    }

    // Route 1: Remote connected Node Daemon over /ws/daemon
    const daemon = this.connectedDaemons.get(srv.node_id);
    if (daemon && daemon.socket.readyState === WebSocket.OPEN) {
      if (signal === 'start' || signal === 'restart') {
        this.setStatus(serverId, 'starting');
      } else if (signal === 'stop') {
        this.setStatus(serverId, 'stopping');
      }
      this.safeWsSend(daemon.socket, {
        type: 'power',
        signal,
        server: {
          id: srv.id,
          uuid: srv.uuid,
          name: srv.name,
          docker_image: srv.docker_image,
          startup_command: srv.startup_command,
          memory_mb: srv.memory_mb,
          cpu_percent: srv.cpu_percent,
          disk_mb: srv.disk_mb,
          port: srv.port,
        },
      });
      return;
    }

    // Route 2: Direct local Docker daemon on the Panel host
    if (this.dockerAvailable && this.docker) {
      if (signal === 'kill') {
        this.clearTimers(state);
        if (state.dockerContainerId) {
          this.docker.getContainer(state.dockerContainerId).kill().catch(() => {});
          state.dockerContainerId = undefined;
          state.dockerStream = undefined;
        }
        this.appendLog(serverId, 'error', '[Docker] SIGKILL sent — container terminated.');
        this.setStatus(serverId, 'offline');
        return;
      }

      if (signal === 'start') {
        if (state.status === 'online' || state.status === 'starting') return;
        this.setStatus(serverId, 'starting');
        this.startLocalDockerContainer(srv, state);
        return;
      }

      if (signal === 'stop') {
        if (state.status === 'offline' || state.status === 'stopping') return;
        this.setStatus(serverId, 'stopping');
        if (state.dockerContainerId) {
          const cid = state.dockerContainerId;
          this.docker
            .getContainer(cid)
            .stop({ t: 10 })
            .catch(() => {})
            .finally(() => {
              state.dockerContainerId = undefined;
              state.dockerStream = undefined;
              this.setStatus(serverId, 'offline');
            });
        } else {
          this.setStatus(serverId, 'offline');
        }
        return;
      }

      if (signal === 'restart') {
        this.triggerPowerAction(serverId, 'stop');
        const t = setTimeout(() => this.triggerPowerAction(serverId, 'start'), 1500);
        state.timers.push(t);
        return;
      }
    }

    // Route 3: Neither Node Daemon nor local Docker is connected — NEVER fake-start!
    const node = db.prepare('SELECT name FROM nodes WHERE id = ?').get(srv.node_id) as { name: string } | undefined;
    this.setStatus(serverId, 'offline');
    this.appendLog(
      serverId,
      'error',
      `[TigerCloud Panel] Cannot execute "${signal}": Node "${node?.name ?? `#${srv.node_id}`}" Daemon is offline and no local Docker Engine is available. Run setup.sh (Option 2: Install Daemon) on your VPS to connect this node.`
    );
  }

  public executeCommand(serverId: number, rawCommand: string) {
    const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as DbServer | undefined;
    if (!srv) return;
    const state = this.ensureState(srv);

    const trimmed = rawCommand.trim();
    if (!trimmed) return;

    this.appendLog(serverId, 'input', `> ${trimmed}`);

    // Route 1: Forward stdin directly to connected Node Daemon
    const daemon = this.connectedDaemons.get(srv.node_id);
    if (daemon && daemon.socket.readyState === WebSocket.OPEN) {
      if (state.status !== 'online') {
        this.appendLog(serverId, 'warn', '[TigerCloud Panel] Server is offline. Start the container before sending commands.');
        return;
      }
      this.safeWsSend(daemon.socket, {
        type: 'command',
        serverId: srv.id,
        uuid: srv.uuid,
        command: trimmed,
      });
      return;
    }

    // Route 2: Write directly to local Docker container stdin
    if (this.dockerAvailable && state.dockerStream && state.status === 'online') {
      state.dockerStream.write(`${trimmed}\n`);
      return;
    }

    // Otherwise honestly inform user — never fake console output!
    this.appendLog(
      serverId,
      'warn',
      '[TigerCloud Panel] Server is offline (no active container stdin stream).'
    );
  }

  public async runScheduleNow(scheduleId: number): Promise<{ executedTasks: number }> {
    const schedule = db
      .prepare('SELECT * FROM server_schedules WHERE id = ?')
      .get(scheduleId) as
      | { id: number; server_id: number; name: string; only_when_online: number }
      | undefined;
    if (!schedule) throw new Error('Schedule not found.');

    const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(schedule.server_id) as DbServer | undefined;
    if (!srv) throw new Error('Server not found.');
    const state = this.ensureState(srv);

    if (schedule.only_when_online && state.status !== 'online') {
      this.appendLog(
        srv.id,
        'warn',
        `[Schedule: ${schedule.name}] Skipped because server is offline (only_when_online enabled).`
      );
      return { executedTasks: 0 };
    }

    const tasks = db
      .prepare('SELECT * FROM schedule_tasks WHERE schedule_id = ? ORDER BY sequence_id ASC, id ASC')
      .all(schedule.id) as Array<{
      id: number;
      action: 'command' | 'power' | 'backup';
      payload: string;
      time_offset_sec: number;
    }>;

    db.prepare(
      "UPDATE server_schedules SET last_run_at = datetime('now'), next_run_at = datetime('now', '+6 hours') WHERE id = ?"
    ).run(schedule.id);

    this.appendLog(srv.id, 'system', `[Schedule: ${schedule.name}] Triggered (${tasks.length} queued tasks).`);

    let cumulativeDelayMs = 0;
    for (const task of tasks) {
      cumulativeDelayMs += Math.max(0, Math.min(300, task.time_offset_sec)) * 1000;
      const delay = cumulativeDelayMs;
      const timer = setTimeout(async () => {
        if (task.action === 'command') {
          this.executeCommand(srv.id, task.payload);
        } else if (task.action === 'power') {
          const sig = task.payload.toLowerCase();
          if (['start', 'stop', 'restart', 'kill'].includes(sig)) {
            this.triggerPowerAction(srv.id, sig as 'start' | 'stop' | 'restart' | 'kill');
          }
        } else if (task.action === 'backup') {
          try {
            const backupUuid = crypto.randomUUID().slice(0, 12);
            const filename = `backup-${backupUuid}.tar.gz`;
            const outPath = path.join(getServerBackupsDir(srv.uuid), filename);
            const { bytes, checksum } = await createTarGzArchive(getServerFilesDir(srv.uuid), [], outPath);
            db.prepare(
              `INSERT INTO server_backups (server_id, uuid, name, filename, bytes, checksum, is_locked, status)
               VALUES (?, ?, ?, ?, ?, ?, 0, 'completed')`
            ).run(srv.id, backupUuid, task.payload || `Scheduled Backup (${schedule.name})`, filename, bytes, checksum);
            this.appendLog(srv.id, 'system', `[Schedule: ${schedule.name}] Created backup ${filename} (${bytes} B).`);
          } catch (err: unknown) {
            this.appendLog(srv.id, 'error', `[Schedule: ${schedule.name}] Backup task failed: ${err instanceof Error ? err.message : 'unknown'}`);
          }
        }
      }, delay);
      state.timers.push(timer);
    }

    return { executedTasks: tasks.length };
  }

  private checkDueSchedules() {
    try {
      const due = db
        .prepare("SELECT id FROM server_schedules WHERE is_active = 1 AND next_run_at IS NOT NULL AND next_run_at <= datetime('now')")
        .all() as Array<{ id: number }>;
      for (const row of due) {
        this.runScheduleNow(row.id).catch(() => {});
      }
    } catch {
      // Ignore transient DB read failures on scheduler tick
    }
  }

  public removeServerState(serverId: number) {
    const state = this.states.get(serverId);
    if (state) {
      this.clearTimers(state);
      if (this.docker && state.dockerContainerId) {
        this.docker.getContainer(state.dockerContainerId).remove({ force: true }).catch(() => {});
      }
      this.states.delete(serverId);
    }
    const room = this.rooms.get(serverId);
    if (room) {
      for (const sock of room) {
        sock.close(4004, 'Server deleted');
      }
      this.rooms.delete(serverId);
    }
  }

  private async broadcastLocalDockerStatsTick() {
    if (!this.dockerAvailable || !this.docker) return;

    const servers = db.prepare('SELECT * FROM servers').all() as DbServer[];
    for (const srv of servers) {
      const state = this.states.get(srv.id);
      if (!state || !state.dockerContainerId || state.status !== 'online') continue;

      try {
        const stats = (await this.docker.getContainer(state.dockerContainerId).stats({ stream: false })) as unknown as {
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
        const realDiskMb = this.getRealDiskUsageMb(srv.uuid, srv.disk_mb);

        let rxBytes = 0;
        let txBytes = 0;
        if (stats.networks) {
          for (const iface of Object.values(stats.networks)) {
            rxBytes += iface.rx_bytes ?? 0;
            txBytes += iface.tx_bytes ?? 0;
          }
        }
        const now = Date.now();
        let netInKbps = 0;
        let netOutKbps = 0;
        if (state.lastNetSample && now > state.lastNetSample.ts) {
          const dtSec = (now - state.lastNetSample.ts) / 1000;
          netInKbps = Math.max(0, Math.round((rxBytes - state.lastNetSample.rxBytes) / dtSec / 1024));
          netOutKbps = Math.max(0, Math.round((txBytes - state.lastNetSample.txBytes) / dtSec / 1024));
        }
        state.lastNetSample = { ts: now, rxBytes, txBytes };

        const next: TelemetryPoint = {
          ts: now,
          cpu: Math.min(srv.cpu_percent, Math.max(0, cpuPct)),
          memoryMb: Math.min(srv.memory_mb, Math.max(0, memMb)),
          diskMb: realDiskMb,
          netInKbps,
          netOutKbps,
        };

        state.history.push(next);
        if (state.history.length > MAX_HISTORY) {
          state.history.splice(0, state.history.length - MAX_HISTORY);
        }

        if (this.rooms.get(srv.id)?.size) {
          this.broadcast(srv.id, {
            type: 'stats',
            stats: next,
            uptimeSec: state.startedAt ? Math.floor((Date.now() - state.startedAt) / 1000) : 0,
          });
        }
      } catch {
        // Container likely exited; wait() handler will mark offline
      }
    }
  }

  public shutdown() {
    if (this.telemetryInterval) clearInterval(this.telemetryInterval);
    if (this.scheduleInterval) clearInterval(this.scheduleInterval);
    this.panelCloudflared.stop();
    for (const handle of this.localDaemonHandles.values()) {
      handle.stop().catch(() => {});
    }
    this.localDaemonHandles.clear();
    for (const state of this.states.values()) {
      this.clearTimers(state);
    }
    if (this.consoleWss) {
      for (const client of this.consoleWss.clients) {
        try {
          client.close(1012, 'Panel restarting');
        } catch {
          // ignore
        }
      }
      this.consoleWss.close();
    }
    if (this.daemonWss) {
      for (const client of this.daemonWss.clients) {
        try {
          client.close(1012, 'Panel restarting');
        } catch {
          // ignore
        }
      }
      this.daemonWss.close();
    }
  }
}
