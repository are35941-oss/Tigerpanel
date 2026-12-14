import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Cloud,
  Copy,
  Eye,
  EyeOff,
  Globe,
  HardDrive,
  Info,
  Lock,
  Network,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Terminal,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { LocationItem, NodeAllocation, NodeItem, ServerItem } from '../types';
import { useToast } from './ToastProvider';

interface AdminNodesSectionProps {
  token: string;
  nodes: NodeItem[];
  locations: LocationItem[];
  servers?: ServerItem[];
  onRefresh: () => void;
  onOpenServer?: (serverId: number) => void;
}

export function AdminNodesSection({
  token,
  nodes,
  servers = [],
  onRefresh,
  onOpenServer,
}: AdminNodesSectionProps) {
  const { notify } = useToast();
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  // Create / Edit Node form state
  const [showForm, setShowForm] = useState(false);
  const [editingNodeId, setEditingNodeId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [fqdn, setFqdn] = useState('');
  const [subdomain, setSubdomain] = useState('');
  const [scheme, setScheme] = useState<'https' | 'http'>('https');
  const [daemonPort, setDaemonPort] = useState(1020);
  const [daemonPortLocked, setDaemonPortLocked] = useState(true);
  const [memoryMb, setMemoryMb] = useState(8192);
  const [diskMb, setDiskMb] = useState(50000);
  const [cloudflaredToken, setCloudflaredToken] = useState('');
  const [clearCfToken, setClearCfToken] = useState(false);
  const [editingHasCfToken, setEditingHasCfToken] = useState(false);
  const [editingCfPreview, setEditingCfPreview] = useState('');
  const [showCfToken, setShowCfToken] = useState(false);
  const [cfAccordionOpen, setCfAccordionOpen] = useState(false);
  const [settingsCfOpen, setSettingsCfOpen] = useState(false);
  const [settingsCfInput, setSettingsCfInput] = useState('');
  const [settingsCfSaving, setSettingsCfSaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingLocalId, setTogglingLocalId] = useState<number | null>(null);

  // One-line Auto-Connect Command panel
  const [connectNodeId, setConnectNodeId] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Ports / Allocations manager panel
  const [allocNode, setAllocNode] = useState<NodeItem | null>(null);
  const [allocList, setAllocList] = useState<NodeAllocation[]>([]);
  const [allocIp, setAllocIp] = useState('');
  const [allocPortExpr, setAllocPortExpr] = useState('25565-25580');
  const [allocAlias, setAllocAlias] = useState('');
  const [generatingAllocs, setGeneratingAllocs] = useState(false);

  const panelOrigin = useMemo(() => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      return window.location.origin.replace(/\/+$/, '');
    }
    return 'https://YOUR_PANEL_URL';
  }, []);

  const nextAvailableDaemonPort = useMemo(() => {
    const used = new Set(nodes.map((n) => Number(n.daemon_port) || 1020));
    let port = 1020;
    while (used.has(port) && port < 65535) {
      port += 1;
    }
    return port;
  }, [nodes]);

  // Pterodactyl 5-tab Node Detail panel
  const [inspectNodeId, setInspectNodeId] = useState<number | null>(null);
  const [inspectTab, setInspectTab] = useState<'about' | 'settings' | 'configuration' | 'allocation' | 'servers'>('about');

  const buildConnectCommand = (node: NodeItem) => {
    const port = node.daemon_port || 1020;
    const slug = node.node_slug || `node-${node.id}`;
    return `bash <(curl -fsSL https://raw.githubusercontent.com/are35941-oss/Tigerpanel/main/setup.sh) --daemon --panel="${panelOrigin}" --token="${node.daemon_token}" --port="${port}" --name="${slug}"`;
  };

  const getNodeEndpointUrl = (node: NodeItem) => {
    if (node.endpoint_url) return node.endpoint_url;
    const proto = node.scheme === 'http' ? 'http' : 'https';
    const host = (node.subdomain || '').trim() || node.fqdn;
    const port = node.daemon_port || 1020;
    return `${proto}://${host}:${port}`;
  };

  const connectNode = useMemo(
    () => (connectNodeId ? nodes.find((n) => n.id === connectNodeId) ?? null : null),
    [connectNodeId, nodes]
  );

  const activeAllocNode = useMemo(
    () => (allocNode ? nodes.find((n) => n.id === allocNode.id) ?? allocNode : null),
    [allocNode, nodes]
  );

  const onlineNodesCount = useMemo(
    () => nodes.filter((n) => Boolean(n.daemonStatus?.isOnline)).length,
    [nodes]
  );

  const openCreateForm = () => {
    setEditingNodeId(null);
    setName('');
    setFqdn('');
    setSubdomain('');
    setScheme('https');
    setDaemonPort(nextAvailableDaemonPort);
    setDaemonPortLocked(true);
    setMemoryMb(8192);
    setDiskMb(50000);
    setCloudflaredToken('');
    setClearCfToken(false);
    setEditingHasCfToken(false);
    setEditingCfPreview('');
    setShowCfToken(false);
    setCfAccordionOpen(false);
    setShowForm(true);
    window.setTimeout(() => nameInputRef.current?.focus(), 40);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingNodeId(null);
    setName('');
    setFqdn('');
    setSubdomain('');
    setScheme('https');
    setDaemonPort(nextAvailableDaemonPort);
    setDaemonPortLocked(true);
    setMemoryMb(8192);
    setDiskMb(50000);
    setCloudflaredToken('');
    setClearCfToken(false);
    setEditingHasCfToken(false);
    setEditingCfPreview('');
    setShowCfToken(false);
    setCfAccordionOpen(false);
  };

  const handleSaveNode = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const trimmedCf = cloudflaredToken.trim();
      const body: Record<string, unknown> = {
        name: name.trim(),
        fqdn: fqdn.trim(),
        subdomain: subdomain.trim(),
        scheme,
        daemon_port: Number(daemonPort) || 1020,
        memory_mb: Number(memoryMb),
        disk_mb: Number(diskMb),
      };

      if (editingNodeId) {
        if (clearCfToken) {
          body.clear_cloudflared_token = true;
        } else if (trimmedCf) {
          body.cloudflared_token = trimmedCf;
        }
        await apiRequest(`/api/admin/nodes/${editingNodeId}`, {
          method: 'PATCH',
          token,
          body,
        });
        notify(`Node "${body.name}" updated.`, 'success');
        closeForm();
        onRefresh();
      } else {
        if (trimmedCf) {
          body.cloudflared_token = trimmedCf;
        }
        const res = await apiRequest<{ node: NodeItem }>('/api/admin/nodes', {
          method: 'POST',
          token,
          body,
        });
        notify(
          `Node "${body.name}" created. Run the 1-line connect command on your VPS.`,
          'success'
        );
        closeForm();
        setConnectNodeId(res.node.id);
        onRefresh();
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save node.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSettingsCloudflared = async (node: NodeItem, clear = false) => {
    setSettingsCfSaving(true);
    try {
      const payload = clear
        ? { clear_cloudflared_token: true }
        : { cloudflared_token: settingsCfInput.trim() };
      if (!clear && !settingsCfInput.trim()) {
        notify('Enter a Cloudflare Tunnel token first.', 'error');
        return;
      }
      await apiRequest(`/api/admin/nodes/${node.id}`, {
        method: 'PATCH',
        token,
        body: payload,
      });
      setSettingsCfInput('');
      notify(
        clear
          ? `Removed Cloudflare Tunnel token from ${node.name}.`
          : `Saved Cloudflare Tunnel token for ${node.name} (auto-synced to connected Daemon).`,
        'success'
      );
      onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to update Cloudflare Tunnel token.', 'error');
    } finally {
      setSettingsCfSaving(false);
    }
  };

  const startEdit = (n: NodeItem) => {
    setEditingNodeId(n.id);
    setName(n.name);
    setFqdn(n.fqdn);
    setSubdomain(n.subdomain || '');
    setScheme(n.scheme === 'http' ? 'http' : 'https');
    setDaemonPort(n.daemon_port || 1020);
    setDaemonPortLocked((n.daemon_port || 1020) === 1020);
    setMemoryMb(n.memory_mb);
    setDiskMb(n.disk_mb);
    setCloudflaredToken('');
    setClearCfToken(false);
    setEditingHasCfToken(Boolean(n.has_cloudflared_token));
    setEditingCfPreview(n.cloudflared_token_preview || '');
    setShowCfToken(false);
    setCfAccordionOpen(false);
    setShowForm(true);
    window.setTimeout(() => nameInputRef.current?.focus(), 40);
  };

  const rotateToken = async (n: NodeItem) => {
    try {
      await apiRequest(`/api/admin/nodes/${n.id}`, {
        method: 'PATCH',
        token,
        body: { regenerate_token: true },
      });
      notify(`Rotated Node Token for ${n.name}. Re-run the connect command on the VPS.`, 'success');
      onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to rotate token.', 'error');
    }
  };

  const handleToggleLocalDaemon = async (n: NodeItem) => {
    setTogglingLocalId(n.id);
    try {
      if (n.localDaemonActive) {
        await apiRequest(`/api/admin/nodes/${n.id}/local-daemon/stop`, {
          method: 'POST',
          token,
        });
        notify(`Stopped Local Daemon for ${n.name}.`, 'info');
      } else {
        const res = await apiRequest<{ ok: boolean; daemonPort?: number }>(
          `/api/admin/nodes/${n.id}/local-daemon/start`,
          {
            method: 'POST',
            token,
          }
        );
        notify(
          `Node "${n.name}" is now LIVE / ONLINE via Local Daemon on Port ${res.daemonPort ?? 1020}.`,
          'success'
        );
      }
      onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to toggle local daemon.', 'error');
    } finally {
      setTogglingLocalId(null);
    }
  };

  const openAllocations = async (n: NodeItem) => {
    setAllocNode(n);
    setAllocIp(n.fqdn);
    setAllocAlias(n.subdomain || n.fqdn);
    try {
      const res = await apiRequest<{ allocations: NodeAllocation[] }>(
        `/api/admin/nodes/${n.id}/allocations`,
        { token }
      );
      setAllocList(res.allocations);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to load port allocations.', 'error');
    }
  };

  const handleGenerateAllocations = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAllocNode) return;
    setGeneratingAllocs(true);
    try {
      const res = await apiRequest<{ createdCount: number; totalRequested: number }>(
        `/api/admin/nodes/${activeAllocNode.id}/allocations`,
        {
          method: 'POST',
          token,
          body: {
            ip: allocIp.trim() || activeAllocNode.fqdn,
            ports: allocPortExpr.trim(),
            alias: allocAlias.trim() || activeAllocNode.subdomain || activeAllocNode.fqdn,
          },
        }
      );
      notify(
        `Added ${res.createdCount} port allocation(s) to ${activeAllocNode.name}.`,
        'success'
      );
      await openAllocations(activeAllocNode);
      onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to add ports.', 'error');
    } finally {
      setGeneratingAllocs(false);
    }
  };

  const handleDeleteAllocation = async (allocId: number) => {
    if (!activeAllocNode) return;
    try {
      await apiRequest(`/api/admin/nodes/${activeAllocNode.id}/allocations/${allocId}`, {
        method: 'DELETE',
        token,
      });
      setAllocList((prev) => prev.filter((a) => a.id !== allocId));
      notify('Deleted unused port allocation.', 'info');
      onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to delete port.', 'error');
    }
  };

  const handleDeleteNode = async (n: NodeItem) => {
    try {
      await apiRequest(`/api/admin/nodes/${n.id}`, { method: 'DELETE', token });
      if (connectNodeId === n.id) setConnectNodeId(null);
      if (allocNode?.id === n.id) setAllocNode(null);
      notify(`Deleted node ${n.name}.`, 'info');
      onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to delete node.', 'error');
    }
  };

  const copyText = async (key: string, label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      notify(`Copied ${label}.`, 'success');
      window.setTimeout(() => setCopiedId((curr) => (curr === key ? null : curr)), 2000);
    } catch {
      notify('Unable to access clipboard.', 'error');
    }
  };

  const freePortsCount = allocList.filter((a) => !a.server_id).length;
  const usedPortsCount = allocList.length - freePortsCount;

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">
            Docker Nodes{' '}
            <span className="font-mono text-sm font-normal text-slate-400">
              ({nodes.length} {nodes.length === 1 ? 'Node' : 'Nodes'} · {onlineNodesCount} Online)
            </span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Configure VPS nodes, custom subdomains, port pools, and 1-line Daemon connections.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] transition-colors cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          {nodes.length === 0 ? '+ Create First Node' : 'Create Node'}
        </button>
      </div>

      {/* Create / Edit Node Form */}
      {showForm && (
        <form
          onSubmit={handleSaveNode}
          data-testid="create-node-form"
          className="bg-[#111827] border border-[#00F0FF]/40 rounded-xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                {editingNodeId ? 'Edit Node Settings' : 'Create Node'}
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Generates a unique <code className="font-mono text-[#00F0FF]">tc_node_...</code>{' '}
                token, default port pool, and one-line auto-connect command.
              </p>
            </div>
            <button
              type="button"
              onClick={closeForm}
              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="node-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                Node Name
              </label>
              <input
                ref={nameInputRef}
                id="node-name"
                type="text"
                required
                minLength={2}
                maxLength={64}
                placeholder="India-Node-1"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#00F0FF]"
              />
            </div>

            <div>
              <label htmlFor="node-fqdn" className="block text-xs font-medium text-slate-300 mb-1.5">
                Node IP / Host
              </label>
              <input
                id="node-fqdn"
                type="text"
                required
                placeholder="123.45.67.89"
                value={fqdn}
                onChange={(e) => setFqdn(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-[#0B0F19] border border-slate-700 font-mono text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#00F0FF]"
              />
            </div>

            <div>
              <label htmlFor="node-ram" className="block text-xs font-medium text-slate-300 mb-1.5">
                Total RAM (MB)
              </label>
              <input
                id="node-ram"
                type="number"
                min={512}
                required
                value={memoryMb}
                onChange={(e) => setMemoryMb(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-lg bg-[#0B0F19] border border-slate-700 font-mono text-sm text-white focus:outline-none focus:border-[#00F0FF]"
              />
            </div>

            <div>
              <label htmlFor="node-disk" className="block text-xs font-medium text-slate-300 mb-1.5">
                Total Disk (MB)
              </label>
              <input
                id="node-disk"
                type="number"
                min={1024}
                required
                value={diskMb}
                onChange={(e) => setDiskMb(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-lg bg-[#0B0F19] border border-slate-700 font-mono text-sm text-white focus:outline-none focus:border-[#00F0FF]"
              />
            </div>
          </div>

          {/* Custom Subdomain, Daemon Port (1020), Scheme & Cloudflared Tunnel Token */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-3 border-t border-slate-800/70">
            <div className="lg:col-span-5">
              <label
                htmlFor="node-subdomain"
                className="flex items-center gap-1.5 text-xs font-medium text-slate-300 mb-1.5"
              >
                <Globe className="w-3.5 h-3.5 text-[#00F0FF]" />
                Node Subdomain (Binds to Port {daemonPort || 1020})
              </label>
              <input
                id="node-subdomain"
                type="text"
                placeholder="node1.tigercloud.in"
                value={subdomain}
                onChange={(e) => setSubdomain(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-[#0B0F19] border border-slate-700 font-mono text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#00F0FF]"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Game servers join via{' '}
                <code className="font-mono text-[#00F0FF]">
                  {subdomain.trim() || fqdn.trim() || 'node1.tigercloud.in'}:GAME_PORT
                </code>
              </p>
            </div>

            <div className="lg:col-span-2">
              <label htmlFor="node-scheme" className="block text-xs font-medium text-slate-300 mb-1.5">
                Protocol
              </label>
              <select
                id="node-scheme"
                value={scheme}
                onChange={(e) => setScheme(e.target.value === 'http' ? 'http' : 'https')}
                className="w-full px-3 py-2.5 rounded-lg bg-[#0B0F19] border border-slate-700 font-mono text-sm text-white focus:outline-none focus:border-[#00F0FF]"
              >
                <option value="https">https://</option>
                <option value="http">http://</option>
              </select>
            </div>

            <div className="lg:col-span-2">
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="node-daemon-port" className="text-xs font-medium text-slate-300">
                  Daemon Port
                </label>
                <button
                  type="button"
                  onClick={() => {
                    if (!daemonPortLocked) {
                      setDaemonPort(editingNodeId ? daemonPort || 1020 : nextAvailableDaemonPort);
                      setDaemonPortLocked(true);
                    } else {
                      setDaemonPortLocked(false);
                    }
                  }}
                  title={
                    daemonPortLocked
                      ? `Auto-assigned Port ${daemonPort} (click to edit manually)`
                      : `Lock to auto-assigned Port ${nextAvailableDaemonPort}`
                  }
                  className="inline-flex items-center gap-1 text-[10px] font-mono text-[#00F0FF] hover:text-white cursor-pointer"
                >
                  {daemonPortLocked ? (
                    <>
                      <Lock className="w-3 h-3" />
                      Auto {daemonPort}
                    </>
                  ) : (
                    <>
                      <Unlock className="w-3 h-3 text-amber-300" />
                      Reset
                    </>
                  )}
                </button>
              </div>
              <input
                id="node-daemon-port"
                type="number"
                min={1020}
                max={65535}
                readOnly={daemonPortLocked}
                value={daemonPort}
                onChange={(e) => setDaemonPort(Number(e.target.value))}
                className={`w-full px-3 py-2.5 rounded-lg border font-mono text-sm focus:outline-none ${
                  daemonPortLocked
                    ? 'bg-[#080C16] border-[#00F0FF]/35 text-[#00F0FF] cursor-not-allowed'
                    : 'bg-[#0B0F19] border-slate-700 text-white focus:border-[#00F0FF]'
                }`}
              />
            </div>

            <div className="lg:col-span-3">
              <div className="block text-xs font-medium text-slate-300 mb-1.5">
                Node Daemon Endpoint
              </div>
              <div
                data-testid="node-endpoint-preview"
                className="w-full px-3 py-2.5 rounded-lg bg-[#060911] border border-[#00F0FF]/35 font-mono text-xs text-[#00F0FF] truncate"
                title={`${scheme}://${subdomain.trim() || fqdn.trim() || 'node1.tigercloud.in'}:${daemonPort || 1020}`}
              >
                {scheme}://{subdomain.trim() || fqdn.trim() || 'node1.tigercloud.in'}:{daemonPort || 1020}
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Listens on <code className="font-mono text-slate-300">:{daemonPort || 1020}</code> (HTTP + WS)
              </p>
            </div>
          </div>

          {/* Optional Collapsible Accordion: Cloudflare Tunnel (NAT / No Public IP only) */}
          <div className="pt-2 border-t border-slate-800/70">
            <button
              type="button"
              onClick={() => setCfAccordionOpen((o) => !o)}
              aria-expanded={cfAccordionOpen}
              className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-[#0B0F19] border border-slate-800 hover:border-slate-700 text-left transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 text-xs font-medium text-slate-300">
                <Cloud className="w-3.5 h-3.5 text-[#FFD700] shrink-0" />
                <span>Optional: Cloudflare Tunnel (For NAT / No Public IP)</span>
                {editingHasCfToken && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-mono text-emerald-300">
                    Token Saved
                  </span>
                )}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-slate-400 transition-transform ${
                  cfAccordionOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {cfAccordionOpen && (
              <div className="mt-3 space-y-3 rounded-lg bg-[#0B1222]/80 border border-slate-800 p-4">
                <div>
                  <label
                    htmlFor="node-cf-token"
                    className="flex items-center gap-1.5 text-xs font-medium text-slate-300 mb-1.5"
                  >
                    <Cloud className="w-3.5 h-3.5 text-[#FFD700]" />
                    Cloudflared Tunnel Token
                  </label>
                  <div className="relative">
                    <input
                      id="node-cf-token"
                      type={showCfToken ? 'text' : 'password'}
                      autoComplete="off"
                      disabled={clearCfToken}
                      placeholder={
                        editingHasCfToken
                          ? `Saved (${editingCfPreview}) — enter new token to replace`
                          : 'eyJhIjoi... (Only needed behind NAT / no public IP)'
                      }
                      value={cloudflaredToken}
                      onChange={(e) => setCloudflaredToken(e.target.value)}
                      className="w-full pl-3 pr-10 py-2.5 rounded-lg bg-[#0B0F19] border border-slate-700 font-mono text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#FFD700] disabled:opacity-45"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCfToken((v) => !v)}
                      aria-label={showCfToken ? 'Hide Cloudflared token' : 'Show Cloudflared token'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                    >
                      {showCfToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mt-1.5">
                    <p className="text-[11px] text-slate-400">
                      Not needed for standard VPS setups. For NAT hosts, map{' '}
                      <code className="font-mono text-[#00F0FF]">
                        {subdomain.trim() || 'node1.tigercloud.in'}
                      </code>{' '}
                      →{' '}
                      <code className="font-mono text-[#FFD700]">
                        http://127.0.0.1:{daemonPort || 1020}
                      </code>{' '}
                      in Cloudflare Zero Trust.
                    </p>
                    {editingNodeId && editingHasCfToken && (
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-red-300 cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={clearCfToken}
                          onChange={(e) => {
                            setClearCfToken(e.target.checked);
                            if (e.target.checked) setCloudflaredToken('');
                          }}
                          className="rounded border-slate-700 bg-[#0B0F19]"
                        />
                        Remove saved token
                      </label>
                    )}
                  </div>
                </div>

                <div
                  data-testid="dns-helper-note"
                  className="rounded-lg bg-[#060911] border border-[#00F0FF]/20 p-3 text-xs text-slate-400 leading-relaxed flex items-start gap-2"
                >
                  <Info className="w-4 h-4 text-[#00F0FF] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    When saved here, the token is pushed securely over WebSocket to the connected
                    Daemon—you do not need to include it in your initial 1-line setup command.
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {saving
                ? 'Saving...'
                : editingNodeId
                  ? 'Save Node Settings'
                  : 'Create Node & Generate Command'}
            </button>
            <button
              type="button"
              onClick={closeForm}
              className="px-4 py-2.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* One-Line Auto-Connect Command Banner */}
      {connectNode && (
        <div
          data-testid="node-connect-command-panel"
          className="bg-[#0D1526] border border-[#00F0FF]/50 rounded-xl p-5 space-y-3.5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-[#00F0FF]" />
                <h3 className="font-display text-sm font-semibold text-white">
                  One-Line Auto-Connect Command — {connectNode.name}
                </h3>
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase border ${
                    connectNode.daemonStatus?.isOnline
                      ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      connectNode.daemonStatus?.isOnline
                        ? 'bg-emerald-400 animate-pulse'
                        : 'bg-amber-400'
                    }`}
                  />
                  {connectNode.daemonStatus?.isOnline ? 'LIVE / ONLINE' : 'Waiting for Daemon...'}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Run this single command on any VPS, Docker container, Codespace, or Proot environment
                (zero <code className="font-mono text-slate-300">systemd</code> required). It saves{' '}
                <code className="font-mono text-slate-300">
                  /opt/tigercloud/nodes/{connectNode.node_slug || `node-${connectNode.id}`}.env
                </code>
                , starts PM2 process{' '}
                <code className="font-mono text-[#00F0FF]">
                  tigercloud-daemon-{connectNode.node_slug || `node-${connectNode.id}`}
                </code>{' '}
                (with automatic <code className="font-mono text-slate-300">nohup</code> fallback),
                and turns this node <span className="text-emerald-400 font-medium">ONLINE</span>{' '}
                within 3 seconds.
                {connectNode.has_cloudflared_token && (
                  <> Your optional Cloudflared Tunnel token will auto-sync silently on connect.</>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setConnectNodeId(null)}
              aria-label="Dismiss connect command"
              className="p-1.5 rounded-lg border border-slate-700 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 bg-[#060911] border border-slate-800 rounded-lg p-3">
            <code
              data-testid="one-line-connect-cmd"
              className="flex-1 font-mono text-xs text-[#00F0FF] break-all select-all leading-relaxed"
            >
              {buildConnectCommand(connectNode)}
            </code>
            <button
              type="button"
              onClick={() =>
                copyText(
                  `cmd-${connectNode.id}`,
                  '1-line Daemon Connect Command',
                  buildConnectCommand(connectNode)
                )
              }
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] shrink-0 cursor-pointer"
            >
              {copiedId === `cmd-${connectNode.id}` ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy Command
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono">
              <span>
                PM2:{' '}
                <span className="text-emerald-300">
                  tigercloud-daemon-{connectNode.node_slug || `node-${connectNode.id}`}
                </span>
              </span>
              <span>
                Volumes:{' '}
                <span className="text-slate-200">
                  /var/lib/tigercloud/volumes/{connectNode.node_slug || `node-${connectNode.id}`}/
                </span>
              </span>
              <span>
                Endpoint: <span className="text-[#00F0FF]">{getNodeEndpointUrl(connectNode)}</span>
              </span>
              {connectNode.has_cloudflared_token && (
                <span>
                  CF Origin:{' '}
                  <span className="text-slate-200">
                    http://127.0.0.1:{connectNode.daemon_port || 1020}
                  </span>
                </span>
              )}
              <span>
                Token: <span className="text-[#FFD700]">{connectNode.daemon_token}</span>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  copyText(`tok-${connectNode.id}`, 'Node Token', connectNode.daemon_token)
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#111827] border border-slate-700 text-slate-200 hover:border-[#00F0FF] cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                Copy Token
              </button>
              <button
                type="button"
                onClick={() => rotateToken(connectNode)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500/10 border border-amber-500/35 text-amber-300 hover:bg-amber-500/20 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Rotate Token
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Empty State when 0 Nodes exist */}
      {nodes.length === 0 ? (
        <div
          data-testid="nodes-empty-state"
          className="rounded-xl bg-[#111827] border border-slate-800/90 p-10 text-center space-y-3"
        >
          <HardDrive className="w-10 h-10 text-slate-600 mx-auto" aria-hidden="true" />
          <h3 className="font-display text-lg font-semibold text-white">0 Nodes</h3>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            No VPS nodes are connected yet. Create your first node to configure its subdomain, port
            pool, and 1-line Daemon connect command.
          </p>
          {!showForm && (
            <button
              type="button"
              onClick={openCreateForm}
              className="mt-2 inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#00F0FF] text-[#050A14] text-sm font-semibold hover:bg-[#38F5FF] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              + Create First Node
            </button>
          )}
        </div>
      ) : (
        /* Node Cards */
        <div className="space-y-3">
          {nodes.map((n) => {
            const isOnline = Boolean(n.daemonStatus?.isOnline);
            const cfActive = Boolean(n.daemonStatus?.cloudflaredActive);
            const cfStatus = n.daemonStatus?.cloudflaredStatus ?? 'inactive';
            const cmd = buildConnectCommand(n);
            return (
              <div
                key={n.id}
                data-testid={`node-card-${n.id}`}
                className={`bg-[#111827] border rounded-xl p-5 space-y-3 transition-colors ${
                  isOnline ? 'border-emerald-500/45' : 'border-slate-800/90'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <HardDrive
                        className={`w-4 h-4 shrink-0 ${
                          isOnline ? 'text-emerald-400' : 'text-[#FFD700]'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setInspectNodeId(inspectNodeId === n.id ? null : n.id);
                          setInspectTab('about');
                        }}
                        className="font-display text-sm font-semibold text-white hover:underline text-left cursor-pointer"
                      >
                        {n.name}
                      </button>
                      <span
                        data-testid={`node-status-${n.id}`}
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-mono font-bold tracking-wider uppercase border ${
                          isOnline
                            ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                            : 'bg-slate-800/80 border-slate-700 text-slate-400'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            isOnline ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                          }`}
                        />
                        {isOnline ? 'LIVE / ONLINE' : 'OFFLINE'}
                      </span>

                      {/* Optional Cloudflared Tunnel Badge (only shown if configured or active) */}
                      {(n.has_cloudflared_token || cfActive || cfStatus === 'starting') && (
                        <span
                          data-testid={`node-cf-badge-${n.id}`}
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-mono font-semibold border ${
                            cfActive
                              ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                              : cfStatus === 'starting'
                                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                                : 'bg-slate-800/70 border-slate-700/80 text-slate-400'
                          }`}
                        >
                          <Cloud className="w-3 h-3" />
                          Cloudflared Tunnel: {cfActive ? 'Active' : cfStatus === 'starting' ? 'Starting' : 'Configured'}
                        </span>
                      )}

                      {/* Full Node Endpoint URL (https://<subdomain>:1020) */}
                      <button
                        type="button"
                        onClick={() =>
                          copyText(
                            `endpoint-${n.id}`,
                            'Node Endpoint URL',
                            getNodeEndpointUrl(n)
                          )
                        }
                        title="Click to copy Node Daemon Endpoint URL"
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#060911] border border-[#00F0FF]/30 font-mono text-xs text-[#00F0FF] hover:border-[#00F0FF] cursor-pointer"
                      >
                        <Globe className="w-3 h-3" />
                        <span>{getNodeEndpointUrl(n)}</span>
                        {copiedId === `endpoint-${n.id}` ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3 opacity-70" />
                        )}
                      </button>
                      {n.subdomain && (
                        <span className="font-mono text-[11px] text-slate-500">({n.fqdn})</span>
                      )}
                    </div>

                    <div className="text-xs text-slate-400 flex flex-wrap gap-x-4 gap-y-1 font-mono">
                      <span>
                        Daemon Port: <span className="text-slate-200">{n.daemon_port || 1020}</span>
                      </span>
                      <span>
                        RAM: {n.allocated_memory_mb ?? 0} / {n.memory_mb} MB
                      </span>
                      <span>
                        Disk: {n.allocated_disk_mb ?? 0} / {n.disk_mb} MB
                      </span>
                      <span className="text-emerald-400">
                        Ports: {n.free_allocations ?? 0} free / {n.total_allocations ?? 0}
                      </span>
                      {n.has_cloudflared_token && (
                        <span className="text-[#FFD700]">
                          CF Origin: localhost:{n.daemon_port || 1020} ({n.cloudflared_token_preview})
                        </span>
                      )}
                    </div>

                    {isOnline && n.daemonStatus ? (
                      <div className="mt-1.5 rounded-lg bg-[#08101E] border border-emerald-500/20 px-3 py-2 text-[11px] font-mono text-emerald-300/90 flex flex-wrap gap-x-4 gap-y-1.5">
                        <span>Host: <span className="text-white">{n.daemonStatus.hostname}</span></span>
                        <span>
                          CPU: <span className="text-white">{n.daemonStatus.cpuCount} Cores</span>{' '}
                          <span className="text-[#00F0FF]">
                            ({(n.daemonStatus.cpuLoadPercent ?? 0).toFixed(1)}% load)
                          </span>
                        </span>
                        <span>
                          Live RAM:{' '}
                          <span className="text-white">
                            {n.daemonStatus.memUsedMb} / {n.daemonStatus.memTotalMb} MB
                          </span>{' '}
                          <span className="text-slate-400">
                            ({n.daemonStatus.memFreeMb ?? Math.max(0, n.daemonStatus.memTotalMb - n.daemonStatus.memUsedMb)} MB free)
                          </span>
                        </span>
                        <span>
                          Live Disk:{' '}
                          <span className="text-white">
                            {n.daemonStatus.diskUsedMb ?? 0} / {n.daemonStatus.diskTotalMb ?? n.disk_mb} MB
                          </span>{' '}
                          <span className="text-slate-400">
                            ({n.daemonStatus.diskFreeMb ?? Math.max(0, (n.daemonStatus.diskTotalMb ?? n.disk_mb) - (n.daemonStatus.diskUsedMb ?? 0))} MB free)
                          </span>
                        </span>
                        <span>
                          Docker: <span className={n.daemonStatus.dockerAvailable ? 'text-emerald-300' : 'text-amber-300'}>{n.daemonStatus.dockerAvailable ? 'Connected' : 'Unavailable'}</span>
                        </span>
                        <span>Containers: <span className="text-white">{n.daemonStatus.runningContainers}</span></span>
                        {n.daemonStatus.cloudflaredError && (
                          <span className="text-amber-300">
                            CF: {n.daemonStatus.cloudflaredError}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="mt-2 flex flex-col sm:flex-row sm:items-center gap-2 bg-[#060911] border border-slate-800/90 rounded-lg px-3 py-2">
                        <code className="font-mono text-[11px] text-slate-300 truncate flex-1">
                          {cmd}
                        </code>
                        <button
                          type="button"
                          onClick={() =>
                            copyText(`inline-cmd-${n.id}`, `Connect command (${n.name})`, cmd)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#00F0FF]/15 border border-[#00F0FF]/35 text-[11px] font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/25 shrink-0 cursor-pointer"
                        >
                          {copiedId === `inline-cmd-${n.id}` ? (
                            <>
                              <Check className="w-3 h-3" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              Copy 1-Line Command
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={togglingLocalId === n.id}
                      onClick={() => handleToggleLocalDaemon(n)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                        n.localDaemonActive
                          ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300 hover:bg-red-500/15 hover:border-red-500/45 hover:text-red-300'
                          : 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/20'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      {togglingLocalId === n.id
                        ? 'Connecting...'
                        : n.localDaemonActive
                          ? 'Stop Local Daemon'
                          : 'Bring Online (Local)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConnectNodeId(connectNodeId === n.id ? null : n.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00F0FF]/10 border border-[#00F0FF]/35 text-xs text-[#00F0FF] hover:bg-[#00F0FF]/20 cursor-pointer"
                    >
                      <Terminal className="w-3.5 h-3.5" />
                      Connect Command
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInspectNodeId(inspectNodeId === n.id ? null : n.id);
                        setInspectTab('about');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs text-slate-200 hover:border-[#00F0FF] hover:text-[#00F0FF] cursor-pointer whitespace-nowrap"
                    >
                      <Info className="w-3.5 h-3.5" />
                      {inspectNodeId === n.id ? 'Close Tabs' : 'Node Tabs'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openAllocations(n)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs text-slate-200 hover:border-[#00F0FF] hover:text-[#00F0FF] cursor-pointer whitespace-nowrap"
                    >
                      <Network className="w-3.5 h-3.5" />
                      Ports / Allocations
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(n)}
                      aria-label={`Edit ${n.name}`}
                      className="p-1.5 rounded-lg bg-[#0B0F19] border border-slate-800 text-slate-300 hover:text-white cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteNode(n)}
                      aria-label={`Delete ${n.name}`}
                      className="p-1.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 hover:bg-red-500/20 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Node Ports / Allocations Manager Panel */}
      {activeAllocNode && (
        <div
          data-testid="node-port-manager"
          className="bg-[#111827] border border-[#00F0FF]/40 rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#00F0FF]">
                Ports / Allocations Manager — {activeAllocNode.name}
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Add a single port (e.g. <code className="font-mono text-slate-200">25565</code>) or
                port range (e.g. <code className="font-mono text-slate-200">25565-25580</code>).{' '}
                <span className="font-mono text-emerald-400">{freePortsCount} FREE</span> ·{' '}
                <span className="font-mono text-amber-300">{usedPortsCount} IN USE</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAllocNode(null)}
              className="p-1.5 rounded-lg border border-slate-700 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form
            onSubmit={handleGenerateAllocations}
            className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label htmlFor="gen-ip" className="block text-[11px] text-slate-400 mb-1">
                Bind IP / Host
              </label>
              <input
                id="gen-ip"
                type="text"
                required
                value={allocIp}
                onChange={(e) => setAllocIp(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 font-mono text-xs text-white"
              />
            </div>
            <div>
              <label htmlFor="gen-ports" className="block text-[11px] text-slate-400 mb-1">
                Single Port or Range
              </label>
              <input
                id="gen-ports"
                type="text"
                required
                value={allocPortExpr}
                onChange={(e) => setAllocPortExpr(e.target.value)}
                placeholder="25565 or 25565-25580"
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 font-mono text-xs text-white"
              />
            </div>
            <div>
              <label htmlFor="gen-alias" className="block text-[11px] text-slate-400 mb-1">
                Subdomain / Alias
              </label>
              <input
                id="gen-alias"
                type="text"
                value={allocAlias}
                onChange={(e) => setAllocAlias(e.target.value)}
                placeholder={activeAllocNode.subdomain || activeAllocNode.fqdn}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 font-mono text-xs text-white"
              />
            </div>
            <button
              type="submit"
              disabled={generatingAllocs}
              className="px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] cursor-pointer"
            >
              {generatingAllocs ? 'Adding...' : '+ Add Ports'}
            </button>
          </form>

          {/* DNS Helper Reminder inside Port Manager */}
          <div className="rounded-lg bg-[#0B1222] border border-slate-800 px-3.5 py-2.5 flex items-start gap-2 text-[11px] text-slate-400">
            <Info className="w-3.5 h-3.5 text-[#00F0FF] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Point your subdomain (e.g.,{' '}
              <code className="font-mono text-slate-200">
                {activeAllocNode.subdomain || 'node1.tigercloud.in'}
              </code>
              ) via Cloudflare DNS (A/CNAME record) to{' '}
              <code className="font-mono text-slate-200">{activeAllocNode.fqdn}</code> (with
              Proxy/Orange Cloud OFF for Minecraft TCP ports) so players can join directly using{' '}
              <code className="font-mono text-[#00F0FF]">
                {activeAllocNode.subdomain || 'node1.tigercloud.in'}:PORT
              </code>
              .
            </span>
          </div>

          <div className="max-h-72 overflow-y-auto border border-slate-800 rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B0F19] border-b border-slate-800 text-slate-400 sticky top-0">
                <tr>
                  <th className="px-3 py-2 font-medium">Port</th>
                  <th className="px-3 py-2 font-medium">Player Join Address</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {allocList.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-6 text-center text-slate-500">
                      No ports configured on this node yet. Add a port or range above.
                    </td>
                  </tr>
                ) : (
                  allocList.map((a) => {
                    const joinHost = activeAllocNode.subdomain || a.alias || a.ip;
                    return (
                      <tr key={a.id} className="hover:bg-[#0B0F19]/50">
                        <td className="px-3 py-2 font-mono text-white font-semibold">:{a.port}</td>
                        <td className="px-3 py-2 font-mono text-[#00F0FF]">
                          {joinHost}:{a.port}
                        </td>
                        <td className="px-3 py-2">
                          {a.server_name ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 font-mono text-[11px] font-medium">
                              IN USE ({a.server_name})
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-mono text-[11px] font-medium">
                              FREE
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {!a.server_id ? (
                            <button
                              type="button"
                              onClick={() => handleDeleteAllocation(a.id)}
                              aria-label={`Remove ${a.ip}:${a.port}`}
                              title="Delete unused port"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-500/10 border border-red-500/25 text-red-300 hover:bg-red-500/20 text-[11px] cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              Delete
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-600">Locked</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pterodactyl 5-Tab Node Detail View (About, Settings, Configuration, Allocation, Servers) */}
      {inspectNodeId && (() => {
        const node = nodes.find((x) => x.id === inspectNodeId);
        if (!node) return null;
        const isOnline = Boolean(node.daemonStatus?.isOnline);
        const nodeServers = servers.filter((s) => s.node_id === node.id);
        const cpuPct = Math.min(100, Math.round(node.daemonStatus?.cpuLoadPercent ?? 0));
        const ramUsed = node.daemonStatus?.memUsedMb ?? node.allocated_memory_mb ?? 0;
        const ramTotal = node.daemonStatus?.memTotalMb || node.memory_mb || 1;
        const ramPct = Math.min(100, Math.round((ramUsed / ramTotal) * 100));
        const diskUsed = node.daemonStatus?.diskUsedMb ?? node.allocated_disk_mb ?? 0;
        const diskTotal = node.daemonStatus?.diskTotalMb || node.disk_mb || 1;
        const diskPct = Math.min(100, Math.round((diskUsed / diskTotal) * 100));
        const nodeCmd = buildConnectCommand(node);

        return (
          <div className="tc-card rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--tc-border)' }}>
              <div>
                <div className="flex items-center gap-2.5">
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${isOnline ? 'bg-emerald-400' : 'bg-rose-500'}`}
                    title={isOnline ? 'Daemon Heartbeat Online' : 'Daemon Heartbeat Offline'}
                  />
                  <h2 className="font-display text-lg font-bold">{node.name} — Node Overview</h2>
                  <span className="text-xs font-mono px-2 py-0.5 rounded tc-surface">
                    {getNodeEndpointUrl(node)}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectNodeId(null)}
                className="p-1.5 rounded-lg tc-surface"
                aria-label="Close node detail view"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'about', label: 'About' },
                  { id: 'settings', label: 'Settings' },
                  { id: 'configuration', label: 'Configuration' },
                  { id: 'allocation', label: 'Allocation' },
                  { id: 'servers', label: `Servers (${nodeServers.length})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setInspectTab(t.id);
                    if (t.id === 'allocation') openAllocations(node);
                  }}
                  className="px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap border"
                  style={{
                    backgroundColor: inspectTab === t.id ? 'var(--tc-accent-soft)' : 'var(--tc-surface)',
                    borderColor: inspectTab === t.id ? 'var(--tc-accent)' : 'var(--tc-border)',
                    color: inspectTab === t.id ? 'var(--tc-accent)' : 'var(--tc-text-secondary)',
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {inspectTab === 'about' && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="tc-surface rounded-xl p-4 space-y-2">
                  <div className="flex justify-between text-xs font-semibold">
                    <span>Live CPU Load</span>
                    <span className="font-mono tabular-nums">{cpuPct}% ({node.daemonStatus?.cpuCount ?? 0} Cores)</span>
                  </div>
                  <div className="h-2 rounded-full overflow-hidden bg-black/25">
                    <div className="h-full rounded-full" style={{ width: `${cpuPct}%`, backgroundColor: 'var(--tc-accent)' }} />
                  </div>
                </div>
                <div className="tc-surface rounded-xl p-4 space-y-2">
                  <div className="flex justify-between text-xs font-semibold">
                    <span>Memory Usage</span>
                    <span className="font-mono tabular-nums">{ramUsed} / {ramTotal} MB ({ramPct}%)</span>
                  </div>
                  <div className="h-2 rounded-full overflow-hidden bg-black/25">
                    <div className="h-full rounded-full bg-emerald-400" style={{ width: `${ramPct}%` }} />
                  </div>
                </div>
                <div className="tc-surface rounded-xl p-4 space-y-2">
                  <div className="flex justify-between text-xs font-semibold">
                    <span>Disk Storage</span>
                    <span className="font-mono tabular-nums">{diskUsed} / {diskTotal} MB ({diskPct}%)</span>
                  </div>
                  <div className="h-2 rounded-full overflow-hidden bg-black/25">
                    <div className="h-full rounded-full" style={{ width: `${diskPct}%`, backgroundColor: 'var(--tc-accent-2)' }} />
                  </div>
                </div>
                <div className="md:col-span-3 tc-surface rounded-xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                  <div><span className="opacity-60 block">Heartbeat</span>{isOnline ? 'ONLINE (Live)' : 'OFFLINE'}</div>
                  <div><span className="opacity-60 block">Daemon Port</span>{node.daemon_port || 1020}</div>
                  <div><span className="opacity-60 block">Subdomain</span>{node.subdomain || node.fqdn}</div>
                  <div><span className="opacity-60 block">Cloudflared</span>{node.daemonStatus?.cloudflaredActive ? 'Active' : node.has_cloudflared_token ? 'Configured' : 'Not Set'}</div>
                </div>
              </div>
            )}

            {inspectTab === 'settings' && (
              <div className="space-y-4">
                <div className="tc-surface rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="text-xs space-y-1">
                    <div className="font-bold text-sm">Node Configuration</div>
                    <p style={{ color: 'var(--tc-text-muted)' }}>
                      Edit Node Name, Subdomain, Daemon Port ({node.daemon_port || 1020}), and RAM/Disk capacity limits.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => startEdit(node)}
                    className="tc-btn-primary px-4 py-2 rounded-lg text-xs whitespace-nowrap cursor-pointer"
                  >
                    Open Node Settings Editor
                  </button>
                </div>

                {/* Collapsible Optional Cloudflare Tunnel Accordion in Node Settings Tab */}
                <div className="tc-surface rounded-xl overflow-hidden border" style={{ borderColor: 'var(--tc-border)' }}>
                  <button
                    type="button"
                    onClick={() => setSettingsCfOpen((o) => !o)}
                    aria-expanded={settingsCfOpen}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <span className="flex items-center gap-2 text-xs font-semibold">
                      <Cloud className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>Optional: Cloudflare Tunnel (For NAT / No Public IP)</span>
                      {node.has_cloudflared_token && (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-mono text-emerald-400">
                          Configured
                        </span>
                      )}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 opacity-70 transition-transform ${
                        settingsCfOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {settingsCfOpen && (
                    <div className="px-5 pb-5 pt-2 space-y-3 border-t" style={{ borderColor: 'var(--tc-border)' }}>
                      <p className="text-xs" style={{ color: 'var(--tc-text-muted)' }}>
                        Standard VPS nodes with a public IP connect directly over Port {node.daemon_port || 1020} and do not need Cloudflare Tunnel. Only set a token here if this node is behind NAT or has no public IP.
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="password"
                          autoComplete="off"
                          value={settingsCfInput}
                          onChange={(e) => setSettingsCfInput(e.target.value)}
                          placeholder={
                            node.has_cloudflared_token
                              ? `Saved (${node.cloudflared_token_preview}) — paste new token to replace`
                              : 'eyJhIjoi... (Cloudflare Zero Trust Tunnel Token)'
                          }
                          className="tc-input flex-1 px-3 py-2 rounded-lg font-mono text-xs"
                        />
                        <button
                          type="button"
                          disabled={settingsCfSaving}
                          onClick={() => handleSaveSettingsCloudflared(node, false)}
                          className="tc-btn-primary px-4 py-2 rounded-lg text-xs whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          {settingsCfSaving ? 'Saving...' : 'Save & Push Token'}
                        </button>
                        {node.has_cloudflared_token && (
                          <button
                            type="button"
                            disabled={settingsCfSaving}
                            onClick={() => handleSaveSettingsCloudflared(node, true)}
                            className="px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-semibold hover:bg-red-500/20 whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            Remove Token
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {inspectTab === 'configuration' && (
              <div className="tc-surface rounded-xl p-5 space-y-3">
                <div className="text-xs font-bold">1-Click Multi-Node Auto-Connect Command (No config.yml required)</div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <code className="flex-1 p-3 rounded-lg font-mono text-xs break-all tc-input">{nodeCmd}</code>
                  <button
                    type="button"
                    onClick={() => copyText(`detail-cmd-${node.id}`, `Connect command (${node.name})`, nodeCmd)}
                    className="tc-btn-primary px-4 py-2 rounded-lg text-xs whitespace-nowrap shrink-0"
                  >
                    {copiedId === `detail-cmd-${node.id}` ? 'Copied!' : 'Copy Command'}
                  </button>
                </div>
              </div>
            )}

            {inspectTab === 'allocation' && (
              <div className="tc-surface rounded-xl p-4 text-xs">
                Port Allocations manager is open above for <strong>{node.name}</strong> ({node.free_allocations ?? 0} free / {node.total_allocations ?? 0} total).
              </div>
            )}

            {inspectTab === 'servers' && (
              <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--tc-border)' }}>
                <table className="w-full text-left text-xs">
                  <thead style={{ backgroundColor: 'var(--tc-surface)', color: 'var(--tc-text-muted)' }}>
                    <tr>
                      <th className="px-4 py-2.5">Server</th>
                      <th className="px-4 py-2.5">Owner</th>
                      <th className="px-4 py-2.5">Join Address</th>
                      <th className="px-4 py-2.5">Resources</th>
                      <th className="px-4 py-2.5 text-right">Console</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--tc-border)' }}>
                    {nodeServers.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center" style={{ color: 'var(--tc-text-muted)' }}>
                          No servers deployed on this node yet.
                        </td>
                      </tr>
                    ) : (
                      nodeServers.map((s) => (
                        <tr key={s.id}>
                          <td className="px-4 py-2.5 font-bold">{s.name}</td>
                          <td className="px-4 py-2.5">{s.owner_username}</td>
                          <td className="px-4 py-2.5 font-mono" style={{ color: 'var(--tc-accent)' }}>
                            {s.join_address ?? `${s.ip_address}:${s.port}`}
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums">
                            {s.memory_mb} MB · {s.cpu_percent}%
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {onOpenServer && (
                              <button
                                type="button"
                                onClick={() => onOpenServer(s.id)}
                                className="px-2.5 py-1 rounded tc-btn-primary text-[11px]"
                              >
                                Open
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}
