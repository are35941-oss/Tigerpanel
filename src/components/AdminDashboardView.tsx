import { useCallback, useEffect, useState } from 'react';
import { HardDrive, PlusSquare, Server, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatMemoryMb } from '../lib/format';
import { AdminOverview, EggPreset, NodeItem, ServerItem, User } from '../types';
import { AdminNodesSection } from './AdminNodesSection';
import { AdminServersSection } from './AdminServersSection';
import { AdminUsersSection } from './AdminUsersSection';

export type AdminTab = 'users' | 'nodes' | 'servers';

interface AdminDashboardViewProps {
  token: string;
  currentUser: User;
  activeTab: AdminTab;
  onChangeTab: (tab: AdminTab) => void;
  onSelectServer: (serverId: number) => void;
}

export function AdminDashboardView({
  token,
  currentUser,
  activeTab,
  onChangeTab,
  onSelectServer,
}: AdminDashboardViewProps) {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [nodes, setNodes] = useState<NodeItem[]>([]);
  const [servers, setServers] = useState<ServerItem[]>([]);
  const [eggs, setEggs] = useState<EggPreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [ov, uRes, nRes, sRes, eRes] = await Promise.all([
        apiRequest<AdminOverview>('/api/admin/overview', { token }),
        apiRequest<{ users: User[] }>('/api/admin/users', { token }),
        apiRequest<{ nodes: NodeItem[] }>('/api/admin/nodes', { token }),
        apiRequest<{ servers: ServerItem[] }>('/api/admin/servers', { token }),
        apiRequest<{ eggs: EggPreset[] }>('/api/eggs', { token }),
      ]);
      setOverview(ov);
      setUsers(uRes.users);
      setNodes(nRes.nodes);
      setServers(sRes.servers);
      setEggs(eRes.eggs);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load admin data.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const tabs: Array<{ id: AdminTab; label: string; icon: typeof Users }> = [
    { id: 'users', label: 'Users', icon: Users },
    { id: 'nodes', label: 'Nodes', icon: HardDrive },
    { id: 'servers', label: 'Create Server', icon: PlusSquare },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-white tracking-tight">
          Admin Dashboard
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Manage panel accounts, configure VPS cluster nodes, and provision game server instances.
        </p>
      </div>

      {/* Overview KPI Strip */}
      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl bg-[#0D131F] border border-slate-800/90 p-4">
            <div className="text-xs text-slate-400">Registered Users</div>
            <div className="mt-1.5 font-mono tabular-nums text-2xl font-semibold text-white">
              {overview.usersCount}
            </div>
          </div>
          <div className="rounded-xl bg-[#0D131F] border border-slate-800/90 p-4">
            <div className="text-xs text-slate-400">Active VPS Nodes</div>
            <div className="mt-1.5 font-mono tabular-nums text-2xl font-semibold text-[#00F0FF]">
              {overview.nodesCount}
            </div>
          </div>
          <div className="rounded-xl bg-[#0D131F] border border-slate-800/90 p-4">
            <div className="text-xs text-slate-400">Servers Online / Total</div>
            <div className="mt-1.5 font-mono tabular-nums text-2xl font-semibold text-white">
              <span className="text-emerald-400">{overview.onlineServers}</span>
              <span className="text-slate-600 text-lg"> / {overview.serversCount}</span>
            </div>
          </div>
          <div className="rounded-xl bg-[#0D131F] border border-slate-800/90 p-4">
            <div className="text-xs text-slate-400">Cluster RAM Allocated</div>
            <div className="mt-1.5 font-mono tabular-nums text-lg font-semibold text-white">
              {formatMemoryMb(overview.allocatedRamMb)}{' '}
              <span className="text-xs text-slate-500 font-normal">
                / {formatMemoryMb(overview.totalRamMb)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Admin section tabs */}
      <div
        role="tablist"
        aria-label="Admin sections"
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
              onClick={() => onChangeTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'border-[#FFD700] text-[#FFD700]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {error && (
        <div role="alert" className="px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/35 text-sm text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl bg-[#0D131F] border border-slate-800 p-10 text-center text-sm text-slate-400">
          <Server className="w-6 h-6 text-slate-600 mx-auto mb-2 animate-pulse" aria-hidden="true" />
          Loading cluster infrastructure...
        </div>
      ) : (
        <>
          {activeTab === 'users' && (
            <AdminUsersSection
              users={users}
              currentUser={currentUser}
              token={token}
              onChanged={loadAll}
            />
          )}
          {activeTab === 'nodes' && (
            <AdminNodesSection nodes={nodes} token={token} onChanged={loadAll} />
          )}
          {activeTab === 'servers' && (
            <AdminServersSection
              users={users}
              nodes={nodes}
              servers={servers}
              eggs={eggs}
              token={token}
              onChanged={loadAll}
              onSelectServer={onSelectServer}
            />
          )}
        </>
      )}
    </div>
  );
}
