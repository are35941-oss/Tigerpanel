import React from 'react';
import {
  Activity,
  Box,
  CheckCircle2,
  Cpu,
  Database,
  FolderSymlink,
  HardDrive,
  KeyRound,
  MapPin,
  Plus,
  Server,
  Settings,
  Users,
} from 'lucide-react';
import { AdminOverview } from '../types';

export type AdminSectionTab =
  | 'overview'
  | 'settings'
  | 'api'
  | 'databases'
  | 'locations'
  | 'nodes'
  | 'servers'
  | 'users'
  | 'mounts'
  | 'nests';

interface AdminOverviewSectionProps {
  overview: AdminOverview | null;
  onNavigateTab: (tab: AdminSectionTab) => void;
}

function fmtGb(mb: number): string {
  return `${(mb / 1024).toFixed(1)} GB`;
}

function fmtUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m ${sec % 60}s`;
}

export function AdminOverviewSection({ overview, onNavigateTab }: AdminOverviewSectionProps) {
  const ramPct =
    overview && overview.totalRamMb > 0
      ? Math.min(100, Math.round((overview.allocatedRamMb / overview.totalRamMb) * 100))
      : 0;
  const diskPct =
    overview && overview.totalDiskMb > 0
      ? Math.min(100, Math.round((overview.allocatedDiskMb / overview.totalDiskMb) * 100))
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Administrative Overview</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--tc-text-muted)' }}>
            System version, live node cluster capacity, and quick infrastructure shortcuts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigateTab('nodes')}
            className="tc-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Node
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('servers')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold tc-surface whitespace-nowrap"
          >
            <Server className="w-3.5 h-3.5" style={{ color: 'var(--tc-accent)' }} />
            Deploy Server
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('settings')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold tc-surface whitespace-nowrap"
          >
            <Settings className="w-3.5 h-3.5" style={{ color: 'var(--tc-accent)' }} />
            Settings
          </button>
        </div>
      </div>

      {/* Pterodactyl-style Version & Update Checker Card */}
      <div className="tc-card rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div
            className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border"
            style={{ backgroundColor: 'var(--tc-accent-soft)', borderColor: 'var(--tc-accent-border)' }}
          >
            <CheckCircle2 className="w-5 h-5" style={{ color: 'var(--tc-accent)' }} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base font-bold">
                {overview?.panelVersion ?? 'TigerCloud Panel v1.0.0'}
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                Up to Date
              </span>
            </div>
            <p className="text-xs mt-1" style={{ color: 'var(--tc-text-muted)' }}>
              You are running the latest production build of TigerCloud Panel · Node.js{' '}
              <span className="font-mono">{overview?.nodeRuntime ?? 'v20+'}</span> · Panel Uptime{' '}
              <span className="font-mono tabular-nums">{fmtUptime(overview?.uptimeSec ?? 0)}</span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono shrink-0">
          <span className="px-3 py-1.5 rounded-lg tc-surface">
            Engine: {overview?.engine.mode?.toUpperCase() ?? 'DAEMON'}
          </span>
          <span className="px-3 py-1.5 rounded-lg tc-surface">
            Connected Daemons: {overview?.onlineNodes ?? 0}
          </span>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab('nodes')}
          className="tc-card rounded-xl p-5 text-left transition-all hover:opacity-95"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--tc-text-muted)' }}>
              Nodes Online
            </span>
            <Activity className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="font-display text-2xl font-bold tabular-nums">
            {overview?.onlineNodes ?? 0}{' '}
            <span className="text-sm font-normal" style={{ color: 'var(--tc-text-muted)' }}>
              / {overview?.nodesCount ?? 0}
            </span>
          </div>
          <div className="text-xs mt-1" style={{ color: 'var(--tc-text-muted)' }}>
            Live Daemon heartbeats (Port 1020+)
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('servers')}
          className="tc-card rounded-xl p-5 text-left transition-all hover:opacity-95"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--tc-text-muted)' }}>
              Total Servers
            </span>
            <Server className="w-4 h-4" style={{ color: 'var(--tc-accent)' }} />
          </div>
          <div className="font-display text-2xl font-bold tabular-nums">
            {overview?.serversCount ?? 0}
          </div>
          <div className="text-xs mt-1" style={{ color: 'var(--tc-text-muted)' }}>
            {overview?.onlineServers ?? 0} online · {overview?.suspendedServers ?? 0} suspended
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('users')}
          className="tc-card rounded-xl p-5 text-left transition-all hover:opacity-95"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--tc-text-muted)' }}>
              Registered Users
            </span>
            <Users className="w-4 h-4" style={{ color: 'var(--tc-gold)' }} />
          </div>
          <div className="font-display text-2xl font-bold tabular-nums">
            {overview?.usersCount ?? 0}
          </div>
          <div className="text-xs mt-1" style={{ color: 'var(--tc-text-muted)' }}>
            First-user OWNER RBAC active
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('nests')}
          className="tc-card rounded-xl p-5 text-left transition-all hover:opacity-95"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--tc-text-muted)' }}>
              Nests & Eggs
            </span>
            <Box className="w-4 h-4" style={{ color: 'var(--tc-accent-2)' }} />
          </div>
          <div className="font-display text-2xl font-bold tabular-nums">
            {overview?.eggsCount ?? 0}{' '}
            <span className="text-sm font-normal" style={{ color: 'var(--tc-text-muted)' }}>
              Eggs
            </span>
          </div>
          <div className="text-xs mt-1" style={{ color: 'var(--tc-text-muted)' }}>
            Across {overview?.nestsCount ?? 0} runtime nests
          </div>
        </button>
      </div>

      {/* Allocated RAM & Disk Capacity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="tc-card rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Cpu className="w-4 h-4" style={{ color: 'var(--tc-accent)' }} />
              Cluster Memory Allocated
            </div>
            <span className="font-mono text-xs tabular-nums" style={{ color: 'var(--tc-text-secondary)' }}>
              {fmtGb(overview?.allocatedRamMb ?? 0)} / {fmtGb(overview?.totalRamMb ?? 0)} ({ramPct}%)
            </span>
          </div>
          <div className="h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--tc-surface)' }}>
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${ramPct}%`, backgroundColor: 'var(--tc-accent)' }}
            />
          </div>
        </div>

        <div className="tc-card rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <HardDrive className="w-4 h-4" style={{ color: 'var(--tc-accent-2)' }} />
              Cluster Disk Allocated
            </div>
            <span className="font-mono text-xs tabular-nums" style={{ color: 'var(--tc-text-secondary)' }}>
              {fmtGb(overview?.allocatedDiskMb ?? 0)} / {fmtGb(overview?.totalDiskMb ?? 0)} ({diskPct}%)
            </span>
          </div>
          <div className="h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--tc-surface)' }}>
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${diskPct}%`, backgroundColor: 'var(--tc-accent-2)' }}
            />
          </div>
        </div>
      </div>

      {/* Quick Admin Modules */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { tab: 'api' as AdminSectionTab, icon: KeyRound, label: 'Application API', value: `${overview?.apiKeysCount ?? 0} keys` },
          { tab: 'databases' as AdminSectionTab, icon: Database, label: 'Database Hosts', value: `${overview?.databaseHostsCount ?? 0} hosts` },
          { tab: 'locations' as AdminSectionTab, icon: MapPin, label: 'Locations', value: `${overview?.locationsCount ?? 0} regions` },
          { tab: 'mounts' as AdminSectionTab, icon: FolderSymlink, label: 'Shared Mounts', value: `${overview?.mountsCount ?? 0} mounts` },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.tab}
              type="button"
              onClick={() => onNavigateTab(item.tab)}
              className="tc-card rounded-xl p-4 flex items-center gap-3 text-left transition-all hover:opacity-90"
            >
              <div
                className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--tc-surface)' }}
              >
                <Icon className="w-4 h-4" style={{ color: 'var(--tc-accent)' }} />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold truncate">{item.label}</div>
                <div className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--tc-text-muted)' }}>
                  {item.value}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
