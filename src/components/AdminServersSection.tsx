import React, { useEffect, useState } from 'react';
import { Plus, Terminal, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatEggLabel, formatMemoryMb } from '../lib/format';
import { EggPreset, NodeItem, ServerItem, User } from '../types';

interface AdminServersSectionProps {
  users: User[];
  nodes: NodeItem[];
  servers: ServerItem[];
  eggs: EggPreset[];
  token: string;
  onChanged: () => Promise<void>;
  onSelectServer: (serverId: number) => void;
}

export function AdminServersSection({
  users,
  nodes,
  servers,
  eggs,
  token,
  onChanged,
  onSelectServer,
}: AdminServersSectionProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [ownerId, setOwnerId] = useState<string>('');
  const [nodeId, setNodeId] = useState<string>('');
  const [eggId, setEggId] = useState<string>('minecraft-paper');
  const [dockerImage, setDockerImage] = useState('ghcr.io/pterodactyl/yolks:java_21');
  const [javaVersion, setJavaVersion] = useState('Java 21 (Temurin)');
  const [serverJar, setServerJar] = useState('paper-1.21.4.jar');
  const [startupFlags, setStartupFlags] = useState('');
  const [memoryMb, setMemoryMb] = useState('4096');
  const [cpuPercent, setCpuPercent] = useState('200');
  const [diskMb, setDiskMb] = useState('20480');
  const [port, setPort] = useState('25580');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Sync default owner & node selects when loaded
  useEffect(() => {
    if (!ownerId && users.length > 0) setOwnerId(String(users[0].id));
  }, [users, ownerId]);

  useEffect(() => {
    if (!nodeId && nodes.length > 0) setNodeId(String(nodes[0].id));
  }, [nodes, nodeId]);

  const handleEggChange = (newEggId: string) => {
    setEggId(newEggId);
    const preset = eggs.find((e) => e.id === newEggId);
    if (!preset) return;
    setDockerImage(preset.dockerImage);
    setJavaVersion(preset.javaVersion);
    setServerJar(preset.serverJar);
    setStartupFlags(preset.startupFlags);
    setMemoryMb(String(preset.defaultMemoryMb));
    setCpuPercent(String(preset.defaultCpuPercent));
    setDiskMb(String(preset.defaultDiskMb));

    // Pick a free port starting from preset default
    const usedPorts = new Set(servers.map((s) => s.port));
    let candidate = preset.defaultPort;
    while (usedPorts.has(candidate) && candidate < 65000) {
      candidate += 1;
    }
    setPort(String(candidate));
  };

  const handleCreateServer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const res = await apiRequest<{ server: ServerItem }>('/api/admin/servers', {
        method: 'POST',
        token,
        body: {
          name: name.trim(),
          description: description.trim(),
          owner_id: Number(ownerId),
          node_id: Number(nodeId),
          egg: eggId,
          docker_image: dockerImage.trim(),
          java_version: javaVersion.trim(),
          server_jar: serverJar.trim(),
          startup_flags: startupFlags.trim(),
          memory_mb: Number(memoryMb),
          cpu_percent: Number(cpuPercent),
          disk_mb: Number(diskMb),
          port: Number(port),
        },
      });
      setName('');
      setDescription('');
      setPort(String(Number(port) + 1));
      await onChanged();
      setNotice(`Provisioned "${res.server.name}" (${res.server.uuid}) on ${res.server.node_name}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to create server.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteServer = async (srv: ServerItem) => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/servers/${srv.id}`, {
        method: 'DELETE',
        token,
      });
      await onChanged();
      setNotice(`Deleted server ${srv.name}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to delete server.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Create Server Form */}
      <form
        onSubmit={handleCreateServer}
        className="rounded-xl bg-[#0D131F] border border-slate-800/90 p-5 space-y-5"
      >
        <div>
          <h2 className="font-display text-lg font-semibold text-white">Create Game Server</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Allocate compute resources, assign an Egg / Docker container image, and bind the instance to any registered user.
          </p>
        </div>

        {error && (
          <div role="alert" className="px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/35 text-sm text-red-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="px-4 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/35 text-sm text-emerald-300">
            {notice}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label htmlFor="cs-name" className="block text-xs font-medium text-slate-300 mb-1.5">
              Server Name
            </label>
            <input
              id="cs-name"
              type="text"
              required
              minLength={2}
              maxLength={64}
              placeholder="SkyBlock Arena"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 bg-[#070B12] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          <div>
            <label htmlFor="cs-owner" className="block text-xs font-medium text-slate-300 mb-1.5">
              Server Owner
            </label>
            <select
              id="cs-owner"
              required
              value={ownerId}
              onChange={(e) => setOwnerId(e.target.value)}
              className="w-full px-3 py-2 bg-[#070B12] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
            >
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.username} ({u.role})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="cs-node" className="block text-xs font-medium text-slate-300 mb-1.5">
              Target VPS Node
            </label>
            <select
              id="cs-node"
              required
              value={nodeId}
              onChange={(e) => setNodeId(e.target.value)}
              className="w-full px-3 py-2 bg-[#070B12] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
            >
              {nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name} ({n.fqdn})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="cs-egg" className="block text-xs font-medium text-slate-300 mb-1.5">
              Egg / Game Preset
            </label>
            <select
              id="cs-egg"
              value={eggId}
              onChange={(e) => handleEggChange(e.target.value)}
              className="w-full px-3 py-2 bg-[#070B12] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
            >
              {eggs.map((egg) => (
                <option key={egg.id} value={egg.id}>
                  {egg.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="cs-docker" className="block text-xs font-medium text-slate-300 mb-1.5">
              Docker Image
            </label>
            <input
              id="cs-docker"
              type="text"
              required
              value={dockerImage}
              onChange={(e) => setDockerImage(e.target.value)}
              className="w-full px-3 py-2 bg-[#070B12] border border-slate-800 rounded-lg font-mono text-xs text-slate-100 focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          <div>
            <label htmlFor="cs-ram" className="block text-xs font-medium text-slate-300 mb-1.5">
              RAM Allocation (MB)
            </label>
            <input
              id="cs-ram"
              type="number"
              required
              min={256}
              value={memoryMb}
              onChange={(e) => setMemoryMb(e.target.value)}
              className="w-full px-3 py-2 bg-[#070B12] border border-slate-800 rounded-lg font-mono text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          <div>
            <label htmlFor="cs-cpu" className="block text-xs font-medium text-slate-300 mb-1.5">
              CPU Limit (%)
            </label>
            <input
              id="cs-cpu"
              type="number"
              required
              min={25}
              value={cpuPercent}
              onChange={(e) => setCpuPercent(e.target.value)}
              className="w-full px-3 py-2 bg-[#070B12] border border-slate-800 rounded-lg font-mono text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          <div>
            <label htmlFor="cs-disk" className="block text-xs font-medium text-slate-300 mb-1.5">
              Disk Quota (MB)
            </label>
            <input
              id="cs-disk"
              type="number"
              required
              min={512}
              value={diskMb}
              onChange={(e) => setDiskMb(e.target.value)}
              className="w-full px-3 py-2 bg-[#070B12] border border-slate-800 rounded-lg font-mono text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          <div>
            <label htmlFor="cs-port" className="block text-xs font-medium text-slate-300 mb-1.5">
              Primary Port
            </label>
            <input
              id="cs-port"
              type="number"
              required
              min={1024}
              max={65535}
              value={port}
              onChange={(e) => setPort(e.target.value)}
              className="w-full px-3 py-2 bg-[#070B12] border border-slate-800 rounded-lg font-mono text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="cs-desc" className="block text-xs font-medium text-slate-300 mb-1.5">
              Description (Optional)
            </label>
            <input
              id="cs-desc"
              type="text"
              placeholder="Seasonal SMP instance with custom plugins"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 bg-[#070B12] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
            />
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={submitting || nodes.length === 0 || users.length === 0}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#00F0FF] text-[#050A14] text-sm font-semibold hover:bg-[#38F5FF] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            {submitting ? 'Provisioning...' : 'Provision Server'}
          </button>
        </div>
      </form>

      {/* All Cluster Servers Table */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-semibold text-white">
            Provisioned Cluster Servers
          </h3>
          <span className="font-mono tabular-nums text-xs text-slate-400">
            {servers.length} total
          </span>
        </div>

        <div className="rounded-xl bg-[#0D131F] border border-slate-800/90 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-500">
                  <th className="py-3 px-4">Server</th>
                  <th className="py-3 px-4">Owner</th>
                  <th className="py-3 px-4">Node & Endpoint</th>
                  <th className="py-3 px-4 text-right">Resources</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-sm">
                {servers.map((srv) => (
                  <tr key={srv.id} className="hover:bg-[#131C2E]/60 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-100">{srv.name}</div>
                      <div className="text-xs text-slate-400">
                        <span className="font-mono">{srv.uuid}</span> · {formatEggLabel(srv.egg)}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-300">
                      {srv.owner_username ?? `#${srv.owner_id}`}
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-xs text-slate-200">{srv.node_name}</div>
                      <div className="font-mono tabular-nums text-xs text-slate-400">
                        {srv.ip_address}:{srv.port}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-300">
                      {formatMemoryMb(srv.memory_mb)} · {srv.cpu_percent}% · {formatMemoryMb(srv.disk_mb)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectServer(srv.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#131C2E] border border-slate-700 text-xs text-slate-200 hover:border-[#00F0FF] hover:text-[#00F0FF] transition-colors cursor-pointer"
                        >
                          <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
                          Console
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteServer(srv)}
                          aria-label={`Delete server ${srv.name}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
