import React, { useCallback, useEffect, useState } from 'react';
import {
  Cloud,
  Eye,
  EyeOff,
  Globe,
  Info,
  RefreshCw,
  Save,
  Square,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { PanelSettingsData } from '../types';
import { useToast } from './ToastProvider';

interface AdminSettingsSectionProps {
  token: string;
}

export function AdminSettingsSection({ token }: AdminSettingsSectionProps) {
  const { notify } = useToast();
  const [settings, setSettings] = useState<PanelSettingsData | null>(null);
  const [panelDomain, setPanelDomain] = useState('');
  const [cfToken, setCfToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [initialized, setInitialized] = useState(false);

  const loadSettings = useCallback(
    async (silent = false) => {
      try {
        const res = await apiRequest<{ settings: PanelSettingsData }>('/api/admin/settings', {
          token,
        });
        setSettings(res.settings);
        if (!initialized) {
          setPanelDomain(res.settings.panel_domain || '');
          setInitialized(true);
        }
      } catch (err: unknown) {
        if (!silent) {
          notify(err instanceof Error ? err.message : 'Unable to load panel settings.', 'error');
        }
      }
    },
    [token, notify, initialized]
  );

  useEffect(() => {
    loadSettings();
    const timer = window.setInterval(() => loadSettings(true), 4000);
    return () => window.clearInterval(timer);
  }, [loadSettings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        panel_domain: panelDomain.trim(),
      };
      if (cfToken.trim()) {
        body.cloudflared_token = cfToken.trim();
      }
      const res = await apiRequest<{ settings: PanelSettingsData }>('/api/admin/settings', {
        method: 'PATCH',
        token,
        body,
      });
      setSettings(res.settings);
      setCfToken('');
      notify('Panel Cloudflared settings saved.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save panel settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleClearToken = async () => {
    setBusyAction(true);
    try {
      const res = await apiRequest<{ settings: PanelSettingsData }>('/api/admin/settings', {
        method: 'PATCH',
        token,
        body: { clear_cloudflared_token: true },
      });
      setSettings(res.settings);
      setCfToken('');
      notify('Removed Panel Cloudflared token and stopped tunnel.', 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to remove token.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleTunnelAction = async (action: 'restart' | 'stop') => {
    setBusyAction(true);
    try {
      const res = await apiRequest<{ settings: PanelSettingsData }>(
        `/api/admin/settings/cloudflared/${action}`,
        { method: 'POST', token }
      );
      setSettings(res.settings);
      notify(
        action === 'restart'
          ? 'Restarting Panel Cloudflared tunnel...'
          : 'Stopped Panel Cloudflared tunnel.',
        'info'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Action failed.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const cf = settings?.cloudflared;
  const isActive = Boolean(cf?.active);

  return (
    <div className="space-y-6">
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-800/80 pb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <Cloud className="w-5 h-5 text-[#FFD700]" />
              <h2 className="font-display text-lg font-semibold text-white">
                Panel Cloudflared Tunnel &amp; Custom Domain
              </h2>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Expose TigerCloud Panel securely on your own custom domain (e.g.{' '}
              <code className="font-mono text-[#00F0FF]">panel.tigercloud.in</code>) via Cloudflare
              Zero Trust without opening ports 80 or 443 on your VPS firewall.
            </p>
          </div>

          <span
            data-testid="panel-cf-status-badge"
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-mono font-semibold border self-start sm:self-auto ${
              isActive
                ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                : cf?.status === 'starting'
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-slate-800/80 border-slate-700 text-slate-400'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                isActive
                  ? 'bg-emerald-400 animate-pulse'
                  : cf?.status === 'starting'
                    ? 'bg-amber-400 animate-pulse'
                    : 'bg-slate-500'
              }`}
            />
            Cloudflared Tunnel: {isActive ? 'Active' : 'Inactive'}
          </span>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="panel-domain"
                className="flex items-center gap-1.5 text-xs font-medium text-slate-300 mb-1.5"
              >
                <Globe className="w-3.5 h-3.5 text-[#00F0FF]" />
                Panel Custom Domain (Optional)
              </label>
              <input
                id="panel-domain"
                type="text"
                placeholder="panel.tigercloud.in"
                value={panelDomain}
                onChange={(e) => setPanelDomain(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-[#0B0F19] border border-slate-700 font-mono text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#00F0FF]"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                In Cloudflare Zero Trust &rarr; Tunnels &rarr; Public Hostname, route this domain to{' '}
                <code className="font-mono text-slate-300">http://127.0.0.1:3000</code>.
              </p>
            </div>

            <div>
              <label
                htmlFor="panel-cf-token"
                className="flex items-center gap-1.5 text-xs font-medium text-slate-300 mb-1.5"
              >
                <Cloud className="w-3.5 h-3.5 text-[#FFD700]" />
                Panel Cloudflared Tunnel Token
              </label>
              <div className="relative">
                <input
                  id="panel-cf-token"
                  type={showToken ? 'text' : 'password'}
                  autoComplete="off"
                  placeholder={
                    settings?.has_cloudflared_token
                      ? `Saved (${settings.cloudflared_token_preview}) — paste new token to update`
                      : 'eyJhIjoi... (Paste Cloudflare Tunnel Token)'
                  }
                  value={cfToken}
                  onChange={(e) => setCfToken(e.target.value)}
                  className="w-full pl-3 pr-10 py-2.5 rounded-lg bg-[#0B0F19] border border-slate-700 font-mono text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#FFD700]"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  aria-label={showToken ? 'Hide token' : 'Show token'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                >
                  {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Stored securely on the server and executed as{' '}
                <code className="font-mono text-slate-400">
                  cloudflared tunnel --no-autoupdate run --token &lt;TOKEN&gt;
                </code>
                .
              </p>
            </div>
          </div>

          <div className="rounded-lg bg-[#0B1222] border border-[#00F0FF]/25 p-3.5 flex items-start gap-2.5 text-xs text-slate-300 leading-relaxed">
            <Info className="w-4 h-4 text-[#00F0FF] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <strong>Zero-Port-Forward Panel Setup:</strong> Create a tunnel in{' '}
              <span className="text-white">Cloudflare One &rarr; Networks &rarr; Tunnels</span>,
              copy its token, paste it above, and add a Public Hostname pointing to{' '}
              <code className="font-mono text-[#00F0FF]">http://localhost:3000</code>. No firewall
              ports 80/443 or SSL certificates needed.
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save & Launch Tunnel'}
            </button>

            {settings?.has_cloudflared_token && (
              <>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => handleTunnelAction('restart')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs text-slate-200 hover:border-[#00F0FF] hover:text-[#00F0FF] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Restart Tunnel
                </button>
                <button
                  type="button"
                  disabled={busyAction || !isActive}
                  onClick={() => handleTunnelAction('stop')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-xs text-amber-300 hover:bg-amber-500/20 disabled:opacity-40 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  Stop
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={handleClearToken}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-red-500/10 border border-red-500/35 text-xs text-red-300 hover:bg-red-500/20 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove Token
                </button>
              </>
            )}
          </div>
        </form>

        {/* Runtime Status & Error/Log Box */}
        {cf && (cf.errorMessage || cf.logs.length > 0) && (
          <div className="space-y-2 pt-2 border-t border-slate-800/80">
            {cf.errorMessage && (
              <div className="px-3.5 py-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-xs text-amber-200">
                {cf.errorMessage}
              </div>
            )}
            {cf.logs.length > 0 && (
              <div className="rounded-lg bg-[#060911] border border-slate-800 p-3 max-h-44 overflow-y-auto font-mono text-[11px] text-slate-300 space-y-1">
                {cf.logs.slice(-20).map((line, i) => (
                  <div key={i} className="break-all">
                    {line}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
