import React, { useState } from 'react';
import { Edit3, FolderSymlink, Lock, Plus, Trash2, Unlock, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { MountItem, NestItem, NodeItem } from '../types';
import { useToast } from './ToastProvider';

interface AdminMountsSectionProps {
  token: string;
  mounts: MountItem[];
  nests: NestItem[];
  nodes: NodeItem[];
  onRefresh: () => Promise<void>;
}

export function AdminMountsSection({ token, mounts, nests, nodes, onRefresh }: AdminMountsSectionProps) {
  const { notify } = useToast();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [sourcePath, setSourcePath] = useState('/var/lib/tigercloud/shared');
  const [targetPath, setTargetPath] = useState('/mnt/shared');
  const [readOnly, setReadOnly] = useState(true);
  const [userMountable, setUserMountable] = useState(false);
  const [eggIds, setEggIds] = useState<number[]>([]);
  const [nodeIds, setNodeIds] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);

  const allEggs = nests.flatMap((n) => n.eggs.map((e) => ({ ...e, nestName: n.name })));

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    setSourcePath('/var/lib/tigercloud/shared');
    setTargetPath('/mnt/shared');
    setReadOnly(true);
    setUserMountable(false);
    setEggIds([]);
    setNodeIds([]);
    setShowForm(false);
  };

  const openEdit = (m: MountItem) => {
    setEditingId(m.id);
    setName(m.name);
    setDescription(m.description);
    setSourcePath(m.source_path);
    setTargetPath(m.target_path);
    setReadOnly(m.read_only);
    setUserMountable(m.user_mountable);
    setEggIds(m.egg_ids ?? []);
    setNodeIds(m.node_ids ?? []);
    setShowForm(true);
  };

  const toggleId = (list: number[], id: number, setter: React.Dispatch<React.SetStateAction<number[]>>) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name,
        description,
        source_path: sourcePath,
        target_path: targetPath,
        read_only: readOnly,
        user_mountable: userMountable,
        egg_ids: eggIds,
        node_ids: nodeIds,
      };
      if (editingId) {
        await apiRequest(`/api/admin/mounts/${editingId}`, { method: 'PATCH', token, body: payload });
        notify(`Mount "${name}" updated.`, 'success');
      } else {
        await apiRequest('/api/admin/mounts', { method: 'POST', token, body: payload });
        notify(`Mount "${name}" created.`, 'success');
      }
      resetForm();
      await onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save mount.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (m: MountItem) => {
    try {
      await apiRequest(`/api/admin/mounts/${m.id}`, { method: 'DELETE', token });
      await onRefresh();
      notify(`Deleted mount "${m.name}".`, 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to delete mount.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Mounts</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--tc-text-muted)' }}>
            Configure shared host directory bind-mounts (such as shared maps, plugins, or caches) and attach them to specific Eggs & Nodes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (showForm && !editingId) setShowForm(false);
            else {
              resetForm();
              setShowForm(true);
            }
          }}
          className="tc-btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Create New
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSubmit} className="tc-card rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--tc-border)' }}>
            <h2 className="font-display text-base font-bold">
              {editingId ? 'Edit Host Mount' : 'Create Host Directory Mount'}
            </h2>
            <button type="button" onClick={resetForm} className="p-1 rounded hover:opacity-80">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Mount Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Shared Minecraft Worlds"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Description
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Shared read-only lobby maps across Paper nodes"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Source Path (Host Machine)
              </label>
              <input
                type="text"
                required
                value={sourcePath}
                onChange={(e) => setSourcePath(e.target.value)}
                placeholder="/var/lib/tigercloud/shared-maps"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Target Path (Inside Container)
              </label>
              <input
                type="text"
                required
                value={targetPath}
                onChange={(e) => setTargetPath(e.target.value)}
                placeholder="/home/container/shared-maps"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-6 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={readOnly}
                onChange={(e) => setReadOnly(e.target.checked)}
                className="rounded"
              />
              Read-Only Mount (Prevent containers from writing to host directory)
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={userMountable}
                onChange={(e) => setUserMountable(e.target.checked)}
                className="rounded"
              />
              User Mountable
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t" style={{ borderColor: 'var(--tc-border)' }}>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider mb-2" style={{ color: 'var(--tc-text-muted)' }}>
                Attach to Eggs ({eggIds.length} selected)
              </div>
              <div className="max-h-40 overflow-y-auto rounded-lg p-2 space-y-1 tc-input">
                {allEggs.map((egg) => (
                  <label key={egg.id} className="flex items-center gap-2 px-2 py-1 rounded text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={eggIds.includes(egg.id)}
                      onChange={() => toggleId(eggIds, egg.id, setEggIds)}
                    />
                    <span className="font-semibold">{egg.name}</span>
                    <span style={{ color: 'var(--tc-text-muted)' }}>({egg.nestName})</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs font-bold uppercase tracking-wider mb-2" style={{ color: 'var(--tc-text-muted)' }}>
                Attach to Nodes ({nodeIds.length} selected)
              </div>
              <div className="max-h-40 overflow-y-auto rounded-lg p-2 space-y-1 tc-input">
                {nodes.length === 0 ? (
                  <div className="text-xs p-2" style={{ color: 'var(--tc-text-muted)' }}>
                    No nodes created yet.
                  </div>
                ) : (
                  nodes.map((node) => (
                    <label key={node.id} className="flex items-center gap-2 px-2 py-1 rounded text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={nodeIds.includes(node.id)}
                        onChange={() => toggleId(nodeIds, node.id, setNodeIds)}
                      />
                      <span className="font-semibold">{node.name}</span>
                      <span className="font-mono" style={{ color: 'var(--tc-text-muted)' }}>
                        ({node.fqdn})
                      </span>
                    </label>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={resetForm} className="px-4 py-2 rounded-lg text-xs font-semibold tc-surface">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="tc-btn-primary px-5 py-2 rounded-lg text-xs whitespace-nowrap disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingId ? 'Save Mount' : 'Create Mount'}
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
                <th className="px-5 py-3">Name</th>
                <th className="px-5 py-3">Source → Target</th>
                <th className="px-5 py-3">Access</th>
                <th className="px-5 py-3">Attached</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--tc-border)' }}>
              {mounts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-sm" style={{ color: 'var(--tc-text-muted)' }}>
                    <FolderSymlink className="w-8 h-8 mx-auto mb-2 opacity-40" />
                    No shared mounts configured yet. Click <strong>Create New</strong> to share host directories.
                  </td>
                </tr>
              ) : (
                mounts.map((m) => (
                  <tr key={m.id}>
                    <td className="px-5 py-3.5">
                      <div className="font-semibold">{m.name}</div>
                      {m.description && (
                        <div className="text-xs" style={{ color: 'var(--tc-text-muted)' }}>
                          {m.description}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs">
                      <div style={{ color: 'var(--tc-accent)' }}>{m.source_path}</div>
                      <div style={{ color: 'var(--tc-text-muted)' }}>→ {m.target_path}</div>
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold border ${
                          m.read_only
                            ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                            : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                        }`}
                      >
                        {m.read_only ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                        {m.read_only ? 'Read-Only' : 'Read / Write'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-xs font-mono tabular-nums" style={{ color: 'var(--tc-text-secondary)' }}>
                      {m.egg_ids.length} Eggs · {m.node_ids.length} Nodes · {m.server_count} Servers
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(m)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold tc-surface whitespace-nowrap"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(m)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 border border-rose-500/30 whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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
