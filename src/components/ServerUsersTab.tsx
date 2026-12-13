import React, { useCallback, useEffect, useState } from 'react';
import { Check, Pencil, Shield, Trash2, UserPlus, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ServerItem, SubuserItem, SubuserPermission } from '../types';
import { useToast } from './ToastProvider';

interface ServerUsersTabProps {
  server: ServerItem;
  token: string;
}

const PERMISSION_LABELS: Record<SubuserPermission, { label: string; group: string }> = {
  'console.read': { label: 'Console Read', group: 'Console & Power' },
  'console.write': { label: 'Console Send Commands', group: 'Console & Power' },
  'power.control': { label: 'Power Start/Stop/Restart', group: 'Console & Power' },
  'files.read': { label: 'File Read / Browse', group: 'Files & Backups' },
  'files.write': { label: 'File Edit / Upload / Delete', group: 'Files & Backups' },
  'backup.manage': { label: 'Backup Create / Restore', group: 'Files & Backups' },
  'database.manage': { label: 'Database Manage', group: 'Services' },
  'schedule.manage': { label: 'Schedule Manage', group: 'Services' },
  'network.manage': { label: 'Network Allocations', group: 'Services' },
  'startup.edit': { label: 'Startup & Docker Image', group: 'Configuration' },
  'settings.edit': { label: 'Settings & Reinstall', group: 'Configuration' },
  'subuser.manage': { label: 'Manage Subusers', group: 'Configuration' },
};

const ALL_PERMS = Object.keys(PERMISSION_LABELS) as SubuserPermission[];

export function ServerUsersTab({ server, token }: ServerUsersTabProps) {
  const { notify } = useToast();
  const [subusers, setSubusers] = useState<SubuserItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [email, setEmail] = useState('');
  const [selectedPerms, setSelectedPerms] = useState<SubuserPermission[]>([
    'console.read',
    'console.write',
    'power.control',
    'files.read',
  ]);
  const [inviting, setInviting] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editPerms, setEditPerms] = useState<SubuserPermission[]>([]);

  const loadSubusers = useCallback(async () => {
    try {
      const res = await apiRequest<{ subusers: SubuserItem[] }>(
        `/api/servers/${server.id}/subusers`,
        { token }
      );
      setSubusers(res.subusers);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to load subusers.', 'error');
    } finally {
      setLoading(false);
    }
  }, [server.id, token, notify]);

  useEffect(() => {
    loadSubusers();
  }, [loadSubusers]);

  const togglePerm = (list: SubuserPermission[], setList: (v: SubuserPermission[]) => void, p: SubuserPermission) => {
    setList(list.includes(p) ? list.filter((x) => x !== p) : [...list, p]);
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviting(true);
    try {
      await apiRequest(`/api/servers/${server.id}/subusers`, {
        method: 'POST',
        token,
        body: { email, permissions: selectedPerms },
      });
      setEmail('');
      notify('Subuser invited with selected permissions.', 'success');
      await loadSubusers();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to invite subuser.', 'error');
    } finally {
      setInviting(false);
    }
  };

  const handleSaveEdit = async (subId: number) => {
    try {
      await apiRequest(`/api/servers/${server.id}/subusers/${subId}`, {
        method: 'PATCH',
        token,
        body: { permissions: editPerms },
      });
      setEditingId(null);
      notify('Subuser permissions updated.', 'success');
      await loadSubusers();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to update permissions.', 'error');
    }
  };

  const handleRemove = async (subId: number) => {
    try {
      await apiRequest(`/api/servers/${server.id}/subusers/${subId}`, { method: 'DELETE', token });
      setSubusers((prev) => prev.filter((s) => s.id !== subId));
      notify('Subuser removed from server.', 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to remove subuser.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleInvite}
        className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-white">Invite Subuser</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Grant another registered panel user granular permissions on this server.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedPerms([...ALL_PERMS])}
              className="px-2.5 py-1 rounded bg-[#0B0F19] border border-slate-800 text-[11px] text-slate-300 hover:border-[#00F0FF] cursor-pointer"
            >
              Select All
            </button>
            <button
              type="button"
              onClick={() => setSelectedPerms(['console.read', 'files.read'])}
              className="px-2.5 py-1 rounded bg-[#0B0F19] border border-slate-800 text-[11px] text-slate-300 hover:border-[#00F0FF] cursor-pointer"
            >
              Read-Only Preset
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Registered user email (e.g. moderator@domain.com)"
            aria-label="Subuser email address"
            className="flex-1 px-3.5 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs text-white focus:outline-none focus:border-[#00F0FF]"
          />
          <button
            type="submit"
            disabled={inviting || selectedPerms.length === 0}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] disabled:opacity-40 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            {inviting ? 'Inviting...' : 'Invite Subuser'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
          {ALL_PERMS.map((perm) => (
            <label
              key={perm}
              className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800/80 text-xs text-slate-300 cursor-pointer hover:border-slate-700"
            >
              <input
                type="checkbox"
                checked={selectedPerms.includes(perm)}
                onChange={() => togglePerm(selectedPerms, setSelectedPerms, perm)}
                className="rounded border-slate-700 bg-[#111827]"
              />
              <span>{PERMISSION_LABELS[perm].label}</span>
            </label>
          ))}
        </div>
      </form>

      {/* Current Subusers */}
      {loading ? (
        <div className="h-32 rounded-xl bg-[#111827] border border-slate-800 animate-pulse" />
      ) : subusers.length === 0 ? (
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-10 text-center">
          <Users className="w-8 h-8 text-slate-600 mx-auto mb-2.5" aria-hidden="true" />
          <p className="text-sm text-slate-300 font-medium">No subusers assigned</p>
          <p className="text-xs text-slate-500 mt-1">
            Only the server owner and administrators currently have access to this instance.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {subusers.map((sub) => {
            const isEditing = editingId === sub.id;
            return (
              <div
                key={sub.id}
                className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Shield className="w-4 h-4 text-[#00F0FF]" />
                      <span className="font-semibold text-sm text-white">{sub.username}</span>
                      <span className="text-xs text-slate-400">{sub.email}</span>
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      {sub.permissions.length} permission(s) granted
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {isEditing ? (
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(sub.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 text-[#050A14] text-xs font-semibold cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Save Permissions
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(sub.id);
                          setEditPerms([...sub.permissions]);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs text-slate-200 hover:border-[#00F0FF] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemove(sub.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300 hover:bg-red-500/20 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  </div>
                </div>

                {isEditing ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t border-slate-800">
                    {ALL_PERMS.map((perm) => (
                      <label
                        key={perm}
                        className="flex items-center gap-2 px-2.5 py-1.5 rounded bg-[#0B0F19] border border-slate-800 text-xs text-slate-300 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={editPerms.includes(perm)}
                          onChange={() => togglePerm(editPerms, setEditPerms, perm)}
                          className="rounded border-slate-700"
                        />
                        <span>{PERMISSION_LABELS[perm].label}</span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-mono text-slate-400">
                    {sub.permissions.map((p) => (
                      <span
                        key={p}
                        className="px-2 py-0.5 rounded bg-[#0B0F19] border border-slate-800 text-slate-300"
                      >
                        {p}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
