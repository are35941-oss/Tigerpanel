import {
  Activity,
  Box,
  Cpu,
  Globe2,
  HardDrive,
  Layers,
  MemoryStick,
  Server,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { AdminOverview } from '../types';

interface AdminOverviewSectionProps {
  overview: AdminOverview | null;
}

function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${h}h ${m}m ${s}s`;
}

export function AdminOverviewSection({ overview }: AdminOverviewSectionProps) {
  if (!overview) {
    return <div className="h-48 rounded-xl bg-[#111827] border border-slate-800 animate-pulse" />;
  }

  const ramPct = overview.totalRamMb
    ? Math.min(100, Math.round((overview.allocatedRamMb / overview.totalRamMb) * 100))
    : 0;
  const diskPct = overview.totalDiskMb
    ? Math.min(100, Math.round((overview.allocatedDiskMb / overview.totalDiskMb) * 100))
    : 0;

  return (
    <div className="space-y-6">
      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Servers</span>
            <Server className="w-4 h-4 text-[#00F0FF]" aria-hidden="true" />
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-white mt-2">
            {overview.serversCount}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            <span className="text-emerald-400 font-mono">{overview.onlineServers}</span> online ·{' '}
            <span className="text-red-400 font-mono">{overview.suspendedServers}</span> suspended
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Cluster Nodes</span>
            <HardDrive className="w-4 h-4 text-[#FFD700]" aria-hidden="true" />
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-white mt-2">
            {overview.nodesCount}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            <span className="text-emerald-400 font-mono">{overview.onlineNodes}</span> online ·{' '}
            <span className="text-slate-300 font-mono">{overview.locationsCount}</span> locations
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Registered Users</span>
            <Users className="w-4 h-4 text-blue-400" aria-hidden="true" />
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-white mt-2">
            {overview.usersCount}
          </div>
          <div className="text-xs text-slate-500 mt-1">Owner, Admin & Client accounts</div>
        </div>

        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Nests & Eggs</span>
            <Layers className="w-4 h-4 text-emerald-400" aria-hidden="true" />
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-white mt-2">
            {overview.eggsCount}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            In <span className="text-slate-300 font-mono">{overview.nestsCount}</span> service nests
          </div>
        </div>
      </div>

      {/* Resource Allocation Capacity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2.5 border-b border-slate-800/80 pb-3">
            <Cpu className="w-4 h-4 text-[#00F0FF]" />
            <h2 className="font-display text-base font-semibold text-white">
              Cluster Capacity Allocation
            </h2>
          </div>

          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <MemoryStick className="w-3.5 h-3.5 text-[#00F0FF]" />
                  Memory Allocated
                </span>
                <span className="font-mono tabular-nums text-slate-200">
                  {(overview.allocatedRamMb / 1024).toFixed(1)} /{' '}
                  {(overview.totalRamMb / 1024).toFixed(1)} GiB ({ramPct}%)
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-[#0B0F19] overflow-hidden border border-slate-800">
                <div
                  className="h-full bg-[#00F0FF] rounded-full transition-all"
                  style={{ width: `${ramPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <HardDrive className="w-3.5 h-3.5 text-[#FFD700]" />
                  Disk Allocated
                </span>
                <span className="font-mono tabular-nums text-slate-200">
                  {(overview.allocatedDiskMb / 1024).toFixed(1)} /{' '}
                  {(overview.totalDiskMb / 1024).toFixed(1)} GiB ({diskPct}%)
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-[#0B0F19] overflow-hidden border border-slate-800">
                <div
                  className="h-full bg-[#FFD700] rounded-full transition-all"
                  style={{ width: `${diskPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* System Health & Runtime Info */}
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2.5 border-b border-slate-800/80 pb-3">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <h2 className="font-display text-base font-semibold text-white">
              System Health & Daemon Runtime
            </h2>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between p-3 rounded-lg bg-[#0B0F19] border border-slate-800">
              <span className="text-slate-400 inline-flex items-center gap-1.5">
                <Box className="w-3.5 h-3.5 text-[#00F0FF]" />
                Container Daemon Mode
              </span>
              <span
                className={`font-mono font-semibold ${
                  overview.engine.mode !== 'offline' ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {overview.engine.mode === 'daemon'
                  ? `${overview.engine.connectedNodes} Live Node Daemon(s)`
                  : overview.engine.mode === 'docker'
                    ? 'Local Docker Engine'
                    : 'No Daemon Connected'}
              </span>
            </div>

            <div className="flex items-center justify-between p-3 rounded-lg bg-[#0B0F19] border border-slate-800">
              <span className="text-slate-400 inline-flex items-center gap-1.5">
                <Globe2 className="w-3.5 h-3.5 text-[#FFD700]" />
                Panel Version
              </span>
              <span className="font-mono text-white">{overview.panelVersion}</span>
            </div>

            <div className="flex items-center justify-between p-3 rounded-lg bg-[#0B0F19] border border-slate-800">
              <span className="text-slate-400 inline-flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-emerald-400" />
                Runtime & Uptime
              </span>
              <span className="font-mono text-slate-200">
                Node {overview.nodeRuntime} · {formatDuration(overview.uptimeSec)}
              </span>
            </div>

            <p className="text-[11px] text-slate-500 pt-1">{overview.engine.dockerInfo}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
