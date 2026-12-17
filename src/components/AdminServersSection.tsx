import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRightLeft,
  Cpu,
  Database,
  ExternalLink,
  FolderSymlink,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Save,
  Search,
  Server,
  Settings,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  DatabaseHostItem,
  DatabaseItem,
  MountItem,
  NestItem,
  NodeAllocation,
  NodeItem,
  ServerItem,
  User,
} from '../types';
import { useToast } from './ToastProvider';

interface AdminServersSectionProps {
  token: string;
  servers: ServerItem[];
  nodes: NodeItem[];
  users: User[];
  nests: NestItem[];
  mounts: MountItem[];
  databaseHosts: DatabaseHostItem[];
  onRefresh: () => Promise<void>;
  onOpenServer: (serverId: number) => void;
}

type ServerManageTab = 'details' | 'build' | 'startup' | 'database' | 'mounts' | 'manage';

export function AdminServersSection({
  token,
  servers,
  nodes,
  users,
  nests,
  mounts,
  databaseHosts,
  onRefresh,
  onOpenServer,
}: AdminServersSectionProps) {
  const { notify } = useToast();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'offline' | 'suspended'>('all');

  // Create Server form
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [ownerId, setOwnerId] = useState<string>(users[0] ? String(users[0].id) : '');
  const [nodeId, setNodeId] = useState<string>('');
  const [eggId, setEggId] = useState<string>('');
  const [freeAllocs, setFreeAllocs] = useState<NodeAllocation[]>([]);
  const [allocationId, setAllocationId] = useState<string>('');
  const [memoryMb, setMemoryMb] = useState(2048);
  const [cpuPercent, setCpuPercent] = useState(100);
  const [diskMb, setDiskMb] = useState(10240);
  const [dbLimit, setDbLimit] = useState(3);
  const [backupLimit, setBackupLimit] = useState(5);
  const [creating, setCreating] = useState(false);

  // Selected Server Admin Manage View (6 Pterodactyl tabs)
  const [selectedServerId, setSelectedServerId] = useState<number | null>(null);
  const [manageTab, setManageTab] = useState<ServerManageTab>('details');
  const [saving, setSaving] = useState(false);

  // Details tab state
  const [detName, setDetName] = useState('');
  const [detDesc, setDetDesc] = useState('');
  const [detOwnerId, setDetOwnerId] = useState<number>(0);

  // Build tab state
  const [bCpu, setBCpu] = useState(100);
  const [bMem, setBMem] = useState(2048);
  const [bSwap, setBSwap] = useState(0);
  const [bDisk, setBDisk] = useState(10240);
  const [bIo, setBIo] = useState(500);
  const [bAllocLimit, setBAllocLimit] = useState(2);
  const [bDbLimit, setBDbLimit] = useState(3);
  const [bBackupLimit, setBBackupLimit] = useState(5);

  // Startup tab state
  const [stDockerImage, setStDockerImage] = useState('');
  const [stCommand, setStCommand] = useState('');
  const [stJar, setStJar] = useState('');
  const [stFlags, setStFlags] = useState('');

  // Database tab state
  const [srvDatabases, setSrvDatabases] = useState<DatabaseItem[]>([]);
  const [newDbName, setNewDbName] = useState('');
  const [newDbRemote, setNewDbRemote] = useState('%');
  const [newDbHostId, setNewDbHostId] = useState('');

  // Mounts tab state
  const [srvMounts, setSrvMounts] = useState<MountItem[]>([]);

  // Manage tab state
  const [transferNodeId, setTransferNodeId] = useState('');

  const allEggs = useMemo(() => nests.flatMap((n) => n.eggs.map((e) => ({ ...e, nestName: n.name }))), [nests]);
  const onlineNodes = useMemo(() => nodes.filter((n) => n.daemonStatus?.isOnline), [nodes]);
  const selectedServer = useMemo(
    () => servers.find((s) => s.id === selectedServerId) ?? null,
    [servers, selectedServerId]
  );

  useEffect(() => {
    if (!ownerId && users[0]) setOwnerId(String(users[0].id));
  }, [users, ownerId]);

  useEffect(() => {
    if (!eggId && allEggs[0]) {
      setEggId(String(allEggs[0].id));
      setMemoryMb(allEggs[0].default_memory_mb);
      setCpuPercent(allEggs[0].default_cpu_percent);
      setDiskMb(allEggs[0].default_disk_mb);
    }
  }, [allEggs, eggId]);

  useEffect(() => {
    if (!nodeId && onlineNodes[0]) setNodeId(String(onlineNodes[0].id));
  }, [onlineNodes, nodeId]);

  useEffect(() => {
    if (!nodeId) {
      setFreeAllocs([]);
      setAllocationId('');
      return;
    }
    apiRequest<{ allocations: NodeAllocation[] }>(`/api/admin/nodes/${nodeId}/allocations`, { token })
      .then((res) => {
        const free = res.allocations.filter((a) => !a.server_id);
        setFreeAllocs(free);
        setAllocationId(free[0] ? String(free[0].id) : '');
      })
      .catch(() => {
        setFreeAllocs([]);
        setAllocationId('');
      });
  }, [nodeId, token]);

  const hydrateSelectedServer = (srv: ServerItem) => {
    setDetName(srv.name);
    setDetDesc(srv.description || '');
    setDetOwnerId(srv.owner_id);
    setBCpu(srv.cpu_percent);
    setBMem(srv.memory_mb);
    setBSwap(srv.swap_mb ?? 0);
    setBDisk(srv.disk_mb);
    setBIo(srv.io_weight ?? 500);
    setBAllocLimit(srv.allocation_limit ?? 2);
    setBDbLimit(srv.database_limit);
    setBBackupLimit(srv.backup_limit);
    setStDockerImage(srv.docker_image);
    setStCommand(srv.startup_command);
    setStJar(srv.server_jar);
    setStFlags(srv.startup_flags);
    setTransferNodeId('');
  };

  const loadServerExtras = async (serverId: number) => {
    try {
      const [dbRes, mountRes] = await Promise.all([
        apiRequest<{ databases: DatabaseItem[] }>(`/api/admin/servers/${serverId}/databases`, { token }),
        apiRequest<{ mounts: MountItem[] }>(`/api/admin/servers/${serverId}/mounts`, { token }),
      ]);
      setSrvDatabases(dbRes.databases);
      setSrvMounts(mountRes.mounts);
    } catch {
      // ignore
    }
  };

  const openManage = (srv: ServerItem) => {
    setSelectedServerId(srv.id);
    setManageTab('details');
    hydrateSelectedServer(srv);
    loadServerExtras(srv.id);
  };

  const filteredServers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return servers.filter((s) => {
      if (statusFilter === 'online' && s.status !== 'online') return false;
      if (statusFilter === 'offline' && s.status !== 'offline') return false;
      if (statusFilter === 'suspended' && !s.suspended) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.uuid.toLowerCase().includes(q) ||
        (s.owner_username ?? '').toLowerCase().includes(q) ||
        (s.node_name ?? '').toLowerCase().includes(q) ||
        (s.join_address ?? '').toLowerCase().includes(q)
      );
    });
  }, [servers, search, statusFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiRequest('/api/admin/servers', {
        method: 'POST',
        token,
        body: {
          name,
          description,
          owner_id: Number(ownerId),
          node_id: Number(nodeId),
          egg_id: Number(eggId),
          ...(allocationId ? { allocation_id: Number(allocationId) } : {}),
          memory_mb: Number(memoryMb),
          cpu_percent: Number(cpuPercent),
          disk_mb: Number(diskMb),
          database_limit: Number(dbLimit),
          backup_limit: Number(backupLimit),
        },
      });
      setName('');
      setDescription('');
      setShowCreate(false);
      await onRefresh();
      notify(`Provisioned server "${name}".`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create server.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedServer) return;
    setSaving(true);
    try {
      await apiRequest(`/api/admin/servers/${selectedServer.id}/details`, {
        method: 'PATCH',
        token,
        body: { name: detName, description: detDesc, owner_id: detOwnerId },
      });
      await onRefresh();
      notify('Server details updated.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save details.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBuild = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedServer) return;
    setSaving(true);
    try {
      await apiRequest(`/api/admin/servers/${selectedServer.id}/build`, {
        method: 'PATCH',
        token,
        body: {
          cpu_percent: Number(bCpu),
          memory_mb: Number(bMem),
          swap_mb: Number(bSwap),
          disk_mb: Number(bDisk),
          io_weight: Number(bIo),
          allocation_limit: Number(bAllocLimit),
          database_limit: Number(bDbLimit),
          backup_limit: Number(bBackupLimit),
        },
      });
      await onRefresh();
      notify('Build resource configuration updated.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save build config.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveStartup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedServer) return;
    setSaving(true);
    try {
      await apiRequest(`/api/admin/servers/${selectedServer.id}/startup`, {
        method: 'PATCH',
        token,
        body: {
          docker_image: stDockerImage,
          startup_command: stCommand,
          server_jar: stJar,
          startup_flags: stFlags,
        },
      });
      await onRefresh();
      notify('Startup configuration saved.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save startup settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateSrvDb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedServer) return;
    try {
      await apiRequest(`/api/admin/servers/${selectedServer.id}/databases`, {
        method: 'POST',
        token,
        body: {
          name: newDbName,
          remote: newDbRemote || '%',
          ...(newDbHostId ? { database_host_id: Number(newDbHostId) } : {}),
        },
      });
      setNewDbName('');
      await loadServerExtras(selectedServer.id);
      notify('Server database provisioned.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create database.', 'error');
    }
  };

  const handleDeleteSrvDb = async (dbId: number) => {
    if (!selectedServer) return;
    try {
      await apiRequest(`/api/admin/servers/${selectedServer.id}/databases/${dbId}`, { method: 'DELETE', token });
      await loadServerExtras(selectedServer.id);
      notify('Server database removed.', 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to delete database.', 'error');
    }
  };

  const handleAttachMount = async (mountId: number) => {
    if (!selectedServer) return;
    try {
      await apiRequest(`/api/admin/servers/${selectedServer.id}/mounts`, {
        method: 'POST',
        token,
        body: { mount_id: mountId },
      });
      await loadServerExtras(selectedServer.id);
      notify('Mount attached to server.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to attach mount.', 'error');
    }
  };

  const handleDetachMount = async (mountId: number) => {
    if (!selectedServer) return;
    try {
      await apiRequest(`/api/admin/servers/${selectedServer.id}/mounts/${mountId}`, { method: 'DELETE', token });
      await loadServerExtras(selectedServer.id);
      notify('Mount detached from server.', 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to detach mount.', 'error');
    }
  };

  const handleSuspendToggle = async (srv: ServerItem) => {
    try {
      const action = srv.suspended ? 'unsuspend' : 'suspend';
      await apiRequest(`/api/admin/servers/${srv.id}/${action}`, { method: 'POST', token });
      await onRefresh();
      notify(`Server "${srv.name}" ${srv.suspended ? 'unsuspended' : 'suspended'}.`, 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to toggle suspend.', 'error');
    }
  };

  const handleReinstall = async (srv: ServerItem) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/servers/${srv.id}/reinstall`, {
        method: 'POST',
        token,
      });
      notify(res.message, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Reinstall failed.', 'error');
    }
  };

  const handleTransfer = async (srv: ServerItem) => {
    if (!transferNodeId) return;
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/servers/${srv.id}/transfer`, {
        method: 'POST',
        token,
        body: { target_node_id: Number(transferNodeId) },
      });
      await onRefresh();
      notify(res.message, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Transfer failed.', 'error');
    }
  };

  const handleDelete = async (srv: ServerItem) => {
    try {
      await apiRequest(`/api/admin/servers/${srv.id}`, { method: 'DELETE', token });
      if (selectedServerId === srv.id) setSelectedServerId(null);
      await onRefresh();
      notify(`Deleted server "${srv.name}".`, 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to delete server.', 'error');
    }
  };

  // =========================================================================
  // PTERODACTYL 6-TAB ADMIN SERVER MANAGEMENT VIEW
  // =========================================================================
  if (selectedServer) {
    const attachedMountIds = new Set(srvMounts.map((m) => m.id));
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSelectedServerId(null)}
              className="p-2 rounded-lg tc-surface"
              title="Back to All Servers"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-2xl font-bold tracking-tight">{selectedServer.name}</h1>
                <span className="font-mono text-xs px-2 py-0.5 rounded tc-surface">{selectedServer.uuid}</span>
              </div>
              <p className="text-xs mt-0.5 font-mono" style={{ color: 'var(--tc-text-muted)' }}>
                {selectedServer.join_address ?? `${selectedServer.ip_address}:${selectedServer.port}`} · Node:{' '}
                {selectedServer.node_name} · Owner: {selectedServer.owner_username}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenServer(selectedServer.id)}
            className="tc-btn-primary inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open Client Console
          </button>
        </div>

        {/* 6 Pterodactyl Tabs */}
        <div className="flex flex-wrap gap-2 border-b pb-3" style={{ borderColor: 'var(--tc-border)' }}>
          {[
            { id: 'details' as ServerManageTab, label: 'Details', icon: Settings },
            { id: 'build' as ServerManageTab, label: 'Build Configuration', icon: Cpu },
            { id: 'startup' as ServerManageTab, label: 'Startup', icon: Terminal },
            { id: 'database' as ServerManageTab, label: 'Database', icon: Database },
            { id: 'mounts' as ServerManageTab, label: 'Mounts', icon: FolderSymlink },
            { id: 'manage' as ServerManageTab, label: 'Manage', icon: Server },
          ].map((t) => {
            const Icon = t.icon;
            const active = manageTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setManageTab(t.id)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap border"
                style={{
                  backgroundColor: active ? 'var(--tc-accent-soft)' : 'var(--tc-surface)',
                  borderColor: active ? 'var(--tc-accent)' : 'var(--tc-border)',
                  color: active ? 'var(--tc-accent)' : 'var(--tc-text-secondary)',
                }}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {manageTab === 'details' && (
          <form onSubmit={handleSaveDetails} className="tc-card rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-bold">Server Details & Ownership</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  Server Name
                </label>
                <input
                  type="text"
                  required
                  value={detName}
                  onChange={(e) => setDetName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  Server Owner
                </label>
                <select
                  value={detOwnerId}
                  onChange={(e) => setDetOwnerId(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
                >
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.username} ({u.email})
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  Description
                </label>
                <input
                  type="text"
                  value={detDesc}
                  onChange={(e) => setDetDesc(e.target.value)}
                  placeholder="Optional server notes..."
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="tc-btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Saving...' : 'Update Details'}
              </button>
            </div>
          </form>
        )}

        {manageTab === 'build' && (
          <form onSubmit={handleSaveBuild} className="tc-card rounded-xl p-6 space-y-5">
            <h2 className="font-display text-base font-bold">Resource Management & Application Feature Limits</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  CPU Limit (%)
                </label>
                <input
                  type="number"
                  min={0}
                  value={bCpu}
                  onChange={(e) => setBCpu(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  Memory (MB)
                </label>
                <input
                  type="number"
                  min={128}
                  value={bMem}
                  onChange={(e) => setBMem(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  Swap (MB)
                </label>
                <input
                  type="number"
                  min={-1}
                  value={bSwap}
                  onChange={(e) => setBSwap(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  Disk Space (MB)
                </label>
                <input
                  type="number"
                  min={256}
                  value={bDisk}
                  onChange={(e) => setBDisk(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  Block IO Weight (10–1000)
                </label>
                <input
                  type="number"
                  min={10}
                  max={1000}
                  value={bIo}
                  onChange={(e) => setBIo(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  Allocation Limit
                </label>
                <input
                  type="number"
                  min={1}
                  value={bAllocLimit}
                  onChange={(e) => setBAllocLimit(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  Database Limit
                </label>
                <input
                  type="number"
                  min={0}
                  value={bDbLimit}
                  onChange={(e) => setBDbLimit(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  Backup Limit
                </label>
                <input
                  type="number"
                  min={0}
                  value={bBackupLimit}
                  onChange={(e) => setBBackupLimit(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="tc-btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Updating...' : 'Update Build Configuration'}
              </button>
            </div>
          </form>
        )}

        {manageTab === 'startup' && (
          <form onSubmit={handleSaveStartup} className="tc-card rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-bold">Startup Command & Docker Image</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  Docker Image
                </label>
                <input
                  type="text"
                  required
                  value={stDockerImage}
                  onChange={(e) => setStDockerImage(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  Server JAR / Entrypoint
                </label>
                <input
                  type="text"
                  value={stJar}
                  onChange={(e) => setStJar(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  Startup Command
                </label>
                <textarea
                  rows={2}
                  required
                  value={stCommand}
                  onChange={(e) => setStCommand(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg text-xs font-mono tc-input"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  Extra Startup Flags
                </label>
                <input
                  type="text"
                  value={stFlags}
                  onChange={(e) => setStFlags(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg text-xs font-mono tc-input"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="tc-btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Saving...' : 'Save Startup Settings'}
              </button>
            </div>
          </form>
        )}

        {manageTab === 'database' && (
          <div className="space-y-4">
            <form onSubmit={handleCreateSrvDb} className="tc-card rounded-xl p-5 flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[160px]">
                <label className="block text-xs font-semibold mb-1">Database Name</label>
                <input
                  type="text"
                  required
                  value={newDbName}
                  onChange={(e) => setNewDbName(e.target.value)}
                  placeholder="luckperms"
                  className="w-full px-3 py-2 rounded-lg text-sm font-mono tc-input"
                />
              </div>
              <div className="w-48">
                <label className="block text-xs font-semibold mb-1">Database Host</label>
                <select
                  value={newDbHostId}
                  onChange={(e) => setNewDbHostId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm tc-input"
                >
                  <option value="">Default / Node Host</option>
                  {databaseHosts.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({h.host}:{h.port})
                    </option>
                  ))}
                </select>
              </div>
              <div className="w-36">
                <label className="block text-xs font-semibold mb-1">Connections From</label>
                <input
                  type="text"
                  value={newDbRemote}
                  onChange={(e) => setNewDbRemote(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm font-mono tc-input"
                />
              </div>
              <button type="submit" className="tc-btn-primary px-4 py-2 rounded-lg text-xs whitespace-nowrap">
                Create Database
              </button>
            </form>

            <div className="tc-card rounded-xl overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead
                  className="border-b text-[11px] uppercase tracking-wider"
                  style={{ borderColor: 'var(--tc-border)', backgroundColor: 'var(--tc-surface)', color: 'var(--tc-text-muted)' }}
                >
                  <tr>
                    <th className="px-4 py-3">Database</th>
                    <th className="px-4 py-3">Username</th>
                    <th className="px-4 py-3">Endpoint</th>
                    <th className="px-4 py-3">Remote</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--tc-border)' }}>
                  {srvDatabases.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-xs" style={{ color: 'var(--tc-text-muted)' }}>
                        No databases provisioned for this server.
                      </td>
                    </tr>
                  ) : (
                    srvDatabases.map((d) => (
                      <tr key={d.id}>
                        <td className="px-4 py-3 font-mono text-xs font-bold">{d.name}</td>
                        <td className="px-4 py-3 font-mono text-xs">{d.username}</td>
                        <td className="px-4 py-3 font-mono text-xs" style={{ color: 'var(--tc-accent)' }}>
                          {d.host}:{d.port}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs">{d.remote}</td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteSrvDb(d.id)}
                            className="px-2.5 py-1 rounded text-xs font-semibold bg-rose-500/15 text-rose-400 border border-rose-500/30"
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {manageTab === 'mounts' && (
          <div className="tc-card rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-bold">Server Directory Mounts</h2>
            {mounts.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--tc-text-muted)' }}>
                No mounts exist yet. Create shared host mounts under <strong>Service Management → Mounts</strong> first.
              </p>
            ) : (
              <div className="divide-y rounded-xl overflow-hidden border" style={{ borderColor: 'var(--tc-border)' }}>
                {mounts.map((m) => {
                  const isAttached = attachedMountIds.has(m.id);
                  return (
                    <div
                      key={m.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4"
                      style={{ backgroundColor: 'var(--tc-surface)' }}
                    >
                      <div>
                        <div className="text-sm font-bold">{m.name}</div>
                        <div className="text-xs font-mono" style={{ color: 'var(--tc-text-muted)' }}>
                          {m.source_path} → {m.target_path} ({m.read_only ? 'RO' : 'RW'})
                        </div>
                      </div>
                      {isAttached ? (
                        <button
                          type="button"
                          onClick={() => handleDetachMount(m.id)}
                          className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-500/15 text-rose-400 border border-rose-500/30 whitespace-nowrap"
                        >
                          Detach Mount
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleAttachMount(m.id)}
                          className="tc-btn-primary px-3.5 py-1.5 rounded-lg text-xs whitespace-nowrap"
                        >
                          Attach Mount
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {manageTab === 'manage' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="tc-card rounded-xl p-5 space-y-3">
              <h3 className="font-display text-sm font-bold">Suspend / Unsuspend Server</h3>
              <p className="text-xs" style={{ color: 'var(--tc-text-muted)' }}>
                Suspending immediately stops the running server and prevents the owner from starting it until unsuspended.
              </p>
              <button
                type="button"
                onClick={() => handleSuspendToggle(selectedServer)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap border ${
                  selectedServer.suspended
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                }`}
              >
                {selectedServer.suspended ? <PlayCircle className="w-4 h-4" /> : <PauseCircle className="w-4 h-4" />}
                {selectedServer.suspended ? 'Unsuspend Server' : 'Suspend Server'}
              </button>
            </div>

            <div className="tc-card rounded-xl p-5 space-y-3">
              <h3 className="font-display text-sm font-bold">Reinstall Server</h3>
              <p className="text-xs" style={{ color: 'var(--tc-text-muted)' }}>
                Stops the server and re-provisions its default startup & configuration files from the selected Egg template.
              </p>
              <button
                type="button"
                onClick={() => handleReinstall(selectedServer)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold tc-surface whitespace-nowrap"
              >
                <RefreshCw className="w-4 h-4" style={{ color: 'var(--tc-accent)' }} />
                Reinstall Server
              </button>
            </div>

            <div className="tc-card rounded-xl p-5 space-y-3">
              <h3 className="font-display text-sm font-bold">Transfer Server to Another Node</h3>
              <div className="flex gap-2">
                <select
                  value={transferNodeId}
                  onChange={(e) => setTransferNodeId(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-lg text-xs tc-input"
                >
                  <option value="">Select destination node...</option>
                  {nodes
                    .filter((n) => n.id !== selectedServer.node_id)
                    .map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name} ({n.fqdn})
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={!transferNodeId}
                  onClick={() => handleTransfer(selectedServer)}
                  className="tc-btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs whitespace-nowrap disabled:opacity-50"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  Transfer
                </button>
              </div>
            </div>

            <div className="tc-card rounded-xl p-5 space-y-3 border-rose-500/30">
              <h3 className="font-display text-sm font-bold text-rose-400">Delete Server</h3>
              <p className="text-xs" style={{ color: 'var(--tc-text-muted)' }}>
                Permanently deletes this server, releases its port allocation, and removes server data and backups.
              </p>
              <button
                type="button"
                onClick={() => handleDelete(selectedServer)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold bg-rose-500/20 text-rose-400 hover:bg-rose-500/30 border border-rose-500/40 whitespace-nowrap"
              >
                <Trash2 className="w-4 h-4" />
                Delete Server Permanently
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // ALL SERVERS TABLE VIEW
  // =========================================================================
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Servers</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--tc-text-muted)' }}>
            Provision game servers on online nodes and manage build resources, startups, databases, and mounts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="tc-btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          {showCreate ? 'Close Form' : 'Create Server'}
        </button>
      </div>

      {/* Search & Status Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 opacity-50" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by server name, UUID, owner, node, or address..."
            className="w-full pl-9 pr-3 py-2 rounded-lg text-xs tc-input"
          />
        </div>
        <div className="inline-flex rounded-lg p-1 border" style={{ backgroundColor: 'var(--tc-surface)', borderColor: 'var(--tc-border)' }}>
          {(['all', 'online', 'offline', 'suspended'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className="px-3 py-1 rounded-md text-xs font-semibold capitalize whitespace-nowrap"
              style={{
                backgroundColor: statusFilter === st ? 'var(--tc-accent)' : 'transparent',
                color: statusFilter === st ? 'var(--tc-accent-fg)' : 'var(--tc-text-muted)',
              }}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="tc-card rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--tc-border)' }}>
            <h2 className="font-display text-base font-bold">Deploy New Game Server</h2>
            <button type="button" onClick={() => setShowCreate(false)} className="p-1 rounded hover:opacity-80">
              <X className="w-4 h-4" />
            </button>
          </div>

          {onlineNodes.length === 0 && (
            <div className="rounded-lg p-3.5 text-xs bg-amber-500/10 border border-amber-500/30 text-amber-400">
              No online nodes connected yet. Go to <strong>Management → Nodes</strong> and start or connect a Node Daemon first.
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5">Server Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Survival SMP #1"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">Owner</label>
              <select
                required
                value={ownerId}
                onChange={(e) => setOwnerId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.username} ({u.role})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">Target Online Node</label>
              <select
                required
                value={nodeId}
                onChange={(e) => setNodeId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              >
                <option value="">Select node...</option>
                {nodes.map((n) => (
                  <option key={n.id} value={n.id} disabled={!n.daemonStatus?.isOnline}>
                    {n.name} ({n.daemonStatus?.isOnline ? 'ONLINE' : 'OFFLINE'})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">Egg Template</label>
              <select
                required
                value={eggId}
                onChange={(e) => {
                  setEggId(e.target.value);
                  const found = allEggs.find((eg) => String(eg.id) === e.target.value);
                  if (found) {
                    setMemoryMb(found.default_memory_mb);
                    setCpuPercent(found.default_cpu_percent);
                    setDiskMb(found.default_disk_mb);
                  }
                }}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              >
                {allEggs.map((eg) => (
                  <option key={eg.id} value={eg.id}>
                    [{eg.nestName}] {eg.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">Allocated Port</label>
              <select
                value={allocationId}
                onChange={(e) => setAllocationId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
              >
                {freeAllocs.length === 0 ? (
                  <option value="">Auto-assign default port</option>
                ) : (
                  freeAllocs.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.alias || a.ip}:{a.port} (FREE)
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">Description</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional server notes"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">RAM (MB)</label>
              <input
                type="number"
                min={256}
                value={memoryMb}
                onChange={(e) => setMemoryMb(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">CPU (%)</label>
              <input
                type="number"
                min={25}
                value={cpuPercent}
                onChange={(e) => setCpuPercent(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">Disk (MB)</label>
              <input
                type="number"
                min={512}
                value={diskMb}
                onChange={(e) => setDiskMb(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-lg text-xs font-semibold tc-surface">
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating || onlineNodes.length === 0}
              className="tc-btn-primary px-5 py-2 rounded-lg text-xs whitespace-nowrap disabled:opacity-50"
            >
              {creating ? 'Deploying...' : 'Create Server'}
            </button>
          </div>
        </form>
      )}

      <div className="tc-card rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead
              className="border-b text-[11px] uppercase tracking-wider"
              style={{ borderColor: 'var(--tc-border)', backgroundColor: 'var(--tc-surface)', color: 'var(--tc-text-muted)' }}
            >
              <tr>
                <th className="px-5 py-3">Server Name</th>
                <th className="px-5 py-3">Owner</th>
                <th className="px-5 py-3">Node</th>
                <th className="px-5 py-3">Join Address</th>
                <th className="px-5 py-3">Limits</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--tc-border)' }}>
              {filteredServers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-sm" style={{ color: 'var(--tc-text-muted)' }}>
                    <Server className="w-8 h-8 mx-auto mb-2 opacity-40" />
                    No servers match your filter. Click <strong>Create Server</strong> to deploy one.
                  </td>
                </tr>
              ) : (
                filteredServers.map((s) => (
                  <tr key={s.id}>
                    <td className="px-5 py-3.5">
                      <button
                        type="button"
                        onClick={() => openManage(s)}
                        className="text-left font-bold hover:underline"
                        style={{ color: 'var(--tc-accent)' }}
                      >
                        {s.name}
                      </button>
                      <div className="text-[11px] font-mono" style={{ color: 'var(--tc-text-muted)' }}>
                        {s.uuid} · {s.egg_name ?? s.egg}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-xs font-semibold">{s.owner_username}</td>
                    <td className="px-5 py-3.5 text-xs">{s.node_name}</td>
                    <td className="px-5 py-3.5 font-mono text-xs" style={{ color: 'var(--tc-accent)' }}>
                      {s.join_address ?? `${s.ip_address}:${s.port}`}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs tabular-nums" style={{ color: 'var(--tc-text-secondary)' }}>
                      {s.memory_mb} MB · {s.cpu_percent}% · {Math.round(s.disk_mb / 1024)} GB
                    </td>
                    <td className="px-5 py-3.5">
                      {s.suspended ? (
                        <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30">
                          SUSPENDED
                        </span>
                      ) : s.status === 'online' ? (
                        <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                          ONLINE
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[11px] font-bold tc-surface uppercase">
                          {s.status}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openManage(s)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-semibold tc-surface whitespace-nowrap"
                        >
                          Manage
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenServer(s.id)}
                          title="Open Console"
                          className="p-1.5 rounded-lg tc-surface"
                        >
                          <ExternalLink className="w-3.5 h-3.5" style={{ color: 'var(--tc-accent)' }} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
