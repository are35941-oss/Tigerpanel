import React, { useEffect, useRef, useState } from 'react';
import {
  Clock,
  Cpu,
  HardDrive,
  Play,
  RotateCw,
  Send,
  Skull,
  Square,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { getConsoleWsUrl } from '../lib/api';
import { formatMemoryMb, formatUptime } from '../lib/format';
import { ConsoleLogEntry, ServerItem, TelemetryPoint } from '../types';
import { ResourceChart } from './ResourceChart';

interface ServerConsoleTabProps {
  server: ServerItem;
  token: string;
  onStatusChange: (status: ServerItem['status']) => void;
}

export function ServerConsoleTab({ server, token, onStatusChange }: ServerConsoleTabProps) {
  const [wsState, setWsState] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [status, setStatus] = useState<ServerItem['status']>(server.status);
  const [logs, setLogs] = useState<ConsoleLogEntry[]>([]);
  const [history, setHistory] = useState<TelemetryPoint[]>(
    server.liveStats ? [server.liveStats] : []
  );
  const [uptimeSec, setUptimeSec] = useState(server.uptimeSec ?? 0);
  const [playersOnline, setPlayersOnline] = useState(server.playersOnline ?? 0);
  const [command, setCommand] = useState('');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyCursor, setHistoryCursor] = useState(-1);

  const wsRef = useRef<WebSocket | null>(null);
  const logContainerRef = useRef<HTMLDivElement | null>(null);
  const onStatusRef = useRef(onStatusChange);
  onStatusRef.current = onStatusChange;

  useEffect(() => {
    let active = true;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (!active) return;
      setWsState('connecting');
      const socket = new WebSocket(getConsoleWsUrl());
      wsRef.current = socket;

      socket.onopen = () => {
        if (!active) return;
        socket.send(
          JSON.stringify({
            type: 'auth',
            token,
            serverId: server.id,
          })
        );
      };

      socket.onmessage = (event) => {
        if (!active) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'init') {
            setWsState('connected');
            setStatus(msg.status);
            onStatusRef.current(msg.status);
            setUptimeSec(msg.uptimeSec ?? 0);
            setPlayersOnline(msg.playersOnline ?? 0);
            setLogs(Array.isArray(msg.logs) ? msg.logs : []);
            setHistory(Array.isArray(msg.history) ? msg.history : []);
          } else if (msg.type === 'console' && msg.entry) {
            setLogs((prev) => {
              if (prev.some((l) => l.id === msg.entry.id)) return prev;
              const next = [...prev, msg.entry];
              return next.length > 250 ? next.slice(next.length - 250) : next;
            });
          } else if (msg.type === 'clear' && Array.isArray(msg.logs)) {
            setLogs(msg.logs);
          } else if (msg.type === 'status' && msg.status) {
            setStatus(msg.status);
            onStatusRef.current(msg.status);
            setUptimeSec(msg.uptimeSec ?? 0);
            setPlayersOnline(msg.playersOnline ?? 0);
          } else if (msg.type === 'stats' && msg.point) {
            setUptimeSec(msg.uptimeSec ?? 0);
            setPlayersOnline(msg.playersOnline ?? 0);
            setHistory((prev) => {
              const next = [...prev, msg.point as TelemetryPoint];
              return next.length > 30 ? next.slice(next.length - 30) : next;
            });
          }
        } catch {
          // Ignore malformed frame
        }
      };

      socket.onclose = () => {
        if (!active) return;
        setWsState('disconnected');
        reconnectTimer = setTimeout(connect, 2500);
      };

      socket.onerror = () => {
        socket.close();
      };
    };

    connect();

    return () => {
      active = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [server.id, token]);

  // Keep terminal scrolled to bottom on new output
  useEffect(() => {
    const el = logContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logs]);

  const sendPower = (signal: 'start' | 'stop' | 'restart' | 'kill') => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'power', signal }));
    }
  };

  const sendCommand = (rawCmd: string) => {
    const trimmed = rawCmd.trim();
    if (!trimmed) return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'command', command: trimmed }));
      setCmdHistory((prev) => [trimmed, ...prev.slice(0, 29)]);
      setHistoryCursor(-1);
      setCommand('');
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendCommand(command);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cmdHistory.length === 0) return;
      const nextIdx = Math.min(cmdHistory.length - 1, historyCursor + 1);
      setHistoryCursor(nextIdx);
      setCommand(cmdHistory[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyCursor <= 0) {
        setHistoryCursor(-1);
        setCommand('');
      } else {
        const nextIdx = historyCursor - 1;
        setHistoryCursor(nextIdx);
        setCommand(cmdHistory[nextIdx]);
      }
    }
  };

  const latest = history[history.length - 1] ?? {
    ts: Date.now(),
    cpu: 0,
    memoryMb: 0,
    diskMb: Math.round(server.disk_mb * 0.18),
    netInKbps: 0,
    netOutKbps: 0,
  };

  const isOnline = status === 'online';
  const isTransitioning = status === 'starting' || status === 'stopping';

  return (
    <div className="space-y-5">
      {/* Power controls & live session bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-[#0D131F] border border-slate-800/90 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
          <div className="flex items-center gap-2">
            {wsState === 'connected' ? (
              <Wifi className="w-3.5 h-3.5 text-[#00F0FF]" aria-hidden="true" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
            )}
            <span className="text-slate-300 font-medium">
              {wsState === 'connected'
                ? 'WebSocket Stream Connected'
                : wsState === 'connecting'
                  ? 'Connecting to Daemon...'
                  : 'Reconnecting...'}
            </span>
          </div>

          <span aria-hidden="true" className="text-slate-700 hidden sm:inline">·</span>

          <div className="flex items-center gap-1.5 text-slate-400 font-mono tabular-nums">
            <Clock className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <span>Uptime: {formatUptime(uptimeSec)}</span>
          </div>

          <span aria-hidden="true" className="text-slate-700 hidden sm:inline">·</span>

          <div className="flex items-center gap-1.5 text-slate-400 font-mono tabular-nums">
            <Users className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <span>Players: {playersOnline}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isOnline || isTransitioning || wsState !== 'connected'}
            onClick={() => sendPower('start')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-semibold hover:bg-emerald-500/25 disabled:opacity-35 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            Start
          </button>
          <button
            type="button"
            disabled={isTransitioning || wsState !== 'connected'}
            onClick={() => sendPower('restart')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2563EB]/20 border border-[#3B82F6]/45 text-[#93C5FD] text-xs font-semibold hover:bg-[#2563EB]/30 disabled:opacity-35 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
            Restart
          </button>
          <button
            type="button"
            disabled={status === 'offline' || isTransitioning || wsState !== 'connected'}
            onClick={() => sendPower('stop')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-500/15 border border-red-500/40 text-red-300 text-xs font-semibold hover:bg-red-500/25 disabled:opacity-35 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
          >
            <Square className="w-3.5 h-3.5" aria-hidden="true" />
            Stop
          </button>
          <button
            type="button"
            disabled={status === 'offline' || wsState !== 'connected'}
            onClick={() => sendPower('kill')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800/80 border border-slate-700 text-slate-300 text-xs font-medium hover:border-red-500/50 hover:text-red-300 disabled:opacity-35 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
          >
            <Skull className="w-3.5 h-3.5" aria-hidden="true" />
            Kill
          </button>
        </div>
      </div>

      {/* Main layout: Terminal (left 8 cols) + Live Metrics (right 4 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-8 flex flex-col rounded-xl bg-[#05080F] border border-slate-800/90 overflow-hidden">
          {/* Terminal output viewport */}
          <div
            ref={logContainerRef}
            data-testid="console-output"
            className="h-[420px] overflow-y-auto p-4 font-mono text-[12.5px] leading-relaxed space-y-1"
          >
            {logs.length === 0 ? (
              <div className="text-slate-500">Waiting for daemon console stream...</div>
            ) : (
              logs.map((entry) => (
                <div key={entry.id} className="flex items-start gap-2.5 break-words">
                  <span className="text-slate-600 select-none shrink-0 tabular-nums">
                    [{entry.ts}]
                  </span>
                  <span
                    className={
                      'min-w-0 ' +
                      (entry.level === 'system'
                        ? 'text-[#00F0FF]'
                        : entry.level === 'input'
                          ? 'text-[#FFD700] font-medium'
                          : entry.level === 'warn'
                            ? 'text-amber-300'
                            : entry.level === 'error'
                              ? 'text-red-400'
                              : 'text-slate-200')
                    }
                  >
                    {entry.text}
                  </span>
                </div>
              ))
            )}
          </div>

          {/* Quick command suggestions */}
          <div className="px-4 py-2 border-t border-slate-800/70 bg-[#090F1B] flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-slate-500">Quick commands:</span>
            {['help', 'tps', 'list', 'save-all', 'version'].map((cmd) => (
              <button
                key={cmd}
                type="button"
                onClick={() => sendCommand(cmd)}
                className="px-2 py-0.5 text-[11px] font-mono text-slate-300 bg-[#11192B] border border-slate-800 rounded hover:border-[#00F0FF]/60 hover:text-[#00F0FF] transition-colors cursor-pointer"
              >
                {cmd}
              </button>
            ))}
          </div>

          {/* Command input form */}
          <form
            onSubmit={handleFormSubmit}
            className="flex items-center gap-2 px-4 py-3 border-t border-slate-800 bg-[#0B111E]"
          >
            <span className="font-mono text-sm text-[#00F0FF] select-none" aria-hidden="true">
              $
            </span>
            <input
              type="text"
              aria-label="Console command input"
              placeholder='Type a command (e.g. "help", "tps", "say Hello") and press Enter...'
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              onKeyDown={handleKeyDown}
              className="flex-1 bg-transparent font-mono text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!command.trim() || wsState !== 'connected'}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              Send
            </button>
          </form>
        </div>

        {/* Right telemetry column */}
        <div className="xl:col-span-4 space-y-4">
          <ResourceChart
            label="CPU Utilization"
            valueText={`${latest.cpu.toFixed(1)}%`}
            limitText={`${server.cpu_percent}%`}
            values={history.map((p) => p.cpu)}
            max={server.cpu_percent}
            strokeColor="#3B82F6"
            fillColor="#3B82F6"
          />

          <ResourceChart
            label="Memory Usage"
            valueText={formatMemoryMb(latest.memoryMb)}
            limitText={formatMemoryMb(server.memory_mb)}
            values={history.map((p) => p.memoryMb)}
            max={server.memory_mb}
            strokeColor="#00F0FF"
            fillColor="#00F0FF"
          />

          <div className="bg-[#0D131F] border border-slate-800/90 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 text-slate-400">
                <HardDrive className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                Storage Quota
              </span>
              <span className="font-mono tabular-nums text-slate-200">
                {formatMemoryMb(latest.diskMb)} / {formatMemoryMb(server.disk_mb)}
              </span>
            </div>
            <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-slate-300"
                style={{
                  width: `${Math.min(100, Math.round((latest.diskMb / Math.max(1, server.disk_mb)) * 100))}%`,
                }}
              />
            </div>

            <div className="pt-2 border-t border-slate-800/80 grid grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-slate-500">Network Inbound</div>
                <div className="font-mono tabular-nums text-slate-200 mt-0.5">
                  {latest.netInKbps} KB/s
                </div>
              </div>
              <div>
                <div className="text-slate-500">Network Outbound</div>
                <div className="font-mono tabular-nums text-slate-200 mt-0.5">
                  {latest.netOutKbps} KB/s
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 text-slate-500">
                <Cpu className="w-3.5 h-3.5" aria-hidden="true" />
                Node
              </span>
              <span className="font-mono text-slate-300 truncate max-w-[190px]">
                {server.node_fqdn ?? server.node_name}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
