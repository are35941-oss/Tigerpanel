import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ThemeId } from '../types';

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  subtitle: string;
  isDark: boolean;
  swatches: [string, string, string];
  accent: string;
  secondary: string;
  chartGrid: string;
}

export const TIGERCLOUD_THEMES: ThemeMeta[] = [
  {
    id: 'cyber',
    name: 'TigerCloud Cyber',
    subtitle: 'Obsidian · Electric Cyan & Neon Blue',
    isDark: true,
    swatches: ['#070B14', '#0F172A', '#00F0FF'],
    accent: '#00F0FF',
    secondary: '#3B82F6',
    chartGrid: 'rgba(148, 163, 184, 0.14)',
  },
  {
    id: 'pterodactyl',
    name: 'Pterodactyl Classic Dark',
    subtitle: 'Slate Gray · Official Blue Highlights',
    isDark: true,
    swatches: ['#141A21', '#1E2630', '#0070F3'],
    accent: '#0070F3',
    secondary: '#38BDF8',
    chartGrid: 'rgba(143, 161, 179, 0.15)',
  },
  {
    id: 'emerald',
    name: 'Emerald Matrix',
    subtitle: 'Pitch Black · Neon Hacker Green',
    isDark: true,
    swatches: ['#050A07', '#0B140E', '#10B981'],
    accent: '#10B981',
    secondary: '#00FF66',
    chartGrid: 'rgba(16, 185, 129, 0.16)',
  },
  {
    id: 'royal',
    name: 'Royal Gold & Midnight',
    subtitle: 'Midnight Charcoal · Luxury Gold',
    isDark: true,
    swatches: ['#0C0A09', '#1C1917', '#F59E0B'],
    accent: '#F59E0B',
    secondary: '#FFD700',
    chartGrid: 'rgba(168, 162, 158, 0.16)',
  },
  {
    id: 'light',
    name: 'Arctic Clean Light',
    subtitle: 'Crisp Light · Ocean Blue High Contrast',
    isDark: false,
    swatches: ['#F8FAFC', '#FFFFFF', '#0284C7'],
    accent: '#0284C7',
    secondary: '#0EA5E9',
    chartGrid: 'rgba(100, 116, 139, 0.18)',
  },
];

const STORAGE_KEY = 'tigercloud_theme';

function isValidTheme(val: unknown): val is ThemeId {
  return typeof val === 'string' && TIGERCLOUD_THEMES.some((t) => t.id === val);
}

function applyThemeToDocument(themeId: ThemeId) {
  const root = document.documentElement;
  root.setAttribute('data-theme', themeId);
  if (themeId === 'light') {
    root.classList.remove('dark');
  } else {
    root.classList.add('dark');
  }
}

interface ThemeContextValue {
  theme: ThemeId;
  themeMeta: ThemeMeta;
  themes: ThemeMeta[];
  setTheme: (next: ThemeId, authToken?: string | null) => void;
  adoptServerTheme: (next: ThemeId | undefined | null) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeId>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (isValidTheme(saved)) return saved;
    } catch {
      // Ignore storage access restrictions
    }
    return 'cyber';
  });

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const setTheme = useCallback((next: ThemeId, authToken?: string | null) => {
    if (!isValidTheme(next)) return;
    setThemeState(next);
    applyThemeToDocument(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore
    }
    if (authToken) {
      fetch('/api/account/theme', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ theme: next }),
      }).catch(() => {});
    }
  }, []);

  const adoptServerTheme = useCallback((next: ThemeId | undefined | null) => {
    if (!isValidTheme(next)) return;
    setThemeState(next);
    applyThemeToDocument(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore
    }
  }, []);

  const themeMeta = useMemo(
    () => TIGERCLOUD_THEMES.find((t) => t.id === theme) ?? TIGERCLOUD_THEMES[0],
    [theme]
  );

  const value = useMemo(
    () => ({ theme, themeMeta, themes: TIGERCLOUD_THEMES, setTheme, adoptServerTheme }),
    [theme, themeMeta, setTheme, adoptServerTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
