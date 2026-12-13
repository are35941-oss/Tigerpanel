import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Globe2,
  HardDrive,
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
import { ToastProvider } from './components/ToastProvider';
import { User } from './types';

type RouteState =
  | { view: 'login' }
  | { view: 'register' }
  | { view: 'servers' }
  | { view: 'server'; serverId: number }
  | { view: 'account' }
  | { view: 'admin'; tab: AdminTab };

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
    if (pathname === '/admin/locations') return { view: 'admin', tab: 'locations' };
    if (pathname === '/admin/nodes') return { view: 'admin', tab: 'nodes' };
    if (pathname === '/admin/nests') return { view: 'admin', tab: 'nests' };
    if (pathname === '/admin/servers') return { view: 'admin', tab: 'servers' };
    if (pathname === '/admin/users') return { view: 'admin', tab: 'users' };
    if (pathname === '/admin/settings') return { view: 'admin', tab: 'settings' };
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

  const isPrivileged = Boolean(user && (user.role === 'OWNER' || user.role === 'ADMIN'));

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
      navigate('/');
    },
    [navigate]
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
    if (route.view === 'account') return 'Dashboard / Account & Security';
    if (route.view === 'admin') {
      const tabNames: Record<AdminTab, string> = {
        overview: 'Overview',
        locations: 'Locations',
        nodes: 'Nodes & Allocations',
        nests: 'Nests & Eggs',
        servers: 'Servers Management',
        users: 'Users Management',
        settings: 'Panel Settings & Cloudflared',
      };
      return `Admin Control Center / ${tabNames[route.tab]}`;
    }
    return 'Dashboard';
  })();

  const adminNavItems: Array<{
    tab: AdminTab;
    label: string;
    icon: typeof Activity;
  }> = [
    { tab: 'overview', label: 'Overview', icon: Activity },
    { tab: 'locations', label: 'Locations', icon: Globe2 },
    { tab: 'nodes', label: 'Nodes', icon: HardDrive },
    { tab: 'nests', label: 'Nests & Eggs', icon: Layers },
    { tab: 'servers', label: 'Servers', icon: Server },
    { tab: 'users', label: 'Users', icon: Users },
    { tab: 'settings', label: 'Settings', icon: Settings },
  ];

  const renderSidebarNav = () => (
    <div className="flex flex-col h-full">
      {/* Brand header */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800/80 shrink-0">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <BrandMark size={30} />
          <span className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap">
            TigerCloud Panel
          </span>
        </button>

        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation links */}
      <nav aria-label="Primary sidebar navigation" className="flex-1 p-4 space-y-6 overflow-y-auto">
        <div className="space-y-1">
          <div className="px-3 pb-1 text-[11px] font-medium text-slate-500">Client Workspace</div>
          <button
            type="button"
            onClick={() => navigate('/')}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
              route.view === 'servers' || route.view === 'server'
                ? 'bg-[#00F0FF]/12 text-[#00F0FF] border border-[#00F0FF]/25'
                : 'text-slate-300 hover:bg-[#161F33] hover:text-white border border-transparent'
            }`}
          >
            <Server className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>My Servers</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/account')}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
              route.view === 'account'
                ? 'bg-[#00F0FF]/12 text-[#00F0FF] border border-[#00F0FF]/25'
                : 'text-slate-300 hover:bg-[#161F33] hover:text-white border border-transparent'
            }`}
          >
            <KeyRound className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Account & 2FA</span>
          </button>
        </div>

        {isPrivileged && (
          <div className="space-y-1" data-testid="admin-nav-section">
            <div className="px-3 pb-1 text-[11px] font-medium text-slate-500">Administration</div>
            {adminNavItems.map(({ tab, label, icon: Icon }) => (
              <button
                key={tab}
                type="button"
                onClick={() => navigate(`/admin/${tab}`)}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  route.view === 'admin' && route.tab === tab
                    ? 'bg-[#FFD700]/12 text-[#FFD700] border border-[#FFD700]/25'
                    : 'text-slate-300 hover:bg-[#161F33] hover:text-white border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}
      </nav>

      {/* Profile footer with OWNER badge & Sign Out */}
      <div className="p-4 border-t border-slate-800/80 space-y-3 shrink-0">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-white truncate">{user.username}</span>
              <RoleBadge role={user.role} isOwner={user.is_owner} />
            </div>
            <div className="text-xs text-slate-400 truncate mt-0.5">{user.email}</div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#111827] border border-slate-800 text-xs font-medium text-slate-300 hover:border-slate-700 hover:text-white transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0B0F19] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-[260px] lg:flex-col lg:fixed lg:inset-y-0 bg-[#0D1322] border-r border-slate-800/85 z-20">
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
          <aside className="relative w-[272px] max-w-[82vw] bg-[#0D1322] border-r border-slate-800 z-50">
            {renderSidebarNav()}
          </aside>
        </div>
      )}

      {/* Main Workspace Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-[260px]">
        {/* Top Bar */}
        <header className="h-16 px-4 sm:px-8 border-b border-slate-800/85 bg-[#0B0F19]/90 backdrop-blur flex items-center justify-between gap-4 sticky top-0 z-10">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg bg-[#111827] border border-slate-800 text-slate-300 hover:text-white cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-medium text-slate-300 truncate">{breadcrumb}</div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/account')}
              className="hidden sm:flex items-center gap-2 text-xs text-slate-300 hover:text-white cursor-pointer"
            >
              <span className="font-medium">{user.username}</span>
              <RoleBadge role={user.role} isOwner={user.is_owner} />
            </button>

            {isPrivileged && route.view !== 'admin' && (
              <button
                type="button"
                onClick={() => navigate('/admin/overview')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#FFD700]/12 border border-[#FFD700]/35 text-[#FFD700] text-xs font-semibold hover:bg-[#FFD700]/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                Admin Center
              </button>
            )}

            {route.view === 'admin' && (
              <button
                type="button"
                onClick={() => navigate('/')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#111827] border border-slate-700 text-slate-200 text-xs font-semibold hover:border-[#00F0FF] hover:text-[#00F0FF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Server className="w-3.5 h-3.5" aria-hidden="true" />
                Client View
              </button>
            )}
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-[1360px] w-full mx-auto">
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
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <PanelApp />
    </ToastProvider>
  );
}
