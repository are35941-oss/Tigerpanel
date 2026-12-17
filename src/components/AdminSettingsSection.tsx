import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Globe,
  ImagePlus,
  Link2,
  Mail,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Settings,
  ShieldCheck,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { AiModelOption, AiProviderType, PanelSettingsData, ThemeId } from '../types';
import { BrandMark } from './BrandMark';
import { TIGERCLOUD_THEMES } from './ThemeProvider';
import { useToast } from './ToastProvider';

interface AdminSettingsSectionProps {
  token: string;
  onSettingsUpdated?: () => void;
}

type SettingsTab = 'general' | 'mail' | 'advanced' | 'ai';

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
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [processingIcon, setProcessingIcon] = useState(false);
  const [iconPreviewError, setIconPreviewError] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  // AI & SMP Builder
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiProvider, setAiProvider] = useState<AiProviderType>('gemini');
  const [aiModel, setAiModel] = useState('gemini-2.5-flash');
  const [aiBaseUrl, setAiBaseUrl] = useState('https://api.openai.com/v1');
  const [aiApiKeyInput, setAiApiKeyInput] = useState('');
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [availableModels, setAvailableModels] = useState<AiModelOption[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelsFetchError, setModelsFetchError] = useState<string | null>(null);
  const [customModelMode, setCustomModelMode] = useState(false);
  const modelFetchSeqRef = useRef(0);

  const hydrate = (s: PanelSettingsData) => {
    setSettings(s);
    setPanelName(s.panel_name || 'TigerCloud Panel');
    const savedLogo = s.panel_logo_url || '';
    setPanelLogoUrl(savedLogo);
    setIconPreviewError(false);
    setShowUrlInput(Boolean(savedLogo && !savedLogo.startsWith('data:')));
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
    setAiEnabled(Boolean(s.ai_enabled && s.has_ai_api_key));
    setAiProvider(s.ai_provider === 'openai' ? 'openai' : 'gemini');
    setAiModel(s.ai_model || (s.ai_provider === 'openai' ? 'gpt-4o-mini' : 'gemini-2.5-flash'));
    setAiBaseUrl(s.ai_base_url || 'https://api.openai.com/v1');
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

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error('Unable to read image file.'));
      };
      reader.onerror = () => reject(new Error('Unable to read image file.'));
      reader.readAsDataURL(file);
    });

  const downscaleRasterImage = (dataUrl: string, maxDim = 256): Promise<string> =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
        const width = Math.max(1, Math.round((img.width || maxDim) * scale));
        const height = Math.max(1, Math.round((img.height || maxDim) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('Image decoding failed.'));
      img.src = dataUrl;
    });

  const handleIconFileSelect = async (file: File | undefined) => {
    if (!file) return;
    const lowerName = file.name.toLowerCase();
    const isSvg = file.type === 'image/svg+xml' || lowerName.endsWith('.svg');
    if (isSvg) {
      notify('SVG files are blocked for security. Please upload PNG, JPG, WebP, GIF, or ICO.', 'error');
      return;
    }

    const allowedTypes = new Set([
      'image/png',
      'image/jpeg',
      'image/jpg',
      'image/webp',
      'image/gif',
      'image/x-icon',
      'image/vnd.microsoft.icon',
    ]);
    const isIco = lowerName.endsWith('.ico');
    if (!allowedTypes.has(file.type) && !isIco) {
      notify('Unsupported image format. Use PNG, JPG, WebP, GIF, or ICO.', 'error');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      notify('Image file is too large (max 5 MB).', 'error');
      return;
    }

    setProcessingIcon(true);
    try {
      let dataUrl = await readFileAsDataUrl(file);
      // Normalize browser ICO MIME if generic/empty
      if (isIco && dataUrl.startsWith('data:application/octet-stream;base64,')) {
        dataUrl = dataUrl.replace('data:application/octet-stream;base64,', 'data:image/x-icon;base64,');
      }

      const isAnimatedOrIco = file.type === 'image/gif' || file.type === 'image/x-icon' || file.type === 'image/vnd.microsoft.icon' || isIco;
      if (isAnimatedOrIco) {
        if (dataUrl.length > 720_000) {
          notify('GIF/ICO icon must be under 512 KB.', 'error');
          return;
        }
      } else if (dataUrl.length > 350_000) {
        // Resize large PNG/JPG/WebP cleanly into crisp 256x256 PNG icon
        dataUrl = await downscaleRasterImage(dataUrl, 256);
        if (dataUrl.length > 720_000) {
          dataUrl = await downscaleRasterImage(dataUrl, 128);
        }
      }

      if (dataUrl.length > 740_000) {
        notify('Processed icon is still too large (max 512 KB). Try a smaller PNG or WebP.', 'error');
        return;
      }

      setPanelLogoUrl(dataUrl);
      setIconPreviewError(false);
      notify('Icon loaded — click "Save General Settings" to apply.', 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to process icon image.', 'error');
    } finally {
      setProcessingIcon(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = panelName.trim();
    if (trimmedName.length < 2) {
      notify('Panel Name must be at least 2 characters.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await apiRequest<{ settings: PanelSettingsData }>('/api/admin/settings', {
        method: 'PATCH',
        token,
        body: {
          panel_name: trimmedName,
          panel_logo_url: panelLogoUrl.trim(),
          default_theme: defaultTheme,
          registration_enabled: registrationEnabled,
        },
      });
      hydrate(res.settings);
      onSettingsUpdated?.();
      notify('Panel branding & general settings saved.', 'success');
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

  const fetchAiModels = async (opts?: {
    providerOverride?: AiProviderType;
    baseUrlOverride?: string;
    keyOverride?: string;
    silent?: boolean;
  }) => {
    const prov = opts?.providerOverride ?? aiProvider;
    const base = opts?.baseUrlOverride ?? aiBaseUrl;
    const keyVal = (opts?.keyOverride ?? aiApiKeyInput).trim();
    const hasStored = Boolean(settings?.has_ai_api_key);
    if (!keyVal && !hasStored) {
      if (!opts?.silent) {
        notify('Enter or save an AI API Key first to fetch models.', 'info');
      }
      return;
    }

    const seq = ++modelFetchSeqRef.current;
    setFetchingModels(true);
    setModelsFetchError(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        models: AiModelOption[];
        count: number;
      }>('/api/admin/settings/ai/models', {
        method: 'POST',
        token,
        body: {
          ai_provider: prov,
          ai_base_url: base.trim(),
          ...(keyVal ? { ai_api_key: keyVal } : {}),
        },
      });
      if (seq !== modelFetchSeqRef.current) return;

      const list = Array.isArray(res.models) ? res.models : [];
      setAvailableModels(list);
      if (list.length > 0) {
        setAiModel((curr) => {
          if (curr && list.some((m) => m.id === curr)) return curr;
          return list[0].id;
        });
        setCustomModelMode(false);
      }
      if (!opts?.silent) {
        notify(`Fetched ${list.length} available model${list.length === 1 ? '' : 's'}.`, 'success');
      }
    } catch (err: unknown) {
      if (seq !== modelFetchSeqRef.current) return;
      const msg = err instanceof Error ? err.message : 'Unable to fetch models from API key.';
      setModelsFetchError(msg);
      if (!opts?.silent) {
        notify(msg, 'error');
      }
    } finally {
      if (seq === modelFetchSeqRef.current) {
        setFetchingModels(false);
      }
    }
  };

  // Auto-fetch models when opening the AI tab with an existing saved key, or when pasting a new API key
  useEffect(() => {
    if (activeTab !== 'ai') return;
    const typedKey = aiApiKeyInput.trim();
    if (typedKey.length >= 20) {
      const timer = window.setTimeout(() => {
        void fetchAiModels({ keyOverride: typedKey, silent: true });
      }, 550);
      return () => window.clearTimeout(timer);
    }
    if (!typedKey && settings?.has_ai_api_key && availableModels.length === 0) {
      void fetchAiModels({ silent: true });
    }
  }, [activeTab, aiApiKeyInput, aiProvider, settings?.has_ai_api_key]);

  const handleSaveAiOnly = async () => {
    setSaving(true);
    setAiTestResult(null);
    try {
      const res = await apiRequest<{ settings: PanelSettingsData }>('/api/admin/settings', {
        method: 'PATCH',
        token,
        body: {
          ai_enabled: aiEnabled,
          ai_provider: aiProvider,
          ai_model: aiModel.trim(),
          ai_base_url: aiBaseUrl.trim(),
          ...(aiApiKeyInput.trim() ? { ai_api_key: aiApiKeyInput.trim() } : {}),
        },
      });
      hydrate(res.settings);
      setAiApiKeyInput('');
      notify('AI & SMP Builder settings saved.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to save AI settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAndTestAiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setTestingAi(true);
    setAiTestResult(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        message: string;
        model: string;
        models?: AiModelOption[];
        settings: PanelSettingsData;
      }>('/api/admin/settings/ai/test', {
        method: 'POST',
        token,
        body: {
          ai_enabled: aiApiKeyInput.trim() && !settings?.has_ai_api_key ? true : aiEnabled,
          ai_provider: aiProvider,
          ai_model: aiModel.trim(),
          ai_base_url: aiBaseUrl.trim(),
          ...(aiApiKeyInput.trim() ? { ai_api_key: aiApiKeyInput.trim() } : {}),
        },
      });
      hydrate(res.settings);
      if (Array.isArray(res.models) && res.models.length > 0) {
        setAvailableModels(res.models);
        setModelsFetchError(null);
      }
      setAiApiKeyInput('');
      setAiTestResult({ ok: true, text: res.message });
      notify('AI API Key verified and connected.', 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'AI key verification failed.';
      setAiTestResult({ ok: false, text: msg });
      await loadSettings();
      notify(msg, 'error');
    } finally {
      setTestingAi(false);
    }
  };

  const handleClearAiKey = async () => {
    setSaving(true);
    setAiTestResult(null);
    try {
      const res = await apiRequest<{ settings: PanelSettingsData }>('/api/admin/settings', {
        method: 'PATCH',
        token,
        body: { clear_ai_api_key: true },
      });
      hydrate(res.settings);
      setAiApiKeyInput('');
      setAvailableModels([]);
      setModelsFetchError(null);
      notify('AI API Key removed and AI SMP Builder disabled.', 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to clear AI API Key.', 'error');
    } finally {
      setSaving(false);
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

      {/* 4-Tab Header */}
      <div className="flex flex-wrap gap-2 border-b pb-3" style={{ borderColor: 'var(--tc-border)' }}>
        {[
          { id: 'general' as SettingsTab, label: 'General', icon: Settings },
          { id: 'mail' as SettingsTab, label: 'Mail / SMTP', icon: Mail },
          { id: 'advanced' as SettingsTab, label: 'Advanced & Tunnels', icon: Sliders },
          { id: 'ai' as SettingsTab, label: 'AI & SMP Builder', icon: Sparkles },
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
        <form onSubmit={handleSaveGeneral} className="tc-card rounded-xl p-6 space-y-6">
          {/* Panel Branding: Icon Uploader + Live Name Preview */}
          <div className="rounded-xl p-5 tc-surface border space-y-5" style={{ borderColor: 'var(--tc-border)' }}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold tracking-tight">Panel Identity & Branding</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--tc-text-muted)' }}>
                  Customize the panel name, sidebar logo, login screen branding, and browser tab favicon.
                </p>
              </div>
              <div
                className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-lg border"
                style={{ backgroundColor: 'var(--tc-sidebar)', borderColor: 'var(--tc-border)' }}
              >
                {panelLogoUrl && !iconPreviewError ? (
                  <img
                    src={panelLogoUrl}
                    alt={panelName || 'Panel Icon'}
                    onError={() => setIconPreviewError(true)}
                    className="w-5 h-5 rounded object-contain shrink-0"
                  />
                ) : (
                  <BrandMark size={20} />
                )}
                <span className="text-xs font-bold truncate max-w-[160px]">
                  {panelName.trim() || 'TigerCloud Panel'}
                </span>
                <span className="text-[10px] font-mono" style={{ color: 'var(--tc-text-dim)' }}>
                  Live Preview
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
              {/* Panel Name Changer */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold" style={{ color: 'var(--tc-text-secondary)' }}>
                  Panel Name
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={64}
                  value={panelName}
                  onChange={(e) => setPanelName(e.target.value)}
                  placeholder="TigerCloud Panel"
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
                />
                <p className="text-[11px]" style={{ color: 'var(--tc-text-dim)' }}>
                  Shown in the top navbar, login screen, and browser tab title (2–64 characters).
                </p>
              </div>

              {/* Panel Icon Uploader */}
              <div className="space-y-2.5">
                <label className="block text-xs font-semibold" style={{ color: 'var(--tc-text-secondary)' }}>
                  Panel Icon / Logo
                </label>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/x-icon,.ico"
                  onChange={(e) => void handleIconFileSelect(e.target.files?.[0])}
                  className="hidden"
                />

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    void handleIconFileSelect(e.dataTransfer.files?.[0]);
                  }}
                  className="rounded-xl p-3.5 border border-dashed flex flex-wrap items-center gap-3.5 transition-colors"
                  style={{
                    borderColor: dragActive ? 'var(--tc-accent)' : 'var(--tc-border)',
                    backgroundColor: dragActive ? 'var(--tc-accent-soft)' : 'rgba(0,0,0,0.12)',
                  }}
                >
                  <div
                    className="w-12 h-12 rounded-xl border flex items-center justify-center shrink-0 overflow-hidden"
                    style={{ backgroundColor: 'var(--tc-sidebar)', borderColor: 'var(--tc-border)' }}
                  >
                    {panelLogoUrl && !iconPreviewError ? (
                      <img
                        src={panelLogoUrl}
                        alt="Panel Icon Preview"
                        onError={() => setIconPreviewError(true)}
                        className="w-10 h-10 object-contain"
                      />
                    ) : (
                      <BrandMark size={32} />
                    )}
                  </div>

                  <div className="flex-1 min-w-[160px] space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={processingIcon}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-50"
                        style={{
                          backgroundColor: 'var(--tc-accent-soft)',
                          borderColor: 'var(--tc-accent-border)',
                          color: 'var(--tc-accent)',
                        }}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {processingIcon ? 'Processing...' : 'Upload Icon'}
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowUrlInput((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer"
                        style={{
                          backgroundColor: 'var(--tc-surface)',
                          borderColor: 'var(--tc-border)',
                          color: 'var(--tc-text-secondary)',
                        }}
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        {showUrlInput ? 'Hide URL' : 'Paste URL'}
                      </button>

                      {panelLogoUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            setPanelLogoUrl('');
                            setIconPreviewError(false);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Reset
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] flex items-center gap-1" style={{ color: 'var(--tc-text-dim)' }}>
                      <ImagePlus className="w-3 h-3 shrink-0" />
                      Drop or upload PNG, JPG, WebP, GIF, or ICO (auto-resized cleanly).
                    </p>
                  </div>
                </div>

                {showUrlInput && (
                  <input
                    type="text"
                    value={panelLogoUrl.startsWith('data:') ? '' : panelLogoUrl}
                    onChange={(e) => {
                      setIconPreviewError(false);
                      setPanelLogoUrl(e.target.value);
                    }}
                    placeholder="https://example.com/logo.png or /assets/logo.png"
                    className="w-full px-3.5 py-2 rounded-lg text-xs font-mono tc-input"
                  />
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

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
      {/* TAB 4: AI & SMP BUILDER */}
      {activeTab === 'ai' && (
        <form onSubmit={handleSaveAndTestAiKey} className="tc-card rounded-xl p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4" style={{ borderColor: 'var(--tc-border)' }}>
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--tc-accent)' }} />
              <div>
                <h2 className="font-display text-base font-bold">AI &amp; SMP Builder Configuration</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--tc-text-muted)' }}>
                  Connect your Google Gemini or OpenAI-compatible key to unlock one-click SMP provisioning for server owners.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {settings?.has_ai_api_key && settings?.ai_last_tested_ok ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold border bg-emerald-500/15 text-emerald-400 border-emerald-500/30 whitespace-nowrap">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Connected
                </span>
              ) : settings?.has_ai_api_key ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold border bg-amber-500/15 text-amber-300 border-amber-500/30 whitespace-nowrap">
                  Configured (Untested)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold border tc-surface whitespace-nowrap" style={{ color: 'var(--tc-text-muted)' }}>
                  Not Configured
                </span>
              )}
            </div>
          </div>

          {/* Enable AI SMP Builder Toggle */}
          <div className="rounded-xl p-4 tc-surface flex items-center justify-between gap-4 border" style={{ borderColor: 'var(--tc-border)' }}>
            <div>
              <div className="text-sm font-semibold">Enable AI SMP Builder</div>
              <div className="text-xs mt-0.5" style={{ color: 'var(--tc-text-muted)' }}>
                Remains disabled until a valid AI API Key is saved. Server users never see the secret key.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={aiEnabled}
              disabled={!settings?.has_ai_api_key && !aiApiKeyInput.trim()}
              onClick={() => setAiEnabled((v) => !v)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-45 cursor-pointer ${
                aiEnabled ? 'bg-emerald-500' : 'bg-slate-600'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  aiEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                AI Provider
              </label>
              <select
                value={aiProvider}
                onChange={(e) => {
                  const nextProv = e.target.value === 'openai' ? 'openai' : 'gemini';
                  setAiProvider(nextProv);
                  setAvailableModels([]);
                  setModelsFetchError(null);
                  if (nextProv === 'openai' && (!aiModel || aiModel.startsWith('gemini'))) {
                    setAiModel('gpt-4o-mini');
                  } else if (nextProv === 'gemini' && (!aiModel || aiModel.startsWith('gpt-'))) {
                    setAiModel('gemini-2.5-flash');
                  }
                }}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              >
                <option value="gemini">Google Gemini (@google/genai)</option>
                <option value="openai">OpenAI-Compatible</option>
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-semibold" style={{ color: 'var(--tc-text-secondary)' }}>
                  Model Name
                </label>
                <div className="flex items-center gap-2">
                  {availableModels.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCustomModelMode((v) => !v)}
                      className="text-[11px] font-semibold hover:underline cursor-pointer"
                      style={{ color: 'var(--tc-accent)' }}
                    >
                      {customModelMode ? 'Use Fetched List' : 'Enter Custom'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={fetchingModels || (!aiApiKeyInput.trim() && !settings?.has_ai_api_key)}
                    onClick={() => void fetchAiModels()}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold disabled:opacity-45 cursor-pointer"
                    style={{ color: 'var(--tc-accent)' }}
                  >
                    <RefreshCw className={`w-3 h-3 ${fetchingModels ? 'animate-spin' : ''}`} />
                    {fetchingModels ? 'Fetching...' : 'Fetch Models'}
                  </button>
                </div>
              </div>

              {availableModels.length > 0 && !customModelMode ? (
                <select
                  value={availableModels.some((m) => m.id === aiModel) ? aiModel : availableModels[0].id}
                  onChange={(e) => setAiModel(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
                >
                  {availableModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={aiModel}
                  onChange={(e) => setAiModel(e.target.value)}
                  placeholder={aiProvider === 'openai' ? 'gpt-4o-mini' : 'gemini-2.5-flash'}
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
                />
              )}

              <div className="mt-1 text-[11px]" style={{ color: modelsFetchError ? '#fb7185' : 'var(--tc-text-dim)' }}>
                {fetchingModels
                  ? 'Auto-fetching available models from your API key...'
                  : modelsFetchError
                    ? modelsFetchError
                    : availableModels.length > 0
                      ? `Loaded ${availableModels.length} model${availableModels.length === 1 ? '' : 's'} automatically from API key.`
                      : 'Paste an API key below to auto-fetch available models.'}
              </div>
            </div>

            {aiProvider === 'openai' && (
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tc-text-secondary)' }}>
                  OpenAI-Compatible Base URL (HTTPS)
                </label>
                <input
                  type="url"
                  value={aiBaseUrl}
                  onChange={(e) => setAiBaseUrl(e.target.value)}
                  placeholder="https://api.openai.com/v1"
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
                />
              </div>
            )}

            <div className="md:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-semibold" style={{ color: 'var(--tc-text-secondary)' }}>
                  AI API Key
                </label>
                <span className="text-xs font-mono" style={{ color: settings?.has_ai_api_key ? '#34d399' : 'var(--tc-text-dim)' }}>
                  {settings?.has_ai_api_key
                    ? `Configured (${settings.ai_api_key_preview || 'Stored'})`
                    : 'Not Configured'}
                </span>
              </div>
              <input
                type="password"
                value={aiApiKeyInput}
                onChange={(e) => setAiApiKeyInput(e.target.value)}
                autoComplete="new-password"
                placeholder={
                  settings?.has_ai_api_key
                    ? 'Stored securely — paste a new key only to replace it'
                    : aiProvider === 'openai'
                      ? 'sk-...'
                      : 'AIzaSy...'
                }
                className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
              />
            </div>
          </div>

          {aiTestResult && (
            <div
              className={`rounded-lg p-3.5 text-xs border ${
                aiTestResult.ok
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
              }`}
            >
              {aiTestResult.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex flex-wrap items-center gap-2">
              {settings?.has_ai_api_key && (
                <button
                  type="button"
                  disabled={saving || testingAi}
                  onClick={handleClearAiKey}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg text-xs font-semibold bg-rose-500/15 text-rose-400 border border-rose-500/30 whitespace-nowrap disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove Key
                </button>
              )}
              {settings?.has_ai_api_key && (
                <button
                  type="button"
                  disabled={saving || testingAi}
                  onClick={handleSaveAiOnly}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-bold tc-surface whitespace-nowrap disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Saving...' : 'Save Toggle & Model'}
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={testingAi || saving || (!aiApiKeyInput.trim() && !settings?.has_ai_api_key)}
              className="tc-btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs whitespace-nowrap disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              {testingAi ? 'Testing AI Connection...' : 'Save & Test AI Key'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
