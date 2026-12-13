import React, { useState } from 'react';
import { KeyRound, ShieldCheck, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { User, UserRole } from '../types';
import { RoleBadge } from './BrandMark';
import { useToast } from './ToastProvider';

interface AdminUsersSectionProps {
  token: string;
  currentUser: User;
  users: User[];
  onRefresh: () => void;
}

export function AdminUsersSection({
  token,
  currentUser,
  users,
  onRefresh,
}: AdminUsersSectionProps) {
  const { notify } = useToast();
  const [busyId, setBusyId] = useState<number | null>(null);
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const handleRoleChange = async (target: User, role: UserRole) => {
    setBusyId(target.id);
    try {
      await apiRequest(`/api/admin/users/${target.id}/role`, {
        method: 'PATCH',
        token,
        body: { role },
      });
      notify(`Updated ${target.username} role to ${role}.`, 'success');
      onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to update role.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setBusyId(resetTarget.id);
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/admin/users/${resetTarget.id}/reset-password`,
        {
          method: 'POST',
          token,
          body: { new_password: newPassword },
        }
      );
      setResetTarget(null);
      setNewPassword('');
      notify(res.message, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Password reset failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteUser = async (target: User) => {
    setBusyId(target.id);
    try {
      await apiRequest(`/api/admin/users/${target.id}`, { method: 'DELETE', token });
      notify(`Deleted account ${target.username}.`, 'info');
      onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to delete user.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {resetTarget && (
        <form
          onSubmit={handleResetPassword}
          className="bg-[#111827] border border-amber-500/40 rounded-xl p-5 flex flex-col sm:flex-row sm:items-end gap-3"
        >
          <div className="flex-1">
            <label htmlFor="reset-pw-input" className="block text-xs font-semibold text-amber-300 mb-1.5">
              Set New Password for {resetTarget.username} ({resetTarget.email})
            </label>
            <input
              id="reset-pw-input"
              type="password"
              required
              minLength={6}
              placeholder="Minimum 6 characters"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-400"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={busyId === resetTarget.id}
              className="px-4 py-2 rounded-lg bg-amber-400 text-[#050A14] text-xs font-semibold cursor-pointer"
            >
              Reset Password
            </button>
            <button
              type="button"
              onClick={() => {
                setResetTarget(null);
                setNewPassword('');
              }}
              className="p-2 rounded-lg border border-slate-700 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </form>
      )}

      <div className="bg-[#111827] border border-slate-800/90 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0B0F19] border-b border-slate-800 text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">User</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium">2FA</th>
                <th className="px-4 py-3 font-medium">Servers</th>
                <th className="px-4 py-3 font-medium">Joined</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {users.map((u) => {
                const isSelf = u.id === currentUser.id;
                const canChangeRole = !u.is_owner && !isSelf;
                const canDelete = !u.is_owner && !isSelf;
                const canResetPw = !u.is_owner || currentUser.is_owner;

                return (
                  <tr key={u.id} className="hover:bg-[#0B0F19]/50">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white">{u.username}</span>
                        {isSelf && <span className="text-[11px] text-slate-500">(you)</span>}
                      </div>
                      <div className="text-[11px] text-slate-400">{u.email}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <RoleBadge role={u.role} isOwner={u.is_owner} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {u.totp_enabled ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Enabled
                        </span>
                      ) : (
                        <span className="text-slate-500">Off</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-slate-300">
                      {u.server_count ?? 0}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-500 whitespace-nowrap">
                      {new Date(u.created_at).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {canChangeRole && (
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => handleRoleChange(u, u.role === 'ADMIN' ? 'USER' : 'ADMIN')}
                            className="px-2.5 py-1 rounded bg-[#0B0F19] border border-slate-700 text-slate-200 hover:border-[#00F0FF] hover:text-[#00F0FF] cursor-pointer"
                          >
                            {u.role === 'ADMIN' ? 'Demote to USER' : 'Promote to ADMIN'}
                          </button>
                        )}
                        {canResetPw && (
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(u);
                              setNewPassword('');
                            }}
                            title="Reset Password"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                          >
                            <KeyRound className="w-3 h-3" />
                            Reset PW
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => handleDeleteUser(u)}
                            aria-label={`Delete ${u.username}`}
                            className="p-1.5 rounded bg-red-500/10 border border-red-500/30 text-red-300 hover:bg-red-500/20 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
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
