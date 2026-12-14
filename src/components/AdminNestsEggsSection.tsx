import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Box,
  Download,
  Edit3,
  FileJson,
  Plus,
  Save,
  Settings,
  Sliders,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { EggItem, EggVariable, NestItem } from '../types';
import { useToast } from './ToastProvider';

interface AdminNestsEggsSectionProps {
  token: string;
  nests: NestItem[];
  onRefresh: () => Promise<void>;
}

type EggEditorTab = 'configuration' | 'variables' | 'json';

export function AdminNestsEggsSection({ token, nests, onRefresh }: AdminNestsEggsSectionProps) {
  const { notify } = useToast();

  // Create Nest / Egg / Import modals
  const [showNewNest, setShowNewNest] = useState(false);
  const [nestName, setNestName] = useState('');
  const [nestDesc, setNestDesc] = useState('');

  const [showImport, setShowImport] = useState(false);
  const [importNestId, setImportNestId] = useState<string>(nests[0] ? String(nests[0].id) : '');
  const [importJsonText, setImportJsonText] = useState('');

  const [showNewEggNestId, setShowNewEggNestId] = useState<number | null>(null);
  const [newEggName, setNewEggName] = useState('');
  const [newEggImage, setNewEggImage] = useState('eclipse-temurin:21-jre');
  const [newEggStartup, setNewEggStartup] = useState('java -Xmx{{MAX_RAM}}M -jar {{SERVER_JARFILE}} nogui');

  // Selected Egg 3-Tab Editor
  const [selectedEggId, setSelectedEggId] = useState<number | null>(null);
  const [editorTab, setEditorTab] = useState<EggEditorTab>('configuration');
  const [savingEgg, setSavingEgg] = useState(false);

  const [edName, setEdName] = useState('');
  const [edDesc, setEdDesc] = useState('');
  const [edImagesText, setEdImagesText] = useState('');
  const [edStartup, setEdStartup] = useState('');
  const [edStop, setEdStop] = useState('stop');
  const [edConfigFiles, setEdConfigFiles] = useState('{}');
  const [edLogConfig, setEdLogConfig] = useState('{}');
  const [edVars, setEdVars] = useState<EggVariable[]>([]);

  const selectedEgg = useMemo(() => {
    for (const n of nests) {
      const found = n.eggs.find((e) => e.id === selectedEggId);
      if (found) return { ...found, nestName: n.name };
    }
    return null;
  }, [nests, selectedEggId]);

  const openEggEditor = (egg: EggItem) => {
    setSelectedEggId(egg.id);
    setEditorTab('configuration');
    setEdName(egg.name);
    setEdDesc(egg.description || '');
    setEdImagesText((egg.docker_images?.length ? egg.docker_images : [egg.docker_image]).join('\n'));
    setEdStartup(egg.startup_command);
    setEdStop(egg.stop_command || 'stop');
    setEdConfigFiles(JSON.stringify(egg.config_files ?? {}, null, 2));
    setEdLogConfig(JSON.stringify(egg.log_config ?? {}, null, 2));
    setEdVars(egg.variables ? [...egg.variables] : []);
  };

  const handleSaveEgg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEgg) return;
    setSavingEgg(true);
    try {
      let parsedConfigFiles: Record<string, unknown> = {};
      let parsedLogConfig: Record<string, unknown> = {};
      try {
        parsedConfigFiles = JSON.parse(edConfigFiles || '{}');
      } catch {
        throw new Error('Config Files must be valid JSON.');
      }
      try {
        parsedLogConfig = JSON.parse(edLogConfig || '{}');
      } catch {
        throw new Error('Log Config must be valid JSON.');
      }

      const images = edImagesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      if (images.length === 0) throw new Error('Provide at least one Docker image.');

      await apiRequest(`/api/admin/eggs/${selectedEgg.id}`, {
        method: 'PATCH',
        token,
        body: {
          name: edName,
          description: edDesc,
          docker_image: images[0],
          docker_images: images,
          startup_command: edStartup,
          stop_command: edStop,
          config_files: parsedConfigFiles,
          log_config: parsedLogConfig,
          variables: edVars,
        },
      });
      await onRefresh();
      notify(`Saved Egg "${edName}".`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save Egg.', 'error');
    } finally {
      setSavingEgg(false);
    }
  };

  const handleExportEgg = async (egg: EggItem) => {
    try {
      const data = await apiRequest<Record<string, unknown>>(`/api/admin/eggs/${egg.id}/export`, { token });
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `egg-${egg.slug}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify(`Exported ${egg.name} as PTDL_v2 JSON.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Export failed.', 'error');
    }
  };

  const handleImportEgg = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/eggs/import', {
        method: 'POST',
        token,
        body: {
          nest_id: Number(importNestId || nests[0]?.id),
          egg_json: importJsonText,
        },
      });
      setImportJsonText('');
      setShowImport(false);
      await onRefresh();
      notify('Imported Pterodactyl Egg JSON successfully.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to import Egg JSON.', 'error');
    }
  };

  const handleCreateNest = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/nests', {
        method: 'POST',
        token,
        body: { name: nestName, description: nestDesc },
      });
      setNestName('');
      setNestDesc('');
      setShowNewNest(false);
      await onRefresh();
      notify(`Created nest "${nestName}".`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create nest.', 'error');
    }
  };

  const handleCreateEgg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showNewEggNestId) return;
    try {
      await apiRequest('/api/admin/eggs', {
        method: 'POST',
        token,
        body: {
          nest_id: showNewEggNestId,
          name: newEggName,
          docker_image: newEggImage,
          startup_command: newEggStartup,
        },
      });
      setNewEggName('');
      setShowNewEggNestId(null);
      await onRefresh();
      notify(`Created egg "${newEggName}".`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create egg.', 'error');
    }
  };

  const handleDeleteEgg = async (egg: EggItem) => {
    try {
      await apiRequest(`/api/admin/eggs/${egg.id}`, { method: 'DELETE', token });
      if (selectedEggId === egg.id) setSelectedEggId(null);
      await onRefresh();
      notify(`Deleted egg "${egg.name}".`, 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to delete egg.', 'error');
    }
  };

  const addVariable = () => {
    setEdVars((prev) => [
      ...prev,
      {
        name: 'Custom Variable',
        description: 'Environment variable description',
        env_variable: 'CUSTOM_VAR',
        default_value: '',
        rules: 'nullable|string',
      },
    ]);
  };

  // =========================================================================
  // PTERODACTYL 3-TAB EGG EDITOR VIEW
  // =========================================================================
  if (selectedEgg) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSelectedEggId(null)}
              className="p-2 rounded-lg tc-surface"
              title="Back to Nests"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-2xl font-bold tracking-tight">{selectedEgg.name}</h1>
                <span className="text-xs font-mono px-2 py-0.5 rounded tc-surface">{selectedEgg.nestName}</span>
              </div>
              <p className="text-xs font-mono mt-0.5" style={{ color: 'var(--tc-text-muted)' }}>
                UUID: {selectedEgg.uuid} · Slug: {selectedEgg.slug}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleExportEgg(selectedEgg)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold tc-surface whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" style={{ color: 'var(--tc-accent)' }} />
            Export PTDL_v2 JSON
          </button>
        </div>

        {/* 3 Egg Editor Tabs */}
        <div className="flex flex-wrap gap-2 border-b pb-3" style={{ borderColor: 'var(--tc-border)' }}>
          {[
            { id: 'configuration' as EggEditorTab, label: 'Configuration', icon: Settings },
            { id: 'variables' as EggEditorTab, label: `Variables (${edVars.length})`, icon: Sliders },
            { id: 'json' as EggEditorTab, label: 'Import / Export JSON', icon: FileJson },
          ].map((t) => {
            const Icon = t.icon;
            const active = editorTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setEditorTab(t.id)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap border"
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

        <form onSubmit={handleSaveEgg} className="space-y-5">
          {editorTab === 'configuration' && (
            <div className="tc-card rounded-xl p-6 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Egg Name</label>
                  <input
                    type="text"
                    required
                    value={edName}
                    onChange={(e) => setEdName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Stop Command</label>
                  <input
                    type="text"
                    required
                    value={edStop}
                    onChange={(e) => setEdStop(e.target.value)}
                    placeholder="stop or ^C"
                    className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tc-input"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold mb-1.5">Description</label>
                  <input
                    type="text"
                    value={edDesc}
                    onChange={(e) => setEdDesc(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold mb-1.5">Startup Command</label>
                  <textarea
                    rows={2}
                    required
                    value={edStartup}
                    onChange={(e) => setEdStartup(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg text-xs font-mono tc-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Docker Images (one per line)</label>
                  <textarea
                    rows={4}
                    required
                    value={edImagesText}
                    onChange={(e) => setEdImagesText(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg text-xs font-mono tc-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Configuration Files Parser (JSON)</label>
                  <textarea
                    rows={4}
                    value={edConfigFiles}
                    onChange={(e) => setEdConfigFiles(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg text-xs font-mono tc-input"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold mb-1.5">Log Configuration (JSON)</label>
                  <textarea
                    rows={2}
                    value={edLogConfig}
                    onChange={(e) => setEdLogConfig(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg text-xs font-mono tc-input"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingEgg}
                  className="tc-btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs whitespace-nowrap"
                >
                  <Save className="w-4 h-4" />
                  {savingEgg ? 'Saving...' : 'Save Configuration'}
                </button>
              </div>
            </div>
          )}

          {editorTab === 'variables' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-xs" style={{ color: 'var(--tc-text-muted)' }}>
                  Define Pterodactyl environment variables interpolated into the startup command via{' '}
                  <code className="font-mono">{'{{ENV_VARIABLE}}'}</code>.
                </p>
                <button
                  type="button"
                  onClick={addVariable}
                  className="tc-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Variable
                </button>
              </div>

              {edVars.length === 0 ? (
                <div className="tc-card rounded-xl p-8 text-center text-xs" style={{ color: 'var(--tc-text-muted)' }}>
                  No environment variables defined yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {edVars.map((v, idx) => (
                    <div key={idx} className="tc-card rounded-xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold font-mono" style={{ color: 'var(--tc-accent)' }}>
                          {v.env_variable || `VAR_${idx + 1}`}
                        </span>
                        <button
                          type="button"
                          onClick={() => setEdVars((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1.5 rounded bg-rose-500/15 text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                        <input
                          type="text"
                          value={v.name}
                          onChange={(e) =>
                            setEdVars((prev) => prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)))
                          }
                          placeholder="Display Name"
                          className="px-3 py-2 rounded-lg text-xs tc-input"
                        />
                        <input
                          type="text"
                          value={v.env_variable}
                          onChange={(e) =>
                            setEdVars((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, env_variable: e.target.value.toUpperCase() } : item))
                            )
                          }
                          placeholder="ENV_VARIABLE"
                          className="px-3 py-2 rounded-lg text-xs font-mono tc-input"
                        />
                        <input
                          type="text"
                          value={v.default_value}
                          onChange={(e) =>
                            setEdVars((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, default_value: e.target.value } : item))
                            )
                          }
                          placeholder="Default Value"
                          className="px-3 py-2 rounded-lg text-xs font-mono tc-input"
                        />
                        <input
                          type="text"
                          value={v.rules}
                          onChange={(e) =>
                            setEdVars((prev) => prev.map((item, i) => (i === idx ? { ...item, rules: e.target.value } : item)))
                          }
                          placeholder="required|string"
                          className="px-3 py-2 rounded-lg text-xs font-mono tc-input"
                        />
                      </div>
                      <input
                        type="text"
                        value={v.description}
                        onChange={(e) =>
                          setEdVars((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, description: e.target.value } : item))
                          )
                        }
                        placeholder="Help description shown to server owners"
                        className="w-full px-3 py-2 rounded-lg text-xs tc-input"
                      />
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingEgg}
                  className="tc-btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs whitespace-nowrap"
                >
                  <Save className="w-4 h-4" />
                  {savingEgg ? 'Saving...' : 'Save Variables'}
                </button>
              </div>
            </div>
          )}

          {editorTab === 'json' && (
            <div className="tc-card rounded-xl p-6 space-y-4">
              <h2 className="font-display text-base font-bold">Pterodactyl PTDL_v2 JSON Compatibility</h2>
              <p className="text-xs" style={{ color: 'var(--tc-text-muted)' }}>
                Export this Egg as a standard Pterodactyl <code className="font-mono">PTDL_v2</code> JSON file or upload any community Pterodactyl Egg JSON into TigerCloud Panel.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => handleExportEgg(selectedEgg)}
                  className="tc-btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  Download egg-{selectedEgg.slug}.json
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedEggId(null);
                    setShowImport(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-bold tc-surface whitespace-nowrap"
                >
                  <Upload className="w-4 h-4" style={{ color: 'var(--tc-accent)' }} />
                  Import Another Egg JSON
                </button>
              </div>
            </div>
          )}
        </form>
      </div>
    );
  }

  // =========================================================================
  // NESTS & EGGS DIRECTORY VIEW
  // =========================================================================
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Nests & Eggs</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--tc-text-muted)' }}>
            Manage Minecraft, Discord Bots, Voice Servers, and Generic Linux container templates with full PTDL_v2 JSON Import/Export.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowImport((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold tc-surface whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" style={{ color: 'var(--tc-accent)' }} />
            Import Egg JSON
          </button>
          <button
            type="button"
            onClick={() => setShowNewNest((v) => !v)}
            className="tc-btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Create Nest
          </button>
        </div>
      </div>

      {showNewNest && (
        <form onSubmit={handleCreateNest} className="tc-card rounded-xl p-5 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[180px]">
            <label className="block text-xs font-semibold mb-1">Nest Name</label>
            <input
              type="text"
              required
              value={nestName}
              onChange={(e) => setNestName(e.target.value)}
              placeholder="Source Engine Games"
              className="w-full px-3 py-2 rounded-lg text-sm tc-input"
            />
          </div>
          <div className="flex-[2] min-w-[220px]">
            <label className="block text-xs font-semibold mb-1">Description</label>
            <input
              type="text"
              value={nestDesc}
              onChange={(e) => setNestDesc(e.target.value)}
              placeholder="Dedicated game server runtime templates"
              className="w-full px-3 py-2 rounded-lg text-sm tc-input"
            />
          </div>
          <button type="submit" className="tc-btn-primary px-4 py-2 rounded-lg text-xs whitespace-nowrap">
            Save Nest
          </button>
        </form>
      )}

      {showImport && (
        <form onSubmit={handleImportEgg} className="tc-card rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--tc-border)' }}>
            <h2 className="font-display text-base font-bold">Import Pterodactyl Egg (PTDL_v2 JSON)</h2>
            <button type="button" onClick={() => setShowImport(false)} className="p-1 rounded">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5">Target Nest</label>
              <select
                value={importNestId || nests[0]?.id || ''}
                onChange={(e) => setImportNestId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm tc-input"
              >
                {nests.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">Upload .json File</label>
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => setImportJsonText(String(reader.result ?? ''));
                  reader.readAsText(file);
                }}
                className="w-full px-3 py-2 rounded-lg text-xs tc-input"
              />
            </div>
          </div>
          <textarea
            rows={6}
            required
            value={importJsonText}
            onChange={(e) => setImportJsonText(e.target.value)}
            placeholder='Paste official Pterodactyl PTDL_v2 Egg JSON here...'
            className="w-full px-3.5 py-2.5 rounded-lg text-xs font-mono tc-input"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowImport(false)} className="px-4 py-2 rounded-lg text-xs font-semibold tc-surface">
              Cancel
            </button>
            <button type="submit" className="tc-btn-primary px-5 py-2 rounded-lg text-xs whitespace-nowrap">
              Import Egg
            </button>
          </div>
        </form>
      )}

      {showNewEggNestId && (
        <form onSubmit={handleCreateEgg} className="tc-card rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold">New Egg Template</h3>
            <button type="button" onClick={() => setShowNewEggNestId(null)}>
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={newEggName}
              onChange={(e) => setNewEggName(e.target.value)}
              placeholder="Egg Name (e.g. Fabric 1.21)"
              className="px-3 py-2 rounded-lg text-sm tc-input"
            />
            <input
              type="text"
              required
              value={newEggImage}
              onChange={(e) => setNewEggImage(e.target.value)}
              placeholder="Docker Image"
              className="px-3 py-2 rounded-lg text-xs font-mono tc-input"
            />
            <input
              type="text"
              required
              value={newEggStartup}
              onChange={(e) => setNewEggStartup(e.target.value)}
              placeholder="Startup Command"
              className="px-3 py-2 rounded-lg text-xs font-mono tc-input"
            />
          </div>
          <div className="flex justify-end">
            <button type="submit" className="tc-btn-primary px-4 py-2 rounded-lg text-xs">
              Create Egg
            </button>
          </div>
        </form>
      )}

      <div className="space-y-5">
        {nests.map((nest) => (
          <div key={nest.id} className="tc-card rounded-xl overflow-hidden">
            <div
              className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 border-b"
              style={{ borderColor: 'var(--tc-border)', backgroundColor: 'var(--tc-surface)' }}
            >
              <div className="flex items-center gap-2.5">
                <Box className="w-4 h-4" style={{ color: 'var(--tc-accent)' }} />
                <div>
                  <h2 className="font-display text-sm font-bold">{nest.name}</h2>
                  <p className="text-xs" style={{ color: 'var(--tc-text-muted)' }}>
                    {nest.description}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowNewEggNestId(nest.id)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold tc-card whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" style={{ color: 'var(--tc-accent)' }} />
                Add Egg
              </button>
            </div>

            <div className="divide-y" style={{ borderColor: 'var(--tc-border)' }}>
              {nest.eggs.map((egg) => (
                <div
                  key={egg.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => openEggEditor(egg)}
                      className="font-bold text-sm hover:underline text-left"
                      style={{ color: 'var(--tc-accent)' }}
                    >
                      {egg.name}
                    </button>
                    <p className="text-xs truncate" style={{ color: 'var(--tc-text-muted)' }}>
                      {egg.description}
                    </p>
                    <div className="text-[11px] font-mono mt-1 flex flex-wrap gap-3" style={{ color: 'var(--tc-text-secondary)' }}>
                      <span>Image: {egg.docker_image}</span>
                      <span>Variables: {egg.variables?.length ?? 0}</span>
                      <span>Stop: {egg.stop_command || 'stop'}</span>
                    </div>
                  </div>
                  <div className="inline-flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEggEditor(egg)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold tc-surface whitespace-nowrap"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit Egg
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportEgg(egg)}
                      title="Export PTDL_v2 JSON"
                      className="p-1.5 rounded-lg tc-surface"
                    >
                      <Download className="w-3.5 h-3.5" style={{ color: 'var(--tc-accent)' }} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteEgg(egg)}
                      title="Delete Egg"
                      className="p-1.5 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
