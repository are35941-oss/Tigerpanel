import React, { useState } from 'react';
import { Check, Copy, KeyRound, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  ApplicationApiKeyItem,
  ApplicationApiLevel,
  ApplicationApiPermissions,
  ApplicationApiResource,
} from '../types';
import { useToast } from './ToastProvider';

interface AdminApiKeysSectionProps {
  token: string;
  apiKeys: ApplicationApiKeyItem[];
  onRefresh: () => Promise<void>;
}

const RESOURCE_LABELS: Array<{ id: ApplicationApiResource; label: string; desc: string }> = [
  { id: 'servers', label: 'Servers', desc: 'Create, suspend, reinstall, transfer, and delete servers' },
  { id: 'nodes', label: 'Nodes & Infrastructure', desc: 'Manage nodes, allocations, database hosts, and mounts' },
  { id: 'users', label: 'Users', desc: 'Create, edit, reset passwords, and delete panel users' },
  { id: 'locations', label: 'Locations', desc: 'Manage geographical node regions and short codes' },
  { id: 'eggs', label: 'Nests & Eggs', desc: 'Configure runtime templates and import/export Egg JSON' },
];

const DEFAULT_PERMS: ApplicationApiPermissions = {
  servers: 'read_write',
  nodes: 'read',
  users: 'read',
  locations: 'read',
  eggs: 'read',
};

