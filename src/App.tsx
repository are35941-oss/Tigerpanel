import { Component, ErrorInfo, ReactNode, useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Database,
  FolderGit2,
  Globe2,
  HardDrive,
  Key,
  KeyRound,
  Layers,
  LogOut,
  Menu,
  Server,
  Settings,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { AccountSettingsView } from './components/AccountSettingsView';
import { AdminDashboardView, AdminTab } from './components/AdminDashboardView';
import { AuthScreen } from './components/AuthScreen';
import { BrandMark, RoleBadge } from './components/BrandMark';
import { ServerListView } from './components/ServerListView';
import { ServerManageView } from './components/ServerManageView';
import { useTheme } from './components/ThemeProvider';
import { ThemeSwitcherDropdown } from './components/ThemeSwitcherDropdown';
import { ToastProvider } from './components/ToastProvider';
import { apiRequest } from './lib/api';
import { ThemeId, User } from './types';

type RouteState =
  | { view: 'login' }
  | { view: 'register' }
  | { view: 'servers' }
  | { view: 'server'; serverId: number }
  | { view: 'account' }
  | { view: 'admin'; tab: AdminTab };

interface PanelBranding {
  panelName: string;
  panelLogoUrl: string;
  defaultTheme: ThemeId;
}

function parseLocation(pathname: string, isAuthed: boolean, isPrivileged: boolean): RouteState {
  if (!isAuthed) {
    if (pathname === '/register') return { view: 'register' };
    return { view: 'login' };
  }
  const serverMatch = pathname.match(/^\/servers\/(\d+)$/);
  if (serverMatch) {
    return { view: 'server', serverId: Number(serverMatch[1]) };
  }
  if (pathname === '/account') {
    return { view: 'account' };
  }
  if (pathname.startsWith('/admin') && isPrivileged) {
    if (pathname === '/admin/settings') return { view: 'admin', tab: 'settings' };
    if (pathname === '/admin/api') return { view: 'admin', tab: 'api' };
    if (pathname === '/admin/databases') return { view: 'admin', tab: 'databases' };
    if (pathname === '/admin/locations') return { view: 'admin', tab: 'locations' };
    if (pathname === '/admin/nodes') return { view: 'admin', tab: 'nodes' };
    if (pathname === '/admin/servers') return { view: 'admin', tab: 'servers' };
    if (pathname === '/admin/users') return { view: 'admin', tab: 'users' };
    if (pathname === '/admin/mounts') return { view: 'admin', tab: 'mounts' };
    if (pathname === '/admin/nests') return { view: 'admin', tab: 'nests' };
    return { view: 'admin', tab: 'overview' };
  }
  return { view: 'servers' };
}

function PanelApp() {
  // Security: Keep JWT token strictly in React memory (never persisted to localStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [pathname, setPathname] = useState<string>(() => window.location.pathname || '/');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [branding, setBranding] = useState<PanelBranding>({
    panelName: 'TigerCloud Panel',
    panelLogoUrl: '',
    defaultTheme: 'cyber',
  });
  const { adoptServerTheme } = useTheme();

  const isPrivileged = Boolean(user && (user.role === 'OWNER' || user.role === 'ADMIN'));

  const fetchBranding = useCallback(() => {
    apiRequest<{
      panelName?: string;
      panelLogoUrl?: string;
      defaultTheme?: ThemeId;
    }>('/api/auth/status')
      .then((res) => {
        const nextName = res.panelName?.trim() || 'TigerCloud Panel';
        const nextLogo = res.panelLogoUrl?.trim() || '';
        const nextTheme = res.defaultTheme || 'cyber';
        setBranding({ panelName: nextName, panelLogoUrl: nextLogo, defaultTheme: nextTheme });
        document.title = nextName;
        try {
          let iconLink = document.querySelector<HTMLLinkElement>("link[rel~='icon']");
          if (nextLogo) {
            if (!iconLink) {
              iconLink = document.createElement('link');
              iconLink.rel = 'icon';
              document.head.appendChild(iconLink);
            }
            iconLink.href = nextLogo;
          } else if (iconLink) {
            iconLink.remove();
          }
        } catch {
          // Ignore DOM head restrictions
        }
        try {
          if (!localStorage.getItem('tigercloud_theme') && res.defaultTheme) {
            adoptServerTheme(res.defaultTheme);
          }
        } catch {
          // Ignore storage restrictions
        }
      })
      .catch(() => {
        // Ignore transient status fetch failure
      });
  }, [adoptServerTheme]);

  useEffect(() => {
    fetchBranding();
  }, [fetchBranding]);

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
    setMobileMenuOpen(false);
  }, []);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname || '/');
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const route = parseLocation(pathname, Boolean(token && user), isPrivileged);

  const handleAuthenticated = useCallback(
    (newToken: string, authedUser: User) => {
      setToken(newToken);
      setUser(authedUser);
      if (authedUser.theme) {
        adoptServerTheme(authedUser.theme);
      }
      navigate('/');
    },
    [adoptServerTheme, navigate]
  );

  const handleLogout = () => {
    setToken(null);
    setUser(null);
    navigate('/login');
  };

  if (!token || !user) {
    const authMode = route.view === 'register' ? 'register' : 'login';
    return (
      <AuthScreen
        mode={authMode}
        onSwitchMode={(mode) => navigate(mode === 'register' ? '/register' : '/login')}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const breadcrumb = (() => {
    if (route.view === 'servers') return 'Dashboard / My Servers';
    if (route.view === 'server') return `Dashboard / Servers / Instance #${route.serverId}`;
    if (route.view === 'account') return 'Dashboard / Account & Appearance';
    if (route.view === 'admin') {
      const tabNames: Record<AdminTab, string> = {
        overview: 'Overview',
        settings: 'Settings',
        api: 'Application API',
        databases: 'Database Hosts',
        locations: 'Locations',
        nodes: 'Nodes & Allocations',
        servers: 'Servers',
        users: 'Users',
        mounts: 'Mounts',
        nests: 'Nests & Eggs',
      };
      return `Admin Control Center / ${tabNames[route.tab]}`;
    }
    return 'Dashboard';
  })();

  const adminNavGroups: Array<{
    heading: string;
    items: Array<{ tab: AdminTab; label: string; icon: typeof Activity }>;
  }> = [
    {
      heading: 'Administration',
      items: [
        { tab: 'overview', label: 'Overview', icon: Activity },
        { tab: 'settings', label: 'Settings', icon: Settings },
        { tab: 'api', label: 'Application API', icon: Key },
      ],
    },
    {
      heading: 'Management',
      items: [
        { tab: 'databases', label: 'Databases', icon: Database },
        { tab: 'locations', label: 'Locations', icon: Globe2 },
        { tab: 'nodes', label: 'Nodes', icon: HardDrive },
        { tab: 'servers', label: 'Servers', icon: Server },
        { tab: 'users', label: 'Users', icon: Users },
      ],
    },
    {
      heading: 'Service Management',
      items: [
        { tab: 'mounts', label: 'Mounts', icon: FolderGit2 },
        { tab: 'nests', label: 'Nests & Eggs', icon: Layers },
      ],
    },
  ];

  const renderSidebarNav = () => (
    <div className="flex flex-col h-full">
      {/* Brand header */}
      <div
        className="h-16 px-5 flex items-center justify-between border-b shrink-0"
        style={{ borderColor: 'var(--tc-border)' }}
      >
        <button
          type="button"
          onClick={() => navigate('/')}
          className="flex items-center gap-2.5 text-left cursor-pointer min-w-0"
        >
          {branding.panelLogoUrl ? (
            <img
              src={branding.panelLogoUrl}
              alt={branding.panelName}
              className="w-7 h-7 rounded-md object-contain shrink-0"
            />
          ) : (
            <BrandMark size={30} />
          )}
          <span
            className="font-display text-base font-bold tracking-tight truncate"
            style={{ color: 'var(--tc-text)' }}
          >
            {branding.panelName}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-lg cursor-pointer"
          style={{ color: 'var(--tc-text-muted)' }}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation links */}
      <nav aria-label="Primary sidebar navigation" className="flex-1 p-4 space-y-5 overflow-y-auto">
        <div className="space-y-1">
          <div
            className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--tc-text-dim)' }}
          >
            Client Workspace
          </div>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer border"
            style={
              route.view === 'servers' || route.view === 'server'
                ? {
                    backgroundColor: 'var(--tc-accent-soft)',
                    color: 'var(--tc-accent)',
                    borderColor: 'var(--tc-accent-border)',
                  }
                : {
                    backgroundColor: 'transparent',
                    color: 'var(--tc-text-muted)',
                    borderColor: 'transparent',
                  }
            }
          >
            <Server className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>My Servers</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/account')}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer border"
            style={
              route.view === 'account'
                ? {
                    backgroundColor: 'var(--tc-accent-soft)',
                    color: 'var(--tc-accent)',
                    borderColor: 'var(--tc-accent-border)',
                  }
                : {
                    backgroundColor: 'transparent',
                    color: 'var(--tc-text-muted)',
                    borderColor: 'transparent',
                  }
            }
          >
            <KeyRound className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Account & Appearance</span>
          </button>
        </div>

        {isPrivileged && (
          <div className="space-y-4" data-testid="admin-nav-section">
            {adminNavGroups.map((group) => (
              <div key={group.heading} className="space-y-1">
                <div
                  className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--tc-text-dim)' }}
                >
                  {group.heading}
                </div>
                {group.items.map(({ tab, label, icon: Icon }) => {
                  const active = route.view === 'admin' && route.tab === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => navigate(`/admin/${tab}`)}
                      className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer border"
                      style={
                        active
                          ? {
                              backgroundColor: 'var(--tc-accent-soft)',
                              color: 'var(--tc-accent)',
                              borderColor: 'var(--tc-accent-border)',
                            }
                          : {
                              backgroundColor: 'transparent',
                              color: 'var(--tc-text-muted)',
                              borderColor: 'transparent',
                            }
                      }
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </nav>

      {/* Profile footer with OWNER badge & Sign Out */}
      <div
        className="p-4 border-t space-y-3 shrink-0"
        style={{ borderColor: 'var(--tc-border)' }}
      >
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className="text-sm font-semibold truncate"
                style={{ color: 'var(--tc-text)' }}
              >
                {user.username}
              </span>
              <RoleBadge role={user.role} isOwner={user.is_owner} />
            </div>
            <div
              className="text-xs truncate mt-0.5"
              style={{ color: 'var(--tc-text-muted)' }}
            >
              {user.email}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer"
          style={{
            backgroundColor: 'var(--tc-surface)',
            borderColor: 'var(--tc-border)',
            color: 'var(--tc-text)',
          }}
        >
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div
      className="min-h-screen flex transition-colors duration-200"
      style={{ backgroundColor: 'var(--tc-bg)', color: 'var(--tc-text)' }}
    >
      {/* Desktop Sidebar */}
      <aside
        className="hidden lg:flex lg:w-[260px] lg:flex-col lg:fixed lg:inset-y-0 border-r z-20"
        style={{ backgroundColor: 'var(--tc-sidebar)', borderColor: 'var(--tc-border)' }}
      >
        {renderSidebarNav()}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            aria-hidden="true"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside
            className="relative w-[272px] max-w-[82vw] border-r z-50"
            style={{ backgroundColor: 'var(--tc-sidebar)', borderColor: 'var(--tc-border)' }}
          >
            {renderSidebarNav()}
          </aside>
        </div>
      )}

      {/* Main Workspace Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-[260px]">
        {/* Top Bar */}
        <header
          className="h-16 px-4 sm:px-8 border-b backdrop-blur flex items-center justify-between gap-4 sticky top-0 z-10"
          style={{
            backgroundColor: 'var(--tc-topbar)',
            borderColor: 'var(--tc-border)',
          }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg border cursor-pointer"
              style={{
                backgroundColor: 'var(--tc-surface)',
                borderColor: 'var(--tc-border)',
                color: 'var(--tc-text)',
              }}
            >
              <Menu className="w-5 h-5" />
            </button>
            <div
              className="text-sm font-medium truncate"
              style={{ color: 'var(--tc-text-muted)' }}
            >
              {breadcrumb}
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            {/* One-Click 5-Theme Palette Switcher */}
            <ThemeSwitcherDropdown token={token} />

            <button
              type="button"
              onClick={() => navigate('/account')}
              className="hidden md:flex items-center gap-2 text-xs cursor-pointer"
              style={{ color: 'var(--tc-text)' }}
            >
              <span className="font-medium">{user.username}</span>
              <RoleBadge role={user.role} isOwner={user.is_owner} />
            </button>

            {isPrivileged && route.view !== 'admin' && (
              <button
                type="button"
                onClick={() => navigate('/admin/overview')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                style={{
                  backgroundColor: 'var(--tc-accent-soft)',
                  borderColor: 'var(--tc-accent-border)',
                  color: 'var(--tc-accent)',
                }}
              >
                <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                Admin Center
              </button>
            )}

            {route.view === 'admin' && (
              <button
                type="button"
                onClick={() => navigate('/')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                style={{
                  backgroundColor: 'var(--tc-surface)',
                  borderColor: 'var(--tc-border)',
                  color: 'var(--tc-text)',
                }}
              >
                <Server className="w-3.5 h-3.5" aria-hidden="true" />
                Client View
              </button>
            )}
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="tc-legacy-surface flex-1 p-4 sm:p-8 max-w-[1380px] w-full mx-auto">
          {route.view === 'servers' && (
            <ServerListView
              token={token}
              user={user}
              onSelectServer={(id) => navigate(`/servers/${id}`)}
              onGoCreateServer={() => navigate('/admin/servers')}
            />
          )}

          {route.view === 'server' && (
            <ServerManageView
              serverId={route.serverId}
              token={token}
              user={user}
              onBack={() => navigate('/')}
            />
          )}

          {route.view === 'account' && (
            <AccountSettingsView
              token={token}
              user={user}
              onUserUpdated={(updated) => setUser(updated)}
            />
          )}

          {route.view === 'admin' && isPrivileged && (
            <AdminDashboardView
              token={token}
              currentUser={user}
              activeTab={route.tab}
              onChangeTab={(tab) => navigate(`/admin/${tab}`)}
              onSelectServer={(id) => navigate(`/servers/${id}`)}
              onPanelBrandingUpdated={fetchBranding}
            />
          )}
        </main>
      </div>
    </div>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class PanelErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected rendering error.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[TigerCloud UI ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="min-h-screen flex items-center justify-center p-6"
          style={{ backgroundColor: 'var(--tc-bg)', color: 'var(--tc-text)' }}
        >
          <div className="tc-card max-w-md w-full rounded-xl p-6 space-y-4 text-center">
            <h1 className="font-display text-lg font-bold">Something went wrong</h1>
            <p className="text-xs break-words" style={{ color: 'var(--tc-text-muted)' }}>
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="tc-btn-primary px-4 py-2 rounded-lg text-xs cursor-pointer"
            >
              Reload Panel
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <PanelErrorBoundary>
      <ToastProvider>
        <PanelApp />
      </ToastProvider>
    </PanelErrorBoundary>
  );
}
