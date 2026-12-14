import React, { useEffect, useState } from 'react';
import { ArrowRight, Crown, KeyRound, Lock, Mail, ShieldCheck, User as UserIcon } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ThemeId, User } from '../types';
import { BrandMark } from './BrandMark';
import { useTheme } from './ThemeProvider';
import { ThemeSwitcherDropdown } from './ThemeSwitcherDropdown';

interface AuthScreenProps {
  mode: 'login' | 'register';
  onSwitchMode: (mode: 'login' | 'register') => void;
  onAuthenticated: (token: string, user: User) => void;
}

export function AuthScreen({ mode, onSwitchMode, onAuthenticated }: AuthScreenProps) {
  const { adoptServerTheme } = useTheme();
  const [requiresFirstOwner, setRequiresFirstOwner] = useState(false);
  const [registrationEnabled, setRegistrationEnabled] = useState(true);
  const [panelName, setPanelName] = useState('TigerCloud Panel');
  const [panelLogoUrl, setPanelLogoUrl] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [needs2FA, setNeeds2FA] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    apiRequest<{
      hasUsers: boolean;
      requiresFirstOwner: boolean;
      registrationEnabled?: boolean;
      panelName?: string;
      panelLogoUrl?: string;
      defaultTheme?: ThemeId;
    }>('/api/auth/status')
      .then((res) => {
        if (!mounted) return;
        setRequiresFirstOwner(res.requiresFirstOwner);
        setRegistrationEnabled(res.registrationEnabled !== false);
        if (res.panelName?.trim()) setPanelName(res.panelName.trim());
        if (res.panelLogoUrl?.trim()) setPanelLogoUrl(res.panelLogoUrl.trim());
        try {
          if (!localStorage.getItem('tigercloud_theme') && res.defaultTheme) {
            adoptServerTheme(res.defaultTheme);
          }
        } catch {
          // Ignore storage restrictions
        }
        if (res.requiresFirstOwner && mode === 'login') {
          onSwitchMode('register');
        } else if (!res.requiresFirstOwner && res.registrationEnabled === false && mode === 'register') {
          onSwitchMode('login');
        }
      })
      .catch(() => {
        // Ignore transient check failure
      });
    return () => {
      mounted = false;
    };
  }, [adoptServerTheme, mode, onSwitchMode]);

  const canRegister = requiresFirstOwner || registrationEnabled;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (mode === 'register') {
        const res = await apiRequest<{ token: string; user: User }>('/api/auth/register', {
          method: 'POST',
          body: { username, email, password },
        });
        onAuthenticated(res.token, res.user);
      } else {
        const res = await apiRequest<{
          token?: string;
          user?: User;
          requires2FA?: boolean;
          message?: string;
        }>('/api/auth/login', {
          method: 'POST',
          body: {
            identifier,
            password,
            ...(needs2FA ? { totp_code: totpCode } : {}),
          },
        });
        if (res.requires2FA) {
          setNeeds2FA(true);
          setTotpCode('');
        } else if (res.token && res.user) {
          onAuthenticated(res.token, res.user);
        }
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="tc-legacy-surface min-h-screen flex transition-colors duration-200"
      style={{ backgroundColor: 'var(--tc-bg)', color: 'var(--tc-text)' }}
    >
      {/* Left architectural brand rail on desktop */}
      <aside
        className="hidden lg:flex lg:w-[46%] xl:w-[48%] flex-col justify-between p-12 border-r relative overflow-hidden"
        style={{ backgroundColor: 'var(--tc-sidebar)', borderColor: 'var(--tc-border)' }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 -left-24 w-[420px] h-[420px] rounded-full blur-3xl opacity-20"
          style={{ backgroundColor: 'var(--tc-accent)' }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 right-0 w-[360px] h-[360px] rounded-full blur-3xl opacity-15"
          style={{ backgroundColor: 'var(--tc-accent-secondary)' }}
        />

        <div className="relative z-10 flex items-center gap-3">
          {panelLogoUrl ? (
            <img src={panelLogoUrl} alt={panelName} className="w-9 h-9 rounded-lg object-contain" />
          ) : (
            <BrandMark size={36} />
          )}
          <span
            className="font-display text-xl font-bold tracking-tight"
            style={{ color: 'var(--tc-text)' }}
          >
            {panelName}
          </span>
        </div>

        <div className="relative z-10 max-w-md space-y-6">
          <h1
            className="font-display text-4xl font-bold tracking-tight leading-[1.12]"
            style={{ color: 'var(--tc-text)' }}
          >
            Production game server orchestration without friction.
          </h1>
          <p className="text-[15px] leading-relaxed" style={{ color: 'var(--tc-text-muted)' }}>
            Stream live container consoles over WebSockets, manage files and compressed backups,
            schedule automated tasks, delegate subuser permissions, and orchestrate multi-node
            Docker clusters from one operational plane.
          </p>

          <div
            className="pt-4 border-t grid grid-cols-3 gap-6"
            style={{ borderColor: 'var(--tc-border)' }}
          >
            <div>
              <div
                className="font-mono tabular-nums text-lg font-semibold"
                style={{ color: 'var(--tc-accent)' }}
              >
                Dockerode
              </div>
              <div className="text-xs mt-1" style={{ color: 'var(--tc-text-muted)' }}>
                Container runtime
              </div>
            </div>
            <div>
              <div
                className="font-mono tabular-nums text-lg font-semibold"
                style={{ color: 'var(--tc-text)' }}
              >
                5 Themes
              </div>
              <div className="text-xs mt-1" style={{ color: 'var(--tc-text-muted)' }}>
                Live palette engine
              </div>
            </div>
            <div>
              <div className="font-mono tabular-nums text-lg font-semibold text-amber-400">
                2FA + RBAC
              </div>
              <div className="text-xs mt-1" style={{ color: 'var(--tc-text-muted)' }}>
                Owner & API keys
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs" style={{ color: 'var(--tc-text-dim)' }}>
          {panelName} · Multi-Node Wings-Compatible Control Plane
        </div>
      </aside>

      {/* Right form column */}
      <main className="flex-1 flex flex-col px-6 py-8 sm:px-12 lg:px-16 relative">
        <div className="flex items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-3 lg:hidden">
            {panelLogoUrl ? (
              <img src={panelLogoUrl} alt={panelName} className="w-8 h-8 rounded-lg object-contain" />
            ) : (
              <BrandMark size={32} />
            )}
            <span
              className="font-display text-lg font-bold tracking-tight"
              style={{ color: 'var(--tc-text)' }}
            >
              {panelName}
            </span>
          </div>
          <div className="ml-auto">
            <ThemeSwitcherDropdown compact />
          </div>
        </div>

        <div className="flex-1 flex flex-col justify-center">
          <div className="w-full max-w-[420px] mx-auto">
            {/* Mode tabs */}
            {canRegister && (
              <div
                role="tablist"
                aria-label="Authentication mode"
                className="grid grid-cols-2 gap-1 p-1 border rounded-lg mb-7"
                style={{ backgroundColor: 'var(--tc-surface)', borderColor: 'var(--tc-border)' }}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login'}
                  onClick={() => {
                    setError(null);
                    setNeeds2FA(false);
                    onSwitchMode('login');
                  }}
                  className="py-2 px-4 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer border"
                  style={
                    mode === 'login'
                      ? {
                          backgroundColor: 'var(--tc-card)',
                          color: 'var(--tc-text)',
                          borderColor: 'var(--tc-border)',
                        }
                      : {
                          backgroundColor: 'transparent',
                          color: 'var(--tc-text-muted)',
                          borderColor: 'transparent',
                        }
                  }
                >
                  Sign In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'register'}
                  onClick={() => {
                    setError(null);
                    setNeeds2FA(false);
                    onSwitchMode('register');
                  }}
                  className="py-2 px-4 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer border"
                  style={
                    mode === 'register'
                      ? {
                          backgroundColor: 'var(--tc-card)',
                          color: 'var(--tc-text)',
                          borderColor: 'var(--tc-border)',
                        }
                      : {
                          backgroundColor: 'transparent',
                          color: 'var(--tc-text-muted)',
                          borderColor: 'transparent',
                        }
                  }
                >
                  Create Account
                </button>
              </div>
            )}

            <div className="mb-6">
              <h2
                className="font-display text-2xl font-bold tracking-tight"
                style={{ color: 'var(--tc-text)' }}
              >
                {mode === 'register'
                  ? 'Create your panel account'
                  : needs2FA
                    ? 'Two-factor verification'
                    : `Sign in to ${panelName}`}
              </h2>
              <p className="text-sm mt-1.5" style={{ color: 'var(--tc-text-muted)' }}>
                {mode === 'register'
                  ? 'Register with your username, email, and password to access your servers.'
                  : needs2FA
                    ? 'Enter the 6-digit code from your authenticator app to finish signing in.'
                    : 'Enter your username or email and password to manage your instances.'}
              </p>
            </div>

            {mode === 'register' && requiresFirstOwner && (
              <div className="mb-6 p-4 rounded-lg bg-amber-500/10 border border-amber-500/35 flex items-start gap-3">
                <Crown className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-sm">
                  <p className="font-semibold text-amber-400">First-User Owner Setup</p>
                  <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--tc-text-muted)' }}>
                    No accounts exist yet. This first registered account will automatically be
                    assigned the <span className="font-semibold text-amber-400">OWNER</span> role
                    with full Admin Control Center access.
                  </p>
                </div>
              </div>
            )}

            {!canRegister && (
              <div
                className="mb-5 px-4 py-3 rounded-lg border text-xs"
                style={{
                  backgroundColor: 'var(--tc-surface)',
                  borderColor: 'var(--tc-border)',
                  color: 'var(--tc-text-muted)',
                }}
              >
                Public self-registration is disabled by the administrator. Sign in with an existing account.
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mb-5 px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/35 text-sm text-red-400"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && canRegister ? (
                <>
                  <div>
                    <label
                      htmlFor="reg-username"
                      className="block text-xs font-medium mb-1.5"
                      style={{ color: 'var(--tc-text-muted)' }}
                    >
                      Username
                    </label>
                    <div className="relative">
                      <UserIcon
                        className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        style={{ color: 'var(--tc-text-dim)' }}
                        aria-hidden="true"
                      />
                      <input
                        id="reg-username"
                        type="text"
                        required
                        minLength={3}
                        maxLength={24}
                        autoComplete="username"
                        placeholder="e.g. tigeradmin"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        className="tc-input w-full pl-10 pr-3.5 py-2.5 rounded-lg text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="reg-email"
                      className="block text-xs font-medium mb-1.5"
                      style={{ color: 'var(--tc-text-muted)' }}
                    >
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail
                        className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        style={{ color: 'var(--tc-text-dim)' }}
                        aria-hidden="true"
                      />
                      <input
                        id="reg-email"
                        type="email"
                        required
                        autoComplete="email"
                        placeholder="you@domain.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="tc-input w-full pl-10 pr-3.5 py-2.5 rounded-lg text-sm"
                      />
                    </div>
                  </div>
                </>
              ) : !needs2FA ? (
                <div>
                  <label
                    htmlFor="login-identifier"
                    className="block text-xs font-medium mb-1.5"
                    style={{ color: 'var(--tc-text-muted)' }}
                  >
                    Username or Email
                  </label>
                  <div className="relative">
                    <UserIcon
                      className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      style={{ color: 'var(--tc-text-dim)' }}
                      aria-hidden="true"
                    />
                    <input
                      id="login-identifier"
                      type="text"
                      required
                      autoComplete="username"
                      placeholder="username or you@domain.com"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      className="tc-input w-full pl-10 pr-3.5 py-2.5 rounded-lg text-sm"
                    />
                  </div>
                </div>
              ) : null}

              {!needs2FA ? (
                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium mb-1.5"
                    style={{ color: 'var(--tc-text-muted)' }}
                  >
                    Password
                  </label>
                  <div className="relative">
                    <Lock
                      className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      style={{ color: 'var(--tc-text-dim)' }}
                      aria-hidden="true"
                    />
                    <input
                      id="auth-password"
                      type="password"
                      required
                      minLength={6}
                      autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                      placeholder="Minimum 6 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="tc-input w-full pl-10 pr-3.5 py-2.5 rounded-lg text-sm"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div
                    className="p-3.5 rounded-lg border flex items-center gap-2.5 text-xs"
                    style={{
                      backgroundColor: 'var(--tc-accent-soft)',
                      borderColor: 'var(--tc-accent-border)',
                      color: 'var(--tc-text)',
                    }}
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--tc-accent)' }} aria-hidden="true" />
                    <span>2FA is enabled on <strong>{identifier}</strong>.</span>
                  </div>
                  <div>
                    <label
                      htmlFor="login-totp"
                      className="block text-xs font-medium mb-1.5"
                      style={{ color: 'var(--tc-text-muted)' }}
                    >
                      Authenticator Code (6 digits)
                    </label>
                    <div className="relative">
                      <KeyRound
                        className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        style={{ color: 'var(--tc-text-dim)' }}
                        aria-hidden="true"
                      />
                      <input
                        id="login-totp"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        required
                        maxLength={8}
                        placeholder="123456"
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value)}
                        className="tc-input w-full pl-10 pr-3.5 py-2.5 rounded-lg font-mono text-base tracking-[0.25em]"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setNeeds2FA(false);
                      setTotpCode('');
                      setError(null);
                    }}
                    className="text-xs cursor-pointer"
                    style={{ color: 'var(--tc-text-muted)' }}
                  >
                    Use a different account
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="tc-btn-primary w-full mt-2 py-2.5 px-5 rounded-lg font-semibold text-sm active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              >
                <span>
                  {submitting
                    ? mode === 'register'
                      ? 'Creating account...'
                      : 'Verifying...'
                    : mode === 'register'
                      ? requiresFirstOwner
                        ? 'Register Owner Account'
                        : 'Register Account'
                      : needs2FA
                        ? 'Verify & Sign In'
                        : 'Sign In'}
                </span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </form>

            {canRegister && (
              <p className="mt-6 text-center text-xs" style={{ color: 'var(--tc-text-muted)' }}>
                {mode === 'register' ? (
                  <>
                    Already have an account?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setNeeds2FA(false);
                        onSwitchMode('login');
                      }}
                      className="hover:underline font-medium cursor-pointer"
                      style={{ color: 'var(--tc-accent)' }}
                    >
                      Sign in instead
                    </button>
                  </>
                ) : (
                  <>
                    Need a new account?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setNeeds2FA(false);
                        onSwitchMode('register');
                      }}
                      className="hover:underline font-medium cursor-pointer"
                      style={{ color: 'var(--tc-accent)' }}
                    >
                      Create an account
                    </button>
                  </>
                )}
              </p>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