export function AdminApiKeysSection({ token, apiKeys, onRefresh }: AdminApiKeysSectionProps) {
  const { notify } = useToast();
  const [showCreate, setShowCreate] = useState(false);
  const [memo, setMemo] = useState('');
  const [perms, setPerms] = useState<ApplicationApiPermissions>(DEFAULT_PERMS);
  const [creating, setCreating] = useState(false);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await apiRequest<{ apiKey: ApplicationApiKeyItem; plainTextToken: string }>(
        '/api/admin/api-keys',
        { method: 'POST', token, body: { memo, permissions: perms } }
      );
      setFreshToken(res.plainTextToken);
      setMemo('');
      setPerms(DEFAULT_PERMS);
      setShowCreate(false);
      await onRefresh();
      notify('Application API key created. Copy it now — it will not be shown again.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create Application API key.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (k: ApplicationApiKeyItem) => {
    try {
      await apiRequest(`/api/admin/api-keys/${k.id}`, { method: 'DELETE', token });
      await onRefresh();
      notify(`Revoked Application API key ${k.identifier}.`, 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to revoke API key.', 'error');
    }
  };

  const handleCopy = async () => {
    if (!freshToken) return;
    try {
      await navigator.clipboard.writeText(freshToken);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const badgeStyle = (level: ApplicationApiLevel) => {
    if (level === 'read_write') return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
    if (level === 'read') return 'bg-sky-500/15 text-sky-400 border-sky-500/30';
    return 'bg-slate-500/10 text-slate-400 border-slate-500/20';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Application API</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--tc-text-muted)' }}>
            Generate <code className="font-mono text-xs">ptla_</code> credentials with granular Read / Write permissions for Discord bots, billing panels, and automation.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((s) => !s)}
          className="tc-btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs whitespace-nowrap transition-colors"
        >
          <Plus className="w-4 h-4" />
          {showCreate ? 'Close Form' : 'Create New'}
        </button>
      </div>

      {freshToken && (
        <div className="rounded-xl p-5 border space-y-3 bg-amber-500/10 border-amber-500/40">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-amber-300">Save Your Application API Key Now</div>
              <p className="text-xs mt-0.5" style={{ color: 'var(--tc-text-secondary)' }}>
                This secret token is stored SHA-256 hashed in SQLite and cannot be viewed again. Send it via{' '}
                <code className="font-mono">Authorization: Bearer &lt;token&gt;</code> on{' '}
                <code className="font-mono">/api/admin/*</code> routes.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 px-3 py-2.5 rounded-lg font-mono text-xs break-all select-all tc-input">
              {freshToken}
            </code>
            <button
              type="button"
              onClick={handleCopy}
              className="tc-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg text-xs whitespace-nowrap"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copied' : 'Copy Key'}
            </button>
            <button
              type="button"
              onClick={() => setFreshToken(null)}
              className="px-3 py-2.5 rounded-lg text-xs font-semibold tc-surface whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {showCreate && (
        <form onSubmit={handleCreate} className="tc-card rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--tc-border)' }}>
            <h2 className="font-display text-base font-bold">New Application API Credential</h2>
            <span className="text-xs font-mono" style={{ color: 'var(--tc-accent)' }}>
              Prefix: ptla_
            </span>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
              Description / Memo
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={100}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="e.g. Discord Billing Bot Integration"
              className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
            />
          </div>

          <div className="space-y-2.5">
            <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--tc-text-muted)' }}>
              Select Permissions
            </div>
            <div className="divide-y rounded-xl overflow-hidden border" style={{ borderColor: 'var(--tc-border)' }}>
              {RESOURCE_LABELS.map((res) => (
                <div
                  key={res.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3"
                  style={{ backgroundColor: 'var(--tc-surface)' }}
                >
                  <div>
                    <div className="text-sm font-semibold">{res.label}</div>
                    <div className="text-xs" style={{ color: 'var(--tc-text-muted)' }}>
                      {res.desc}
                    </div>
                  </div>
                  <div className="inline-flex rounded-lg p-1 border shrink-0" style={{ backgroundColor: 'var(--tc-input)', borderColor: 'var(--tc-border)' }}>
                    {(['none', 'read', 'read_write'] as ApplicationApiLevel[]).map((lvl) => {
                      const active = perms[res.id] === lvl;
                      const label = lvl === 'none' ? 'None' : lvl === 'read' ? 'Read' : 'Read & Write';
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setPerms((p) => ({ ...p, [res.id]: lvl }))}
                          className="px-3 py-1 rounded-md text-xs font-semibold whitespace-nowrap transition-colors"
                          style={{
                            backgroundColor: active ? 'var(--tc-accent)' : 'transparent',
                            color: active ? 'var(--tc-accent-fg)' : 'var(--tc-text-muted)',
                          }}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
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
              {creating ? 'Generating...' : 'Create Credentials'}
            </button>
          </div>
        </form>
      )}

      <div className="tc-card rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b text-[11px] uppercase tracking-wider" style={{ borderColor: 'var(--tc-border)', backgroundColor: 'var(--tc-surface)', color: 'var(--tc-text-muted)' }}>
              <tr>
                <th className="px-5 py-3">Key Identifier</th>
                <th className="px-5 py-3">Memo</th>
                <th className="px-5 py-3">Permissions</th>
                <th className="px-5 py-3">Last Used</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--tc-border)' }}>
              {apiKeys.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-sm" style={{ color: 'var(--tc-text-muted)' }}>
                    <KeyRound className="w-8 h-8 mx-auto mb-2 opacity-40" />
                    No Application API keys created yet. Click <strong>Create New</strong> to connect external bots.
                  </td>
                </tr>
              ) : (
                apiKeys.map((k) => (
                  <tr key={k.id}>
                    <td className="px-5 py-3.5 font-mono text-xs font-semibold" style={{ color: 'var(--tc-accent)' }}>
                      {k.identifier}••••••
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-sm">{k.memo}</div>
                      <div className="text-[11px]" style={{ color: 'var(--tc-text-muted)' }}>
                        Created by {k.creator_username ?? 'Admin'} · {k.created_at}
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap gap-1.5">
                        {RESOURCE_LABELS.map((r) => {
                          const lvl = k.permissions[r.id] ?? 'none';
                          if (lvl === 'none') return null;
                          return (
                            <span
                              key={r.id}
                              className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border ${badgeStyle(lvl)}`}
                            >
                              {r.id}: {lvl === 'read_write' ? 'R/W' : 'R'}
                            </span>
                          );
                        })}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-xs font-mono" style={{ color: 'var(--tc-text-muted)' }}>
                      {k.last_used_at ?? 'Never'}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleRevoke(k)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 border border-rose-500/30 whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Revoke
                      </button>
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
