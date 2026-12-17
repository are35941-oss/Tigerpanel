import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FolderCog,
  Loader2,
  Lock,
  Play,
  Puzzle,
  RefreshCw,
  Server,
  Sparkles,
  Terminal,
  XCircle,
} from 'lucide-react';
import { apiRequest, streamNdjsonPost } from '../lib/api';
import {
  AiBuildStreamEvent,
  AiPublicStatus,
  AiSmpBuildPlan,
  ServerItem,
  User,
} from '../types';
import { useToast } from './ToastProvider';

interface ServerAiBuilderTabProps {
  server: ServerItem;
  user: User;
  token: string;
  onServerUpdated: () => void;
  onSwitchToConsole: () => void;
}

interface BuildLogItem {
  id: string;
  status: 'running' | 'done' | 'warn' | 'error';
  message: string;
}

const SMP_PRESETS: Array<{ label: string; prompt: string }> = [
  {
    label: 'Lifesteal SMP',
    prompt:
      'Make a Paper 1.21.4 Lifesteal SMP with LifestealZ, EssentialsX, LuckPerms, ViaVersion, WorldGuard, and Spark with PvP enabled, Hard difficulty, and optimized server.properties.',
  },
  {
    label: 'Survival Economy',
    prompt:
      'Build a Purpur 1.21.4 Survival Economy SMP with EssentialsX, Vault, EconomyShopGUI, LuckPerms, SimpleClaimSystem, DecentHolograms, and balanced view-distance settings.',
  },
  {
    label: 'Bedwars / Minigames',
    prompt:
      'Configure a Paper 1.21.4 Bedwars and Minigames server with ScreamingBedWars, LuckPerms, ViaVersion, Multiverse-Core, WorldEdit, and optimized JVM startup flags.',
  },
  {
    label: 'Velocity Proxy',
    prompt:
      'Set up a Velocity 3.4.0-SNAPSHOT proxy network edge with ViaVersion, LuckPerms, modern forwarding settings, and optimized JVM flags.',
  },
];

