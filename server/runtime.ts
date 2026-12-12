import type { Server as HttpServer } from 'node:http';
import jwt from 'jsonwebtoken';
import { WebSocket, WebSocketServer } from 'ws';
import {
  computeNextTelemetry,
  getEggPreset,
  processConsoleCommand,
  TelemetryPoint,
} from './consoleParser';
import { db, DbServer, DbUser } from './db';
import { isPrivilegedRole } from './security';

export interface ConsoleLogEntry {
  id: string;
  ts: string;
  level: 'info' | 'warn' | 'error' | 'system' | 'input';
  text: string;
}

export interface ServerRuntimeState {
  serverId: number;
  status: 'offline' | 'starting' | 'online' | 'stopping';
  startedAt: number | null;
  playersOnline: number;
  logs: ConsoleLogEntry[];
  history: TelemetryPoint[];
  timers: NodeJS.Timeout[];
}

interface AuthedSocket extends WebSocket {
  userId?: number;
  userRole?: string;
  serverId?: number;
  isAuthenticated?: boolean;
}

const MAX_LOGS = 250;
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
  private wss: WebSocketServer | null = null;
  private telemetryInterval: NodeJS.Timeout | null = null;
  private jwtSecret: string;

  constructor(jwtSecret: string) {
    this.jwtSecret = jwtSecret;
    this.hydrateFromDb();
  }

  private hydrateFromDb() {
    const servers = db.prepare('SELECT * FROM servers').all() as DbServer[];
    for (const srv of servers) {
      this.ensureState(srv);
    }
  }

  public ensureState(srv: DbServer): ServerRuntimeState {
    const existing = this.states.get(srv.id);
    if (existing) return existing;

    const initialStatus: ServerRuntimeState['status'] =
      srv.status === 'online' ? 'online' : 'offline';
    const preset = getEggPreset(srv.egg);

    const logs: ConsoleLogEntry[] = [
      makeLog('system', `[TigerCloud Daemon] Instance ${srv.uuid} initialized (${preset.name}).`),
    ];

    const history: TelemetryPoint[] = [];
    const now = Date.now();
    if (initialStatus === 'online') {
      logs.push(
        makeLog('info', `[Server] Loading runtime image ${srv.docker_image}`),
        makeLog('info', `[Server] Starting listener on ${srv.ip_address}:${srv.port}`),
        makeLog('info', `[Server] Done (3.42s)! Type "help" for available console commands.`)
      );
      let prev: TelemetryPoint | undefined;
      for (let i = 15; i >= 1; i--) {
        const pt = computeNextTelemetry(
          'online',
          { memoryMb: srv.memory_mb, cpuPercent: srv.cpu_percent, diskMb: srv.disk_mb },
          prev
        );
        pt.ts = now - i * 1500;
        history.push(pt);
        prev = pt;
      }
    } else {
      history.push(
        computeNextTelemetry('offline', {
          memoryMb: srv.memory_mb,
          cpuPercent: srv.cpu_percent,
          diskMb: srv.disk_mb,
        })
      );
    }

    const state: ServerRuntimeState = {
      serverId: srv.id,
      status: initialStatus,
      startedAt: initialStatus === 'online' ? Date.now() - 185_000 : null,
      playersOnline: initialStatus === 'online' ? 3 : 0,
      logs,
      history,
      timers: [],
    };
    this.states.set(srv.id, state);
    return state;
  }

  public getLiveSnapshot(srv: DbServer) {
    const state = this.ensureState(srv);
    const latest = state.history[state.history.length - 1] ?? {
      ts: Date.now(),
      cpu: 0,
      memoryMb: 0,
      diskMb: Math.round(srv.disk_mb * 0.18),
      netInKbps: 0,
      netOutKbps: 0,
    };
    return {
      status: state.status,
      uptimeSec: state.startedAt ? Math.floor((Date.now() - state.startedAt) / 1000) : 0,
      playersOnline: state.playersOnline,
      stats: latest,
    };
  }

  public attachWebSocket(httpServer: HttpServer) {
    this.wss = new WebSocketServer({ server: httpServer, path: '/ws/console' });

    this.wss.on('connection', (ws: AuthedSocket) => {
      ws.isAuthenticated = false;

      // Require auth within 10s
      const authTimeout = setTimeout(() => {
        if (!ws.isAuthenticated && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'error', message: 'Authentication timeout.' }));
          ws.close(4001, 'Auth timeout');
        }
      }, 10_000);

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(String(raw));
          if (msg.type === 'auth') {
            clearTimeout(authTimeout);
            this.handleWsAuth(ws, msg.token, Number(msg.serverId));
            return;
          }

          if (!ws.isAuthenticated || !ws.serverId) {
            ws.send(JSON.stringify({ type: 'error', message: 'Not authenticated.' }));
            return;
          }

          if (msg.type === 'power' && typeof msg.signal === 'string') {
            this.triggerPowerAction(ws.serverId, msg.signal as 'start' | 'stop' | 'restart' | 'kill');
          } else if (msg.type === 'command' && typeof msg.command === 'string') {
            this.executeCommand(ws.serverId, msg.command);
          }
        } catch {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'error', message: 'Invalid WebSocket message format.' }));
          }
        }
      });

      ws.on('close', () => {
        clearTimeout(authTimeout);
        if (ws.serverId) {
          const room = this.rooms.get(ws.serverId);
          room?.delete(ws);
        }
      });
    });

    // Authoritative 1.5s server telemetry broadcaster
    this.telemetryInterval = setInterval(() => {
      this.broadcastTelemetryTick();
    }, 1500);
  }

  private handleWsAuth(ws: AuthedSocket, token: unknown, serverId: number) {
    if (typeof token !== 'string' || !Number.isInteger(serverId)) {
      ws.send(JSON.stringify({ type: 'error', message: 'Invalid authentication payload.' }));
      ws.close(4002, 'Invalid payload');
      return;
    }

    try {
      const payload = jwt.verify(token, this.jwtSecret) as { userId: number; role: string };
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.userId) as DbUser | undefined;
      const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as DbServer | undefined;

      if (!user || !srv) {
        ws.send(JSON.stringify({ type: 'error', message: 'User or server not found.' }));
        ws.close(4003, 'Not found');
        return;
      }

      if (srv.owner_id !== user.id && !isPrivilegedRole(user.role)) {
        ws.send(JSON.stringify({ type: 'error', message: 'Access denied to this server console.' }));
        ws.close(4003, 'Forbidden');
        return;
      }

      ws.isAuthenticated = true;
      ws.userId = user.id;
      ws.userRole = user.role;
      ws.serverId = srv.id;

      let room = this.rooms.get(srv.id);
      if (!room) {
        room = new Set();
        this.rooms.set(srv.id, room);
      }
      room.add(ws);

      const state = this.ensureState(srv);
      ws.send(
        JSON.stringify({
          type: 'init',
          serverId: srv.id,
          status: state.status,
          uptimeSec: state.startedAt ? Math.floor((Date.now() - state.startedAt) / 1000) : 0,
          playersOnline: state.playersOnline,
          logs: state.logs,
          history: state.history,
          limits: {
            memoryMb: srv.memory_mb,
            cpuPercent: srv.cpu_percent,
            diskMb: srv.disk_mb,
          },
        })
      );
    } catch {
      ws.send(JSON.stringify({ type: 'error', message: 'Invalid or expired authentication token.' }));
      ws.close(4001, 'Unauthorized');
    }
  }

  private broadcast(serverId: number, payload: Record<string, unknown>) {
    const room = this.rooms.get(serverId);
    if (!room || room.size === 0) return;
    const raw = JSON.stringify(payload);
    for (const sock of room) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(raw);
      }
    }
  }

  private appendLog(serverId: number, level: ConsoleLogEntry['level'], text: string) {
    const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as DbServer | undefined;
    if (!srv) return;
    const state = this.ensureState(srv);
    const entry = makeLog(level, text);
    state.logs.push(entry);
    if (state.logs.length > MAX_LOGS) {
      state.logs.splice(0, state.logs.length - MAX_LOGS);
    }
    this.broadcast(serverId, { type: 'console', entry });
  }

  private setStatus(serverId: number, status: ServerRuntimeState['status']) {
    const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as DbServer | undefined;
    if (!srv) return;
    const state = this.ensureState(srv);
    state.status = status;

    if (status === 'online') {
      state.startedAt = Date.now();
      state.playersOnline = Math.max(1, Math.floor(Math.random() * 4) + 1);
    } else if (status === 'offline') {
      state.startedAt = null;
      state.playersOnline = 0;
    }

    db.prepare('UPDATE servers SET status = ? WHERE id = ?').run(status, serverId);
    this.broadcast(serverId, {
      type: 'status',
      status,
      uptimeSec: state.startedAt ? Math.floor((Date.now() - state.startedAt) / 1000) : 0,
      playersOnline: state.playersOnline,
    });
  }

  private clearTimers(state: ServerRuntimeState) {
    for (const t of state.timers) {
      clearTimeout(t);
    }
    state.timers = [];
  }

  public triggerPowerAction(serverId: number, signal: 'start' | 'stop' | 'restart' | 'kill') {
    const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as DbServer | undefined;
    if (!srv) return;
    const state = this.ensureState(srv);

    if (signal === 'kill') {
      this.clearTimers(state);
      this.appendLog(serverId, 'error', '[TigerCloud Daemon] SIGKILL sent — process terminated immediately.');
      this.setStatus(serverId, 'offline');
      return;
    }

    if (signal === 'start') {
      if (state.status === 'online' || state.status === 'starting') {
        this.appendLog(serverId, 'warn', '[TigerCloud Daemon] Server is already running or starting.');
        return;
      }
      this.clearTimers(state);
      this.setStatus(serverId, 'starting');
      this.appendLog(serverId, 'system', `[TigerCloud Daemon] Pulling container ${srv.docker_image}...`);
      this.appendLog(serverId, 'system', `[TigerCloud Daemon] Executing: ${srv.startup_command}`);

      const t1 = setTimeout(() => {
        this.appendLog(serverId, 'info', `[Server] Allocating ${srv.memory_mb} MiB RAM / ${srv.cpu_percent}% CPU quota...`);
        this.appendLog(serverId, 'info', `[Server] Binding game socket to ${srv.ip_address}:${srv.port}`);
      }, 450);

      const t2 = setTimeout(() => {
        this.appendLog(serverId, 'info', `[Server] Loading level data and initializing tick loop...`);
      }, 950);

      const t3 = setTimeout(() => {
        this.setStatus(serverId, 'online');
        this.appendLog(serverId, 'info', `[Server] Done (1.4s)! Server is now accepting connections on ${srv.ip_address}:${srv.port}.`);
      }, 1400);

      state.timers.push(t1, t2, t3);
      return;
    }

    if (signal === 'stop') {
      if (state.status === 'offline' || state.status === 'stopping') {
        this.appendLog(serverId, 'warn', '[TigerCloud Daemon] Server is already offline or stopping.');
        return;
      }
      this.clearTimers(state);
      this.setStatus(serverId, 'stopping');
      this.appendLog(serverId, 'system', '[TigerCloud Daemon] Sending graceful shutdown signal...');

      const t1 = setTimeout(() => {
        this.appendLog(serverId, 'info', '[Server] Saving players, chunks, and persistent world state...');
      }, 400);

      const t2 = setTimeout(() => {
        this.appendLog(serverId, 'system', '[TigerCloud Daemon] Container marked as offline (exit code 0).');
        this.setStatus(serverId, 'offline');
      }, 900);

      state.timers.push(t1, t2);
      return;
    }

    if (signal === 'restart') {
      this.clearTimers(state);
      this.appendLog(serverId, 'system', '[TigerCloud Daemon] Initiating restart sequence...');
      if (state.status === 'offline') {
        this.triggerPowerAction(serverId, 'start');
        return;
      }
      this.setStatus(serverId, 'stopping');
      const t1 = setTimeout(() => {
        this.appendLog(serverId, 'info', '[Server] World saved. Stopping active process...');
        this.setStatus(serverId, 'offline');
        const t2 = setTimeout(() => {
          this.triggerPowerAction(serverId, 'start');
        }, 350);
        state.timers.push(t2);
      }, 700);
      state.timers.push(t1);
    }
  }

  public executeCommand(serverId: number, rawCommand: string) {
    const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as DbServer | undefined;
    if (!srv) return;
    const state = this.ensureState(srv);

    const trimmed = rawCommand.trim();
    if (!trimmed) return;

    this.appendLog(serverId, 'input', `> ${trimmed}`);

    const latest = state.history[state.history.length - 1];
    const result = processConsoleCommand(srv.egg, srv.name, trimmed, {
      status: state.status,
      playersOnline: state.playersOnline,
      uptimeSec: state.startedAt ? Math.floor((Date.now() - state.startedAt) / 1000) : 0,
      memoryUsageMb: latest?.memoryMb ?? 0,
      memoryLimitMb: srv.memory_mb,
    });

    if (result.action === 'clear') {
      state.logs = [makeLog('system', '[TigerCloud Daemon] Console buffer cleared.')];
      this.broadcast(serverId, { type: 'clear', logs: state.logs });
      return;
    }

    for (const line of result.lines) {
      this.appendLog(serverId, line.level, line.text);
    }

    if (result.action === 'stop') {
      this.triggerPowerAction(serverId, 'stop');
    }
  }

  public removeServerState(serverId: number) {
    const state = this.states.get(serverId);
    if (state) {
      this.clearTimers(state);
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

  private broadcastTelemetryTick() {
    const servers = db.prepare('SELECT * FROM servers').all() as DbServer[];
    for (const srv of servers) {
      const state = this.ensureState(srv);
      const prev = state.history[state.history.length - 1];
      const next = computeNextTelemetry(
        state.status,
        { memoryMb: srv.memory_mb, cpuPercent: srv.cpu_percent, diskMb: srv.disk_mb },
        prev
      );
      state.history.push(next);
      if (state.history.length > MAX_HISTORY) {
        state.history.splice(0, state.history.length - MAX_HISTORY);
      }

      if (this.rooms.get(srv.id)?.size) {
        this.broadcast(srv.id, {
          type: 'stats',
          point: next,
          uptimeSec: state.startedAt ? Math.floor((Date.now() - state.startedAt) / 1000) : 0,
          playersOnline: state.playersOnline,
        });
      }
    }
  }

  public shutdown() {
    if (this.telemetryInterval) clearInterval(this.telemetryInterval);
    for (const state of this.states.values()) {
      this.clearTimers(state);
    }
    this.wss?.close();
  }
}
