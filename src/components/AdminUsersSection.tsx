import { useState } from 'react';
import { Shield, ShieldOff, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatShortDate } from '../lib/format';
import { User } from '../types';
import { RoleBadge } from './BrandMark';

interface AdminUsersSectionProps {
  users: User[];
  currentUser: User;
  token: string;
  onChanged: () => Promise<void>;
}

export function AdminUsersSection({
  users,
  currentUser,
  token,
  onChanged,
}: AdminUsersSectionProps) {
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleToggleRole = async (target: User) => {
    const nextRole = target.role === 'ADMIN' ? 'USER' : 'ADMIN';
    setBusyId(target.id);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/users/${target.id}/role`, {
        method: 'PATCH',
        token,
        body: { role: nextRole },
      });
      await onChanged();
      setNotice(`Updated ${target.username} role to ${nextRole}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to update user role.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (target: User) => {
    setBusyId(target.id);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/users/${target.id}`, {
        method: 'DELETE',
        token,
      });
      await onChanged();
      setNotice(`Deleted user ${target.username}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to delete user.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">User Management</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Inspect registered panel accounts, promote or demote administrators, and remove inactive users.
          </p>
        </div>
        <div className="font-mono tabular-nums text-xs text-slate-400">
          {users.length} total {users.length === 1 ? 'account' : 'accounts'}
        </div>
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

      <div className="rounded-xl bg-[#0D131F] border border-slate-800/90 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-500">
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4 text-right">Servers</th>
                <th className="py-3 px-4 text-right hidden md:table-cell">Joined</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-sm">
              {users.map((u) => {
                const isProtected = u.is_owner || u.id === currentUser.id;
                return (
                  <tr key={u.id} className="hover:bg-[#131C2E]/60 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-100">{u.username}</div>
                      <div className="text-xs text-slate-400">{u.email}</div>
                    </td>
                    <td className="py-3 px-4">
                      <RoleBadge role={u.role} isOwner={u.is_owner} />
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-300">
                      {u.server_count ?? 0}
                    </td>
                    <td className="py-3 px-4 text-right text-xs text-slate-400 hidden md:table-cell">
                      {formatShortDate(u.created_at)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {isProtected ? (
                        <span className="text-xs text-slate-500">
                          {u.is_owner ? 'Protected Owner' : 'Current Session'}
                        </span>
                      ) : (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => handleToggleRole(u)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#131C2E] border border-slate-700 text-xs font-medium text-slate-200 hover:border-[#00F0FF] hover:text-[#00F0FF] disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer"
                          >
                            {u.role === 'ADMIN' ? (
                              <>
                                <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
                                Demote
                              </>
                            ) : (
                              <>
                                <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                                Promote Admin
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => handleDelete(u)}
                            aria-label={`Delete user ${u.username}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-slate-400 hover:text-red-400 hover:bg-red-500/10 disabled:opacity-40 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Delete
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
