import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Lock,
  Mail,
  Palette,
  Plus,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ApiKeyItem, User } from '../types';
import { RoleBadge } from './BrandMark';
import { useTheme } from './ThemeProvider';
import { useToast } from './ToastProvider';

interface AccountSettingsViewProps {
  token: string;
  user: User;
  onUserUpdated: (user: User) => void;
}

export function AccountSettingsView({ token, user, onUserUpdated }: AccountSettingsViewProps) {
  const { notify } = useToast();
  const { theme, themes, setTheme } = useTheme();

  // Email update
  const [newEmail, setNewEmail] = useState(user.email);
  const [emailPassword, setEmailPassword] = useState('');
  const [savingEmail, setSavingEmail] = useState(false);

  // Password update
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  // 2FA state
  const [setupData, setSetupData] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [totpVerifyCode, setTotpVerifyCode] = useState('');
  const [disablePassword, setDisablePassword] = useState('');
  const [busy2fa, setBusy2fa] = useState(false);

  // API Keys state
  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [loadingKeys, setLoadingKeys] = useState(true);
  const [keyDescription, setKeyDescription] = useState('');
  const [keyAllowedIps, setKeyAllowedIps] = useState('');
  const [creatingKey, setCreatingKey] = useState(false);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  const loadApiKeys = useCallback(async () => {
    try {
      const res = await apiRequest<{ keys: ApiKeyItem[] }>('/api/account/api-keys', { token });
      setKeys(res.keys);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to load API keys.', 'error');
    } finally {
      setLoadingKeys(false);
    }
  }, [token, notify]);

  useEffect(() => {
    loadApiKeys();
  }, [loadApiKeys]);

  const handleUpdateEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEmail(true);
    try {
      const res = await apiRequest<{ user: User }>('/api/account/email', {
        method: 'PATCH',
        token,
        body: { email: newEmail, current_password: emailPassword },
      });
      onUserUpdated(res.user);
      setEmailPassword('');
      notify('Account email updated.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to update email.', 'error');
    } finally {
      setSavingEmail(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      notify('New passwords do not match.', 'error');
      return;
    }
    setSavingPassword(true);
    try {
      await apiRequest('/api/account/password', {
        method: 'PATCH',
        token,
        body: { current_password: currentPassword, new_password: newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      notify('Password updated successfully.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to update password.', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleStart2FA = async () => {
    setBusy2fa(true);
    try {
      const res = await apiRequest<{ secret: string; qrDataUrl: string }>('/api/account/2fa/setup', {
        method: 'POST',
        token,
      });
      setSetupData(res);
      setTotpVerifyCode('');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to generate 2FA secret.', 'error');
    } finally {
      setBusy2fa(false);
    }
  };

  const handleEnable2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy2fa(true);
    try {
      const res = await apiRequest<{ user: User; message: string }>('/api/account/2fa/enable', {
        method: 'POST',
        token,
        body: { code: totpVerifyCode },
      });
      onUserUpdated(res.user);
      setSetupData(null);
      setTotpVerifyCode('');
      notify(res.message, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Invalid 2FA code.', 'error');
    } finally {
      setBusy2fa(false);
    }
  };

  const handleDisable2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy2fa(true);
    try {
      const res = await apiRequest<{ user: User; message: string }>('/api/account/2fa/disable', {
        method: 'POST',
        token,
        body: { password: disablePassword },
      });
      onUserUpdated(res.user);
      setDisablePassword('');
      notify(res.message, 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to disable 2FA.', 'error');
    } finally {
      setBusy2fa(false);
    }
  };

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingKey(true);
    try {
      const res = await apiRequest<{ apiKey: ApiKeyItem; plainTextToken: string }>('/api/account/api-keys', {
        method: 'POST',
        token,
        body: { description: keyDescription, allowed_ips: keyAllowedIps },
      });
      setFreshToken(res.plainTextToken);
      setKeyDescription('');
      setKeyAllowedIps('');
      await loadApiKeys();
      notify('Client API key generated. Copy it now—it will not be shown again.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to create API key.', 'error');
    } finally {
      setCreatingKey(false);
    }
  };

  const handleRevokeKey = async (keyId: number) => {
    try {
      await apiRequest(`/api/account/api-keys/${keyId}`, { method: 'DELETE', token });
      setKeys((prev) => prev.filter((k) => k.id !== keyId));
      notify('API key revoked.', 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to revoke API key.', 'error');
    }
  };

  const handleCopyToken = async () => {
    if (!freshToken) return;
    try {
      await navigator.clipboard.writeText(freshToken);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-2xl font-bold text-white tracking-tight">
              Account & Security
            </h1>
            <RoleBadge role={user.role} isOwner={user.is_owner} />
          </div>
          <p className="text-sm text-slate-400 mt-1">
            Manage panel appearance, credentials, TOTP two-factor authentication, and personal Client API keys.
          </p>
        </div>
      </div>

      {/* 1-Click 5-Theme Switcher Card */}
      <section className="tc-card rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b pb-3" style={{ borderColor: 'var(--tc-border)' }}>
          <div className="flex items-center gap-2.5">
            <Palette className="w-4 h-4" style={{ color: 'var(--tc-accent)' }} aria-hidden="true" />
            <h2 className="font-display text-base font-semibold">Interface Theme Palette</h2>
          </div>
          <span className="text-xs" style={{ color: 'var(--tc-text-muted)' }}>
            Switches live without reload & syncs to your account profile
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {themes.map((t) => {
            const active = theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTheme(t.id, token);
                  onUserUpdated({ ...user, theme: t.id });
                  notify(`Switched theme to ${t.name}.`, 'success');
                }}
                className="group text-left rounded-xl p-3.5 transition-all border"
                style={{
                  backgroundColor: active ? 'var(--tc-accent-soft)' : 'var(--tc-surface)',
                  borderColor: active ? 'var(--tc-accent)' : 'var(--tc-border)',
                }}
              >
                <div
                  className="h-12 rounded-lg p-2 mb-3 flex items-end justify-between border"
                  style={{ backgroundColor: t.swatches[0], borderColor: 'rgba(148,163,184,0.22)' }}
                >
                  <div className="flex items-center gap-1.5">
                    <span className="h-4 w-7 rounded" style={{ backgroundColor: t.swatches[1] }} />
                    <span className="h-4 w-4 rounded-full" style={{ backgroundColor: t.swatches[2] }} />
                  </div>
                  {active && (
                    <span
                      className="inline-flex h-5 w-5 items-center justify-center rounded-full"
                      style={{ backgroundColor: t.swatches[2], color: t.isDark ? '#050810' : '#FFFFFF' }}
                    >
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </div>
                <div className="text-xs font-bold leading-snug" style={{ color: 'var(--tc-text)' }}>
                  {t.name}
                </div>
                <div className="text-[11px] mt-0.5 leading-snug" style={{ color: 'var(--tc-text-muted)' }}>
                  {t.subtitle}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Email + Password row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleUpdateEmail}
          className="bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2.5 border-b border-slate-800/80 pb-3">
            <Mail className="w-4 h-4 text-[#00F0FF]" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-white">Update Email Address</h2>
          </div>

          <div>
            <label htmlFor="acc-email" className="block text-xs font-medium text-slate-300 mb-1.5">
              Email Address
            </label>
            <input
              id="acc-email"
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[#0B0F19] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          <div>
            <label htmlFor="acc-email-pw" className="block text-xs font-medium text-slate-300 mb-1.5">
              Confirm Current Password
            </label>
            <input
              id="acc-email-pw"
              type="password"
              required
              value={emailPassword}
              onChange={(e) => setEmailPassword(e.target.value)}
              placeholder="Enter current password"
              className="w-full px-3.5 py-2.5 bg-[#0B0F19] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          <button
            type="submit"
            disabled={savingEmail}
            className="px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-sm font-semibold hover:bg-[#38F5FF] transition-colors disabled:opacity-60 cursor-pointer"
          >
            {savingEmail ? 'Updating...' : 'Update Email'}
          </button>
        </form>

        <form
          onSubmit={handleUpdatePassword}
          className="bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2.5 border-b border-slate-800/80 pb-3">
            <Lock className="w-4 h-4 text-[#00F0FF]" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-white">Change Password</h2>
          </div>

          <div>
            <label htmlFor="acc-cur-pw" className="block text-xs font-medium text-slate-300 mb-1.5">
              Current Password
            </label>
            <input
              id="acc-cur-pw"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[#0B0F19] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="acc-new-pw" className="block text-xs font-medium text-slate-300 mb-1.5">
                New Password
              </label>
              <input
                id="acc-new-pw"
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[#0B0F19] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
              />
            </div>
            <div>
              <label htmlFor="acc-conf-pw" className="block text-xs font-medium text-slate-300 mb-1.5">
                Confirm New Password
              </label>
              <input
                id="acc-conf-pw"
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[#0B0F19] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingPassword}
            className="px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-sm font-semibold hover:bg-[#38F5FF] transition-colors disabled:opacity-60 cursor-pointer"
          >
            {savingPassword ? 'Saving...' : 'Update Password'}
          </button>
        </form>
      </div>

      {/* Two-Factor Authentication */}
      <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-800/80 pb-4">
          <div className="flex items-center gap-2.5">
            {user.totp_enabled ? (
              <ShieldCheck className="w-5 h-5 text-emerald-400" aria-hidden="true" />
            ) : (
              <ShieldAlert className="w-5 h-5 text-amber-400" aria-hidden="true" />
            )}
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Two-Factor Authentication (TOTP)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Protect your panel account with Google Authenticator, Authy, or 1Password.
              </p>
            </div>
          </div>
          <span
            className={`text-xs font-semibold px-2.5 py-1 rounded border self-start sm:self-auto ${
              user.totp_enabled
                ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                : 'bg-slate-800 border-slate-700 text-slate-400'
            }`}
          >
            {user.totp_enabled ? '2FA Active' : 'Not Configured'}
          </span>
        </div>

        {!user.totp_enabled && !setupData && (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <p className="text-sm text-slate-300 max-w-xl">
              Once enabled, signing in requires both your password and a rotating 6-digit TOTP code.
            </p>
            <button
              type="button"
              disabled={busy2fa}
              onClick={handleStart2FA}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#00F0FF] text-[#050A14] text-sm font-semibold hover:bg-[#38F5FF] transition-colors shrink-0 cursor-pointer"
            >
              <QrCode className="w-4 h-4" aria-hidden="true" />
              {busy2fa ? 'Generating...' : 'Configure Two-Factor'}
            </button>
          </div>
        )}

        {!user.totp_enabled && setupData && (
          <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-6 items-start">
            <div className="bg-white p-3 rounded-xl inline-block justify-self-start">
              <img
                src={setupData.qrDataUrl}
                alt="Scan this QR code with your authenticator app"
                className="w-44 h-44 block"
              />
            </div>
            <form onSubmit={handleEnable2FA} className="space-y-4">
              <div>
                <p className="text-sm text-slate-200 font-medium">
                  1. Scan the QR code or enter this Base32 secret manually:
                </p>
                <div className="mt-2 px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 font-mono text-xs text-[#00F0FF] break-all">
                  {setupData.secret}
                </div>
              </div>
              <div>
                <label htmlFor="totp-enable-code" className="block text-xs font-medium text-slate-300 mb-1.5">
                  2. Enter the 6-digit verification code from your app
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    id="totp-enable-code"
                    type="text"
                    inputMode="numeric"
                    required
                    maxLength={8}
                    placeholder="000000"
                    value={totpVerifyCode}
                    onChange={(e) => setTotpVerifyCode(e.target.value)}
                    className="w-44 px-3.5 py-2 bg-[#0B0F19] border border-slate-800 rounded-lg font-mono text-sm tracking-[0.2em] text-slate-100 focus:outline-none focus:border-[#00F0FF]"
                  />
                  <button
                    type="submit"
                    disabled={busy2fa}
                    className="px-4 py-2 rounded-lg bg-emerald-500 text-[#050A14] text-sm font-semibold hover:bg-emerald-400 transition-colors cursor-pointer"
                  >
                    Verify & Enable 2FA
                  </button>
                  <button
                    type="button"
                    onClick={() => setSetupData(null)}
                    className="px-3 py-2 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}

        {user.totp_enabled && (
          <form onSubmit={handleDisable2FA} className="flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="flex-1 max-w-sm">
              <label htmlFor="totp-disable-pw" className="block text-xs font-medium text-slate-300 mb-1.5">
                Confirm password to disable 2FA
              </label>
              <input
                id="totp-disable-pw"
                type="password"
                required
                value={disablePassword}
                onChange={(e) => setDisablePassword(e.target.value)}
                placeholder="Current password"
                className="w-full px-3.5 py-2 bg-[#0B0F19] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-red-400"
              />
            </div>
            <button
              type="submit"
              disabled={busy2fa}
              className="px-4 py-2 rounded-lg bg-red-500/15 border border-red-500/35 text-red-300 text-sm font-semibold hover:bg-red-500/25 transition-colors cursor-pointer"
            >
              Disable 2FA
            </button>
          </form>
        )}
      </section>

      {/* Client API Keys */}
      <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-5">
        <div className="flex items-center gap-2.5 border-b border-slate-800/80 pb-4">
          <KeyRound className="w-5 h-5 text-[#00F0FF]" aria-hidden="true" />
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Client API Keys (ptlc_)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Authenticate Discord bots, CI pipelines, and automation scripts using Bearer ptlc_... headers.
            </p>
          </div>
        </div>

        {freshToken && (
          <div className="p-4 rounded-lg bg-[#00F0FF]/[0.07] border border-[#00F0FF]/35 space-y-2">
            <div className="text-xs font-semibold text-[#00F0FF]">
              Save this API key now — it is hashed with SHA-256 and will never be displayed again:
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <code className="flex-1 px-3 py-2 rounded bg-[#0B0F19] border border-slate-800 font-mono text-xs text-white break-all">
                {freshToken}
              </code>
              <button
                type="button"
                onClick={handleCopyToken}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] cursor-pointer shrink-0"
              >
                {copiedToken ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedToken ? 'Copied' : 'Copy Token'}
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleCreateApiKey} className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-3 items-end">
          <div>
            <label htmlFor="apikey-desc" className="block text-xs font-medium text-slate-300 mb-1.5">
              Description
            </label>
            <input
              id="apikey-desc"
              type="text"
              required
              minLength={2}
              maxLength={80}
              placeholder="e.g. Discord VPS Bot"
              value={keyDescription}
              onChange={(e) => setKeyDescription(e.target.value)}
              className="w-full px-3.5 py-2 bg-[#0B0F19] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
            />
          </div>
          <div>
            <label htmlFor="apikey-ips" className="block text-xs font-medium text-slate-300 mb-1.5">
              Allowed IPs (optional, comma-separated)
            </label>
            <input
              id="apikey-ips"
              type="text"
              placeholder="Leave blank for any IP"
              value={keyAllowedIps}
              onChange={(e) => setKeyAllowedIps(e.target.value)}
              className="w-full px-3.5 py-2 bg-[#0B0F19] border border-slate-800 rounded-lg text-sm font-mono text-slate-100 focus:outline-none focus:border-[#00F0FF]"
            />
          </div>
          <button
            type="submit"
            disabled={creatingKey}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-sm font-semibold hover:bg-[#38F5FF] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            {creatingKey ? 'Generating...' : 'Generate Key'}
          </button>
        </form>

        <div className="overflow-x-auto border border-slate-800/80 rounded-lg">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#0B0F19] border-b border-slate-800 text-xs text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Identifier</th>
                <th className="px-4 py-2.5 font-medium">Description</th>
                <th className="px-4 py-2.5 font-medium">Last Used</th>
                <th className="px-4 py-2.5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {loadingKeys ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-xs text-slate-500">
                    Loading API keys...
                  </td>
                </tr>
              ) : keys.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-xs text-slate-500">
                    No active Client API keys yet.
                  </td>
                </tr>
              ) : (
                keys.map((k) => (
                  <tr key={k.id} className="hover:bg-[#0B0F19]/50">
                    <td className="px-4 py-3 font-mono text-xs text-[#00F0FF] whitespace-nowrap">
                      {k.identifier}••••••••
                    </td>
                    <td className="px-4 py-3 text-slate-200">{k.description}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-400 whitespace-nowrap">
                      {k.last_used_at ? new Date(k.last_used_at).toLocaleString() : 'Never'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleRevokeKey(k.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-500/30 bg-red-500/10 text-red-300 text-xs font-medium hover:bg-red-500/20 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Revoke
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
