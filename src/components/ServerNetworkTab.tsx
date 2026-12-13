import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Network,
  Play,
  Plus,
  Save,
  Square,
  Star,
  Terminal,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { NodeAllocation, ServerItem, TunnelStatus } from '../types';
import { useToast } from './ToastProvider';

interface ServerNetworkTabProps {
  server: ServerItem;
  token: string;
  onServerUpdated: () => void;
}

export function ServerNetworkTab({ server, token, onServerUpdated }: ServerNetworkTabProps) {
  const { notify } = useToast();
  const [allocations, setAllocations] = useState<NodeAllocation[]>([]);
  const [availableOnNode, setAvailableOnNode] = useState(0);
  const [loading, setLoading] = useState(true);
  const [notesDraft, setNotesDraft] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);

  // Tunnel Manager (Playit.gg & Pinggy.io)
  const [tunnel, setTunnel] = useState<TunnelStatus | null>(server.activeTunnel ?? null);
  const [provider, setProvider] = useState<'playit' | 'pinggy'>(
    server.activeTunnel?.provider ?? 'pinggy'
  );
  const [pinggyToken, setPinggyToken] = useState('');
  const [tunnelBusy, setTunnelBusy] = useState(false);
  const [copiedTunnel, setCopiedTunnel] = useState(false);

  const loadAllocations = useCallback(async () => {
    try {
      const res = await apiRequest<{ allocations: NodeAllocation[]; availableOnNode: number }>(
        `/api/servers/${server.id}/network`,
        { token }
      );
      setAllocations(res.allocations);
      setAvailableOnNode(res.availableOnNode);
      const map: Record<number, string> = {};
      for (const a of res.allocations) map[a.id] = a.notes ?? '';
      setNotesDraft(map);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to load network allocations.', 'error');
    } finally {
      setLoading(false);
    }
  }, [server.id, token, notify]);

  const loadTunnel = useCallback(async () => {
    try {
      const res = await apiRequest<{ tunnel: TunnelStatus }>(
        `/api/servers/${server.id}/tunnels`,
        { token }
      );
      setTunnel(res.tunnel);
      if (res.tunnel.provider) setProvider(res.tunnel.provider);
    } catch {
      // ignore
    }
  }, [server.id, token]);

  useEffect(() => {
    loadAllocations();
    loadTunnel();
  }, [loadAllocations, loadTunnel]);

  // Poll tunnel state every 2.5s while starting or connected to capture live claim URLs / Pinggy endpoints
  useEffect(() => {
    if (!tunnel || (tunnel.status !== 'starting' && tunnel.status !== 'connected')) return;
    const t = window.setInterval(loadTunnel, 2500);
    return () => window.clearInterval(t);
  }, [tunnel, loadTunnel]);

  const handleStartTunnel = async () => {
    setTunnelBusy(true);
    try {
      const res = await apiRequest<{ tunnel: TunnelStatus }>(
        `/api/servers/${server.id}/tunnels/start`,
        {
          method: 'POST',
          token,
          body: {
            provider,
            authToken: provider === 'pinggy' ? pinggyToken.trim() : undefined,
          },
        }
      );
      setTunnel(res.tunnel);
      notify(`Started ${provider === 'playit' ? 'Playit.gg' : 'Pinggy.io'} tunnel process.`, 'success');
      onServerUpdated();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to start tunnel.', 'error');
    } finally {
      setTunnelBusy(false);
    }
  };

  const handleStopTunnel = async () => {
    setTunnelBusy(true);
    try {
      const res = await apiRequest<{ tunnel: TunnelStatus }>(
        `/api/servers/${server.id}/tunnels/stop`,
        { method: 'POST', token }
      );
      setTunnel(res.tunnel);
      notify('Tunnel stopped.', 'info');
      onServerUpdated();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to stop tunnel.', 'error');
    } finally {
      setTunnelBusy(false);
    }
  };

  const handleClaimAllocation = async () => {
    setBusyId(-1);
    try {
      await apiRequest(`/api/servers/${server.id}/network`, { method: 'POST', token });
      notify('Assigned an additional IP:Port allocation from the node pool.', 'success');
      await loadAllocations();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'No free allocations available.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveNotes = async (allocId: number) => {
    setBusyId(allocId);
    try {
      await apiRequest(`/api/servers/${server.id}/network/${allocId}`, {
        method: 'PATCH',
        token,
        body: { notes: notesDraft[allocId] ?? '' },
      });
      notify('Allocation notes saved.', 'success');
      await loadAllocations();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save notes.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSetPrimary = async (allocId: number) => {
    setBusyId(allocId);
    try {
      await apiRequest(`/api/servers/${server.id}/network/${allocId}`, {
        method: 'PATCH',
        token,
        body: { set_primary: true },
      });
      notify('Primary port allocation updated.', 'success');
      await loadAllocations();
      onServerUpdated();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to set primary port.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRelease = async (allocId: number) => {
    setBusyId(allocId);
    try {
      await apiRequest(`/api/servers/${server.id}/network/${allocId}`, {
        method: 'DELETE',
        token,
      });
      notify('Secondary allocation released back to node pool.', 'info');
      await loadAllocations();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to release allocation.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const copyAddr = async (addr: string, isTunnel = false) => {
    try {
      await navigator.clipboard.writeText(addr);
      if (isTunnel) {
        setCopiedTunnel(true);
        setTimeout(() => setCopiedTunnel(false), 1800);
      }
      notify(`Copied ${addr}`, 'info');
    } catch {
      // ignore
    }
  };

  const tunnelActive = tunnel?.status === 'starting' || tunnel?.status === 'connected';

  return (
    <div className="space-y-6">
      {/* =================================================================== */}
      {/* TUNNEL MANAGER (Playit.gg & Pinggy.io)                              */}
      {/* =================================================================== */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-800/80 pb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#00F0FF]" />
              Public Tunnel Manager (Playit.gg & Pinggy.io)
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Expose local port <code className="font-mono text-slate-200">127.0.0.1:{server.port}</code>{' '}
              without router port-forwarding. Active tunnel IPs automatically appear at the top of the Console.
            </p>
          </div>

          <div className="inline-flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                tunnel?.status === 'connected'
                  ? 'bg-emerald-400'
                  : tunnel?.status === 'starting'
                    ? 'bg-amber-400 animate-pulse'
                    : tunnel?.status === 'error'
                      ? 'bg-red-400'
                      : 'bg-slate-600'
              }`}
            />
            <span className="font-mono text-xs text-slate-300 uppercase">
              {tunnel?.status ?? 'stopped'}
            </span>
          </div>
        </div>

        {/* Provider Selector */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <button
            type="button"
            disabled={tunnelActive}
            onClick={() => setProvider('pinggy')}
            className={`text-left p-4 rounded-xl border transition-all cursor-pointer disabled:opacity-60 ${
              provider === 'pinggy'
                ? 'bg-[#00F0FF]/8 border-[#00F0FF]'
                : 'bg-[#0B0F19] border-slate-800 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-semibold text-white">Pinggy.io (TCP SSH)</span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                Zero-Install
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1.5">
              Runs a persistent SSH TCP tunnel via <code className="font-mono text-slate-300">a.pinggy.io:443</code>{' '}
              and captures your live <code className="font-mono text-slate-300">*.a.free.pinggy.link:PORT</code> address.
            </p>
          </button>

          <button
            type="button"
            disabled={tunnelActive}
            onClick={() => setProvider('playit')}
            className={`text-left p-4 rounded-xl border transition-all cursor-pointer disabled:opacity-60 ${
              provider === 'playit'
                ? 'bg-[#FFD700]/10 border-[#FFD700]'
                : 'bg-[#0B0F19] border-slate-800 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-semibold text-white">Playit.gg Agent</span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#FFD700]/15 text-[#FFD700]">
                Anycast Gaming
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1.5">
              Launches the local <code className="font-mono text-slate-300">playit</code> agent, extracts your{' '}
              <code className="font-mono text-slate-300">playit.gg/claim/...</code> link, and monitors your{' '}
              <code className="font-mono text-slate-300">*.joinmc.link</code> address.
            </p>
          </button>
        </div>

        {/* Provider Options & Start/Stop */}
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          {provider === 'pinggy' && (
            <div className="flex-1">
              <label htmlFor="pinggy-token" className="block text-[11px] text-slate-400 mb-1">
                Pinggy Auth Token (optional — leave blank for free public TCP tunnel)
              </label>
              <input
                id="pinggy-token"
                type="text"
                disabled={tunnelActive}
                value={pinggyToken}
                onChange={(e) => setPinggyToken(e.target.value)}
                placeholder="Optional Pinggy Pro token..."
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-700 font-mono text-xs text-white focus:outline-none focus:border-[#00F0FF] disabled:opacity-50"
              />
            </div>
          )}

          <div className="flex items-center gap-2 shrink-0">
            {!tunnelActive ? (
              <button
                type="button"
                disabled={tunnelBusy}
                onClick={handleStartTunnel}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 text-[#050A14] text-xs font-semibold hover:bg-emerald-400 disabled:opacity-40 cursor-pointer"
              >
                {tunnelBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                Start {provider === 'playit' ? 'Playit.gg' : 'Pinggy.io'} Tunnel
              </button>
            ) : (
              <button
                type="button"
                disabled={tunnelBusy}
                onClick={handleStopTunnel}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-500/15 border border-red-500/40 text-red-300 text-xs font-semibold hover:bg-red-500/25 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                Stop Tunnel
              </button>
            )}
          </div>
        </div>

        {/* Live Public Tunnel Address Banner */}
        {tunnel?.publicAddress && (
          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/35 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-emerald-300 font-semibold">
                Live Public Tunnel Address
              </div>
              <div className="font-mono text-sm font-bold text-white mt-0.5">
                {tunnel.publicAddress}
              </div>
            </div>
            <button
              type="button"
              onClick={() => copyAddr(tunnel.publicAddress!, true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 text-[#050A14] text-xs font-semibold hover:bg-emerald-400 cursor-pointer self-start sm:self-center"
            >
              {copiedTunnel ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              Copy Tunnel IP
            </button>
          </div>
        )}

        {/* Playit.gg Claim URL */}
        {tunnel?.claimUrl && (
          <div className="p-4 rounded-xl bg-[#FFD700]/10 border border-[#FFD700]/35 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="text-xs">
              <div className="font-semibold text-[#FFD700]">Claim your Playit.gg Agent</div>
              <div className="font-mono text-slate-200 mt-0.5 break-all">{tunnel.claimUrl}</div>
            </div>
            <a
              href={tunnel.claimUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#FFD700] text-[#050A14] text-xs font-semibold shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open Claim Link
            </a>
          </div>
        )}

        {/* Error / Missing Binary Guidance */}
        {tunnel?.errorMessage && (
          <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/35 text-xs text-red-200 space-y-2">
            <div>{tunnel.errorMessage}</div>
            {provider === 'playit' && (
              <pre className="p-3 rounded-lg bg-[#060911] border border-slate-800 font-mono text-[11px] text-slate-300 overflow-x-auto">
{`curl -SsL https://playit-cloud.github.io/ppa/key.gpg | gpg --dearmor | sudo tee /etc/apt/trusted.gpg.d/playit.gpg >/dev/null
echo "deb [signed-by=/etc/apt/trusted.gpg.d/playit.gpg] https://playit-cloud.github.io/ppa/data ./" | sudo tee /etc/apt/sources.list.d/playit-cloud.list
sudo apt update && sudo apt install -y playit`}
              </pre>
            )}
          </div>
        )}

        {/* Live Tunnel Output Console */}
        {tunnel && tunnel.logs.length > 0 && (
          <div className="rounded-lg bg-[#060911] border border-slate-800 overflow-hidden">
            <div className="px-3 py-1.5 bg-[#0B0F19] border-b border-slate-800 flex items-center gap-2 text-[11px] font-mono text-slate-400">
              <Terminal className="w-3.5 h-3.5 text-[#00F0FF]" />
              <span>Tunnel Output</span>
            </div>
            <div className="p-3 max-h-40 overflow-y-auto font-mono text-[11px] text-slate-300 space-y-0.5">
              {tunnel.logs.map((line, i) => (
                <div key={i} className="break-all">
                  {line}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* IP:PORT ALLOCATIONS                                                 */}
      {/* =================================================================== */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-semibold text-white">
            Network Allocations
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Manage primary and secondary IP:Port bindings for game ports, RCON, Dynmap, or voice
            chat. <span className="font-mono text-[#00F0FF]">{availableOnNode}</span> free port(s) on{' '}
            {server.node_name}.
          </p>
        </div>

        <button
          type="button"
          disabled={busyId === -1 || availableOnNode === 0}
          onClick={handleClaimAllocation}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] disabled:opacity-40 cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Assign Additional Port
        </button>
      </div>

      {loading ? (
        <div className="h-32 rounded-xl bg-[#111827] border border-slate-800 animate-pulse" />
      ) : (
        <div className="space-y-3">
          {allocations.map((alloc) => {
            const addr = `${alloc.ip}:${alloc.port}`;
            return (
              <div
                key={alloc.id}
                className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center gap-4"
              >
                <div className="flex items-center gap-3 min-w-[230px]">
                  <Network
                    className={`w-4 h-4 shrink-0 ${alloc.is_primary ? 'text-[#00F0FF]' : 'text-slate-500'}`}
                  />
                  <div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => copyAddr(addr)}
                        className="font-mono text-sm font-semibold text-white hover:text-[#00F0FF] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>{addr}</span>
                        <Copy className="w-3.5 h-3.5 text-slate-500" />
                      </button>
                      {alloc.is_primary && (
                        <span className="px-2 py-0.5 rounded bg-[#00F0FF]/15 border border-[#00F0FF]/35 text-[10px] font-semibold text-[#00F0FF]">
                          PRIMARY
                        </span>
                      )}
                    </div>
                    {alloc.alias && (
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                        Alias: {alloc.alias}:{alloc.port}
                      </div>
                    )}
                  </div>
                </div>

                {/* Notes input */}
                <div className="flex-1 flex items-center gap-2">
                  <input
                    type="text"
                    value={notesDraft[alloc.id] ?? ''}
                    onChange={(e) =>
                      setNotesDraft((prev) => ({ ...prev, [alloc.id]: e.target.value }))
                    }
                    placeholder="Port notes (e.g. RCON, Simple Voice Chat, BlueMap)..."
                    aria-label={`Notes for ${addr}`}
                    className="flex-1 px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-[#00F0FF]"
                  />
                  <button
                    type="button"
                    disabled={busyId === alloc.id}
                    onClick={() => handleSaveNotes(alloc.id)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs text-slate-200 hover:border-[#00F0FF] hover:text-[#00F0FF] cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Save
                  </button>
                </div>

                {/* Primary / Delete controls */}
                <div className="flex items-center gap-2 shrink-0">
                  {!alloc.is_primary && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === alloc.id}
                        onClick={() => handleSetPrimary(alloc.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#00F0FF]/12 border border-[#00F0FF]/35 text-[#00F0FF] text-xs font-semibold hover:bg-[#00F0FF]/20 cursor-pointer"
                      >
                        <Star className="w-3.5 h-3.5" />
                        Make Primary
                      </button>
                      <button
                        type="button"
                        disabled={busyId === alloc.id}
                        onClick={() => handleRelease(alloc.id)}
                        aria-label={`Release port ${alloc.port}`}
                        className="p-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 hover:bg-red-500/20 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