export function ServerAiBuilderTab({
  server,
  user,
  token,
  onServerUpdated,
  onSwitchToConsole,
}: ServerAiBuilderTabProps) {
  const { notify } = useToast();
  const [aiStatus, setAiStatus] = useState<AiPublicStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  const [prompt, setPrompt] = useState(SMP_PRESETS[0].prompt);
  const [building, setBuilding] = useState(false);
  const [buildDone, setBuildDone] = useState(false);
  const [startingServer, setStartingServer] = useState(false);
  const [plan, setPlan] = useState<AiSmpBuildPlan | null>(null);
  const [logs, setLogs] = useState<BuildLogItem[]>([]);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [installedSummary, setInstalledSummary] = useState<{
    jarLabel: string;
    installedCount: number;
    skippedCount: number;
  } | null>(null);

  const loadAiStatus = async () => {
    try {
      const res = await apiRequest<AiPublicStatus>('/api/ai/status', { token });
      setAiStatus(res);
    } catch {
      setAiStatus({ enabled: false, configured: false, provider: 'gemini', model: '' });
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    loadAiStatus();
  }, [token]);

  const handleBuildSmp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPrompt = prompt.trim();
    if (cleanPrompt.length < 4) {
      notify('Enter a description for the SMP setup you want to build.', 'error');
      return;
    }

    setBuilding(true);
    setBuildDone(false);
    setBuildError(null);
    setPlan(null);
    setInstalledSummary(null);
    setLogs([
      {
        id: `init-${Date.now()}`,
        status: 'running',
        message: 'Connecting to AI SMP Builder...',
      },
    ]);

    try {
      await streamNdjsonPost<AiBuildStreamEvent>('/api/ai/build-smp', {
        token,
        body: {
          serverId: server.id,
          prompt: cleanPrompt,
        },
        onEvent: (ev) => {
          if (ev.type === 'plan') {
            setPlan(ev.plan);
            return;
          }
          if (ev.type === 'step') {
            setLogs((prev) => {
              const stepKey = ev.plugin ? `${ev.step}:${ev.plugin}` : ev.step;
              const existingIdx = prev.findIndex((item) => item.id === stepKey);
              const nextItem: BuildLogItem = {
                id: stepKey,
                status: ev.status,
                message: ev.message,
              };
              const withoutInit = prev.filter((item) => !item.id.startsWith('init-'));
              if (existingIdx >= 0) {
                return prev.map((item, idx) => (idx === existingIdx ? nextItem : item));
              }
              return [...withoutInit, nextItem];
            });
            return;
          }
          if (ev.type === 'error') {
            setBuildError(ev.message);
            setLogs((prev) => [
              ...prev.map((l) => (l.status === 'running' ? { ...l, status: 'error' as const } : l)),
              { id: `err-${Date.now()}`, status: 'error', message: ev.message },
            ]);
            notify(ev.message, 'error');
            return;
          }
          if (ev.type === 'done') {
            setPlan(ev.plan);
            setBuildDone(true);
            setInstalledSummary({
              jarLabel: ev.installedJar?.buildLabel || `${ev.plan.software} ${ev.plan.version}`,
              installedCount: ev.installedPlugins?.length ?? 0,
              skippedCount: ev.failedPlugins?.length ?? 0,
            });
            setLogs((prev) => [
              ...prev.map((l) => (l.status === 'running' ? { ...l, status: 'done' as const } : l)),
              { id: `done-${Date.now()}`, status: 'done', message: ev.message },
            ]);
            onServerUpdated();
            notify('AI SMP build completed cleanly.', 'success');
          }
        },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'AI SMP build failed.';
      setBuildError(msg);
      setLogs((prev) => [
        ...prev.map((l) => (l.status === 'running' ? { ...l, status: 'error' as const } : l)),
        { id: `err-${Date.now()}`, status: 'error', message: msg },
      ]);
      notify(msg, 'error');
    } finally {
      setBuilding(false);
    }
  };

  const handleStartServer = async () => {
    setStartingServer(true);
    try {
      await apiRequest(`/api/servers/${server.id}/power`, {
        method: 'POST',
        token,
        body: { signal: 'start' },
      });
      onServerUpdated();
      notify('Server start signal dispatched.', 'success');
      onSwitchToConsole();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to start server.', 'error');
    } finally {
      setStartingServer(false);
    }
  };

  if (loadingStatus) {
    return (
      <div className="rounded-xl bg-[#111827] border border-slate-800 p-6 space-y-4">
        <div className="h-6 w-56 rounded bg-slate-800 animate-pulse" />
        <div className="h-28 rounded-lg bg-slate-900/80 border border-slate-800 animate-pulse" />
      </div>
    );
  }

  if (!aiStatus?.enabled || !aiStatus?.configured) {
    return (
      <div className="rounded-xl bg-[#111827] border border-slate-800 p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
        <div className="flex items-start gap-4">
          <div className="w-11 h-11 rounded-xl bg-slate-900 border border-slate-700 flex items-center justify-center shrink-0 text-slate-400">
            <Lock className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-base font-bold text-white">AI SMP Builder Disabled</h2>
            <p className="text-sm text-slate-300">
              AI SMP Builder is disabled — Admin must configure an AI API Key in Admin -&gt; Settings -&gt; AI.
            </p>
            {(user.role === 'OWNER' || user.role === 'ADMIN') && (
              <p className="text-xs text-slate-400">
                As an Administrator, open <span className="text-[#00F0FF] font-medium">Admin &rarr; Settings &rarr; AI &amp; SMP Builder</span> to save and test your API key.
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={loadAiStatus}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 border border-slate-700 hover:border-[#00F0FF] text-xs font-semibold text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Recheck Status
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Prompt & Preset Card */}
      <form onSubmit={handleBuildSmp} className="rounded-xl bg-[#111827] border border-slate-800 p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 text-[#00F0FF] shrink-0" />
            <div>
              <h2 className="font-display text-base font-bold text-white">AI SMP Builder</h2>
              <p className="text-xs text-slate-400">
                Automatically installs server software, Modrinth/Hangar plugins, JVM flags, and server.properties from a prompt.
              </p>
            </div>
          </div>
          <span className="text-xs font-mono text-slate-400 bg-slate-900 border border-slate-800 px-2.5 py-1 rounded whitespace-nowrap">
            {aiStatus.provider === 'openai' ? 'OpenAI-Compatible' : 'Google Gemini'} · {aiStatus.model}
          </span>
        </div>

        {/* One-Click Presets */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-300">Quick Presets</div>
          <div className="flex flex-wrap gap-2">
            {SMP_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={building}
                onClick={() => setPrompt(preset.prompt)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0B0F19] border border-slate-700 hover:border-[#00F0FF] text-slate-200 transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Prompt Input */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-300">
            Describe Your Server / SMP Setup
          </label>
          <textarea
            rows={3}
            value={prompt}
            disabled={building}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Make a Paper 1.21.4 Lifesteal SMP with EssentialsX, LuckPerms, ViaVersion, and optimized server.properties"
            className="w-full px-3.5 py-2.5 rounded-lg text-sm bg-[#0B0F19] border border-slate-700 focus:border-[#00F0FF] focus:outline-none text-white placeholder:text-slate-500 disabled:opacity-60"
          />
          <p className="text-[11px] text-slate-500">
            Running this build will stop the server if online, replace <code className="font-mono text-slate-300">server.jar</code>, install plugins into <code className="font-mono text-slate-300">/plugins</code>, and update <code className="font-mono text-slate-300">server.properties</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-xs text-slate-400">
            Target server: <span className="text-slate-200 font-medium">{server.name}</span> · Port{' '}
            <span className="font-mono text-[#00F0FF] tabular-nums">{server.port}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {buildDone && !building && (
              <button
                type="button"
                disabled={startingServer || server.suspended}
                onClick={handleStartServer}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {startingServer ? 'Starting Server...' : 'Start Server'}
              </button>
            )}

            <button
              type="submit"
              disabled={building || prompt.trim().length < 4}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-bold bg-[#00F0FF] hover:bg-[#38F5FF] text-slate-950 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
            >
              {building ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {building ? 'Building SMP...' : 'Preview & Build SMP'}
            </button>
          </div>
        </div>
      </form>

      {/* Error Notice */}
      {buildError && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-4 text-xs text-rose-300 flex items-start gap-2.5">
          <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
          <div>{buildError}</div>
        </div>
      )}

      {/* Completion Summary */}
      {buildDone && installedSummary && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="text-xs text-emerald-200">
              <strong className="text-emerald-300">Build Ready:</strong> Installed{' '}
              <span className="font-mono">{installedSummary.jarLabel}</span> and{' '}
              <span className="font-mono tabular-nums">{installedSummary.installedCount}</span> plugin(s)
              {installedSummary.skippedCount > 0
                ? ` (${installedSummary.skippedCount} skipped — see log below)`
                : ''}
              .
            </div>
          </div>
          <button
            type="button"
            disabled={startingServer || server.suspended}
            onClick={handleStartServer}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {startingServer ? 'Starting...' : 'Start Server'}
          </button>
        </div>
      )}

      {/* Generated Plan Overview & Live Stream Log */}
      {(plan || logs.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Generated Build Plan */}
          {plan && (
            <div className="lg:col-span-7 rounded-xl bg-[#111827] border border-slate-800 p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <FolderCog className="w-4 h-4 text-[#00F0FF]" />
                  <h3 className="font-display text-sm font-bold text-white">Generated Build Plan</h3>
                </div>
                <span className="font-mono text-xs text-[#00F0FF] uppercase">
                  {plan.software} {plan.version}
                </span>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed">{plan.summary}</p>

              {/* Plugins */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                  <Puzzle className="w-3.5 h-3.5 text-[#00F0FF]" />
                  Plugins ({plan.plugins.length})
                </div>
                {plan.plugins.length === 0 ? (
                  <div className="text-xs text-slate-500">No plugins (Vanilla server)</div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {plan.plugins.map((pl) => (
                      <span
                        key={pl}
                        className="px-2.5 py-1 rounded text-xs font-mono bg-[#0B0F19] border border-slate-800 text-slate-200"
                      >
                        {pl}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Server Properties */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                  <Server className="w-3.5 h-3.5 text-[#00F0FF]" />
                  {plan.software === 'velocity' ? 'Proxy Settings' : 'server.properties'}
                </div>
                <div className="rounded-lg bg-[#0B0F19] border border-slate-800 divide-y divide-slate-800/70 max-h-52 overflow-y-auto">
                  {Object.entries(plan.serverProperties).map(([k, v]) => (
                    <div key={k} className="px-3 py-1.5 flex items-center justify-between gap-4 text-xs font-mono">
                      <span className="text-slate-400 truncate">{k}</span>
                      <span className="text-slate-100 tabular-nums truncate max-w-[260px]">{v}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Startup Flags */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                  <Cpu className="w-3.5 h-3.5 text-[#00F0FF]" />
                  JVM Startup Flags
                </div>
                <div className="rounded-lg bg-[#0B0F19] border border-slate-800 p-2.5 text-[11px] font-mono text-slate-300 break-all">
                  {plan.startupFlags}
                </div>
              </div>
            </div>
          )}

          {/* Live Execution Log */}
          <div className={`${plan ? 'lg:col-span-5' : 'lg:col-span-12'} rounded-xl bg-[#111827] border border-slate-800 p-5 space-y-3`}>
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              <Terminal className="w-4 h-4 text-[#00F0FF]" />
              <h3 className="font-display text-sm font-bold text-white">Live Provisioning Progress</h3>
            </div>
            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              {logs.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-lg bg-[#0B0F19] border border-slate-800/80 px-3 py-2 flex items-start gap-2.5 text-xs"
                >
                  {entry.status === 'running' ? (
                    <Loader2 className="w-3.5 h-3.5 text-[#00F0FF] animate-spin shrink-0 mt-0.5" />
                  ) : entry.status === 'done' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  ) : entry.status === 'warn' ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <span
                    className={
                      entry.status === 'error'
                        ? 'text-rose-300'
                        : entry.status === 'warn'
                          ? 'text-amber-200'
                          : 'text-slate-200'
                    }
                  >
                    {entry.message}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
