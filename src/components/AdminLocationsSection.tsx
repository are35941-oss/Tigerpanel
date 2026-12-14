import React, { useState } from 'react';
import { Edit3, MapPin, Plus, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { LocationItem } from '../types';
import { useToast } from './ToastProvider';

interface AdminLocationsSectionProps {
  token: string;
  locations: LocationItem[];
  onRefresh: () => Promise<void>;
}

export function AdminLocationsSection({ token, locations, onRefresh }: AdminLocationsSectionProps) {
  const { notify } = useToast();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [shortCode, setShortCode] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setEditingId(null);
    setShortCode('');
    setDescription('');
    setShowForm(false);
  };

  const openEdit = (loc: LocationItem) => {
    setEditingId(loc.id);
    setShortCode(loc.short_code);
    setDescription(loc.description);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingId) {
        await apiRequest(`/api/admin/locations/${editingId}`, {
          method: 'PATCH',
          token,
          body: { short_code: shortCode, description },
        });
        notify(`Updated location "${shortCode.toUpperCase()}".`, 'success');
      } else {
        await apiRequest('/api/admin/locations', {
          method: 'POST',
          token,
          body: { short_code: shortCode, description },
        });
        notify(`Created location "${shortCode.toUpperCase()}".`, 'success');
      }
      reset();
      await onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save location.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (loc: LocationItem) => {
    try {
      await apiRequest(`/api/admin/locations/${loc.id}`, { method: 'DELETE', token });
      await onRefresh();
      notify(`Deleted location "${loc.short_code}".`, 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to delete location.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Locations</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--tc-text-muted)' }}>
            Organize infrastructure nodes into geographic datacenter regions and track linked servers.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (showForm && !editingId) setShowForm(false);
            else {
              reset();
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
              {editingId ? 'Edit Location' : 'Create Geographic Location'}
            </h2>
            <button type="button" onClick={reset} className="p-1 rounded hover:opacity-80">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Short Code
              </label>
              <input
                type="text"
                required
                value={shortCode}
                onChange={(e) => setShortCode(e.target.value.toUpperCase())}
                placeholder="IN-MUM"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono uppercase tc-input"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Description
              </label>
              <input
                type="text"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Mumbai, India — Low-Latency Asia-South Region"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={reset} className="px-4 py-2 rounded-lg text-xs font-semibold tc-surface">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="tc-btn-primary px-5 py-2 rounded-lg text-xs whitespace-nowrap disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingId ? 'Save Location' : 'Create Location'}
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
                <th className="px-5 py-3">Short Code</th>
                <th className="px-5 py-3">Description</th>
                <th className="px-5 py-3">Nodes</th>
                <th className="px-5 py-3">Servers</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--tc-border)' }}>
              {locations.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-sm" style={{ color: 'var(--tc-text-muted)' }}>
                    <MapPin className="w-8 h-8 mx-auto mb-2 opacity-40" />
                    No locations created yet. Create a region code (e.g. IN-MUM, SG-1, DE-FSN).
                  </td>
                </tr>
              ) : (
                locations.map((loc) => (
                  <tr key={loc.id}>
                    <td className="px-5 py-3.5 font-mono text-xs" style={{ color: 'var(--tc-text-muted)' }}>
                      #{loc.id}
                    </td>
                    <td className="px-5 py-3.5 font-mono font-bold text-xs" style={{ color: 'var(--tc-accent)' }}>
                      {loc.short_code}
                    </td>
                    <td className="px-5 py-3.5">{loc.description}</td>
                    <td className="px-5 py-3.5 font-mono text-xs tabular-nums">{loc.node_count ?? 0}</td>
                    <td className="px-5 py-3.5 font-mono text-xs tabular-nums">{loc.server_count ?? 0}</td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(loc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold tc-surface whitespace-nowrap"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(loc)}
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
