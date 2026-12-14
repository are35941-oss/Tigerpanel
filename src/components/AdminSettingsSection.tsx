import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Globe,
  Mail,
  RefreshCw,
  Save,
  Send,
  Settings,
  ShieldCheck,
  Sliders,
  Square,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { PanelSettingsData, ThemeId } from '../types';
import { TIGERCLOUD_THEMES } from './ThemeProvider';
import { useToast } from './ToastProvider';

interface AdminSettingsSectionProps {
  token: string;
  onSettingsUpdated?: () => void;
}

type SettingsTab = 'general' | 'mail' | 'advanced';

export function AdminSettingsSection({ token, onSettingsUpdated }: AdminSettingsSectionProps) {
  const { notify } = useToast();
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [settings, setSettings] = useState<PanelSettingsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // General
  const [panelName, setPanelName] = useState('TigerCloud Panel');
  const [panelLogoUrl, setPanelLogoUrl] = useState('');
  const [defaultTheme, setDefaultTheme] = useState<ThemeId>('cyber');
  const [registrationEnabled, setRegistrationEnabled] = useState(true);

  // Mail / SMTP
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState(587);
  const [smtpUsername, setSmtpUsername] = useState('');
  const [smtpPassword, setSmtpPassword] = useState('');
  const [smtpEncryption, setSmtpEncryption] = useState<'tls' | 'ssl' | 'none'>('tls');
  const [smtpFromAddress, setSmtpFromAddress] = useState('noreply@tigercloud.io');
  const [smtpFromName, setSmtpFromName] = useState('TigerCloud Panel');
  const [testingMail, setTestingMail] = useState(false);
  const [mailTestResult, setMailTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  // Advanced / Tunnels
  const [panelDomain, setPanelDomain] = useState('');
  const [defaultDaemonPort, setDefaultDaemonPort] = useState(1020);
  const [tunnelsEnabled, setTunnelsEnabled] = useState(true);
  const [cfTokenInput, setCfTokenInput] = useState('');
  const [tunnelBusy, setTunnelBusy] = useState(false);

  const hydrate = (s: PanelSettingsData) => {
    setSettings(s);
    setPanelName(s.panel_name || 'TigerCloud Panel');
    setPanelLogoUrl(s.panel_logo_url || '');
    setDefaultTheme(s.default_theme || 'cyber');
    setRegistrationEnabled(s.registration_enabled !== false);
    setSmtpHost(s.smtp_host || '');
    setSmtpPort(s.smtp_port || 587);
    setSmtpUsername(s.smtp_username || '');
    setSmtpEncryption(s.smtp_encryption || 'tls');
    setSmtpFromAddress(s.smtp_from_address || 'noreply@tigercloud.io');
    setSmtpFromName(s.smtp_from_name || 'TigerCloud Panel');
    setPanelDomain(s.panel_domain || '');
    setDefaultDaemonPort(s.default_daemon_port || 1020);
    setTunnelsEnabled(s.tunnels_enabled !== false);
  };

  const loadSettings = async () => {
    try {
      const res = await apiRequest<{ settings: PanelSettingsData }>('/api/admin/settings', { token });
      hydrate(res.settings);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to load settings.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, [token]);

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{ settings: PanelSettingsData }>('/api/admin/settings', {
        method: 'PATCH',
        token,
        body: {
          panel_name: panelName.trim(),
          panel_logo_url: panelLogoUrl.trim(),
          default_theme: defaultTheme,
          registration_enabled: registrationEnabled,
        },
      });
      hydrate(res.settings);
      onSettingsUpdated?.();
      notify('General panel settings saved.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to save general settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMail = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{ settings: PanelSettingsData }>('/api/admin/settings', {
        method: 'PATCH',
        token,
        body: {
          smtp_host: smtpHost.trim(),
          smtp_port: Number(smtpPort),
          smtp_username: smtpUsername.trim(),
          ...(smtpPassword ? { smtp_password: smtpPassword } : {}),
          smtp_encryption: smtpEncryption,
          smtp_from_address: smtpFromAddress.trim(),
          smtp_from_name: smtpFromName.trim(),
        },
      });
      hydrate(res.settings);
      setSmtpPassword('');
      notify('Mail / SMTP configuration saved.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to save SMTP settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestMail = async () => {
    setTestingMail(true);
    setMailTestResult(null);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/api/admin/settings/mail/test', {
        method: 'POST',
        token,
        body: {
          smtp_host: smtpHost.trim(),
          smtp_port: Number(smtpPort),
          smtp_encryption: smtpEncryption,
        },
      });
      setMailTestResult({ ok: true, text: res.message });
      notify('SMTP connectivity check passed!', 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'SMTP test failed.';
      setMailTestResult({ ok: false, text: msg });
      notify(msg, 'error');
    } finally {
      setTestingMail(false);
    }
  };

  const handleSaveAdvanced = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{ settings: PanelSettingsData }>('/api/admin/settings', {
        method: 'PATCH',
        token,
        body: {
          panel_domain: panelDomain.trim(),
          default_daemon_port: Number(defaultDaemonPort),
          tunnels_enabled: tunnelsEnabled,
          ...(cfTokenInput.trim() ? { cloudflared_token: cfTokenInput.trim() } : {}),
        },
      });
      hydrate(res.settings);
      setCfTokenInput('');
      notify('Advanced & Tunnel settings updated.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to save advanced settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRestartCf = async () => {
    setTunnelBusy(true);
    try {
      const res = await apiRequest<{ settings: PanelSettingsData }>('/api/admin/settings/cloudflared/restart', {
        method: 'POST',
        token,
      });
      hydrate(res.settings);
      notify('Cloudflared tunnel restarted.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to restart Cloudflared.', 'error');
    } finally {
      setTunnelBusy(false);
    }
  };

  const handleStopCf = async () => {
    setTunnelBusy(true);
    try {
      const res = await apiRequest<{ settings: PanelSettingsData }>('/api/admin/settings/cloudflared/stop', {
        method: 'POST',
        token,
      });
      hydrate(res.settings);
      notify('Cloudflared tunnel stopped.', 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to stop Cloudflared.', 'error');
    } finally {
      setTunnelBusy(false);
    }
  };

  const handleClearCfToken = async () => {
    setTunnelBusy(true);
    try {
      const res = await apiRequest<{ settings: PanelSettingsData }>('/api/admin/settings', {
        method: 'PATCH',
        token,
        body: { clear_cloudflared_token: true },
      });
      hydrate(res.settings);
      notify('Cloudflared tunnel token removed.', 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to remove token.', 'error');
    } finally {
      setTunnelBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="tc-card rounded-xl p-10 text-center text-sm" style={{ color: 'var(--tc-text-muted)' }}>
        Loading panel settings...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">Panel Settings</h1>
        <p className="text-sm mt-1" style={{ color: 'var(--tc-text-muted)' }}>
          Configure global branding, public registration rules, SMTP mail delivery, and Cloudflare / Playit tunnels.
        </p>
      </div>

      {/* 3-Tab Header */}
      <div className="flex flex-wrap gap-2 border-b pb-3" style={{ borderColor: 'var(--tc-border)' }}>
        {[
          { id: 'general' as SettingsTab, label: 'General', icon: Settings },
          { id: 'mail' as SettingsTab, label: 'Mail / SMTP', icon: Mail },
          { id: 'advanced' as SettingsTab, label: 'Advanced & Tunnels', icon: Sliders },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors border"
              style={{
                backgroundColor: active ? 'var(--tc-accent-soft)' : 'var(--tc-surface)',
                borderColor: active ? 'var(--tc-accent)' : 'var(--tc-border)',
                color: active ? 'var(--tc-accent)' : 'var(--tc-text-secondary)',
              }}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: GENERAL */}
      {activeTab === 'general' && (
        <form onSubmit={handleSaveGeneral} className="tc-card rounded-xl p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Panel Name
              </label>
              <input
                type="text"
                required
                value={panelName}
                onChange={(e) => setPanelName(e.target.value)}
                placeholder="TigerCloud Panel"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Panel Logo URL (Optional)
              </label>
              <input
                type="text"
                value={panelLogoUrl}
                onChange={(e) => setPanelLogoUrl(e.target.value)}
                placeholder="https://example.com/logo.png (leave blank for default)"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Default Theme for New Users
              </label>
              <select
                value={defaultTheme}
                onChange={(e) => setDefaultTheme(e.target.value as ThemeId)}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              >
                {TIGERCLOUD_THEMES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} — {t.subtitle}
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-xl p-4 tc-surface flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold">Public User Registration</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--tc-text-muted)' }}>
                  Allow new users to sign up at <code className="font-mono">/register</code>.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={registrationEnabled}
                onClick={() => setRegistrationEnabled((v) => !v)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  registrationEnabled ? 'bg-emerald-500' : 'bg-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    registrationEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          <div
            className="rounded-xl p-4 border flex items-center gap-3"
            style={{ backgroundColor: 'var(--tc-gold-soft)', borderColor: 'rgba(245, 158, 11, 0.3)' }}
          >
            <ShieldCheck className="w-5 h-5 shrink-0" style={{ color: 'var(--tc-gold)' }} />
            <div className="text-xs leading-relaxed">
              <strong style={{ color: 'var(--tc-gold)' }}>Auto-Owner on 1st User Active:</strong> Whenever the database has 0 users, the very first registered account is always promoted to{' '}
              <strong>OWNER</strong> automatically regardless of the public registration toggle.
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="tc-btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs whitespace-nowrap disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save General Settings'}
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: MAIL / SMTP */}
      {activeTab === 'mail' && (
        <form onSubmit={handleSaveMail} className="tc-card rounded-xl p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                SMTP Host
              </label>
              <input
                type="text"
                value={smtpHost}
                onChange={(e) => setSmtpHost(e.target.value)}
                placeholder="smtp.gmail.com or smtp.resend.com"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                SMTP Port
              </label>
              <input
                type="number"
                min={1}
                max={65535}
                value={smtpPort}
                onChange={(e) => setSmtpPort(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                SMTP Username
              </label>
              <input
                type="text"
                value={smtpUsername}
                onChange={(e) => setSmtpUsername(e.target.value)}
                placeholder="apikey or user@domain.com"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                SMTP Password {settings?.has_smtp_password ? '(Stored — leave blank to keep)' : ''}
              </label>
              <input
                type="password"
                value={smtpPassword}
                onChange={(e) => setSmtpPassword(e.target.value)}
                placeholder={settings?.has_smtp_password ? '••••••••••••' : 'Enter SMTP password'}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Encryption
              </label>
              <select
                value={smtpEncryption}
                onChange={(e) => setSmtpEncryption(e.target.value as 'tls' | 'ssl' | 'none')}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              >
                <option value="tls">STARTTLS (Port 587 — Recommended)</option>
                <option value="ssl">SSL / TLS (Port 465)</option>
                <option value="none">None (Plain SMTP)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Mail From Address
              </label>
              <input
                type="email"
                value={smtpFromAddress}
                onChange={(e) => setSmtpFromAddress(e.target.value)}
                placeholder="noreply@tigercloud.io"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                Mail From Name
              </label>
              <input
                type="text"
                value={smtpFromName}
                onChange={(e) => setSmtpFromName(e.target.value)}
                placeholder="TigerCloud Panel"
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              />
            </div>
          </div>

          {mailTestResult && (
            <div
              className={`rounded-lg p-3.5 text-xs border ${
                mailTestResult.ok
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
              }`}
            >
              {mailTestResult.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={handleTestMail}
              disabled={testingMail || !smtpHost.trim()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-bold tc-surface whitespace-nowrap disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" style={{ color: 'var(--tc-accent)' }} />
              {testingMail ? 'Testing SMTP Connection...' : 'Send Test Email'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="tc-btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs whitespace-nowrap disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save Mail Settings'}
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: ADVANCED / TUNNELS */}
      {activeTab === 'advanced' && (
        <div className="space-y-5">
          <form onSubmit={handleSaveAdvanced} className="tc-card rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--tc-border)' }}>
              <div className="flex items-center gap-2">
                <Cloud className="w-4 h-4" style={{ color: 'var(--tc-accent)' }} />
                <h2 className="font-display text-base font-bold">Global Cloudflared Tunnel & Daemon Defaults</h2>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold border ${
                  settings?.cloudflared.active
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                    : 'tc-surface'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Cloudflared: {settings?.cloudflared.status ?? 'inactive'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  Panel Custom Domain
                </label>
                <div className="relative">
                  <Globe className="w-4 h-4 absolute left-3 top-3 opacity-50" />
                  <input
                    type="text"
                    value={panelDomain}
                    onChange={(e) => setPanelDomain(e.target.value)}
                    placeholder="panel.tigercloud.in"
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  Default Node Daemon Port
                </label>
                <input
                  type="number"
                  min={1020}
                  max={65535}
                  value={defaultDaemonPort}
                  onChange={(e) => setDefaultDaemonPort(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  Global Cloudflared Tunnel Token{' '}
                  {settings?.has_cloudflared_token && (
                    <span className="font-mono text-emerald-400 ml-1">
                      (Active: {settings.cloudflared_token_preview})
                    </span>
                  )}
                </label>
                <input
                  type="password"
                  value={cfTokenInput}
                  onChange={(e) => setCfTokenInput(e.target.value)}
                  placeholder="Paste Cloudflare Zero Trust Tunnel token (maps your panel domain to localhost:3000)"
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
                />
              </div>

              <div className="md:col-span-2 rounded-xl p-4 tc-surface flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold">Enable Playit.gg & Pinggy.io Server Tunnels</div>
                  <div className="text-xs mt-0.5" style={{ color: 'var(--tc-text-muted)' }}>
                    Allow server owners to start zero-port-forward public tunnels directly from the Server Tunnels tab.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={tunnelsEnabled}
                  onClick={() => setTunnelsEnabled((v) => !v)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    tunnelsEnabled ? 'bg-emerald-500' : 'bg-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      tunnelsEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex flex-wrap items-center gap-2">
                {settings?.has_cloudflared_token && (
                  <>
                    <button
                      type="button"
                      disabled={tunnelBusy}
                      onClick={handleRestartCf}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold tc-surface whitespace-nowrap"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Restart Tunnel
                    </button>
                    <button
                      type="button"
                      disabled={tunnelBusy}
                      onClick={handleStopCf}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold tc-surface whitespace-nowrap"
                    >
                      <Square className="w-3.5 h-3.5" />
                      Stop
                    </button>
                    <button
                      type="button"
                      disabled={tunnelBusy}
                      onClick={handleClearCfToken}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-rose-500/15 text-rose-400 border border-rose-500/30 whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear Token
                    </button>
                  </>
                )}
              </div>
              <button
                type="submit"
                disabled={saving}
                className="tc-btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs whitespace-nowrap disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Saving...' : 'Save Advanced Settings'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
