import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Database, Eye, EyeOff, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { DatabaseItem, ServerItem } from '../types';
import { useToast } from './ToastProvider';

interface ServerDatabasesTabProps {
  server: ServerItem;
  token: string;
}

export function ServerDatabasesTab({ server, token }: ServerDatabasesTabProps) {
  const { notify } = useToast();
  const [databases, setDatabases] = useState<DatabaseItem[]>([]);
  const [limit, setLimit] = useState<number>(server.database_limit ?? 3);
  const [loading, setLoading] = useState(true);
  const [dbName, setDbName] = useState('');
  const [remote, setRemote] = useState('%');
  const [creating, setCreating] = useState(false);
  const [revealedIds, setRevealedIds] = useState<number[]>([]);

  const loadDatabases = useCallback(async () => {
    try {
      const res = await apiRequest<{ databases: DatabaseItem[]; limit: number }>(
        `/api/servers/${server.id}/databases`,
        { token }
      );
      setDatabases(res.databases);
      setLimit(res.limit);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to load databases.', 'error');
    } finally {
      setLoading(false);
    }
  }, [server.id, token, notify]);

  useEffect(() => {
    loadDatabases();
  }, [loadDatabases]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiRequest(`/api/servers/${server.id}/databases`, {
        method: 'POST',
        token,
        body: { name: dbName, remote },
      });
      setDbName('');
      setRemote('%');
      notify('Database provisioned with auto-generated credentials.', 'success');
      await loadDatabases();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create database.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleRotatePassword = async (id: number) => {
    try {
      await apiRequest(`/api/servers/${server.id}/databases/${id}/rotate-password`, {
        method: 'POST',
        token,
      });
      notify('Database password rotated.', 'success');
      await loadDatabases();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to rotate password.', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiRequest(`/api/servers/${server.id}/databases/${id}`, { method: 'DELETE', token });
      setDatabases((prev) => prev.filter((d) => d.id !== id));
      notify('Database deleted.', 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to delete database.', 'error');
    }
  };

  const copyText = async (label: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      notify(`Copied ${label}.`, 'info');
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-semibold text-white">
            MySQL / MariaDB Databases
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Using{' '}
            <span className="font-mono tabular-nums text-[#00F0FF]">
              {databases.length} / {limit}
            </span>{' '}
            allocated server databases.
          </p>
        </div>

        <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="new-db-name" className="block text-[11px] text-slate-400 mb-1">
              Database Name
            </label>
            <input
              id="new-db-name"
              type="text"
              required
              minLength={2}
              maxLength={32}
              placeholder="e.g. luckperms"
              value={dbName}
              onChange={(e) => setDbName(e.target.value)}
              className="px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs font-mono text-white focus:outline-none focus:border-[#00F0FF]"
            />
          </div>
          <div>
            <label htmlFor="new-db-remote" className="block text-[11px] text-slate-400 mb-1">
              Connections From
            </label>
            <input
              id="new-db-remote"
              type="text"
              value={remote}
              onChange={(e) => setRemote(e.target.value)}
              className="w-28 px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs font-mono text-white focus:outline-none focus:border-[#00F0FF]"
            />
          </div>
          <button
            type="submit"
            disabled={creating || databases.length >= limit}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] disabled:opacity-40 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {creating ? 'Provisioning...' : 'New Database'}
          </button>
        </form>
      </div>

      {loading ? (
        <div className="h-32 rounded-xl bg-[#111827] border border-slate-800 animate-pulse" />
      ) : databases.length === 0 ? (
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-10 text-center">
          <Database className="w-8 h-8 text-slate-600 mx-auto mb-2.5" aria-hidden="true" />
          <p className="text-sm text-slate-300 font-medium">No databases provisioned yet</p>
          <p className="text-xs text-slate-500 mt-1">
            Create a MySQL/MariaDB database above for plugins, Discord bots, or web dashboards.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {databases.map((d) => {
            const revealed = revealedIds.includes(d.id);
            const jdbc = `jdbc:mysql://${d.username}:${d.password}@${d.host}:${d.port}/${d.name}`;
            return (
              <div
                key={d.id}
                className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Database className="w-4 h-4 text-[#00F0FF]" aria-hidden="true" />
                    <span className="font-mono text-sm font-semibold text-white">{d.name}</span>
                    <span className="text-xs font-mono text-slate-500">
                      ({d.host}:{d.port})
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copyText('JDBC URL', jdbc)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs text-slate-300 hover:border-[#00F0FF] hover:text-[#00F0FF] cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Copy JDBC
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRotatePassword(d.id)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Rotate Password
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(d.id)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300 hover:bg-red-500/20 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-[#0B0F19] border border-slate-800/80">
                    <div className="text-slate-500 mb-1">Endpoint</div>
                    <div className="font-mono text-slate-200 flex items-center justify-between gap-2">
                      <span className="truncate">
                        {d.host}:{d.port}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText('endpoint', `${d.host}:${d.port}`)}
                        aria-label="Copy endpoint"
                        className="text-slate-400 hover:text-[#00F0FF] cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#0B0F19] border border-slate-800/80">
                    <div className="text-slate-500 mb-1">Username</div>
                    <div className="font-mono text-slate-200 flex items-center justify-between gap-2">
                      <span className="truncate">{d.username}</span>
                      <button
                        type="button"
                        onClick={() => copyText('username', d.username)}
                        aria-label="Copy username"
                        className="text-slate-400 hover:text-[#00F0FF] cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#0B0F19] border border-slate-800/80">
                    <div className="text-slate-500 mb-1">Password</div>
                    <div className="font-mono text-slate-200 flex items-center justify-between gap-2">
                      <span className="truncate">{revealed ? d.password : '••••••••••••••••'}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedIds((prev) =>
                              prev.includes(d.id) ? prev.filter((x) => x !== d.id) : [...prev, d.id]
                            )
                          }
                          aria-label={revealed ? 'Hide password' : 'Reveal password'}
                          className="text-slate-400 hover:text-white cursor-pointer"
                        >
                          {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => copyText('password', d.password)}
                          aria-label="Copy password"
                          className="text-slate-400 hover:text-[#00F0FF] cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
