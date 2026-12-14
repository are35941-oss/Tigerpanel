import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import {
  AdminOverview,
  ApplicationApiKeyItem,
  DatabaseHostItem,
  LocationItem,
  MountItem,
  NestItem,
  NodeItem,
  ServerItem,
  User,
} from '../types';
import { AdminApiKeysSection } from './AdminApiKeysSection';
import { AdminDatabasesSection } from './AdminDatabasesSection';
import { AdminLocationsSection } from './AdminLocationsSection';
import { AdminMountsSection } from './AdminMountsSection';
import { AdminNestsEggsSection } from './AdminNestsEggsSection';
import { AdminNodesSection } from './AdminNodesSection';
import { AdminOverviewSection, AdminSectionTab } from './AdminOverviewSection';
import { AdminServersSection } from './AdminServersSection';
import { AdminSettingsSection } from './AdminSettingsSection';
import { AdminUsersSection } from './AdminUsersSection';
import { useToast } from './ToastProvider';

export type AdminTab = AdminSectionTab;

interface AdminDashboardViewProps {
  token: string;
  currentUser: User;
  activeTab: AdminTab;
  onChangeTab: (tab: AdminTab) => void;
  onSelectServer: (id: number) => void;
  onPanelBrandingUpdated?: () => void;
}

export function AdminDashboardView({
  token,
  currentUser,
  activeTab,
  onChangeTab,
  onSelectServer,
  onPanelBrandingUpdated,
}: AdminDashboardViewProps) {
  const { notify } = useToast();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [nodes, setNodes] = useState<NodeItem[]>([]);
  const [nests, setNests] = useState<NestItem[]>([]);
  const [servers, setServers] = useState<ServerItem[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [apiKeys, setApiKeys] = useState<ApplicationApiKeyItem[]>([]);
  const [databaseHosts, setDatabaseHosts] = useState<DatabaseHostItem[]>([]);
  const [mounts, setMounts] = useState<MountItem[]>([]);

  const loadAll = useCallback(
    async (silent = false) => {
      try {
        const [ov, loc, nd, ns, srv, usr, keysRes, dbhRes, mntRes] = await Promise.all([
          apiRequest<AdminOverview>('/api/admin/overview', { token }),
          apiRequest<{ locations: LocationItem[] }>('/api/admin/locations', { token }),
          apiRequest<{ nodes: NodeItem[] }>('/api/admin/nodes', { token }),
          apiRequest<{ nests: NestItem[] }>('/api/admin/nests', { token }),
          apiRequest<{ servers: ServerItem[] }>('/api/admin/servers', { token }),
          apiRequest<{ users: User[] }>('/api/admin/users', { token }),
          apiRequest<{ keys: ApplicationApiKeyItem[] }>('/api/admin/api-keys', { token }),
          apiRequest<{ hosts: DatabaseHostItem[] }>('/api/admin/database-hosts', { token }),
          apiRequest<{ mounts: MountItem[] }>('/api/admin/mounts', { token }),
        ]);
        setOverview(ov);
        setLocations(loc.locations);
        setNodes(nd.nodes);
        setNests(ns.nests);
        setServers(srv.servers);
        setUsers(usr.users);
        setApiKeys(keysRes.keys);
        setDatabaseHosts(dbhRes.hosts);
        setMounts(mntRes.mounts);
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
    const timer = window.setInterval(() => loadAll(true), 4000);
    return () => window.clearInterval(timer);
  }, [loadAll]);

  return (
    <div className="space-y-6">
      {activeTab === 'overview' && (
        <AdminOverviewSection overview={overview} onNavigateTab={onChangeTab} />
      )}
      {activeTab === 'settings' && (
        <AdminSettingsSection token={token} onSettingsUpdated={onPanelBrandingUpdated} />
      )}
      {activeTab === 'api' && (
        <AdminApiKeysSection token={token} apiKeys={apiKeys} onRefresh={() => loadAll()} />
      )}
      {activeTab === 'databases' && (
        <AdminDatabasesSection
          token={token}
          hosts={databaseHosts}
          nodes={nodes}
          onRefresh={() => loadAll()}
        />
      )}
      {activeTab === 'locations' && (
        <AdminLocationsSection token={token} locations={locations} onRefresh={() => loadAll()} />
      )}
      {activeTab === 'nodes' && (
        <AdminNodesSection
          token={token}
          nodes={nodes}
          locations={locations}
          servers={servers}
          onRefresh={() => loadAll()}
          onOpenServer={onSelectServer}
        />
      )}
      {activeTab === 'servers' && (
        <AdminServersSection
          token={token}
          servers={servers}
          users={users}
          nodes={nodes}
          nests={nests}
          mounts={mounts}
          databaseHosts={databaseHosts}
          onRefresh={() => loadAll()}
          onOpenServer={onSelectServer}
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
      {activeTab === 'mounts' && (
        <AdminMountsSection
          token={token}
          mounts={mounts}
          nests={nests}
          nodes={nodes}
          onRefresh={() => loadAll()}
        />
      )}
      {activeTab === 'nests' && (
        <AdminNestsEggsSection token={token} nests={nests} onRefresh={() => loadAll()} />
      )}
    </div>
  );
}
