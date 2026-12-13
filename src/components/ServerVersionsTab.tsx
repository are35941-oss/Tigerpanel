import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Layers,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ServerItem } from '../types';
import { useToast } from './ToastProvider';

interface ServerVersionsTabProps {
  server: ServerItem;
  token: string;
  onServerUpdated: () => void;
}

type SoftwareType = 'paper' | 'purpur' | 'vanilla';

const SOFTWARE_OPTIONS: Array<{
  id: SoftwareType;
  name: string;
  subtitle: string;
  apiLabel: string;
  badge: string;
}> = [
  {
    id: 'paper',
    name: 'PaperMC',
    subtitle: 'High-performance Spigot/Bukkit fork with plugin support',
    apiLabel: 'fill.papermc.io',
    badge: 'Recommended',
  },
  {
    id: 'purpur',
    name: 'Purpur',
    subtitle: 'Feature-rich Paper fork with gameplay configurability',
    apiLabel: 'api.purpurmc.org',
    badge: 'Performance',
  },
  {
    id: 'vanilla',
    name: 'Vanilla (Mojang)',
    subtitle: 'Official unmodified Minecraft Java server JAR',
    apiLabel: 'piston-meta.mojang.com',
    badge: 'Official',
  },
];

const FEATURED_VERSIONS = ['1.21.4', '1.21.1', '1.20.6', '1.20.4', '1.19.4', '1.16.5', '1.12.2', '1.8.8'];

