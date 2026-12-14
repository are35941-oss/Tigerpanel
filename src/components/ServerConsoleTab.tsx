import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Ban,
  Box,
  Check,
  Clock,
  Copy,
  Cpu,
  Globe,
  HardDrive,
  MemoryStick,
  Network,
  Play,
  RefreshCw,
  RotateCw,
  Send,
  Skull,
  Square,
  Trash2,
  Users,
  WifiOff,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest, getConsoleWsUrl } from '../lib/api';
import {
  ConsoleLogEntry,
  MinecraftQueryResult,
  ServerItem,
  TelemetryPoint,
  TunnelStatus,
} from '../types';
import { useTheme } from './ThemeProvider';
import { useToast } from './ToastProvider';

interface ServerConsoleTabProps {
  server: ServerItem;
  token: string;
  onStatusChange?: (status: ServerItem['status']) => void;
}

function formatUptime(sec: number): string {
  if (sec <= 0) return '00:00:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  return d.toTimeString().slice(0, 8);
}

export function ServerConsoleTab({ server, token, onStatusChange }: ServerConsoleTabProps) {
  const { notify } = useToast();
  const { themeMeta } = useTheme();
  const [status, setStatus] = useState<ServerItem['status']>(server.status);
  const [engineMode, setEngineMode] = useState<'daemon' | 'docker' | 'offline'>(
    server.engineMode ?? 'offline'
  );
  const [nodeConnected, setNodeConnected] = useState<boolean>(Boolean(server.nodeConnected));
  const [uptimeSec, setUptimeSec] = useState<number>(server.uptimeSec ?? 0);
  const [logs, setLogs] = useState<ConsoleLogEntry[]>([]);
  const [history, setHistory] = useState<TelemetryPoint[]>([]);
  const [command, setCommand] = useState('');
  const [wsState, setWsState] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const [wsError, setWsError] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedTunnel, setCopiedTunnel] = useState(false);

  // Real Minecraft Server Query state (minecraft-server-util)
  const [queryResult, setQueryResult] = useState<MinecraftQueryResult | null>(null);
  const [querying, setQuerying] = useState(false);

  // Live Tunnel status for 1-click Copy Tunnel IP right in Console
  const [tunnel, setTunnel] = useState<TunnelStatus | null>(server.activeTunnel ?? null);

  const wsRef = useRef<WebSocket | null>(null);
  const logBoxRef = useRef<HTMLDivElement | null>(null);

  const canWrite = !server.user_permissions || server.user_permissions.includes('console.write');
  const canPower = !server.user_permissions || server.user_permissions.includes('power.control');

  const refreshPlayerQuery = useCallback(async () => {
    setQuerying(true);
    try {
      const res = await apiRequest<{ query: MinecraftQueryResult }>(
        `/api/servers/${server.id}/query`,
        { token }
      );
      setQueryResult(res.query);
    } catch {
      // Keep previous or offline fallback
    } finally {
      setQuerying(false);
    }
  }, [server.id, token]);

  const refreshTunnel = useCallback(async () => {
    try {
      const res = await apiRequest<{ tunnel: TunnelStatus }>(
        `/api/servers/${server.id}/tunnels`,
        { token }
      );
      setTunnel(res.tunnel);
    } catch {
      // Ignore if subuser lacks network.manage
    }
  }, [server.id, token]);

  useEffect(() => {
    refreshPlayerQuery();
    refreshTunnel();
    const poll = window.setInterval(() => {
      refreshPlayerQuery();
      refreshTunnel();
    }, 15_000);
    return () => window.clearInterval(poll);
  }, [refreshPlayerQuery, refreshTunnel]);

  useEffect(() => {
    let closed = false;
    let reconnectTimer: number | undefined;

    const connect = () => {
      if (closed) return;
      setWsState('connecting');
      const ws = new WebSocket(getConsoleWsUrl(server.id));
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth', token, serverId: server.id }));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg.type === 'init') {
            setWsState('connected');
            setWsError(null);
            setStatus(msg.status);
            if (msg.engineMode) setEngineMode(msg.engineMode);
            if (typeof msg.nodeConnected === 'boolean') setNodeConnected(msg.nodeConnected);
            setUptimeSec(msg.uptimeSec ?? 0);
            setLogs(Array.isArray(msg.logs) ? msg.logs : []);
            setHistory(Array.isArray(msg.history) ? msg.history : []);
            onStatusChange?.(msg.status);
          } else if (msg.type === 'log' && msg.entry) {
            setLogs((prev) => [...prev.slice(-260), msg.entry]);
          } else if (msg.type === 'status') {
            setStatus(msg.status);
            if (msg.engineMode) setEngineMode(msg.engineMode);
            if (typeof msg.nodeConnected === 'boolean') setNodeConnected(msg.nodeConnected);
            if (typeof msg.uptimeSec === 'number') setUptimeSec(msg.uptimeSec);
            onStatusChange?.(msg.status);
          } else if (msg.type === 'stats' && msg.stats) {
            setHistory((prev) => [...prev.slice(-29), msg.stats]);
            if (typeof msg.uptimeSec === 'number') setUptimeSec(msg.uptimeSec);
          } else if (msg.type === 'error') {
            setWsError(msg.message || 'WebSocket error');
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (!closed) {
          setWsState('reconnecting');
          reconnectTimer = window.setTimeout(connect, 2200);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (wsRef.current) wsRef.current.close();
    };
  }, [server.id, token, onStatusChange]);

  useEffect(() => {
    const el = logBoxRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [logs]);

  const sendPower = (signal: 'start' | 'stop' | 'restart' | 'kill') => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'power', signal }));
    }
  };

  const handleSendCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = command.trim();
    if (!trimmed) return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'command', command: trimmed }));
      setCommand('');
    }
  };

  const joinAddress = server.join_address || `${server.ip_address}:${server.port}`;

  const handleCopyAddress = async () => {
    try {
      await navigator.clipboard.writeText(joinAddress);
      setCopiedAddr(true);
      notify(`Copied ${joinAddress}`, 'success');
      setTimeout(() => setCopiedAddr(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCopyTunnelAddress = async () => {
    if (!tunnel?.publicAddress) return;
    try {
      await navigator.clipboard.writeText(tunnel.publicAddress);
      setCopiedTunnel(true);
      notify(`Copied Tunnel IP: ${tunnel.publicAddress}`, 'success');
      setTimeout(() => setCopiedTunnel(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const latest: TelemetryPoint =
    status === 'offline'
      ? {
          ts: Date.now(),
          cpu: 0,
          memoryMb: 0,
          diskMb: history[history.length - 1]?.diskMb ?? server.liveStats?.diskMb ?? 0,
          netInKbps: 0,
          netOutKbps: 0,
        }
      : history[history.length - 1] ?? {
          ts: Date.now(),
          cpu: 0,
          memoryMb: 0,
          diskMb: 0,
          netInKbps: 0,
          netOutKbps: 0,
        };

  const chartData = useMemo(
    () =>
      history.map((pt) => ({
        time: formatClock(pt.ts),
        cpu: pt.cpu,
        memoryMb: pt.memoryMb,
        diskMb: pt.diskMb,
        netIn: pt.netInKbps,
        netOut: pt.netOutKbps,
      })),
    [history]
  );

  const isOnline = status === 'online';
  const isTransitioning = status === 'starting' || status === 'stopping';
  const liveTunnelAddr = tunnel?.status === 'connected' ? tunnel.publicAddress : null;

  return (
    <div className="space-y-5">
      {server.suspended && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/35 text-sm text-red-200 flex items-center gap-2.5"
        >
          <Ban className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
          <span>
            This server is currently <strong>suspended</strong> by an administrator. Power start and
            restart controls are locked until unsuspended.
          </span>
        </div>
      )}

      {!nodeConnected && engineMode === 'offline' && (
        <div className="px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <WifiOff className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span>
              Node <strong>{server.node_name ?? `#${server.node_id}`}</strong> Daemon is currently{' '}
              <strong>offline</strong>. Run <code className="font-mono text-amber-100">sudo bash setup.sh</code>{' '}
              (Option 2: Install TigerCloud Daemon) on your VPS with this node&apos;s{' '}
              <code className="font-mono text-amber-100">tc_node_...</code> token to enable live Docker containers.
            </span>
          </div>
        </div>
      )}

      {/* Power & Quick Address / Tunnel IP Bar */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                isOnline
                  ? 'bg-emerald-400'
                  : isTransitioning
                    ? 'bg-amber-400 animate-pulse'
                    : 'bg-slate-600'
              }`}
            />
            <span className="font-display text-sm font-semibold text-white capitalize">
              {status}
            </span>
          </div>

          <span className="text-slate-700">|</span>

          <button
            type="button"
            onClick={handleCopyAddress}
            data-testid="console-copy-join-addr"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#0B0F19] border border-slate-800 font-mono text-xs text-[#00F0FF] hover:border-[#00F0FF] transition-colors cursor-pointer"
          >
            <span>{joinAddress}</span>
            {copiedAddr ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>

          {/* 1-Click Copy Tunnel IP button when Playit.gg or Pinggy.io tunnel is active */}
          {liveTunnelAddr && (
            <button
              type="button"
              onClick={handleCopyTunnelAddress}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/15 border border-emerald-500/40 font-mono text-xs text-emerald-300 hover:bg-emerald-500/25 transition-colors cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-emerald-400" />
              <span>Tunnel: {liveTunnelAddr}</span>
              {copiedTunnel ? (
                <Check className="w-3.5 h-3.5 text-emerald-300" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-emerald-400" />
              )}
            </button>
          )}

          <span className="inline-flex items-center gap-1.5 text-xs text-slate-400 font-mono tabular-nums">
            <Clock className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            {formatUptime(uptimeSec)}
          </span>

          <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
            <Box
              className={`w-3.5 h-3.5 ${
                engineMode === 'offline' ? 'text-slate-500' : 'text-emerald-400'
              }`}
              aria-hidden="true"
            />
            {engineMode === 'daemon'
              ? 'Node Daemon Live'
              : engineMode === 'docker'
                ? 'Local Docker Engine'
                : 'Daemon Offline'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canPower || isOnline || isTransitioning || server.suspended}
            onClick={() => sendPower('start')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 text-[#050A14] text-xs font-semibold hover:bg-emerald-400 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            Start
          </button>
          <button
            type="button"
            disabled={!canPower || status === 'offline' || server.suspended}
            onClick={() => sendPower('restart')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-semibold hover:bg-amber-500/25 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
            Restart
          </button>
          <button
            type="button"
            disabled={!canPower || status === 'offline'}
            onClick={() => sendPower('stop')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-500/15 border border-red-500/35 text-red-300 text-xs font-semibold hover:bg-red-500/25 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <Square className="w-3.5 h-3.5" aria-hidden="true" />
            Stop
          </button>
          <button
            type="button"
            disabled={!canPower || status === 'offline'}
            onClick={() => sendPower('kill')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-700 text-slate-300 text-xs font-medium hover:border-red-500/50 hover:text-red-300 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <Skull className="w-3.5 h-3.5" aria-hidden="true" />
            Kill
          </button>
        </div>
      </div>

      {/* Real Minecraft Server Query Card (minecraft-server-util — zero fake players) */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#0B0F19] border border-slate-800 flex items-center justify-center">
              <Users
                className={`w-4 h-4 ${
                  queryResult?.online ? 'text-emerald-400' : 'text-slate-500'
                }`}
              />
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Live Player Query</div>
              <div className="font-mono text-sm font-semibold text-white tabular-nums">
                {queryResult?.online ? queryResult.playersOnline : 0} /{' '}
                {queryResult?.online ? queryResult.playersMax : 0}{' '}
                <span className="text-xs font-normal text-slate-400">Players</span>
              </div>
            </div>
          </div>

          <div className="h-7 w-px bg-slate-800 hidden sm:block" />

          <div className="text-xs">
            {queryResult?.online ? (
              <div className="space-y-0.5">
                <div className="text-slate-200 font-medium">
                  {queryResult.motd || 'Minecraft Server Online'}{' '}
                  <span className="font-mono text-[11px] text-emerald-400 ml-1">
                    {queryResult.latencyMs}ms
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {queryResult.playerList.length > 0 ? (
                    queryResult.playerList.map((p) => (
                      <span
                        key={p.id || p.name}
                        className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 font-mono text-[11px] text-emerald-300"
                      >
                        {p.name}
                      </span>
                    ))
                  ) : (
                    <span className="text-slate-500">No players currently connected</span>
                  )}
                </div>
              </div>
            ) : (
              <div className="text-slate-400">
                Server is offline or query unreachable at{' '}
                <span className="font-mono text-slate-300">
                  {queryResult ? `${queryResult.host}:${queryResult.port}` : `${server.ip_address}:${server.port}`}
                </span>
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={refreshPlayerQuery}
          disabled={querying}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs text-slate-200 hover:border-[#00F0FF] hover:text-[#00F0FF] cursor-pointer self-start md:self-center shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${querying ? 'animate-spin' : ''}`} />
          Query Server
        </button>
      </div>

      {wsError && (
        <div
          role="alert"
          className="px-4 py-2.5 rounded-lg bg-red-500/10 border border-red-500/35 text-xs text-red-300"
        >
          {wsError}
        </div>
      )}

      {/* Terminal Panel (Live Node Daemon / Docker stdout & stderr) */}
      <div className="bg-[#090D16] border border-slate-800/90 rounded-xl overflow-hidden flex flex-col">
        <div className="px-4 py-2.5 border-b border-slate-800/80 bg-[#111827] flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-mono text-slate-300">
            <span className="text-[#00F0FF]">container@tigercloud~</span>
            <span className="text-slate-500">{server.uuid}</span>
            <span className="text-slate-600 hidden sm:inline">
              · {wsState === 'connected' ? 'websocket connected' : wsState}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setLogs([])}
            className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Clear
          </button>
        </div>

        <div
          ref={logBoxRef}
          data-testid="console-output"
          className="tc-console-preserve h-[360px] overflow-y-auto p-4 font-mono text-xs leading-relaxed space-y-1 bg-[#060911]"
        >
          {logs.length === 0 ? (
            <div className="text-slate-500">
              {isOnline
                ? 'Waiting for container stdout/stderr...'
                : 'Server is offline. Start the container on a connected Node Daemon to view live console output.'}
            </div>
          ) : (
            logs.map((entry) => {
              const colorClass =
                entry.level === 'error'
                  ? 'text-red-400'
                  : entry.level === 'warn'
                    ? 'text-amber-300'
                    : entry.level === 'system'
                      ? 'text-[#00F0FF]'
                      : entry.level === 'input'
                        ? 'text-[#FFD700]'
                        : 'text-slate-200';
              return (
                <div key={entry.id} className={`break-words whitespace-pre-wrap ${colorClass}`}>
                  <span className="text-slate-600 mr-2 select-none">[{entry.ts}]</span>
                  <span>{entry.text}</span>
                </div>
              );
            })
          )}
        </div>

        <form
          onSubmit={handleSendCommand}
          className="border-t border-slate-800/80 bg-[#111827] px-3 py-2.5 flex items-center gap-2"
        >
          <span className="font-mono text-xs text-[#00F0FF] pl-1 select-none">&gt;_</span>
          <input
            type="text"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            disabled={!canWrite || server.suspended}
            placeholder={
              !canWrite
                ? 'Read-only console permission'
                : isOnline
                  ? 'Send command directly to container stdin...'
                  : 'Server is offline — start container to send commands'
            }
            aria-label="Send server console command"
            className="flex-1 bg-transparent font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none py-1 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!command.trim() || !canWrite || server.suspended}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] disabled:opacity-40 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            Send
          </button>
        </form>
      </div>

      {/* Real-Time Recharts Telemetry Grid (0% / 0 MiB when offline) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* CPU Chart */}
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
              <Cpu className="w-4 h-4 text-[#00F0FF]" aria-hidden="true" />
              <span>CPU Load</span>
            </div>
            <div className="font-mono tabular-nums text-xs text-white">
              {latest.cpu.toFixed(1)}%{' '}
              <span className="text-slate-500">/ {server.cpu_percent}%</span>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={135}>
            <AreaChart data={chartData} margin={{ top: 4, right: 6, left: -24, bottom: 0 }}>
              <defs>
                <linearGradient id="cpuGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={themeMeta.accent} stopOpacity={0.35} />
                  <stop offset="95%" stopColor={themeMeta.accent} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={themeMeta.chartGrid} vertical={false} />
              <XAxis dataKey="time" hide />
              <YAxis domain={[0, Math.max(100, server.cpu_percent)]} tick={{ fill: '#64748B', fontSize: 10 }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'var(--tc-card)',
                  border: '1px solid var(--tc-border)',
                  color: 'var(--tc-text)',
                  fontSize: 11,
                }}
              />
              <Area
                type="monotone"
                dataKey="cpu"
                name="CPU %"
                stroke={themeMeta.accent}
                strokeWidth={2}
                fill="url(#cpuGrad)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Memory Chart */}
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
              <MemoryStick className="w-4 h-4 text-blue-400" aria-hidden="true" />
              <span>Memory Usage</span>
            </div>
            <div className="font-mono tabular-nums text-xs text-white">
              {latest.memoryMb} MiB{' '}
              <span className="text-slate-500">/ {server.memory_mb} MiB</span>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={135}>
            <AreaChart data={chartData} margin={{ top: 4, right: 6, left: -16, bottom: 0 }}>
              <defs>
                <linearGradient id="ramGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={themeMeta.secondary} stopOpacity={0.35} />
                  <stop offset="95%" stopColor={themeMeta.secondary} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={themeMeta.chartGrid} vertical={false} />
              <XAxis dataKey="time" hide />
              <YAxis domain={[0, server.memory_mb]} tick={{ fill: '#64748B', fontSize: 10 }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'var(--tc-card)',
                  border: '1px solid var(--tc-border)',
                  color: 'var(--tc-text)',
                  fontSize: 11,
                }}
              />
              <Area
                type="monotone"
                dataKey="memoryMb"
                name="RAM (MiB)"
                stroke={themeMeta.secondary}
                strokeWidth={2}
                fill="url(#ramGrad)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Disk Usage Chart */}
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
              <HardDrive className="w-4 h-4 text-[#FFD700]" aria-hidden="true" />
              <span>Disk Footprint</span>
            </div>
            <div className="font-mono tabular-nums text-xs text-white">
              {latest.diskMb} MiB{' '}
              <span className="text-slate-500">/ {server.disk_mb} MiB</span>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={135}>
            <AreaChart data={chartData} margin={{ top: 4, right: 6, left: -16, bottom: 0 }}>
              <defs>
                <linearGradient id="diskGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#FFD700" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#FFD700" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
              <XAxis dataKey="time" hide />
              <YAxis domain={[0, Math.max(100, latest.diskMb * 2)]} tick={{ fill: '#64748B', fontSize: 10 }} />
              <Tooltip
                contentStyle={{ backgroundColor: '#0B0F19', border: '1px solid #334155', fontSize: 11 }}
              />
              <Area
                type="monotone"
                dataKey="diskMb"
                name="Disk (MiB)"
                stroke="#FFD700"
                strokeWidth={2}
                fill="url(#diskGrad)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Network In / Out Chart */}
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
              <Network className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <span>Network I/O</span>
            </div>
            <div className="font-mono tabular-nums text-xs text-slate-300 flex items-center gap-3">
              <span className="text-emerald-400">↓ {latest.netInKbps} KB/s</span>
              <span className="text-violet-400">↑ {latest.netOutKbps} KB/s</span>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={135}>
            <AreaChart data={chartData} margin={{ top: 4, right: 6, left: -16, bottom: 0 }}>
              <defs>
                <linearGradient id="netInGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10B981" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="netOutGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#A78BFA" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#A78BFA" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
              <XAxis dataKey="time" hide />
              <YAxis tick={{ fill: '#64748B', fontSize: 10 }} />
              <Tooltip
                contentStyle={{ backgroundColor: '#0B0F19', border: '1px solid #334155', fontSize: 11 }}
              />
              <Area
                type="monotone"
                dataKey="netIn"
                name="Inbound (KB/s)"
                stroke="#10B981"
                strokeWidth={2}
                fill="url(#netInGrad)"
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="netOut"
                name="Outbound (KB/s)"
                stroke="#A78BFA"
                strokeWidth={2}
                fill="url(#netOutGrad)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Compact Docker/Node Metadata Strip */}
      <div className="bg-[#111827] border border-slate-800/80 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
        <div className="flex items-center gap-2">
          <Activity className="w-3.5 h-3.5 text-[#00F0FF]" aria-hidden="true" />
          <span>Image:</span>
          <code className="font-mono text-slate-200">{server.docker_image}</code>
        </div>
        <div className="flex items-center gap-2">
          <span>Node:</span>
          <span className="text-slate-200">{server.node_name ?? `Node #${server.node_id}`}</span>
          <span className="text-slate-600">({server.node_fqdn})</span>
        </div>
      </div>
    </div>
  );
}
