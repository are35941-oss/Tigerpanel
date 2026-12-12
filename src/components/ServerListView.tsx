import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Play,
  Plus,
  RotateCw,
  Search,
  Server as ServerIcon,
  Square,
  Terminal,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatEggLabel, formatMemoryMb } from '../lib/format';
import { ServerItem, User } from '../types';

interface ServerListViewProps {
  token: string;
  user: User;
  onSelectServer: (serverId: number) => void;
  onGoCreateServer: () => void;
}

export function ServerListView({
  token,
  user,
  onSelectServer,
  onGoCreateServer,
}: ServerListViewProps) {
  const [servers, setServers] = useState<ServerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'offline'>('all');
  const [scopeAll, setScopeAll] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const isPrivileged = user.role === 'OWNER' || user.role === 'ADMIN';

  const fetchServers = async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const url = scopeAll && isPrivileged ? '/api/servers?scope=all' : '/api/servers';
      const data = await apiRequest<{ servers: ServerItem[] }>(url, { token });
      setServers(data.servers);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load servers.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchServers(true);
    const interval = setInterval(() => fetchServers(false), 4000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, scopeAll]);

  const handleQuickPower = async (serverId: number, signal: 'start' | 'stop' | 'restart') => {
    setBusyId(serverId);
    try {
      await apiRequest(`/api/servers/${serverId}/power`, {
        method: 'POST',
        token,
        body: { signal },
      });
      await fetchServers(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Power action failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyAddress = (srv: ServerItem) => {
    const addr = `${srv.ip_address}:${srv.port}`;
    navigator.clipboard?.writeText(addr).catch(() => {});
    setCopiedId(srv.id);
    setTimeout(() => setCopiedId((curr) => (curr === srv.id ? null : curr)), 1800);
  };

  const filtered = servers.filter((s) => {
    const matchesQuery =
      !query.trim() ||
      s.name.toLowerCase().includes(query.toLowerCase()) ||
      `${s.ip_address}:${s.port}`.includes(query) ||
      s.uuid.toLowerCase().includes(query.toLowerCase());
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'online' && (s.status === 'online' || s.status === 'starting')) ||
      (statusFilter === 'offline' && (s.status === 'offline' || s.status === 'stopping'));
    return matchesQuery && matchesStatus;
  });

  const onlineCount = servers.filter((s) => s.status === 'online').length;
  const totalRam = servers.reduce((sum, s) => sum + s.memory_mb, 0);

  return (
    <div className="space-y-6">
      {/* Page header & summary metrics */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white tracking-tight">
            Game Servers
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Monitor active instances, launch live consoles, and control server power states.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono tabular-nums text-xs text-slate-400">
          <div className="whitespace-nowrap">
            <span className="text-slate-500">Instances</span>{' '}
            <span className="text-slate-100 font-semibold">{servers.length}</span>
          </div>
          <div aria-hidden="true" className="text-slate-700 hidden sm:block">·</div>
          <div className="whitespace-nowrap">
            <span className="text-slate-500">Online</span>{' '}
            <span className="text-emerald-400 font-semibold">{onlineCount}</span>
          </div>
          <div aria-hidden="true" className="text-slate-700 hidden sm:block">·</div>
          <div className="whitespace-nowrap">
            <span className="text-slate-500">Allocated RAM</span>{' '}
            <span className="text-[#00F0FF] font-semibold">{formatMemoryMb(totalRam)}</span>
          </div>
        </div>
      </div>

      {/* Filter toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Search servers"
            placeholder="Filter by server name, UUID, or IP:Port..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-[#0D131F] border border-slate-800 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#00F0FF] transition-colors"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filter by server status"
            className="inline-flex items-center gap-1 p-1 bg-[#0D131F] border border-slate-800 rounded-lg"
          >
            {(['all', 'online', 'offline'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap cursor-pointer ${
                  statusFilter === tab
                    ? 'bg-[#172338] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          {isPrivileged && (
            <button
              type="button"
              onClick={() => setScopeAll((v) => !v)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                scopeAll
                  ? 'bg-[#2563EB]/20 border-[#3B82F6]/50 text-[#60A5FA]'
                  : 'bg-[#0D131F] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {scopeAll ? 'Showing All Cluster Servers' : 'Show All Cluster Servers'}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/35 text-sm text-red-300"
        >
          {error}
        </div>
      )}

      {/* Server rows */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((n) => (
            <div
              key={n}
              className="h-[104px] rounded-xl bg-[#0D131F] border border-slate-800/80 animate-pulse"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl bg-[#0D131F] border border-slate-800/90 p-12 text-center">
          <ServerIcon className="w-10 h-10 text-slate-600 mx-auto mb-3" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold text-white">
            {servers.length === 0 ? 'No servers assigned yet' : 'No matching servers'}
          </h2>
          <p className="text-sm text-slate-400 mt-1 max-w-md mx-auto">
            {servers.length === 0
              ? isPrivileged
                ? 'Provision your first game server instance from the Admin Panel.'
                : 'An administrator has not assigned a game server to your account yet.'
              : 'Adjust your search query or status filter to see your instances.'}
          </p>
          {servers.length === 0 && isPrivileged && (
            <button
              type="button"
              onClick={onGoCreateServer}
              className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-sm font-semibold hover:bg-[#38F5FF] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Create Server
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3" data-testid="server-list">
          {filtered.map((srv) => {
            const isOnline = srv.status === 'online';
            const isTransitioning = srv.status === 'starting' || srv.status === 'stopping';
            const cpuUsed = srv.liveStats?.cpu ?? 0;
            const memUsed = srv.liveStats?.memoryMb ?? 0;
            const memPct = Math.min(100, Math.round((memUsed / Math.max(1, srv.memory_mb)) * 100));

            return (
              <article
                key={srv.id}
                className="rounded-xl bg-[#0D131F] border border-slate-800/90 hover:border-slate-700 transition-colors p-5"
              >
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-5">
                  {/* Left: Identity + unboxed metadata */}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onSelectServer(srv.id)}
                        className="font-display text-base font-semibold text-white hover:text-[#00F0FF] transition-colors text-left truncate cursor-pointer"
                      >
                        {srv.name}
                      </button>

                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${
                          isOnline
                            ? 'text-emerald-400'
                            : isTransitioning
                              ? 'text-amber-400'
                              : 'text-slate-400'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`w-2 h-2 rounded-full ${
                            isOnline
                              ? 'bg-emerald-400'
                              : isTransitioning
                                ? 'bg-amber-400'
                                : 'bg-slate-600'
                          }`}
                        />
                        {srv.status === 'online'
                          ? 'Online'
                          : srv.status === 'starting'
                            ? 'Starting'
                            : srv.status === 'stopping'
                              ? 'Stopping'
                              : 'Offline'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400">
                      <span className="font-mono text-slate-300">{srv.uuid}</span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span>{formatEggLabel(srv.egg)}</span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span>{srv.node_name ?? `Node #${srv.node_id}`}</span>
                      {scopeAll && srv.owner_username && (
                        <>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span>Owner: {srv.owner_username}</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Middle: Endpoint + CPU/RAM telemetry */}
                  <div className="grid grid-cols-1 sm:grid-cols-[1.1fr_1fr_1fr] gap-4 xl:gap-5 xl:w-[520px] shrink-0">
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-500 mb-1">Endpoint</div>
                      <button
                        type="button"
                        onClick={() => handleCopyAddress(srv)}
                        aria-label={`Copy address ${srv.ip_address}:${srv.port} for ${srv.name}`}
                        className="inline-flex items-center gap-1.5 font-mono tabular-nums text-xs text-slate-200 hover:text-[#00F0FF] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <span>
                          {srv.ip_address}:{srv.port}
                        </span>
                        {copiedId === srv.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                        )}
                      </button>
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 mb-1">
                        <span className="whitespace-nowrap">RAM</span>
                        <span className="font-mono tabular-nums text-slate-300 whitespace-nowrap">
                          {formatMemoryMb(memUsed)} / {formatMemoryMb(srv.memory_mb)}
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#00F0FF] transition-all duration-300"
                          style={{ width: `${memPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 mb-1">
                        <span className="whitespace-nowrap">CPU</span>
                        <span className="font-mono tabular-nums text-slate-300 whitespace-nowrap">
                          {cpuUsed.toFixed(1)}% / {srv.cpu_percent}%
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#3B82F6] transition-all duration-300"
                          style={{
                            width: `${Math.min(100, Math.round((cpuUsed / Math.max(1, srv.cpu_percent)) * 100))}%`,
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Right: Quick power controls + Manage */}
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === srv.id || isOnline || isTransitioning}
                      onClick={() => handleQuickPower(srv.id, 'start')}
                      aria-label={`Start ${srv.name}`}
                      title="Start server"
                      className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    >
                      <Play className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={busyId === srv.id || isTransitioning}
                      onClick={() => handleQuickPower(srv.id, 'restart')}
                      aria-label={`Restart ${srv.name}`}
                      title="Restart server"
                      className="p-2 rounded-lg bg-[#2563EB]/12 border border-[#3B82F6]/30 text-[#60A5FA] hover:bg-[#2563EB]/25 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    >
                      <RotateCw className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={busyId === srv.id || srv.status === 'offline' || isTransitioning}
                      onClick={() => handleQuickPower(srv.id, 'stop')}
                      aria-label={`Stop ${srv.name}`}
                      title="Stop server"
                      className="p-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 hover:bg-red-500/20 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    >
                      <Square className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectServer(srv.id)}
                      className="ml-1 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#131C2E] border border-slate-700 text-xs font-semibold text-slate-100 hover:border-[#00F0FF] hover:text-[#00F0FF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
                      Manage
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
