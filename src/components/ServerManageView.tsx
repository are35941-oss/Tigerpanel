import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  CalendarClock,
  Check,
  Copy,
  Database,
  FolderTree,
  Layers,
  Network,
  Puzzle,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ServerItem, SubuserPermission, User } from '../types';
import { useToast } from './ToastProvider';
import { ServerAiBuilderTab } from './ServerAiBuilderTab';
import { ServerBackupsTab } from './ServerBackupsTab';
import { ServerConsoleTab } from './ServerConsoleTab';
import { ServerDatabasesTab } from './ServerDatabasesTab';
import { ServerFilesTab } from './ServerFilesTab';
import { ServerNetworkTab } from './ServerNetworkTab';
import { ServerPluginsTab } from './ServerPluginsTab';
import { ServerSchedulesTab } from './ServerSchedulesTab';
import { ServerStartupSettingsTab } from './ServerStartupSettingsTab';
import { ServerUsersTab } from './ServerUsersTab';
import { ServerVersionsTab } from './ServerVersionsTab';

interface ServerManageViewProps {
  serverId: number;
  token: string;
  user: User;
  onBack: () => void;
}

type ServerTab =
  | 'console'
  | 'files'
  | 'versions'
  | 'plugins'
  | 'ai'
  | 'databases'
  | 'schedules'
  | 'users'
  | 'backups'
  | 'network'
  | 'startup';

export function ServerManageView({ serverId, token, user, onBack }: ServerManageViewProps) {
  const { notify } = useToast();
  const [server, setServer] = useState<ServerItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ServerTab>('console');
  const [copiedHeaderAddr, setCopiedHeaderAddr] = useState(false);

  const fetchServer = useCallback(async () => {
    try {
      const res = await apiRequest<{ server: ServerItem }>(`/api/servers/${serverId}`, { token });
      setServer(res.server);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load server.');
    } finally {
      setLoading(false);
    }
  }, [serverId, token]);

  useEffect(() => {
    setLoading(true);
    setActiveTab('console');
    fetchServer();
  }, [fetchServer]);

  const hasPerm = (perm: SubuserPermission) => {
    if (!server?.user_permissions) return true;
    return server.user_permissions.includes(perm);
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-12 w-64 rounded-lg bg-[#111827] animate-pulse" />
        <div className="h-[460px] rounded-xl bg-[#111827] border border-slate-800 animate-pulse" />
      </div>
    );
  }

  if (error || !server) {
    return (
      <div className="rounded-xl bg-[#111827] border border-red-500/35 p-8 space-y-4">
        <h2 className="font-display text-lg font-semibold text-white">Server Unavailable</h2>
        <p className="text-sm text-red-300">{error || 'Could not load server details.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1A2438] border border-slate-700 text-xs font-medium text-slate-200 hover:border-[#00F0FF] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Servers
        </button>
      </div>
    );
  }

  const tabs: Array<{
    id: ServerTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    perm: SubuserPermission;
  }> = [
    { id: 'console', label: 'Console', icon: Terminal, perm: 'console.read' },
    { id: 'files', label: 'Files', icon: FolderTree, perm: 'files.read' },
    { id: 'versions', label: 'Versions', icon: Layers, perm: 'files.write' },
    { id: 'plugins', label: 'Plugins', icon: Puzzle, perm: 'files.write' },
    { id: 'ai', label: 'AI Builder', icon: Sparkles, perm: 'files.write' },
    { id: 'databases', label: 'Databases', icon: Database, perm: 'database.manage' },
    { id: 'schedules', label: 'Schedules', icon: CalendarClock, perm: 'schedule.manage' },
    { id: 'users', label: 'Users', icon: Users, perm: 'subuser.manage' },
    { id: 'backups', label: 'Backups', icon: Archive, perm: 'backup.manage' },
    { id: 'network', label: 'Network & Tunnels', icon: Network, perm: 'network.manage' },
    { id: 'startup', label: 'Startup & Settings', icon: SlidersHorizontal, perm: 'startup.edit' },
  ];

  const visibleTabs = tabs.filter((t) => hasPerm(t.perm));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-[#00F0FF] mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            All Servers
          </button>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-2xl font-bold text-white tracking-tight truncate">
              {server.name}
            </h1>
            <button
              type="button"
              onClick={async () => {
                const addr = server.join_address || `${server.ip_address}:${server.port}`;
                try {
                  await navigator.clipboard.writeText(addr);
                  setCopiedHeaderAddr(true);
                  notify(`Copied ${addr}`, 'success');
                  window.setTimeout(() => setCopiedHeaderAddr(false), 1800);
                } catch {
                  // ignore
                }
              }}
              title="Copy server join address"
              className="inline-flex items-center gap-1.5 font-mono text-xs text-[#00F0FF] bg-[#111827] border border-slate-800 hover:border-[#00F0FF] px-2.5 py-1 rounded transition-colors cursor-pointer"
            >
              <span>{server.join_address || `${server.ip_address}:${server.port}`}</span>
              {copiedHeaderAddr ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {server.node_name ?? `Node #${server.node_id}`} · {server.egg_name ?? server.egg} ·{' '}
            {(server.memory_mb / 1024).toFixed(1)} GiB RAM · {server.cpu_percent}% CPU
          </p>
        </div>
      </div>

      {/* 10-Tab Navigation Strip */}
      <div
        role="tablist"
        aria-label="Server management tabs"
        className="flex items-center gap-1 border-b border-slate-800 overflow-x-auto pb-px"
      >
        {visibleTabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'border-[#00F0FF] text-[#00F0FF]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Active Tab Content */}
      {activeTab === 'console' && (
        <ServerConsoleTab
          server={server}
          token={token}
          onStatusChange={(nextStatus) =>
            setServer((prev) => (prev ? { ...prev, status: nextStatus } : prev))
          }
        />
      )}
      {activeTab === 'files' && <ServerFilesTab server={server} token={token} />}
      {activeTab === 'versions' && (
        <ServerVersionsTab server={server} token={token} onServerUpdated={fetchServer} />
      )}
      {activeTab === 'plugins' && <ServerPluginsTab server={server} token={token} />}
      {activeTab === 'ai' && (
        <ServerAiBuilderTab
          server={server}
          user={user}
          token={token}
          onServerUpdated={fetchServer}
          onSwitchToConsole={() => setActiveTab('console')}
        />
      )}
      {activeTab === 'databases' && <ServerDatabasesTab server={server} token={token} />}
      {activeTab === 'schedules' && <ServerSchedulesTab server={server} token={token} />}
      {activeTab === 'users' && <ServerUsersTab server={server} token={token} />}
      {activeTab === 'backups' && <ServerBackupsTab server={server} token={token} />}
      {activeTab === 'network' && (
        <ServerNetworkTab server={server} token={token} onServerUpdated={fetchServer} />
      )}
      {activeTab === 'startup' && (
        <ServerStartupSettingsTab
          server={server}
          user={user}
          token={token}
          onUpdated={(updated) => setServer((prev) => (prev ? { ...prev, ...updated } : updated))}
        />
      )}
    </div>
  );
}
