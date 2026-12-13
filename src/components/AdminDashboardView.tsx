import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Globe2,
  HardDrive,
  Layers,
  Server,
  Settings,
  Shield,
  Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  AdminOverview,
  LocationItem,
  NestItem,
  NodeItem,
  ServerItem,
  User,
} from '../types';
import { AdminLocationsSection } from './AdminLocationsSection';
import { AdminNestsEggsSection } from './AdminNestsEggsSection';
import { AdminNodesSection } from './AdminNodesSection';
import { AdminOverviewSection } from './AdminOverviewSection';
import { AdminServersSection } from './AdminServersSection';
import { AdminSettingsSection } from './AdminSettingsSection';
import { AdminUsersSection } from './AdminUsersSection';
import { useToast } from './ToastProvider';

export type AdminTab = 'overview' | 'locations' | 'nodes' | 'nests' | 'servers' | 'users' | 'settings';

interface AdminDashboardViewProps {
  token: string;
  currentUser: User;
  activeTab: AdminTab;
  onChangeTab: (tab: AdminTab) => void;
  onSelectServer: (id: number) => void;
}

export function AdminDashboardView({
  token,
  currentUser,
  activeTab,
  onChangeTab,
  onSelectServer,
}: AdminDashboardViewProps) {
  const { notify } = useToast();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [nodes, setNodes] = useState<NodeItem[]>([]);
  const [nests, setNests] = useState<NestItem[]>([]);
  const [servers, setServers] = useState<ServerItem[]>([]);
  const [users, setUsers] = useState<User[]>([]);

  const loadAll = useCallback(
    async (silent = false) => {
      try {
        const [ov, loc, nd, ns, srv, usr] = await Promise.all([
          apiRequest<AdminOverview>('/api/admin/overview', { token }),
          apiRequest<{ locations: LocationItem[] }>('/api/admin/locations', { token }),
          apiRequest<{ nodes: NodeItem[] }>('/api/admin/nodes', { token }),
          apiRequest<{ nests: NestItem[] }>('/api/admin/nests', { token }),
          apiRequest<{ servers: ServerItem[] }>('/api/admin/servers', { token }),
          apiRequest<{ users: User[] }>('/api/admin/users', { token }),
        ]);
        setOverview(ov);
        setLocations(loc.locations);
        setNodes(nd.nodes);
        setNests(ns.nests);
        setServers(srv.servers);
        setUsers(usr.users);
      } catch (err: unknown) {
        if (!silent) {
          notify(err instanceof Error ? err.message : 'Unable to load admin data.', 'error');
        }
      }
    },
    [token, notify]
  );

  useEffect(() => {
    loadAll();
    const timer = window.setInterval(() => loadAll(true), 3000);
    return () => window.clearInterval(timer);
  }, [loadAll]);

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', icon: Activity },
    { id: 'locations', label: 'Locations', icon: Globe2 },
    { id: 'nodes', label: 'Nodes', icon: HardDrive },
    { id: 'nests', label: 'Nests & Eggs', icon: Layers },
    { id: 'servers', label: 'Servers', icon: Server },
    { id: 'users', label: 'Users', icon: Users },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-[#FFD700]" aria-hidden="true" />
            <h1 className="font-display text-2xl font-bold text-white tracking-tight">
              Admin & Owner Control Center
            </h1>
          </div>
          <p className="text-sm text-slate-400 mt-1">
            Manage Docker nodes, container eggs, game servers, and user permissions.
          </p>
        </div>
      </div>

      {/* Section tabs */}
      <div
        role="tablist"
        aria-label="Admin control center sections"
        className="flex items-center gap-1 border-b border-slate-800 overflow-x-auto pb-px"
      >
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChangeTab(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'border-[#FFD700] text-[#FFD700]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'overview' && <AdminOverviewSection overview={overview} />}
      {activeTab === 'locations' && (
        <AdminLocationsSection token={token} locations={locations} onRefresh={() => loadAll()} />
      )}
      {activeTab === 'nodes' && (
        <AdminNodesSection
          token={token}
          nodes={nodes}
          locations={locations}
          onRefresh={() => loadAll()}
        />
      )}
      {activeTab === 'nests' && (
        <AdminNestsEggsSection token={token} nests={nests} onRefresh={() => loadAll()} />
      )}
      {activeTab === 'servers' && (
        <AdminServersSection
          token={token}
          servers={servers}
          users={users}
          nodes={nodes}
          nests={nests}
          onRefresh={() => loadAll()}
          onSelectServer={onSelectServer}
          onGoCreateNode={() => onChangeTab('nodes')}
        />
      )}
      {activeTab === 'users' && (
        <AdminUsersSection
          token={token}
          currentUser={currentUser}
          users={users}
          onRefresh={() => loadAll()}
        />
      )}
      {activeTab === 'settings' && <AdminSettingsSection token={token} />}
    </div>
  );
}
