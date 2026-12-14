import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Palette } from 'lucide-react';
import { useTheme } from './ThemeProvider';

interface ThemeSwitcherDropdownProps {
  token?: string | null;
  compact?: boolean;
}

export const ThemeSwitcherDropdown: React.FC<ThemeSwitcherDropdownProps> = ({ token, compact }) => {
  const { theme, themeMeta, themes, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Switch Panel Theme"
        aria-haspopup="menu"
        aria-expanded={open}
        className="inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors border"
        style={{
          backgroundColor: 'var(--tc-surface)',
          borderColor: open ? 'var(--tc-accent)' : 'var(--tc-border)',
          color: 'var(--tc-text)',
        }}
      >
        <Palette className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--tc-accent)' }} />
        {!compact && <span className="hidden sm:inline">{themeMeta.name}</span>}
        <span className="inline-flex items-center gap-0.5">
          <span
            className="h-2.5 w-2.5 rounded-full border border-white/20"
            style={{ backgroundColor: themeMeta.swatches[0] }}
          />
          <span
            className="h-2.5 w-2.5 rounded-full border border-white/20 -ml-1"
            style={{ backgroundColor: themeMeta.swatches[2] }}
          />
        </span>
        <ChevronDown className={`h-3.5 w-3.5 opacity-70 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-72 rounded-xl p-2 shadow-2xl z-50 border"
          style={{
            backgroundColor: 'var(--tc-card)',
            borderColor: 'var(--tc-border)',
          }}
        >
          <div className="px-2.5 py-1.5 flex items-center justify-between border-b mb-1.5" style={{ borderColor: 'var(--tc-border)' }}>
            <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--tc-text-muted)' }}>
              Theme Palette
            </span>
            <span className="text-[10px] font-mono" style={{ color: 'var(--tc-accent)' }}>
              5 Themes · Live
            </span>
          </div>
          <div className="space-y-1">
            {themes.map((t) => {
              const active = t.id === theme;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    setTheme(t.id, token);
                    setOpen(false);
                  }}
                  className="w-full flex items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-all border"
                  style={{
                    backgroundColor: active ? 'var(--tc-accent-soft)' : 'transparent',
                    borderColor: active ? 'var(--tc-accent-border)' : 'transparent',
                    color: 'var(--tc-text)',
                  }}
                >
                  <div className="flex items-center gap-1 shrink-0 rounded-md p-1 border" style={{ borderColor: 'var(--tc-border)', backgroundColor: t.swatches[0] }}>
                    <span className="h-3 w-3 rounded-sm" style={{ backgroundColor: t.swatches[1] }} />
                    <span className="h-3 w-3 rounded-sm" style={{ backgroundColor: t.swatches[2] }} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold truncate" style={{ color: 'var(--tc-text)' }}>
                      {t.name}
                    </div>
                    <div className="text-[11px] truncate" style={{ color: 'var(--tc-text-muted)' }}>
                      {t.subtitle}
                    </div>
                  </div>
                  {active && <Check className="h-4 w-4 shrink-0" style={{ color: 'var(--tc-accent)' }} />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
