import React, { useMemo, useState } from 'react';
import {
  Edit3,
  KeyRound,
  Plus,
  Search,
  ShieldCheck,
  ShieldOff,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { User, UserRole } from '../types';
import { RoleBadge } from './BrandMark';
import { useToast } from './ToastProvider';

interface AdminUsersSectionProps {
  token: string;
  currentUser: User;
  users: User[];
  onRefresh: () => Promise<void>;
}

export function AdminUsersSection({ token, currentUser, users, onRefresh }: AdminUsersSectionProps) {
  const { notify } = useToast();
  const [search, setSearch] = useState('');

  // Create user modal/panel
  const [showCreate, setShowCreate] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'USER' | 'ADMIN'>('USER');
  const [creating, setCreating] = useState(false);

  // Edit user
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('USER');
  const [savingEdit, setSavingEdit] = useState(false);

  // Reset password
  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
    );
  }, [users, search]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiRequest('/api/admin/users', {
        method: 'POST',
        token,
        body: {
          username: newUsername,
          email: newEmail,
          password: newPassword,
          role: newRole,
        },
      });
      setNewUsername('');
      setNewEmail('');
      setNewPassword('');
      setNewRole('USER');
      setShowCreate(false);
      await onRefresh();
      notify(`Created user "${newUsername}".`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create user.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const openEdit = (u: User) => {
    setEditingUser(u);
    setEditUsername(u.username);
    setEditEmail(u.email);
    setEditRole(u.role);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingEdit(true);
    try {
      await apiRequest(`/api/admin/users/${editingUser.id}`, {
        method: 'PATCH',
        token,
        body: {
          username: editUsername,
          email: editEmail,
          ...(editingUser.is_owner || editingUser.id === currentUser.id ? {} : { role: editRole }),
        },
      });
      setEditingUser(null);
      await onRefresh();
      notify(`Updated user "${editUsername}".`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to update user.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUserId) return;
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/users/${resetUserId}/reset-password`, {
        method: 'POST',
        token,
        body: { new_password: resetPasswordVal },
      });
      setResetUserId(null);
      setResetPasswordVal('');
      notify(res.message, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to reset password.', 'error');
    }
  };

  const handleDelete = async (u: User) => {
    try {
      await apiRequest(`/api/admin/users/${u.id}`, { method: 'DELETE', token });
      await onRefresh();
      notify(`Deleted user "${u.username}".`, 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to delete user.', 'error');
    }
  };

  const getInitials = (name: string) => name.slice(0, 2).toUpperCase();

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Users</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--tc-text-muted)' }}>
            Manage panel accounts, roles (<span className="font-semibold">OWNER</span> /{' '}
            <span className="font-semibold">ADMIN</span> / <span className="font-semibold">USER</span>), 2FA status, and password resets.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 opacity-50" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search users..."
              className="pl-8 pr-3 py-2 rounded-lg text-xs tc-input w-48 sm:w-56"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="tc-btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Create New
          </button>
        </div>
      </div>

      {showCreate && (
        <form onSubmit={handleCreateUser} className="tc-card rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--tc-border)' }}>
            <h2 className="font-display text-base font-bold">Create New User</h2>
            <button type="button" onClick={() => setShowCreate(false)} className="p-1 rounded hover:opacity-80">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Username
              </label>
              <input
                type="text"
                required
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="gamer_alex"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Email Address
              </label>
              <input
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="alex@example.com"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Initial Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Administrator Role
              </label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as 'USER' | 'ADMIN')}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              >
                <option value="USER">Standard User</option>
                <option value="ADMIN">Administrator</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-4 py-2 rounded-lg text-xs font-semibold tc-surface"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="tc-btn-primary px-5 py-2 rounded-lg text-xs whitespace-nowrap disabled:opacity-50"
            >
              {creating ? 'Creating...' : 'Create User'}
            </button>
          </div>
        </form>
      )}

      {editingUser && (
        <form onSubmit={handleSaveEdit} className="tc-card rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--tc-border)' }}>
            <h2 className="font-display text-base font-bold">
              Edit User: <span style={{ color: 'var(--tc-accent)' }}>{editingUser.username}</span>
            </h2>
            <button type="button" onClick={() => setEditingUser(null)} className="p-1 rounded hover:opacity-80">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Username
              </label>
              <input
                type="text"
                required
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Email Address
              </label>
              <input
                type="email"
                required
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Role
              </label>
              <select
                value={editRole}
                disabled={editingUser.is_owner || editingUser.id === currentUser.id}
                onChange={(e) => setEditRole(e.target.value as UserRole)}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input disabled:opacity-50"
              >
                {editingUser.is_owner && <option value="OWNER">OWNER (Protected)</option>}
                <option value="ADMIN">ADMIN</option>
                <option value="USER">USER</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingUser(null)}
              className="px-4 py-2 rounded-lg text-xs font-semibold tc-surface"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="tc-btn-primary px-5 py-2 rounded-lg text-xs whitespace-nowrap disabled:opacity-50"
            >
              {savingEdit ? 'Saving...' : 'Save User'}
            </button>
          </div>
        </form>
      )}

      {resetUserId && (
        <form onSubmit={handleResetPassword} className="tc-card rounded-xl p-5 flex flex-col sm:flex-row items-end gap-3">
          <div className="flex-1 w-full">
            <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
              New Password for User #{resetUserId}
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={resetPasswordVal}
              onChange={(e) => setResetPasswordVal(e.target.value)}
              placeholder="Enter new password (min 6 chars)"
              className="w-full px-3.5 py-2 rounded-lg text-sm tc-input"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setResetUserId(null);
                setResetPasswordVal('');
              }}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold tc-surface"
            >
              Cancel
            </button>
            <button type="submit" className="tc-btn-primary px-4 py-2 rounded-lg text-xs whitespace-nowrap">
              Confirm Reset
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
                <th className="px-5 py-3">User</th>
                <th className="px-5 py-3">Email</th>
                <th className="px-5 py-3">Role</th>
                <th className="px-5 py-3">2FA</th>
                <th className="px-5 py-3">Servers</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--tc-border)' }}>
              {filteredUsers.map((u) => {
                const isSelf = u.id === currentUser.id;
                const canDelete = !u.is_owner && !isSelf;
                return (
                  <tr key={u.id}>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <div
                          className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 border"
                          style={{
                            backgroundColor: u.is_owner ? 'var(--tc-gold-soft)' : 'var(--tc-accent-soft)',
                            borderColor: u.is_owner ? 'rgba(245,158,11,0.4)' : 'var(--tc-accent-border)',
                            color: u.is_owner ? 'var(--tc-gold)' : 'var(--tc-accent)',
                          }}
                        >
                          {getInitials(u.username)}
                        </div>
                        <div>
                          <div className="font-semibold flex items-center gap-1.5">
                            {u.username}
                            {isSelf && (
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded tc-surface">You</span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono" style={{ color: 'var(--tc-text-muted)' }}>
                            ID #{u.id}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-xs font-mono" style={{ color: 'var(--tc-text-secondary)' }}>
                      {u.email}
                    </td>
                    <td className="px-5 py-3.5">
                      <RoleBadge role={u.role} isOwner={u.is_owner} />
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      {u.totp_enabled ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Enabled
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1" style={{ color: 'var(--tc-text-muted)' }}>
                          <ShieldOff className="w-3.5 h-3.5" />
                          Off
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs tabular-nums">{u.server_count ?? 0}</td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(u)}
                          title="Edit User"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold tc-surface whitespace-nowrap"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResetUserId(u.id);
                            setResetPasswordVal('');
                          }}
                          title="Reset Password"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold tc-surface whitespace-nowrap"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                        </button>
                        {canDelete ? (
                          <button
                            type="button"
                            onClick={() => handleDelete(u)}
                            title="Delete User"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 border border-rose-500/30 whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <span
                            title="Protected account"
                            className="inline-flex items-center px-2 py-1.5 rounded-lg text-xs opacity-40"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                          </span>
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