export function ServerVersionsTab({ server, token, onServerUpdated }: ServerVersionsTabProps) {
  const { notify } = useToast();
  const [software, setSoftware] = useState<SoftwareType>('paper');
  const [versions, setVersions] = useState<string[]>([]);
  const [selectedVersion, setSelectedVersion] = useState<string>('');
  const [sourceUrl, setSourceUrl] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [wipeExisting, setWipeExisting] = useState<boolean>(false);
  const [installing, setInstalling] = useState<boolean>(false);
  const [lastInstalled, setLastInstalled] = useState<{
    buildLabel: string;
    bytes: number;
    sha256: string;
    targetFile: string;
  } | null>(null);

  const loadVersions = useCallback(
    async (sw: SoftwareType) => {
      setLoading(true);
      setError(null);
      try {
        const res = await apiRequest<{
          software: SoftwareType;
          versions: string[];
          latest: string | null;
          sourceUrl: string;
        }>(`/api/servers/${server.id}/versions?software=${sw}`, { token });
        setVersions(res.versions);
        setSourceUrl(res.sourceUrl);
        setSelectedVersion(res.latest ?? res.versions[0] ?? '');
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Unable to fetch version catalog.');
        setVersions([]);
      } finally {
        setLoading(false);
      }
    },
    [server.id, token]
  );

  useEffect(() => {
    loadVersions(software);
  }, [software, loadVersions]);

  const handleInstall = async () => {
    if (!selectedVersion) return;
    setInstalling(true);
    try {
      const res = await apiRequest<{
        installed: {
          buildLabel: string;
          bytes: number;
          sha256: string;
          targetFile: string;
        };
      }>(`/api/servers/${server.id}/versions/install`, {
        method: 'POST',
        token,
        body: {
          software,
          version: selectedVersion,
          wipeExisting,
        },
      });
      setLastInstalled(res.installed);
      notify(
        `Installed ${res.installed.buildLabel} (${(res.installed.bytes / (1024 * 1024)).toFixed(2)} MB) to ${res.installed.targetFile}.`,
        'success'
      );
      onServerUpdated();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to install server JAR.', 'error');
    } finally {
      setInstalling(false);
    }
  };

  const quickChips = FEATURED_VERSIONS.filter((v) => versions.includes(v));

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#00F0FF]" />
            Minecraft Version Changer
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Download verified official builds directly from PaperMC, Purpur, or Mojang into{' '}
            <code className="font-mono text-slate-200">/home/container/server.jar</code>.
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadVersions(software)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs text-slate-200 hover:border-[#00F0FF] hover:text-[#00F0FF] cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Catalog
        </button>
      </div>

      {/* Software Engine Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {SOFTWARE_OPTIONS.map((opt) => {
          const active = software === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSoftware(opt.id)}
              className={`text-left p-5 rounded-xl border transition-all cursor-pointer ${
                active
                  ? 'bg-[#00F0FF]/8 border-[#00F0FF] shadow-[0_0_24px_rgba(0,240,255,0.08)]'
                  : 'bg-[#111827] border-slate-800/90 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-sm font-semibold text-white">{opt.name}</span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                    active
                      ? 'bg-[#00F0FF]/20 text-[#00F0FF]'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {opt.badge}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">{opt.subtitle}</p>
              <div className="mt-3 font-mono text-[11px] text-slate-500 flex items-center gap-1">
                <ExternalLink className="w-3 h-3" />
                {opt.apiLabel}
              </div>
            </button>
          );
        })}
      </div>

      {/* Version Selector & Install Panel */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-5">
        {error && (
          <div className="p-3.5 rounded-lg bg-red-500/10 border border-red-500/35 text-xs text-red-300">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
          <div>
            <label htmlFor="mc-version-select" className="block text-xs font-medium text-slate-300 mb-1.5">
              Select Minecraft Version ({versions.length} builds available)
            </label>
            <select
              id="mc-version-select"
              value={selectedVersion}
              disabled={loading || versions.length === 0}
              onChange={(e) => setSelectedVersion(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B0F19] border border-slate-700 font-mono text-sm text-white focus:outline-none focus:border-[#00F0FF]"
            >
              {loading ? (
                <option>Fetching live versions...</option>
              ) : (
                versions.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="text-xs text-slate-400">
            <div>Current Startup JAR:</div>
            <div className="font-mono text-slate-200 mt-1 bg-[#0B0F19] border border-slate-800 px-3 py-2 rounded-lg">
              {server.server_jar || 'server.jar'}
            </div>
          </div>
        </div>

        {/* Popular quick-select versions */}
        {quickChips.length > 0 && (
          <div className="space-y-2">
            <div className="text-[11px] text-slate-400">Quick Select Popular Releases:</div>
            <div className="flex flex-wrap gap-2">
              {quickChips.map((ver) => (
                <button
                  key={ver}
                  type="button"
                  onClick={() => setSelectedVersion(ver)}
                  className={`px-3 py-1 rounded-md font-mono text-xs border transition-colors cursor-pointer ${
                    selectedVersion === ver
                      ? 'bg-[#00F0FF]/15 border-[#00F0FF] text-[#00F0FF]'
                      : 'bg-[#0B0F19] border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  {ver}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Wipe existing files toggle */}
        <label className="flex items-start gap-3 p-4 rounded-xl bg-[#0B0F19] border border-slate-800 cursor-pointer">
          <input
            type="checkbox"
            checked={wipeExisting}
            onChange={(e) => setWipeExisting(e.target.checked)}
            className="mt-0.5 rounded border-slate-700 bg-slate-900 accent-red-500"
          />
          <div className="text-xs">
            <div className="font-medium text-slate-200 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
              Wipe existing server files before installing (Clean Install)
            </div>
            <p className="text-slate-500 mt-0.5">
              Leave unchecked to replace only <code className="font-mono text-slate-300">server.jar</code> and keep your worlds, plugins, and configs intact.
            </p>
          </div>
        </label>

        {/* Action Row */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-800/80">
          <div className="text-[11px] font-mono text-slate-500 truncate">
            Source: {sourceUrl || '—'}
          </div>
          <button
            type="button"
            disabled={installing || loading || !selectedVersion}
            onClick={handleInstall}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] disabled:opacity-40 cursor-pointer"
          >
            {installing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Downloading {software} {selectedVersion}...
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                Install {software.toUpperCase()} {selectedVersion || ''}
              </>
            )}
          </button>
        </div>

        {/* Last Installed Confirmation Card */}
        {lastInstalled && (
          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-3">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div className="text-xs text-emerald-200 space-y-1">
              <div className="font-semibold">
                Installed {lastInstalled.buildLabel} to /home/container/{lastInstalled.targetFile}
              </div>
              <div className="font-mono text-[11px] text-emerald-300/80">
                Size: {(lastInstalled.bytes / (1024 * 1024)).toFixed(2)} MB · SHA-256:{' '}
                {lastInstalled.sha256.slice(0, 24)}…
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
