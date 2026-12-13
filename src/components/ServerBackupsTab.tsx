import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Copy,
  Download,
  Lock,
  Plus,
  RotateCcw,
  Trash2,
  Unlock,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile } from '../lib/api';
import { BackupItem, ServerItem } from '../types';
import { useToast } from './ToastProvider';

interface ServerBackupsTabProps {
  server: ServerItem;
  token: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

export function ServerBackupsTab({ server, token }: ServerBackupsTabProps) {
  const { notify } = useToast();
  const [backups, setBackups] = useState<BackupItem[]>([]);
  const [limit, setLimit] = useState<number>(server.backup_limit ?? 5);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState('');
  const [initialLock, setInitialLock] = useState(false);
  const [creating, setCreating] = useState(false);

  const [restoreConfirmId, setRestoreConfirmId] = useState<number | null>(null);
  const [restoreTruncate, setRestoreTruncate] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const loadBackups = useCallback(async () => {
    try {
      const res = await apiRequest<{ backups: BackupItem[]; limit: number }>(
        `/api/servers/${server.id}/backups`,
        { token }
      );
      setBackups(res.backups);
      setLimit(res.limit);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to load backups.', 'error');
    } finally {
      setLoading(false);
    }
  }, [server.id, token, notify]);

  useEffect(() => {
    loadBackups();
  }, [loadBackups]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiRequest(`/api/servers/${server.id}/backups`, {
        method: 'POST',
        token,
        body: { name: name.trim() || undefined, is_locked: initialLock },
      });
      setName('');
      setInitialLock(false);
      notify('Full .tar.gz server backup created with SHA-256 checksum.', 'success');
      await loadBackups();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Backup creation failed.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleLock = async (backup: BackupItem) => {
    try {
      await apiRequest(`/api/servers/${server.id}/backups/${backup.id}/lock`, {
        method: 'PATCH',
        token,
      });
      notify(backup.is_locked ? 'Backup unlocked.' : 'Backup locked against deletion.', 'info');
      await loadBackups();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to toggle lock.', 'error');
    }
  };

  const handleDownload = async (backup: BackupItem) => {
    try {
      await downloadAuthenticatedFile(
        `/api/servers/${server.id}/backups/${backup.id}/download`,
        token,
        backup.filename
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Download failed.', 'error');
    }
  };

  const handleRestore = async (backupId: number) => {
    setRestoring(true);
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/servers/${server.id}/backups/${backupId}/restore`,
        { method: 'POST', token, body: { truncate: restoreTruncate } }
      );
      setRestoreConfirmId(null);
      setRestoreTruncate(false);
      notify(res.message, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Restore failed.', 'error');
    } finally {
      setRestoring(false);
    }
  };

  const handleDelete = async (backupId: number) => {
    try {
      await apiRequest(`/api/servers/${server.id}/backups/${backupId}`, {
        method: 'DELETE',
        token,
      });
      setBackups((prev) => prev.filter((b) => b.id !== backupId));
      notify('Backup deleted from storage.', 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  const copyChecksum = async (checksum: string) => {
    try {
      await navigator.clipboard.writeText(checksum);
      notify('Copied SHA-256 checksum.', 'info');
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-semibold text-white">
            Server Backups (.tar.gz)
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            <span className="font-mono tabular-nums text-[#00F0FF]">
              {backups.length} / {limit}
            </span>{' '}
            backup slots used. Archives are compressed with gzip and integrity-hashed with SHA-256.
          </p>
        </div>

        <form onSubmit={handleCreate} className="flex flex-wrap items-center gap-3">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Backup name (optional)"
            aria-label="Backup name"
            className="px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs text-white focus:outline-none focus:border-[#00F0FF]"
          />
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={initialLock}
              onChange={(e) => setInitialLock(e.target.checked)}
              className="rounded border-slate-700 bg-[#0B0F19]"
            />
            Lock
          </label>
          <button
            type="submit"
            disabled={creating || backups.length >= limit}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] disabled:opacity-40 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {creating ? 'Archiving...' : 'Create Backup'}
          </button>
        </form>
      </div>

      {loading ? (
        <div className="h-32 rounded-xl bg-[#111827] border border-slate-800 animate-pulse" />
      ) : backups.length === 0 ? (
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-10 text-center">
          <Archive className="w-8 h-8 text-slate-600 mx-auto mb-2.5" aria-hidden="true" />
          <p className="text-sm text-slate-300 font-medium">No backups created yet</p>
          <p className="text-xs text-slate-500 mt-1">
            Create a snapshot of /home/container before upgrading plugins or server versions.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {backups.map((b) => (
            <div
              key={b.id}
              className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3"
            >
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Archive className="w-4 h-4 text-[#00F0FF] shrink-0" />
                    <span className="font-semibold text-sm text-white">{b.name}</span>
                    {b.is_locked && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#FFD700]/15 border border-[#FFD700]/35 text-[10px] font-semibold text-[#FFD700]">
                        <Lock className="w-2.5 h-2.5" />
                        LOCKED
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400 font-mono">
                    <span>{formatBytes(b.bytes)}</span>
                    <button
                      type="button"
                      onClick={() => copyChecksum(b.checksum)}
                      title="Copy full SHA-256 hash"
                      className="inline-flex items-center gap-1 text-slate-400 hover:text-[#00F0FF] cursor-pointer"
                    >
                      <span>sha256:{b.checksum.slice(0, 14)}…</span>
                      <Copy className="w-3 h-3" />
                    </button>
                    <span className="text-slate-500">{new Date(b.created_at).toLocaleString()}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDownload(b)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs text-slate-200 hover:border-[#00F0FF] hover:text-[#00F0FF] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRestoreConfirmId(restoreConfirmId === b.id ? null : b.id)
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restore
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleLock(b)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs text-slate-300 hover:text-white cursor-pointer"
                  >
                    {b.is_locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                    {b.is_locked ? 'Unlock' : 'Lock'}
                  </button>
                  <button
                    type="button"
                    disabled={b.is_locked}
                    onClick={() => handleDelete(b.id)}
                    title={b.is_locked ? 'Unlock backup before deleting' : 'Delete backup'}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300 hover:bg-red-500/20 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>

              {restoreConfirmId === b.id && (
                <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/35 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="space-y-1 text-xs">
                    <p className="font-semibold text-amber-200">
                      Confirm restore from &quot;{b.name}&quot;?
                    </p>
                    <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={restoreTruncate}
                        onChange={(e) => setRestoreTruncate(e.target.checked)}
                        className="rounded border-slate-700"
                      />
                      Wipe existing server files before extracting backup
                    </label>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={restoring}
                      onClick={() => handleRestore(b.id)}
                      className="px-3.5 py-1.5 rounded-lg bg-amber-400 text-[#050A14] text-xs font-semibold cursor-pointer"
                    >
                      {restoring ? 'Restoring...' : 'Confirm Restore'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRestoreConfirmId(null)}
                      className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
