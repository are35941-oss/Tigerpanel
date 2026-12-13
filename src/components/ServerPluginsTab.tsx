import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  Loader2,
  Package,
  Puzzle,
  Search,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { InstalledPlugin, PluginSearchResult, ServerItem } from '../types';
import { useToast } from './ToastProvider';

interface ServerPluginsTabProps {
  server: ServerItem;
  token: string;
}

const POPULAR_QUERIES = ['EssentialsX', 'LuckPerms', 'WorldEdit', 'ViaVersion', 'Geyser', 'Chunky'];

function formatDownloads(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function ServerPluginsTab({ server, token }: ServerPluginsTabProps) {
  const { notify } = useToast();
  const [source, setSource] = useState<'modrinth' | 'hangar'>('modrinth');
  const [query, setQuery] = useState('');
  const [mcVersion, setMcVersion] = useState('');
  const [results, setResults] = useState<PluginSearchResult[]>([]);
  const [installed, setInstalled] = useState<InstalledPlugin[]>([]);
  const [searching, setSearching] = useState(true);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [installedIds, setInstalledIds] = useState<Record<string, string>>({});
  const [removingFile, setRemovingFile] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadInstalled = useCallback(async () => {
    try {
      const res = await apiRequest<{ plugins: InstalledPlugin[] }>(
        `/api/servers/${server.id}/plugins/installed`,
        { token }
      );
      setInstalled(res.plugins);
    } catch {
      // ignore
    }
  }, [server.id, token]);

  const runSearch = useCallback(
    async (src: 'modrinth' | 'hangar', q: string, ver: string) => {
      setSearching(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ source: src, q });
        if (ver.trim()) qs.set('mcVersion', ver.trim());
        const res = await apiRequest<{ results: PluginSearchResult[] }>(
          `/api/servers/${server.id}/plugins/search?${qs.toString()}`,
          { token }
        );
        setResults(res.results);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Unable to search plugins.');
        setResults([]);
      } finally {
        setSearching(false);
      }
    },
    [server.id, token]
  );

  useEffect(() => {
    loadInstalled();
  }, [loadInstalled]);

  useEffect(() => {
    runSearch(source, query, mcVersion);
    // Only auto-trigger when source changes; query/mcVersion submit triggers manually
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  const handleSubmitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    runSearch(source, query, mcVersion);
  };

  const handleInstall = async (plugin: PluginSearchResult) => {
    setInstallingId(plugin.id);
    try {
      const res = await apiRequest<{
        installed: { filename: string; versionNumber: string; bytes: number };
      }>(`/api/servers/${server.id}/plugins/install`, {
        method: 'POST',
        token,
        body: {
          source: plugin.source,
          projectId: plugin.id,
          slug: plugin.slug,
          mcVersion: mcVersion.trim() || undefined,
        },
      });
      setInstalledIds((prev) => ({ ...prev, [plugin.id]: res.installed.filename }));
      notify(
        `Installed ${res.installed.filename} (v${res.installed.versionNumber}) into /plugins/.`,
        'success'
      );
      await loadInstalled();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Plugin download failed.', 'error');
    } finally {
      setInstallingId(null);
    }
  };

  const handleDeleteInstalled = async (filename: string) => {
    setRemovingFile(filename);
    try {
      await apiRequest(`/api/servers/${server.id}/plugins/${encodeURIComponent(filename)}`, {
        method: 'DELETE',
        token,
      });
      notify(`Removed /plugins/${filename}.`, 'info');
      await loadInstalled();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to delete plugin.', 'error');
    } finally {
      setRemovingFile(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Search & Repository Switcher */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
              <Puzzle className="w-4 h-4 text-[#00F0FF]" />
              Plugin Installer (Modrinth & Hangar)
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Search live official plugin registries and install compatible{' '}
              <code className="font-mono text-slate-200">.jar</code> releases straight into{' '}
              <code className="font-mono text-slate-200">/home/container/plugins/</code>.
            </p>
          </div>

          <div className="inline-flex p-0.5 rounded-lg bg-[#0B0F19] border border-slate-800 self-start">
            <button
              type="button"
              onClick={() => setSource('modrinth')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                source === 'modrinth'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Modrinth API
            </button>
            <button
              type="button"
              onClick={() => setSource('hangar')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                source === 'hangar'
                  ? 'bg-[#00F0FF]/15 text-[#00F0FF] border border-[#00F0FF]/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Paper Hangar
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmitSearch} className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-7 relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search plugins (e.g. LuckPerms, EssentialsX, WorldEdit, ViaVersion)..."
              aria-label="Search Minecraft plugins"
              className="w-full pl-10 pr-3.5 py-2.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          <div className="md:col-span-3">
            <input
              type="text"
              value={mcVersion}
              onChange={(e) => setMcVersion(e.target.value)}
              placeholder="MC version (e.g. 1.21.4)"
              aria-label="Filter by Minecraft version"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B0F19] border border-slate-700 font-mono text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={searching}
              className="w-full h-full px-4 py-2.5 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] cursor-pointer"
            >
              {searching ? 'Searching...' : 'Search'}
            </button>
          </div>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-slate-500">Popular:</span>
          {POPULAR_QUERIES.map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => {
                setQuery(term);
                runSearch(source, term, mcVersion);
              }}
              className="px-2.5 py-1 rounded bg-[#0B0F19] border border-slate-800 text-slate-300 hover:border-[#00F0FF] hover:text-[#00F0FF] cursor-pointer"
            >
              {term}
            </button>
          ))}
        </div>
      </div>

      {/* Installed Plugins Bar */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2">
            <Package className="w-4 h-4 text-[#FFD700]" />
            Installed Plugins ({installed.length})
          </h3>
          <span className="font-mono text-[11px] text-slate-500">/home/container/plugins/</span>
        </div>

        {installed.length === 0 ? (
          <p className="text-xs text-slate-500">
            No <code className="font-mono">.jar</code> plugins installed in{' '}
            <code className="font-mono">/plugins</code> yet. Use 1-Click Install below to add
            plugins.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {installed.map((pl) => (
              <div
                key={pl.filename}
                className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-[#0B0F19] border border-slate-800"
              >
                <div className="min-w-0">
                  <div className="font-mono text-xs text-slate-100 truncate">{pl.filename}</div>
                  <div className="text-[10px] text-slate-500 font-mono">
                    {formatSize(pl.size)}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={removingFile === pl.filename}
                  onClick={() => handleDeleteInstalled(pl.filename)}
                  aria-label={`Uninstall ${pl.filename}`}
                  className="p-1.5 rounded bg-red-500/10 border border-red-500/30 text-red-300 hover:bg-red-500/20 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/35 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Live Search Results Grid */}
      {searching ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-36 rounded-xl bg-[#111827] border border-slate-800 animate-pulse"
            />
          ))}
        </div>
      ) : results.length === 0 ? (
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-8 text-center text-xs text-slate-400">
          No plugins matched your query on {source === 'modrinth' ? 'Modrinth' : 'Hangar'}.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {results.map((plugin) => {
            const isInstalling = installingId === plugin.id;
            const justInstalledFile = installedIds[plugin.id];
            return (
              <div
                key={`${plugin.source}-${plugin.id}`}
                className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-slate-700 transition-colors"
              >
                <div className="flex items-start gap-3.5">
                  {plugin.iconUrl ? (
                    <img
                      src={plugin.iconUrl}
                      alt={`${plugin.name} icon`}
                      className="w-11 h-11 rounded-lg bg-[#0B0F19] border border-slate-800 object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-lg bg-[#0B0F19] border border-slate-800 flex items-center justify-center shrink-0">
                      <Puzzle className="w-5 h-5 text-[#00F0FF]" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-semibold text-white truncate">
                        {plugin.name}
                      </h3>
                      <span className="font-mono text-[11px] text-slate-400 shrink-0">
                        {formatDownloads(plugin.downloads)} DLs
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      by <span className="text-slate-300">{plugin.author}</span>
                    </div>
                    <p className="text-xs text-slate-400 mt-2 line-clamp-2 leading-relaxed">
                      {plugin.description}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-800/80">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    {plugin.versions.slice(0, 3).map((v) => (
                      <span
                        key={v}
                        className="px-2 py-0.5 rounded bg-[#0B0F19] border border-slate-800 font-mono text-[10px] text-slate-400"
                      >
                        {v}
                      </span>
                    ))}
                    <a
                      href={plugin.projectUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-[#00F0FF] ml-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  <button
                    type="button"
                    disabled={isInstalling}
                    onClick={() => handleInstall(plugin)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                      justInstalledFile
                        ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300'
                        : 'bg-[#00F0FF] text-[#050A14] hover:bg-[#38F5FF]'
                    }`}
                  >
                    {isInstalling ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Installing...
                      </>
                    ) : justInstalledFile ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Installed
                      </>
                    ) : (
                      <>
                        <Download className="w-3.5 h-3.5" />
                        Install
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
