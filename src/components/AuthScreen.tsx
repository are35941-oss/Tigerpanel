import React, { useEffect, useState } from 'react';
import { ArrowRight, Crown, Lock, Mail, User as UserIcon } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { User } from '../types';
import { BrandMark } from './BrandMark';

interface AuthScreenProps {
  mode: 'login' | 'register';
  onSwitchMode: (mode: 'login' | 'register') => void;
  onAuthenticated: (token: string, user: User) => void;
}

export function AuthScreen({ mode, onSwitchMode, onAuthenticated }: AuthScreenProps) {
  const [requiresFirstOwner, setRequiresFirstOwner] = useState(false);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    apiRequest<{ hasUsers: boolean; requiresFirstOwner: boolean }>('/api/auth/status')
      .then((res) => {
        if (!mounted) return;
        setRequiresFirstOwner(res.requiresFirstOwner);
        if (res.requiresFirstOwner && mode === 'login') {
          onSwitchMode('register');
        }
      })
      .catch(() => {
        // Ignore transient check failure
      });
    return () => {
      mounted = false;
    };
  }, [mode, onSwitchMode]);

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
        const res = await apiRequest<{ token: string; user: User }>('/api/auth/login', {
          method: 'POST',
          body: { identifier, password },
        });
        onAuthenticated(res.token, res.user);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#070B12] text-slate-100 flex">
      {/* Left architectural brand rail on desktop */}
      <aside className="hidden lg:flex lg:w-[46%] xl:w-[48%] flex-col justify-between p-12 border-r border-slate-800/80 bg-[#0A101B] relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 -left-24 w-[420px] h-[420px] rounded-full bg-[#00F0FF]/[0.06] blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 right-0 w-[360px] h-[360px] rounded-full bg-[#2563EB]/[0.08] blur-3xl"
        />

        <div className="relative z-10 flex items-center gap-3">
          <BrandMark size={36} />
          <span className="font-display text-xl font-bold tracking-tight text-white">
            TigerCloud Panel
          </span>
        </div>

        <div className="relative z-10 max-w-md space-y-6">
          <h1 className="font-display text-4xl font-bold tracking-tight text-white leading-[1.12]">
            High-density game server orchestration without friction.
          </h1>
          <p className="text-[15px] leading-relaxed text-slate-400">
            Control live WebSocket consoles, inspect per-instance CPU and memory telemetry,
            edit server configurations directly on disk, and provision multi-node clusters from a
            single operational workspace.
          </p>

          <div className="pt-4 border-t border-slate-800/80 grid grid-cols-3 gap-6">
            <div>
              <div className="font-mono tabular-nums text-lg font-semibold text-[#00F0FF]">
                WebSocket
              </div>
              <div className="text-xs text-slate-400 mt-1">Real-time console I/O</div>
            </div>
            <div>
              <div className="font-mono tabular-nums text-lg font-semibold text-white">
                Multi-Node
              </div>
              <div className="text-xs text-slate-400 mt-1">VPS daemon cluster</div>
            </div>
            <div>
              <div className="font-mono tabular-nums text-lg font-semibold text-[#FFD700]">
                RBAC
              </div>
              <div className="text-xs text-slate-400 mt-1">Owner & Admin tiers</div>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-slate-500">
          TigerCloud Infrastructure Control · SQLite & Express Runtime
        </div>
      </aside>

      {/* Right form column */}
      <main className="flex-1 flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-16">
        <div className="w-full max-w-[420px] mx-auto">
          <div className="flex items-center gap-3 mb-8 lg:hidden">
            <BrandMark size={32} />
            <span className="font-display text-lg font-bold tracking-tight text-white">
              TigerCloud Panel
            </span>
          </div>

          {/* Mode tabs */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="grid grid-cols-2 gap-1 p-1 bg-[#0D131F] border border-slate-800 rounded-lg mb-7"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => {
                setError(null);
                onSwitchMode('login');
              }}
              className={`py-2 px-4 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-[#131C2E] text-white border border-slate-700/80'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => {
                setError(null);
                onSwitchMode('register');
              }}
              className={`py-2 px-4 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-[#131C2E] text-white border border-slate-700/80'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Create Account
            </button>
          </div>

          <div className="mb-6">
            <h2 className="font-display text-2xl font-bold text-white tracking-tight">
              {mode === 'register' ? 'Create your panel account' : 'Sign in to TigerCloud'}
            </h2>
            <p className="text-sm text-slate-400 mt-1.5">
              {mode === 'register'
                ? 'Register with your username, email, and password to access your servers.'
                : 'Enter your username or email and password to manage your instances.'}
            </p>
          </div>

          {mode === 'register' && requiresFirstOwner && (
            <div className="mb-6 p-4 rounded-lg bg-[#FFD700]/[0.07] border border-[#FFD700]/30 flex items-start gap-3">
              <Crown className="w-5 h-5 text-[#FFD700] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-sm">
                <p className="font-semibold text-[#FFD700]">First-User Owner Setup</p>
                <p className="text-slate-300 text-xs mt-1 leading-relaxed">
                  No accounts exist yet. This first registered account will automatically be
                  assigned the <span className="font-semibold text-[#FFD700]">OWNER</span> role
                  with full Admin Dashboard access.
                </p>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-5 px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/35 text-sm text-red-300"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' ? (
              <>
                <div>
                  <label
                    htmlFor="reg-username"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Username
                  </label>
                  <div className="relative">
                    <UserIcon
                      className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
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
                      className="w-full pl-10 pr-3.5 py-2.5 bg-[#0D131F] border border-slate-800 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#00F0FF] transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reg-email"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail
                      className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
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
                      className="w-full pl-10 pr-3.5 py-2.5 bg-[#0D131F] border border-slate-800 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#00F0FF] transition-colors"
                    />
                  </div>
                </div>
              </>
            ) : (
              <div>
                <label
                  htmlFor="login-identifier"
                  className="block text-xs font-medium text-slate-300 mb-1.5"
                >
                  Username or Email
                </label>
                <div className="relative">
                  <UserIcon
                    className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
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
                    className="w-full pl-10 pr-3.5 py-2.5 bg-[#0D131F] border border-slate-800 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#00F0FF] transition-colors"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <Lock
                  className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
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
                  className="w-full pl-10 pr-3.5 py-2.5 bg-[#0D131F] border border-slate-800 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#00F0FF] transition-colors"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full mt-2 py-2.5 px-5 rounded-lg bg-[#00F0FF] text-[#050A14] font-semibold text-sm hover:bg-[#38F5FF] active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              <span>
                {submitting
                  ? mode === 'register'
                    ? 'Creating account...'
                    : 'Signing in...'
                  : mode === 'register'
                    ? requiresFirstOwner
                      ? 'Register Owner Account'
                      : 'Register Account'
                    : 'Sign In'}
              </span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>

          <p className="mt-6 text-center text-xs text-slate-400">
            {mode === 'register' ? (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => onSwitchMode('login')}
                  className="text-[#00F0FF] hover:underline font-medium cursor-pointer"
                >
                  Sign in instead
                </button>
              </>
            ) : (
              <>
                Need a new account?{' '}
                <button
                  type="button"
                  onClick={() => onSwitchMode('register')}
                  className="text-[#00F0FF] hover:underline font-medium cursor-pointer"
                >
                  Create an account
                </button>
              </>
            )}
          </p>
        </div>
      </main>
    </div>
  );
}
