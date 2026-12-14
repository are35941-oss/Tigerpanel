import React, { useState } from 'react';
import { Database, Edit3, Plus, Server, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { DatabaseHostItem, NodeItem } from '../types';
import { useToast } from './ToastProvider';

interface AdminDatabasesSectionProps {
  token: string;
  hosts: DatabaseHostItem[];
  nodes: NodeItem[];
  onRefresh: () => Promise<void>;
}

export function AdminDatabasesSection({ token, hosts, nodes, onRefresh }: AdminDatabasesSectionProps) {
  const { notify } = useToast();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [host, setHost] = useState('127.0.0.1');
  const [port, setPort] = useState(3306);
  const [username, setUsername] = useState('tigercloud');
  const [password, setPassword] = useState('');
  const [maxDatabases, setMaxDatabases] = useState(0);
  const [nodeId, setNodeId] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setHost('127.0.0.1');
    setPort(3306);
    setUsername('tigercloud');
    setPassword('');
    setMaxDatabases(0);
    setNodeId('');
    setShowForm(false);
  };

  const openEdit = (h: DatabaseHostItem) => {
    setEditingId(h.id);
    setName(h.name);
    setHost(h.host);
    setPort(h.port);
    setUsername(h.username);
    setPassword('');
    setMaxDatabases(h.max_databases);
    setNodeId(h.node_id ? String(h.node_id) : '');
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name,
        host,
        port: Number(port),
        username,
        ...(password ? { password } : {}),
        max_databases: Number(maxDatabases) || 0,
        node_id: nodeId ? Number(nodeId) : null,
      };
      if (editingId) {
        await apiRequest(`/api/admin/database-hosts/${editingId}`, { method: 'PATCH', token, body: payload });
        notify(`Database host "${name}" updated.`, 'success');
      } else {
        await apiRequest('/api/admin/database-hosts', { method: 'POST', token, body: payload });
        notify(`Database host "${name}" added.`, 'success');
      }
      resetForm();
      await onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save database host.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (h: DatabaseHostItem) => {
    try {
      await apiRequest(`/api/admin/database-hosts/${h.id}`, { method: 'DELETE', token });
      await onRefresh();
      notify(`Deleted database host "${h.name}".`, 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to delete database host.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Database Hosts</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--tc-text-muted)' }}>
            Configure MySQL / MariaDB servers that TigerCloud Panel uses to provision databases for game servers.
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
        <form onSubmit={handleSubmit} className="tc-card rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--tc-border)' }}>
            <h2 className="font-display text-base font-bold">
              {editingId ? 'Edit Database Host' : 'Add MySQL / MariaDB Host'}
            </h2>
            <button type="button" onClick={resetForm} className="p-1 rounded hover:opacity-80">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Host Label
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Primary MariaDB Cluster"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Linked Node (Optional)
              </label>
              <select
                value={nodeId}
                onChange={(e) => setNodeId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              >
                <option value="">All Nodes (Global Host)</option>
                {nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name} ({n.fqdn})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Host IP / Domain
              </label>
              <input
                type="text"
                required
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="127.0.0.1 or db.tigercloud.in"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Port
              </label>
              <input
                type="number"
                required
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Admin Username
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="tigercloud"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Admin Password {editingId ? '(Leave blank to keep existing)' : ''}
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Max Databases (0 = Unlimited)
              </label>
              <input
                type="number"
                min={0}
                value={maxDatabases}
                onChange={(e) => setMaxDatabases(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={resetForm} className="px-4 py-2 rounded-lg text-xs font-semibold tc-surface">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="tc-btn-primary px-5 py-2 rounded-lg text-xs whitespace-nowrap disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Database Host'}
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
                <th className="px-5 py-3">ID</th>
                <th className="px-5 py-3">Name</th>
                <th className="px-5 py-3">Host Address</th>
                <th className="px-5 py-3">Username</th>
                <th className="px-5 py-3">Databases</th>
                <th className="px-5 py-3">Linked Node</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--tc-border)' }}>
              {hosts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-sm" style={{ color: 'var(--tc-text-muted)' }}>
                    <Database className="w-8 h-8 mx-auto mb-2 opacity-40" />
                    No external or local MySQL/MariaDB hosts configured yet.
                  </td>
                </tr>
              ) : (
                hosts.map((h) => (
                  <tr key={h.id}>
                    <td className="px-5 py-3.5 font-mono text-xs" style={{ color: 'var(--tc-text-muted)' }}>
                      #{h.id}
                    </td>
                    <td className="px-5 py-3.5 font-semibold">{h.name}</td>
                    <td className="px-5 py-3.5 font-mono text-xs" style={{ color: 'var(--tc-accent)' }}>
                      {h.host}:{h.port}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs">{h.username}</td>
                    <td className="px-5 py-3.5 font-mono text-xs tabular-nums">
                      {h.database_count} {h.max_databases > 0 ? `/ ${h.max_databases}` : '/ ∞'}
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md tc-surface">
                        <Server className="w-3 h-3" style={{ color: 'var(--tc-accent)' }} />
                        {h.node_name ?? 'All Nodes'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(h)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold tc-surface whitespace-nowrap"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(h)}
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
