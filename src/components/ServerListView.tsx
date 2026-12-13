import { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  Check,
  Copy,
  Cpu,
  HardDrive,
  MemoryStick,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  Server as ServerIcon,
  Square,
  Terminal,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ServerItem, User } from '../types';
import { useToast } from './ToastProvider';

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
  const { notify } = useToast();
  const [servers, setServers] = useState<ServerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [scopeAll, setScopeAll] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const isPrivileged = user.role === 'OWNER' || user.role === 'ADMIN';

  const fetchServers = useCallback(async () => {
    try {
      const qs = scopeAll && isPrivileged ? '?scope=all' : '';
      const res = await apiRequest<{ servers: ServerItem[] }>(`/api/servers${qs}`, { token });
      setServers(res.servers);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load servers.');
    } finally {
      setLoading(false);
    }
  }, [token, scopeAll, isPrivileged]);

  useEffect(() => {
    setLoading(true);
    fetchServers();
    const timer = setInterval(fetchServers, 4000);
    return () => clearInterval(timer);
  }, [fetchServers]);

  const handleQuickPower = async (server: ServerItem, signal: 'start' | 'stop' | 'restart') => {
    setBusyId(server.id);
    try {
      await apiRequest(`/api/servers/${server.id}/power`, {
        method: 'POST',
        token,
        body: { signal },
      });
      notify(`Sent ${signal} signal to ${server.name}.`, 'info');
      await fetchServers();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Power action failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyJoinAddress = async (e: React.MouseEvent, server: ServerItem) => {
    e.stopPropagation();
    const addr = server.join_address || `${server.ip_address}:${server.port}`;
    try {
      await navigator.clipboard.writeText(addr);
      setCopiedId(server.id);
      notify(`Copied ${addr}`, 'success');
      window.setTimeout(() => setCopiedId((curr) => (curr === server.id ? null : curr)), 1800);
    } catch {
      notify('Unable to copy address.', 'error');
    }
  };

  const filtered = servers.filter((s) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      (s.join_address ?? '').toLowerCase().includes(q) ||
      s.ip_address.toLowerCase().includes(q) ||
      String(s.port).includes(q) ||
      (s.node_name ?? '').toLowerCase().includes(q) ||
      (s.egg_name ?? s.egg).toLowerCase().includes(q)
    );
  });

  const onlineCount = servers.filter((s) => s.status === 'online').length;
  const totalRamGb = (servers.reduce((acc, s) => acc + s.memory_mb, 0) / 1024).toFixed(1);

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white tracking-tight">
            {scopeAll ? 'All Cluster Servers' : 'My Game Servers'}
          </h1>
          <p className="text-sm text-slate-400 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="whitespace-nowrap">
              <span className="font-mono tabular-nums text-slate-200">{servers.length}</span> total
            </span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">
              <span className="font-mono tabular-nums text-emerald-400">{onlineCount}</span> online
            </span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">
              <span className="font-mono tabular-nums text-[#00F0FF]">{totalRamGb} GiB</span> allocated
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isPrivileged && (
            <button
              type="button"
              onClick={() => setScopeAll((v) => !v)}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                scopeAll
                  ? 'bg-[#FFD700]/15 border-[#FFD700]/40 text-[#FFD700]'
                  : 'bg-[#111827] border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              {scopeAll ? 'Showing All Servers' : 'Show All Cluster Servers'}
            </button>
          )}
          <button
            type="button"
            onClick={() => fetchServers()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#111827] border border-slate-800 text-xs font-medium text-slate-300 hover:border-slate-700 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Refresh
          </button>
          {isPrivileged && (
            <button
              type="button"
              onClick={onGoCreateServer}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Create Server
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="relative max-w-md">
        <Search
          className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by server name, IP:Port, egg, or node..."
          aria-label="Search game servers"
          className="w-full pl-10 pr-4 py-2.5 bg-[#111827] border border-slate-800 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#00F0FF] transition-colors"
        />
      </div>

      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/35 text-sm text-red-300"
        >
          {error}
        </div>
      )}

      {/* Server List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((n) => (
            <div
              key={n}
              className="h-24 rounded-xl bg-[#111827] border border-slate-800/80 animate-pulse"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div
          data-testid="servers-empty-state"
          className="rounded-xl bg-[#111827] border border-slate-800/90 p-10 text-center"
        >
          <ServerIcon className="w-9 h-9 text-slate-600 mx-auto mb-3" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold text-white">
            {search ? 'No matching servers' : '0 Servers'}
          </h2>
          <p className="text-sm text-slate-400 mt-1 max-w-md mx-auto">
            {search
              ? 'No servers match your current search filter.'
              : isPrivileged
                ? 'Connect a VPS Node in the Admin Panel, then create your first game server.'
                : 'No game servers have been assigned to your account yet.'}
          </p>
          {isPrivileged && !search && (
            <button
              type="button"
              onClick={onGoCreateServer}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-sm font-semibold hover:bg-[#38F5FF] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              + Create Server
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((srv) => {
            const isOnline = srv.status === 'online';
            const isStarting = srv.status === 'starting' || srv.status === 'stopping';
            const statusColor = srv.suspended
              ? 'bg-red-500'
              : isOnline
                ? 'bg-emerald-400'
                : isStarting
                  ? 'bg-amber-400 animate-pulse'
                  : 'bg-slate-600';

            const statusLabel = srv.suspended
              ? 'Suspended'
              : isOnline
                ? 'Online'
                : srv.status === 'starting'
                  ? 'Starting'
                  : srv.status === 'stopping'
                    ? 'Stopping'
                    : 'Offline';

            const liveRam = srv.liveStats?.memoryMb ?? 0;
            const liveCpu = srv.liveStats?.cpu ?? 0;

            return (
              <article
                key={srv.id}
                data-testid={`server-card-${srv.id}`}
                className="group rounded-xl bg-[#111827] border border-slate-800/90 hover:border-slate-700 transition-all p-5 flex flex-col xl:flex-row xl:items-center gap-5"
              >
                {/* Left: Status & Identity */}
                <button
                  type="button"
                  onClick={() => onSelectServer(srv.id)}
                  className="flex-1 min-w-0 text-left flex items-start gap-4 cursor-pointer"
                >
                  <div className="mt-1.5 relative flex h-3 w-3 shrink-0">
                    {isOnline && !srv.suspended && (
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-50" />
                    )}
                    <span className={`relative inline-flex rounded-full h-3 w-3 ${statusColor}`} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <h2 className="font-display text-base font-semibold text-white group-hover:text-[#00F0FF] transition-colors truncate">
                        {srv.name}
                      </h2>
                      <span
                        className={`text-xs font-medium ${
                          srv.suspended
                            ? 'text-red-400'
                            : isOnline
                              ? 'text-emerald-400'
                              : isStarting
                                ? 'text-amber-400'
                                : 'text-slate-500'
                        }`}
                      >
                        {statusLabel}
                      </span>
                      {srv.suspended && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-500/15 border border-red-500/35 text-[10px] font-semibold text-red-300">
                          <Ban className="w-2.5 h-2.5" aria-hidden="true" />
                          SUSPENDED
                        </span>
                      )}
                      {scopeAll && srv.owner_username && (
                        <span className="text-xs text-slate-500">· Owner: {srv.owner_username}</span>
                      )}
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(e) => handleCopyJoinAddress(e, srv)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleCopyJoinAddress(e as unknown as React.MouseEvent, srv);
                          }
                        }}
                        title="Copy server join address"
                        data-testid={`copy-join-addr-${srv.id}`}
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#0B0F19] border border-slate-800 hover:border-[#00F0FF] font-mono tabular-nums text-[#00F0FF] transition-colors cursor-pointer"
                      >
                        <span>{srv.join_address || `${srv.ip_address}:${srv.port}`}</span>
                        {copiedId === srv.id ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3 text-slate-400" />
                        )}
                      </span>
                      <span>{srv.node_name ?? `Node #${srv.node_id}`}</span>
                      <span className="font-mono text-slate-500">{srv.egg_name ?? srv.egg}</span>
                    </div>
                  </div>
                </button>

                {/* Middle: Resource Specs */}
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-6 gap-y-2 border-t xl:border-t-0 border-slate-800/80 pt-3 xl:pt-0 xl:w-[390px] shrink-0">
                  <div className="min-w-[116px]">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <MemoryStick className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Memory</span>
                    </div>
                    <div className="font-mono tabular-nums text-xs text-slate-200 mt-0.5 whitespace-nowrap">
                      {isOnline ? `${liveRam} / ` : ''}
                      {(srv.memory_mb / 1024).toFixed(1)} GiB
                    </div>
                  </div>

                  <div className="min-w-[100px]">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <Cpu className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>CPU</span>
                    </div>
                    <div className="font-mono tabular-nums text-xs text-slate-200 mt-0.5 whitespace-nowrap">
                      {isOnline ? `${liveCpu.toFixed(1)}% / ` : ''}
                      {srv.cpu_percent}%
                    </div>
                  </div>

                  <div className="min-w-[78px]">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Disk</span>
                    </div>
                    <div className="font-mono tabular-nums text-xs text-slate-200 mt-0.5 whitespace-nowrap">
                      {(srv.disk_mb / 1024).toFixed(0)} GiB
                    </div>
                  </div>
                </div>

                {/* Right: Quick Power & Open Console */}
                <div className="flex items-center gap-2 border-t xl:border-t-0 border-slate-800/80 pt-3 xl:pt-0 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === srv.id || isOnline || isStarting || srv.suspended}
                    onClick={() => handleQuickPower(srv, 'start')}
                    title={srv.suspended ? 'Server is suspended' : 'Start server'}
                    aria-label={`Start ${srv.name}`}
                    className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 hover:bg-emerald-500/20 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={busyId === srv.id || srv.status === 'offline' || srv.suspended}
                    onClick={() => handleQuickPower(srv, 'restart')}
                    title="Restart server"
                    aria-label={`Restart ${srv.name}`}
                    className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-400 hover:bg-amber-500/20 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <RotateCw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={busyId === srv.id || srv.status === 'offline'}
                    onClick={() => handleQuickPower(srv, 'stop')}
                    title="Stop server"
                    aria-label={`Stop ${srv.name}`}
                    className="p-2 rounded-lg bg-red-500/10 border border-red-500/25 text-red-400 hover:bg-red-500/20 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <Square className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectServer(srv.id)}
                    className="ml-1 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1A2438] border border-slate-700 text-xs font-medium text-slate-100 hover:border-[#00F0FF] hover:text-[#00F0FF] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
                    Manage
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
