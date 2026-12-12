import React, { useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatMemoryMb } from '../lib/format';
import { NodeItem } from '../types';

interface AdminNodesSectionProps {
  nodes: NodeItem[];
  token: string;
  onChanged: () => Promise<void>;
}

interface NodeFormState {
  name: string;
  location: string;
  fqdn: string;
  scheme: 'https' | 'http';
  memory_mb: string;
  disk_mb: string;
  daemon_port: string;
  description: string;
}

const EMPTY_FORM: NodeFormState = {
  name: '',
  location: '',
  fqdn: '',
  scheme: 'https',
  memory_mb: '32768',
  disk_mb: '512000',
  daemon_port: '8080',
  description: '',
};

export function AdminNodesSection({ nodes, token, onChanged }: AdminNodesSectionProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<NodeFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [revealedTokenId, setRevealedTokenId] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const openAddForm = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setError(null);
    setFormOpen(true);
  };

  const openEditForm = (node: NodeItem) => {
    setEditingId(node.id);
    setForm({
      name: node.name,
      location: node.location,
      fqdn: node.fqdn,
      scheme: node.scheme,
      memory_mb: String(node.memory_mb),
      disk_mb: String(node.disk_mb),
      daemon_port: String(node.daemon_port),
      description: node.description,
    });
    setError(null);
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);

    const payload = {
      name: form.name.trim(),
      location: form.location.trim(),
      fqdn: form.fqdn.trim(),
      scheme: form.scheme,
      memory_mb: Number(form.memory_mb),
      disk_mb: Number(form.disk_mb),
      daemon_port: Number(form.daemon_port),
      description: form.description.trim(),
    };

    try {
      if (editingId) {
        await apiRequest(`/api/admin/nodes/${editingId}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        setNotice(`Updated node ${payload.name}.`);
      } else {
        await apiRequest('/api/admin/nodes', {
          method: 'POST',
          token,
          body: payload,
        });
        setNotice(`Added VPS node ${payload.name}.`);
      }
      setFormOpen(false);
      await onChanged();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save node.');
    } finally {
      setSaving(false);
    }
  };

  const handleRegenerateToken = async (node: NodeItem) => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/nodes/${node.id}`, {
        method: 'PATCH',
        token,
        body: { regenerate_token: true },
      });
      await onChanged();
      setRevealedTokenId(node.id);
      setNotice(`Rotated daemon token for ${node.name}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to rotate token.');
    }
  };

  const handleDelete = async (node: NodeItem) => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/nodes/${node.id}`, {
        method: 'DELETE',
        token,
      });
      await onChanged();
      setNotice(`Removed node ${node.name}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to delete node.');
    }
  };

  const handleCopyToken = (node: NodeItem) => {
    navigator.clipboard?.writeText(node.daemon_token).catch(() => {});
    setCopiedId(node.id);
    setTimeout(() => setCopiedId((c) => (c === node.id ? null : c)), 1800);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">VPS Node Management</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Register physical or VPS daemon hosts with FQDN, resource caps, and authentication tokens.
          </p>
        </div>

        <button
          type="button"
          onClick={openAddForm}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] transition-colors whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Add Node
        </button>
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

      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl bg-[#0D131F] border border-[#00F0FF]/40 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-white">
              {editingId ? 'Edit VPS Node' : 'Register New VPS Node'}
            </h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label htmlFor="node-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                Node Name
              </label>
              <input
                id="node-name"
                type="text"
                required
                placeholder="AP-South Singapore"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 bg-[#070B12] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
              />
            </div>

            <div>
              <label htmlFor="node-location" className="block text-xs font-medium text-slate-300 mb-1.5">
                Location
              </label>
              <input
                id="node-location"
                type="text"
                required
                placeholder="Singapore, SG"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                className="w-full px-3 py-2 bg-[#070B12] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
              />
            </div>

            <div>
              <label htmlFor="node-fqdn" className="block text-xs font-medium text-slate-300 mb-1.5">
                FQDN
              </label>
              <input
                id="node-fqdn"
                type="text"
                required
                placeholder="sg-01.tigercloud.io"
                value={form.fqdn}
                onChange={(e) => setForm({ ...form, fqdn: e.target.value })}
                className="w-full px-3 py-2 bg-[#070B12] border border-slate-800 rounded-lg font-mono text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
              />
            </div>

            <div>
              <label htmlFor="node-memory" className="block text-xs font-medium text-slate-300 mb-1.5">
                Total RAM Limit (MB)
              </label>
              <input
                id="node-memory"
                type="number"
                required
                min={512}
                value={form.memory_mb}
                onChange={(e) => setForm({ ...form, memory_mb: e.target.value })}
                className="w-full px-3 py-2 bg-[#070B12] border border-slate-800 rounded-lg font-mono text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
              />
            </div>

            <div>
              <label htmlFor="node-disk" className="block text-xs font-medium text-slate-300 mb-1.5">
                Total Disk Limit (MB)
              </label>
              <input
                id="node-disk"
                type="number"
                required
                min={1024}
                value={form.disk_mb}
                onChange={(e) => setForm({ ...form, disk_mb: e.target.value })}
                className="w-full px-3 py-2 bg-[#070B12] border border-slate-800 rounded-lg font-mono text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
              />
            </div>

            <div>
              <label htmlFor="node-port" className="block text-xs font-medium text-slate-300 mb-1.5">
                Daemon Port
              </label>
              <input
                id="node-port"
                type="number"
                required
                min={1024}
                max={65535}
                value={form.daemon_port}
                onChange={(e) => setForm({ ...form, daemon_port: e.target.value })}
                className="w-full px-3 py-2 bg-[#070B12] border border-slate-800 rounded-lg font-mono text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="node-desc" className="block text-xs font-medium text-slate-300 mb-1.5">
              Hardware Notes (Optional)
            </label>
            <input
              id="node-desc"
              type="text"
              placeholder="AMD EPYC 9354P · 2x NVMe RAID-1"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full px-3 py-2 bg-[#070B12] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {saving ? 'Saving...' : editingId ? 'Save Node Changes' : 'Create Node'}
            </button>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 rounded-lg bg-slate-800 text-slate-300 text-xs font-medium hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Nodes list */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {nodes.map((node) => {
          const allocMem = node.allocated_memory_mb ?? 0;
          const allocDisk = node.allocated_disk_mb ?? 0;
          const memPct = Math.min(100, Math.round((allocMem / Math.max(1, node.memory_mb)) * 100));
          const diskPct = Math.min(100, Math.round((allocDisk / Math.max(1, node.disk_mb)) * 100));
          const isRevealed = revealedTokenId === node.id;

          return (
            <article
              key={node.id}
              className="rounded-xl bg-[#0D131F] border border-slate-800/90 p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-display text-base font-semibold text-white truncate">
                    {node.name}
                  </h3>
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-400 mt-0.5">
                    <span className="font-mono text-[#00F0FF]">{node.fqdn}</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span>{node.location}</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span className="font-mono">:{node.daemon_port}</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditForm(node)}
                    aria-label={`Edit node ${node.name}`}
                    className="p-2 rounded-lg bg-[#131C2E] border border-slate-700 text-slate-300 hover:border-[#00F0FF] hover:text-[#00F0FF] transition-colors cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(node)}
                    aria-label={`Delete node ${node.name}`}
                    className="p-2 rounded-lg bg-[#131C2E] border border-slate-700 text-slate-400 hover:border-red-500/50 hover:text-red-400 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {node.description && (
                <p className="text-xs text-slate-400">{node.description}</p>
              )}

              {/* Allocation bars */}
              <div className="grid grid-cols-2 gap-4 pt-1">
                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                    <span>RAM Allocated</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {formatMemoryMb(allocMem)} / {formatMemoryMb(node.memory_mb)}
                    </span>
                  </div>
                  <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-[#00F0FF]" style={{ width: `${memPct}%` }} />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                    <span>Disk Allocated</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {formatMemoryMb(allocDisk)} / {formatMemoryMb(node.disk_mb)}
                    </span>
                  </div>
                  <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-[#3B82F6]" style={{ width: `${diskPct}%` }} />
                  </div>
                </div>
              </div>

              {/* Daemon Token row */}
              <div className="pt-3 border-t border-slate-800/80 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>Daemon Auth Token</span>
                  <span className="font-mono tabular-nums text-slate-400">
                    {node.server_count ?? 0} hosted {(node.server_count ?? 0) === 1 ? 'server' : 'servers'}
                  </span>
                </div>
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#070B12] border border-slate-800">
                  <code className="flex-1 font-mono text-[11px] text-slate-300 truncate">
                    {isRevealed ? node.daemon_token : `${node.daemon_token.slice(0, 14)}••••••••••••••••••••`}
                  </code>
                  <button
                    type="button"
                    onClick={() => setRevealedTokenId(isRevealed ? null : node.id)}
                    aria-label={isRevealed ? `Hide token for ${node.name}` : `Reveal token for ${node.name}`}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyToken(node)}
                    aria-label={`Copy token for ${node.name}`}
                    className="text-slate-400 hover:text-[#00F0FF] cursor-pointer"
                  >
                    {copiedId === node.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRegenerateToken(node)}
                    aria-label={`Regenerate token for ${node.name}`}
                    title="Rotate daemon token"
                    className="text-slate-400 hover:text-[#FFD700] cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
