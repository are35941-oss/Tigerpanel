import React, { useState } from 'react';
import { Check, Copy, RefreshCw, Save } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ServerItem, User } from '../types';

interface ServerSettingsTabProps {
  server: ServerItem;
  user: User;
  token: string;
  onUpdated: (server: ServerItem) => void;
}

export function ServerSettingsTab({ server, user, token, onUpdated }: ServerSettingsTabProps) {
  const [name, setName] = useState(server.name);
  const [description, setDescription] = useState(server.description);
  const [saving, setSaving] = useState(false);
  const [reinstalling, setReinstalling] = useState(false);
  const [confirmReinstall, setConfirmReinstall] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const sftpHost = `sftp://${server.node_fqdn ?? server.ip_address}:2022`;
  const sftpUser = `${user.username}.${server.uuid}`;

  const copyText = (field: string, value: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedField(field);
    setTimeout(() => setCopiedField((c) => (c === field ? null : c)), 1800);
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ server: ServerItem }>(`/api/servers/${server.id}/settings`, {
        method: 'PATCH',
        token,
        body: { name, description },
      });
      onUpdated(res.server);
      setNotice('Server details updated.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to update server settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleReinstall = async () => {
    setReinstalling(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ message: string }>(`/api/servers/${server.id}/reinstall`, {
        method: 'POST',
        token,
      });
      setNotice(res.message);
      setConfirmReinstall(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Reinstall failed.');
    } finally {
      setReinstalling(false);
    }
  };

  return (
    <div className="space-y-5">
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Rename / Description */}
        <form
          onSubmit={handleSaveDetails}
          className="rounded-xl bg-[#0D131F] border border-slate-800/90 p-5 space-y-4"
        >
          <div>
            <h3 className="font-display text-base font-semibold text-white">Server Details</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Customize how this instance appears in your dashboard.
            </p>
          </div>

          <div>
            <label htmlFor="settings-name" className="block text-xs font-medium text-slate-300 mb-1.5">
              Server Name
            </label>
            <input
              id="settings-name"
              type="text"
              required
              minLength={2}
              maxLength={64}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[#070B12] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          <div>
            <label htmlFor="settings-desc" className="block text-xs font-medium text-slate-300 mb-1.5">
              Description
            </label>
            <textarea
              id="settings-desc"
              rows={3}
              maxLength={280}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[#070B12] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF] resize-none"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </form>

        {/* SFTP & Debug Info */}
        <div className="space-y-5">
          <div className="rounded-xl bg-[#0D131F] border border-slate-800/90 p-5 space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold text-white">SFTP Connection</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Connect with FileZilla or WinSCP using your panel password.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <div className="text-[11px] text-slate-500 mb-1">Server Address</div>
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#070B12] border border-slate-800 font-mono text-xs text-slate-200">
                  <span className="truncate">{sftpHost}</span>
                  <button
                    type="button"
                    onClick={() => copyText('host', sftpHost)}
                    aria-label="Copy SFTP host"
                    className="text-slate-400 hover:text-[#00F0FF] shrink-0 cursor-pointer"
                  >
                    {copiedField === 'host' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-500 mb-1">Username</div>
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#070B12] border border-slate-800 font-mono text-xs text-slate-200">
                  <span className="truncate">{sftpUser}</span>
                  <button
                    type="button"
                    onClick={() => copyText('user', sftpUser)}
                    aria-label="Copy SFTP username"
                    className="text-slate-400 hover:text-[#00F0FF] shrink-0 cursor-pointer"
                  >
                    {copiedField === 'user' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1 text-xs">
                <div>
                  <div className="text-slate-500">Server UUID</div>
                  <div className="font-mono text-slate-200 mt-0.5">{server.uuid}</div>
                </div>
                <div>
                  <div className="text-slate-500">Assigned Node</div>
                  <div className="text-slate-200 mt-0.5">{server.node_name}</div>
                </div>
              </div>
            </div>
          </div>

          {/* Reinstall Danger Card */}
          <div className="rounded-xl bg-[#0D131F] border border-red-500/25 p-5 space-y-3">
            <h3 className="font-display text-base font-semibold text-white">Reinstall Server</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Stops the container and restores default configuration templates for this server&apos;s
              egg. Existing modified config files with the same names will be overwritten.
            </p>
            {!confirmReinstall ? (
              <button
                type="button"
                onClick={() => setConfirmReinstall(true)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-500/10 border border-red-500/35 text-red-300 text-xs font-semibold hover:bg-red-500/20 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Reinstall Server
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={reinstalling}
                  onClick={handleReinstall}
                  className="px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-500 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {reinstalling ? 'Reinstalling...' : 'Confirm Reinstall'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReinstall(false)}
                  className="px-3.5 py-2 rounded-lg bg-slate-800 text-slate-300 text-xs font-medium hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
