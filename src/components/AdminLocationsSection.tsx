import React, { useState } from 'react';
import { Globe2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { LocationItem } from '../types';
import { useToast } from './ToastProvider';

interface AdminLocationsSectionProps {
  token: string;
  locations: LocationItem[];
  onRefresh: () => void;
}

export function AdminLocationsSection({
  token,
  locations,
  onRefresh,
}: AdminLocationsSectionProps) {
  const { notify } = useToast();
  const [shortCode, setShortCode] = useState('');
  const [description, setDescription] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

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
        notify(`Updated location ${shortCode.toUpperCase()}.`, 'success');
      } else {
        await apiRequest('/api/admin/locations', {
          method: 'POST',
          token,
          body: { short_code: shortCode, description },
        });
        notify(`Created location ${shortCode.toUpperCase()}.`, 'success');
      }
      setShortCode('');
      setDescription('');
      setEditingId(null);
      onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save location.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (loc: LocationItem) => {
    try {
      await apiRequest(`/api/admin/locations/${loc.id}`, { method: 'DELETE', token });
      notify(`Deleted location ${loc.short_code}.`, 'info');
      onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to delete location.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              {editingId ? 'Edit Location' : 'Create Server Location'}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Group VPS nodes by geographic datacenter code (e.g. IN-DEL, SG, DE, US-NY).
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setShortCode('');
                setDescription('');
              }}
              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[200px_1fr_auto] gap-3 items-end">
          <div>
            <label htmlFor="loc-code" className="block text-[11px] text-slate-400 mb-1">
              Short Code
            </label>
            <input
              id="loc-code"
              type="text"
              required
              minLength={2}
              maxLength={20}
              placeholder="IN-MUM"
              value={shortCode}
              onChange={(e) => setShortCode(e.target.value.toUpperCase())}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 font-mono text-xs text-white focus:outline-none focus:border-[#00F0FF]"
            />
          </div>
          <div>
            <label htmlFor="loc-desc" className="block text-[11px] text-slate-400 mb-1">
              Description
            </label>
            <input
              id="loc-desc"
              type="text"
              required
              placeholder="Mumbai, India · Low-Latency Asia West"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs text-white focus:outline-none focus:border-[#00F0FF]"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {editingId ? 'Save Location' : 'Add Location'}
          </button>
        </div>
      </form>

      <div className="bg-[#111827] border border-slate-800/90 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#0B0F19] border-b border-slate-800 text-xs text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Short Code</th>
                <th className="px-4 py-3 font-medium">Description</th>
                <th className="px-4 py-3 font-medium">Nodes</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {locations.map((loc) => (
                <tr key={loc.id} className="hover:bg-[#0B0F19]/50">
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-[#00F0FF] whitespace-nowrap">
                    <span className="inline-flex items-center gap-2">
                      <Globe2 className="w-3.5 h-3.5" />
                      {loc.short_code}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-200">{loc.description}</td>
                  <td className="px-4 py-3 font-mono tabular-nums text-xs text-slate-300">
                    {loc.node_count ?? 0}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(loc.id);
                          setShortCode(loc.short_code);
                          setDescription(loc.description);
                        }}
                        className="p-1.5 rounded bg-[#0B0F19] border border-slate-800 text-slate-300 hover:text-white cursor-pointer"
                        aria-label={`Edit ${loc.short_code}`}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(loc)}
                        className="p-1.5 rounded bg-red-500/10 border border-red-500/30 text-red-300 hover:bg-red-500/20 cursor-pointer"
                        aria-label={`Delete ${loc.short_code}`}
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
    </div>
  );
}
