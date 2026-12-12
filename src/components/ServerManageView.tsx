import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  FolderOpen,
  Settings,
  Sliders,
  Terminal,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatEggLabel, formatMemoryMb } from '../lib/format';
import { ServerItem, User } from '../types';
import { ServerConsoleTab } from './ServerConsoleTab';
import { ServerFilesTab } from './ServerFilesTab';
import { ServerSettingsTab } from './ServerSettingsTab';
import { ServerStartupTab } from './ServerStartupTab';

interface ServerManageViewProps {
  serverId: number;
  token: string;
  user: User;
  onBack: () => void;
}

type ManageTab = 'console' | 'files' | 'startup' | 'settings';

export function ServerManageView({ serverId, token, user, onBack }: ServerManageViewProps) {
  const [server, setServer] = useState<ServerItem | null>(null);
  const [activeTab, setActiveTab] = useState<ManageTab>('console');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    apiRequest<{ server: ServerItem }>(`/api/servers/${serverId}`, { token })
      .then((res) => {
        if (!mounted) return;
        setServer(res.server);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!mounted) return;
        setError(err instanceof Error ? err.message : 'Unable to load server.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [serverId, token]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-16 rounded-xl bg-[#0D131F] border border-slate-800/80 animate-pulse" />
        <div className="h-[460px] rounded-xl bg-[#0D131F] border border-slate-800/80 animate-pulse" />
      </div>
    );
  }

  if (error || !server) {
    return (
      <div className="rounded-xl bg-[#0D131F] border border-slate-800 p-8 text-center space-y-4">
        <p className="text-sm text-red-300">{error ?? 'Server not found.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#131C2E] border border-slate-700 text-xs font-medium text-slate-200 hover:border-[#00F0FF] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          Back to Servers
        </button>
      </div>
    );
  }

  const tabs: Array<{ id: ManageTab; label: string; icon: typeof Terminal }> = [
    { id: 'console', label: 'Console', icon: Terminal },
    { id: 'files', label: 'File Manager', icon: FolderOpen },
    { id: 'startup', label: 'Startup', icon: Sliders },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const isOnline = server.status === 'online';
  const isTransitioning = server.status === 'starting' || server.status === 'stopping';

  return (
    <div className="space-y-5">
      {/* Header strip */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Server List"
              className="p-1.5 rounded-lg bg-[#0D131F] border border-slate-800 text-slate-400 hover:text-white hover:border-slate-700 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <h1 className="font-display text-2xl font-bold text-white tracking-tight">
              {server.name}
            </h1>
            <span
              data-testid="server-live-status"
              className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${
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
              {server.status === 'online'
                ? 'Online'
                : server.status === 'starting'
                  ? 'Starting'
                  : server.status === 'stopping'
                    ? 'Stopping'
                    : 'Offline'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400 pl-10">
            <span className="font-mono text-slate-300">
              {server.ip_address}:{server.port}
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>{formatEggLabel(server.egg)}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="font-mono tabular-nums">
              {formatMemoryMb(server.memory_mb)} RAM / {server.cpu_percent}% CPU
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>{server.node_name}</span>
          </div>
        </div>
      </div>

      {/* Tab navigation */}
      <div
        role="tablist"
        aria-label="Server management sections"
        className="flex items-center gap-1 border-b border-slate-800 overflow-x-auto"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'border-[#00F0FF] text-[#00F0FF]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Active panel */}
      <div>
        {activeTab === 'console' && (
          <ServerConsoleTab
            server={server}
            token={token}
            onStatusChange={(nextStatus) =>
              setServer((prev) => (prev ? { ...prev, status: nextStatus } : prev))
            }
          />
        )}
        {activeTab === 'files' && <ServerFilesTab serverId={server.id} token={token} />}
        {activeTab === 'startup' && (
          <ServerStartupTab
            server={server}
            token={token}
            onUpdated={(updated) => setServer((prev) => (prev ? { ...prev, ...updated } : updated))}
          />
        )}
        {activeTab === 'settings' && (
          <ServerSettingsTab
            server={server}
            user={user}
            token={token}
            onUpdated={(updated) => setServer((prev) => (prev ? { ...prev, ...updated } : updated))}
          />
        )}
      </div>
    </div>
  );
}
