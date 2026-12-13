import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Ban,
  CheckCircle2,
  Globe,
  Plus,
  Server as ServerIcon,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { NestItem, NodeAllocation, NodeItem, ServerItem, User } from '../types';
import { useToast } from './ToastProvider';

interface AdminServersSectionProps {
  token: string;
  servers: ServerItem[];
  users: User[];
  nodes: NodeItem[];
  nests: NestItem[];
  onRefresh: () => void;
  onSelectServer: (id: number) => void;
  onGoCreateNode: () => void;
}

const NO_ONLINE_NODES_MSG = 'No online nodes available. Add and connect a node first.';

export function AdminServersSection({
  token,
  servers,
  users,
  nodes,
  nests,
  onRefresh,
  onSelectServer,
  onGoCreateNode,
}: AdminServersSectionProps) {
  const { notify } = useToast();
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const allEggs = useMemo(
    () => nests.flatMap((n) => n.eggs.map((e) => ({ ...e, nestName: n.name }))),
    [nests]
  );

  const onlineNodes = useMemo(
    () => nodes.filter((n) => Boolean(n.daemonStatus?.isOnline)),
    [nodes]
  );

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [ownerId, setOwnerId] = useState<string>(users[0] ? String(users[0].id) : '');
  const [nodeId, setNodeId] = useState<string>('');
  const [eggId, setEggId] = useState<string>(allEggs[0] ? String(allEggs[0].id) : '');
  const [selectedAllocationId, setSelectedAllocationId] = useState<string>('');
  const [nodeAllocations, setNodeAllocations] = useState<NodeAllocation[]>([]);
  const [loadingPorts, setLoadingPorts] = useState(false);
  const [manualPort, setManualPort] = useState(25565);
  const [memoryMb, setMemoryMb] = useState(4096);
  const [cpuPercent, setCpuPercent] = useState(200);
  const [diskMb, setDiskMb] = useState(20480);
  const [databaseLimit, setDatabaseLimit] = useState(3);
  const [backupLimit, setBackupLimit] = useState(5);
  const [creating, setCreating] = useState(false);

  // Transfer node state
  const [transferServer, setTransferServer] = useState<ServerItem | null>(null);
  const [transferTargetNodeId, setTransferTargetNodeId] = useState<string>('');
  const [transferring, setTransferring] = useState(false);

  const defaultNodeId = onlineNodes[0]
    ? String(onlineNodes[0].id)
    : nodes[0]
      ? String(nodes[0].id)
      : '';

  const effectiveNodeId = nodeId || defaultNodeId;
  const selectedNode = useMemo(
    () => nodes.find((n) => String(n.id) === effectiveNodeId) ?? null,
    [nodes, effectiveNodeId]
  );

  const freeAllocations = useMemo(
    () => nodeAllocations.filter((a) => !a.server_id),
    [nodeAllocations]
  );

  // Fetch available port pool whenever target node changes
  useEffect(() => {
    let cancelled = false;
    if (!effectiveNodeId) {
      setNodeAllocations([]);
      setSelectedAllocationId('');
      return;
    }
    setLoadingPorts(true);
    apiRequest<{ allocations: NodeAllocation[] }>(
      `/api/admin/nodes/${effectiveNodeId}/allocations`,
      { token }
    )
      .then((res) => {
        if (cancelled) return;
        setNodeAllocations(res.allocations);
        const firstFree = res.allocations.find((a) => !a.server_id);
        setSelectedAllocationId(firstFree ? String(firstFree.id) : '');
        if (firstFree) setManualPort(firstFree.port);
      })
      .catch(() => {
        if (!cancelled) {
          setNodeAllocations([]);
          setSelectedAllocationId('');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPorts(false);
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveNodeId, token, servers.length]);

  const selectedAllocation = useMemo(
    () => freeAllocations.find((a) => String(a.id) === selectedAllocationId) ?? null,
    [freeAllocations, selectedAllocationId]
  );

  const previewJoinAddress = useMemo(() => {
    if (!selectedNode) return null;
    const host = selectedNode.subdomain || selectedNode.fqdn;
    const portNum = selectedAllocation ? selectedAllocation.port : manualPort;
    return `${host}:${portNum}`;
  }, [selectedNode, selectedAllocation, manualPort]);

  const handleEggChange = (nextEggId: string) => {
    setEggId(nextEggId);
    const found = allEggs.find((e) => String(e.id) === nextEggId);
    if (found) {
      setMemoryMb(found.default_memory_mb);
      setCpuPercent(found.default_cpu_percent);
      setDiskMb(found.default_disk_mb);
      if (!selectedAllocation) {
        setManualPort(found.default_port);
      }
    }
  };

  const handleCreateServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (onlineNodes.length === 0) {
      notify(NO_ONLINE_NODES_MSG, 'error');
      return;
    }

    setCreating(true);
    try {
      const targetOwner = Number(ownerId || users[0]?.id);
      const targetNode = Number(effectiveNodeId);
      const targetEgg = Number(eggId || allEggs[0]?.id);

      const payload: Record<string, unknown> = {
        name,
        description,
        owner_id: targetOwner,
        node_id: targetNode,
        egg_id: targetEgg,
        memory_mb: Number(memoryMb),
        cpu_percent: Number(cpuPercent),
        disk_mb: Number(diskMb),
        database_limit: Number(databaseLimit),
        backup_limit: Number(backupLimit),
      };

      if (selectedAllocation) {
        payload.allocation_id = selectedAllocation.id;
        payload.port = selectedAllocation.port;
      } else {
        payload.port = Number(manualPort);
      }

      const res = await apiRequest<{ server: ServerItem }>('/api/admin/servers', {
        method: 'POST',
        token,
        body: payload,
      });
      setName('');
      setDescription('');
      notify(
        `Server provisioned at ${res.server.join_address ?? `${res.server.ip_address}:${res.server.port}`}.`,
        'success'
      );
      onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create server.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleSuspendToggle = async (srv: ServerItem) => {
    try {
      const endpoint = srv.suspended ? 'unsuspend' : 'suspend';
      await apiRequest(`/api/admin/servers/${srv.id}/${endpoint}`, { method: 'POST', token });
      notify(
        srv.suspended ? `Unsuspended ${srv.name}.` : `Suspended ${srv.name} and killed process.`,
        srv.suspended ? 'success' : 'info'
      );
      onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to update suspension state.', 'error');
    }
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferServer || !transferTargetNodeId) return;
    setTransferring(true);
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/admin/servers/${transferServer.id}/transfer`,
        {
          method: 'POST',
          token,
          body: { target_node_id: Number(transferTargetNodeId) },
        }
      );
      setTransferServer(null);
      notify(res.message, 'success');
      onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Transfer failed.', 'error');
    } finally {
      setTransferring(false);
    }
  };

  const handleForceDelete = async (srv: ServerItem) => {
    try {
      await apiRequest(`/api/admin/servers/${srv.id}`, { method: 'DELETE', token });
      notify(`Force-deleted server "${srv.name}" and freed its port.`, 'info');
      onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to delete server.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Online Node Warning Banner */}
      {onlineNodes.length === 0 && (
        <div
          role="alert"
          data-testid="no-online-nodes-alert"
          className="rounded-xl bg-amber-500/10 border border-amber-500/40 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-amber-200">{NO_ONLINE_NODES_MSG}</p>
              <p className="text-xs text-amber-200/75 mt-0.5">
                {nodes.length === 0
                  ? 'Add a VPS node in the Nodes tab and run its 1-line connect command to bring it online.'
                  : `You have ${nodes.length} node(s) configured, but none are currently online. Run the 1-line connect command on your VPS.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onGoCreateNode}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {nodes.length === 0 ? '+ Create First Node' : 'Open Nodes'}
          </button>
        </div>
      )}

      {/* Create Server Form */}
      <form
        onSubmit={handleCreateServer}
        className="bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-800/80 pb-3">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Create &amp; Provision New Server
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Pick an online VPS node and a free port from its Port Pool to auto-generate a player
              join address.
            </p>
          </div>
          {previewJoinAddress && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-[#00F0FF]/35 text-xs font-mono">
              <Globe className="w-3.5 h-3.5 text-[#00F0FF]" />
              <span className="text-slate-400">Join Address:</span>
              <span className="text-[#00F0FF] font-semibold">{previewJoinAddress}</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div>
            <label htmlFor="cs-name" className="block text-[11px] text-slate-400 mb-1">
              Server Name
            </label>
            <input
              ref={nameInputRef}
              id="cs-name"
              type="text"
              required
              minLength={2}
              placeholder="e.g. Survival-SMP-1"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs text-white focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          <div>
            <label htmlFor="cs-owner" className="block text-[11px] text-slate-400 mb-1">
              Server Owner
            </label>
            <select
              id="cs-owner"
              value={ownerId || (users[0] ? String(users[0].id) : '')}
              onChange={(e) => setOwnerId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs text-white"
            >
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.username} ({u.role})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="cs-node" className="block text-[11px] text-slate-400 mb-1">
              Target Node
            </label>
            <select
              id="cs-node"
              value={effectiveNodeId}
              onChange={(e) => setNodeId(e.target.value)}
              disabled={nodes.length === 0}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs text-white disabled:opacity-50"
            >
              {nodes.length === 0 ? (
                <option value="">No nodes available</option>
              ) : (
                nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    [{n.daemonStatus?.isOnline ? 'ONLINE' : 'OFFLINE'}] {n.name} (
                    {n.subdomain || n.fqdn})
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label htmlFor="cs-egg" className="block text-[11px] text-slate-400 mb-1">
              Nest / Egg Template
            </label>
            <select
              id="cs-egg"
              value={eggId || (allEggs[0] ? String(allEggs[0].id) : '')}
              onChange={(e) => handleEggChange(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs text-white"
            >
              {nests.map((nest) => (
                <optgroup key={nest.id} label={nest.name}>
                  {nest.eggs.map((egg) => (
                    <option key={egg.id} value={egg.id}>
                      {egg.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          {/* Available Node Port Pool Selector */}
          <div>
            <label htmlFor="cs-port-pool" className="block text-[11px] text-slate-400 mb-1">
              Node Port ({freeAllocations.length} FREE)
            </label>
            {freeAllocations.length > 0 ? (
              <select
                id="cs-port-pool"
                value={selectedAllocationId}
                onChange={(e) => setSelectedAllocationId(e.target.value)}
                disabled={loadingPorts}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 font-mono text-xs text-[#00F0FF] focus:outline-none focus:border-[#00F0FF]"
              >
                {freeAllocations.map((a) => {
                  const host = selectedNode?.subdomain || a.alias || a.ip;
                  return (
                    <option key={a.id} value={a.id}>
                      {host}:{a.port} (FREE)
                    </option>
                  );
                })}
              </select>
            ) : (
              <input
                id="cs-port-pool"
                type="number"
                min={1024}
                max={65535}
                required
                value={manualPort}
                onChange={(e) => setManualPort(Number(e.target.value))}
                placeholder="25565"
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 font-mono text-xs text-white"
              />
            )}
          </div>

          <div>
            <label htmlFor="cs-ram" className="block text-[11px] text-slate-400 mb-1">
              Memory Limit (MB)
            </label>
            <input
              id="cs-ram"
              type="number"
              min={256}
              required
              value={memoryMb}
              onChange={(e) => setMemoryMb(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 font-mono text-xs text-white"
            />
          </div>

          <div>
            <label htmlFor="cs-cpu" className="block text-[11px] text-slate-400 mb-1">
              CPU Limit (%)
            </label>
            <input
              id="cs-cpu"
              type="number"
              min={25}
              required
              value={cpuPercent}
              onChange={(e) => setCpuPercent(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 font-mono text-xs text-white"
            />
          </div>

          <div>
            <label htmlFor="cs-disk" className="block text-[11px] text-slate-400 mb-1">
              Disk Space (MB)
            </label>
            <input
              id="cs-disk"
              type="number"
              min={512}
              required
              value={diskMb}
              onChange={(e) => setDiskMb(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 font-mono text-xs text-white"
            />
          </div>

          <div>
            <label htmlFor="cs-dbs" className="block text-[11px] text-slate-400 mb-1">
              Database Limit
            </label>
            <input
              id="cs-dbs"
              type="number"
              min={0}
              max={50}
              value={databaseLimit}
              onChange={(e) => setDatabaseLimit(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 font-mono text-xs text-white"
            />
          </div>

          <div>
            <label htmlFor="cs-backups" className="block text-[11px] text-slate-400 mb-1">
              Backup Limit
            </label>
            <input
              id="cs-backups"
              type="number"
              min={0}
              max={50}
              value={backupLimit}
              onChange={(e) => setBackupLimit(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 font-mono text-xs text-white"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="cs-desc" className="block text-[11px] text-slate-400 mb-1">
              Description (optional)
            </label>
            <input
              id="cs-desc"
              type="text"
              placeholder="Production game server"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs text-white"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={creating}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          {creating ? 'Provisioning...' : '+ Create Server'}
        </button>
      </form>

      {/* Transfer Node Panel */}
      {transferServer && (
        <form
          onSubmit={handleTransferSubmit}
          className="bg-[#111827] border border-[#00F0FF]/40 rounded-xl p-5 flex flex-col sm:flex-row sm:items-end gap-3"
        >
          <div className="flex-1">
            <div className="text-xs font-semibold text-[#00F0FF] mb-1.5">
              Transfer &quot;{transferServer.name}&quot; to Another Node
            </div>
            <select
              required
              value={transferTargetNodeId}
              onChange={(e) => setTransferTargetNodeId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs text-white"
            >
              <option value="">Select destination node...</option>
              {nodes
                .filter((n) => n.id !== transferServer.node_id)
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    [{n.daemonStatus?.isOnline ? 'ONLINE' : 'OFFLINE'}] {n.name} (
                    {n.subdomain || n.fqdn}) — {n.free_allocations ?? 0} free ports
                  </option>
                ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={transferring || !transferTargetNodeId}
              className="px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold cursor-pointer"
            >
              {transferring ? 'Transferring...' : 'Confirm Transfer'}
            </button>
            <button
              type="button"
              onClick={() => setTransferServer(null)}
              className="p-2 rounded-lg border border-slate-700 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </form>
      )}

      {/* Cluster Servers Table or Clean Empty State */}
      {servers.length === 0 ? (
        <div
          data-testid="admin-servers-empty-state"
          className="rounded-xl bg-[#111827] border border-slate-800/90 p-10 text-center space-y-3"
        >
          <ServerIcon className="w-10 h-10 text-slate-600 mx-auto" aria-hidden="true" />
          <h3 className="font-display text-lg font-semibold text-white">0 Servers</h3>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            {onlineNodes.length === 0
              ? NO_ONLINE_NODES_MSG
              : 'No game servers have been provisioned yet. Use the form above to deploy your first server.'}
          </p>
          <div className="flex items-center justify-center gap-3 pt-1">
            {onlineNodes.length === 0 ? (
              <button
                type="button"
                onClick={onGoCreateNode}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {nodes.length === 0 ? '+ Create First Node' : 'Connect a Node'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => nameInputRef.current?.focus()}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                + Create Server
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B0F19] border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Server</th>
                  <th className="px-4 py-3 font-medium">Owner</th>
                  <th className="px-4 py-3 font-medium">Node &amp; Join Address</th>
                  <th className="px-4 py-3 font-medium">Limits</th>
                  <th className="px-4 py-3 font-medium">State</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {servers.map((srv) => (
                  <tr key={srv.id} className="hover:bg-[#0B0F19]/50">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-white">{srv.name}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {srv.egg_name ?? srv.egg}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-300">{srv.owner_username}</td>
                    <td className="px-4 py-3 font-mono whitespace-nowrap">
                      <div className="text-slate-200">{srv.node_name}</div>
                      <div className="text-[11px] text-[#00F0FF]">
                        {srv.join_address || `${srv.ip_address}:${srv.port}`}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-300 whitespace-nowrap">
                      {(srv.memory_mb / 1024).toFixed(1)} GiB · {srv.cpu_percent}% ·{' '}
                      {(srv.disk_mb / 1024).toFixed(0)} GiB
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {srv.suspended ? (
                        <span className="px-2 py-0.5 rounded bg-red-500/15 border border-red-500/35 text-red-300 font-semibold">
                          Suspended
                        </span>
                      ) : (
                        <span
                          className={`font-medium capitalize ${
                            srv.status === 'online' ? 'text-emerald-400' : 'text-slate-400'
                          }`}
                        >
                          {srv.status}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectServer(srv.id)}
                          title="Open Console"
                          className="p-1.5 rounded bg-[#0B0F19] border border-slate-800 text-slate-300 hover:border-[#00F0FF] hover:text-[#00F0FF] cursor-pointer"
                        >
                          <Terminal className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTransferServer(srv);
                            setTransferTargetNodeId('');
                          }}
                          title="Transfer Node"
                          className="p-1.5 rounded bg-[#0B0F19] border border-slate-800 text-slate-300 hover:border-[#00F0FF] hover:text-[#00F0FF] cursor-pointer"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSuspendToggle(srv)}
                          title={srv.suspended ? 'Unsuspend Server' : 'Suspend Server'}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                            srv.suspended
                              ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                              : 'bg-amber-500/10 border-amber-500/35 text-amber-300'
                          }`}
                        >
                          {srv.suspended ? (
                            <>
                              <CheckCircle2 className="w-3 h-3" />
                              Unsuspend
                            </>
                          ) : (
                            <>
                              <Ban className="w-3 h-3" />
                              Suspend
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleForceDelete(srv)}
                          title="Force Delete Server"
                          aria-label={`Delete ${srv.name}`}
                          className="p-1.5 rounded bg-red-500/10 border border-red-500/30 text-red-300 hover:bg-red-500/20 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
