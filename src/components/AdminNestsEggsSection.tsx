import React, { useRef, useState } from 'react';
import { Download, Layers, Plus, Trash2, Upload, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { EggItem, NestItem } from '../types';
import { useToast } from './ToastProvider';

interface AdminNestsEggsSectionProps {
  token: string;
  nests: NestItem[];
  onRefresh: () => void;
}

export function AdminNestsEggsSection({
  token,
  nests,
  onRefresh,
}: AdminNestsEggsSectionProps) {
  const { notify } = useToast();

  // Create Nest
  const [nestName, setNestName] = useState('');
  const [nestDesc, setNestDesc] = useState('');
  const [creatingNest, setCreatingNest] = useState(false);

  // Create / Import Egg
  const [eggNestId, setEggNestId] = useState<string>(nests[0] ? String(nests[0].id) : '');
  const [eggName, setEggName] = useState('');
  const [eggImage, setEggImage] = useState('eclipse-temurin:21-jre');
  const [eggStartup, setEggStartup] = useState('java -Xms128M -Xmx{{SERVER_MEMORY}}M -jar {{SERVER_JARFILE}}');
  const [eggDesc, setEggDesc] = useState('');
  const [creatingEgg, setCreatingEgg] = useState(false);

  // Import JSON modal state
  const [showImport, setShowImport] = useState(false);
  const [importNestId, setImportNestId] = useState<string>(nests[0] ? String(nests[0].id) : '');
  const [importJsonText, setImportJsonText] = useState('');
  const [importing, setImporting] = useState(false);
  const jsonFileRef = useRef<HTMLInputElement | null>(null);

  const handleCreateNest = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingNest(true);
    try {
      await apiRequest('/api/admin/nests', {
        method: 'POST',
        token,
        body: { name: nestName, description: nestDesc },
      });
      setNestName('');
      setNestDesc('');
      notify('Service Nest created.', 'success');
      onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create nest.', 'error');
    } finally {
      setCreatingNest(false);
    }
  };

  const handleCreateEgg = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingEgg(true);
    try {
      await apiRequest('/api/admin/eggs', {
        method: 'POST',
        token,
        body: {
          nest_id: Number(eggNestId || nests[0]?.id),
          name: eggName,
          description: eggDesc,
          docker_image: eggImage,
          startup_command: eggStartup,
        },
      });
      setEggName('');
      setEggDesc('');
      notify('Custom Egg template created.', 'success');
      onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create egg.', 'error');
    } finally {
      setCreatingEgg(false);
    }
  };

  const handleExportEgg = async (egg: EggItem) => {
    try {
      const jsonObj = await apiRequest<Record<string, unknown>>(`/api/admin/eggs/${egg.id}/export`, {
        token,
      });
      const blob = new Blob([JSON.stringify(jsonObj, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `egg-${egg.slug}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      notify(`Exported ${egg.name} (PTDL_v2 JSON).`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Export failed.', 'error');
    }
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setImportJsonText(String(reader.result ?? ''));
    reader.readAsText(file);
  };

  const handleImportEgg = async (e: React.FormEvent) => {
    e.preventDefault();
    setImporting(true);
    try {
      await apiRequest('/api/admin/eggs/import', {
        method: 'POST',
        token,
        body: {
          nest_id: Number(importNestId || nests[0]?.id),
          egg_json: importJsonText,
        },
      });
      setShowImport(false);
      setImportJsonText('');
      notify('Imported Egg JSON template successfully.', 'success');
      onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Egg import failed.', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleDeleteEgg = async (egg: EggItem) => {
    try {
      await apiRequest(`/api/admin/eggs/${egg.id}`, { method: 'DELETE', token });
      notify(`Deleted egg "${egg.name}".`, 'info');
      onRefresh();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to delete egg.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Action Strip + Import Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-white">
            Service Nests & Eggs (PTDL_v2 Compatible)
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Pre-seeded Minecraft, Discord Bot, and Generic Linux containers with JSON import/export.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setShowImport((v) => !v);
            if (!importNestId && nests[0]) setImportNestId(String(nests[0].id));
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          Import Egg (.json)
        </button>
      </div>

      {/* Import Egg Panel */}
      {showImport && (
        <form
          onSubmit={handleImportEgg}
          className="bg-[#111827] border border-[#00F0FF]/40 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-[#00F0FF]">
              Import Pterodactyl / TigerCloud Egg JSON
            </h3>
            <button
              type="button"
              onClick={() => setShowImport(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="imp-nest" className="block text-[11px] text-slate-400 mb-1">
                Target Nest
              </label>
              <select
                id="imp-nest"
                value={importNestId || (nests[0] ? String(nests[0].id) : '')}
                onChange={(e) => setImportNestId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs text-white"
              >
                {nests.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Load .json File</label>
              <input
                ref={jsonFileRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportFileChange}
                className="w-full text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-[#1A2438] file:text-[#00F0FF] file:text-xs file:cursor-pointer"
              />
            </div>
          </div>
          <textarea
            rows={6}
            required
            value={importJsonText}
            onChange={(e) => setImportJsonText(e.target.value)}
            placeholder='{"name":"Custom Egg","startup":"node index.js","docker_images":{"Node 20":"node:20-alpine"},"variables":[]}'
            className="w-full p-3 rounded-lg bg-[#060911] border border-slate-800 font-mono text-xs text-slate-100 focus:outline-none focus:border-[#00F0FF]"
          />
          <button
            type="submit"
            disabled={importing}
            className="px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] cursor-pointer"
          >
            {importing ? 'Importing...' : 'Import Egg Template'}
          </button>
        </form>
      )}

      {/* Create Nest & Create Egg Forms */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form
          onSubmit={handleCreateNest}
          className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3"
        >
          <h3 className="font-display text-sm font-semibold text-white">Create Nest</h3>
          <input
            type="text"
            required
            placeholder="Nest Name (e.g. Source Engine)"
            value={nestName}
            onChange={(e) => setNestName(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs text-white"
          />
          <input
            type="text"
            placeholder="Description"
            value={nestDesc}
            onChange={(e) => setNestDesc(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs text-white"
          />
          <button
            type="submit"
            disabled={creatingNest}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1A2438] border border-slate-700 text-xs font-semibold text-white hover:border-[#00F0FF] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#00F0FF]" />
            Add Nest
          </button>
        </form>

        <form
          onSubmit={handleCreateEgg}
          className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3"
        >
          <h3 className="font-display text-sm font-semibold text-white">Create Egg Template</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <select
              value={eggNestId || (nests[0] ? String(nests[0].id) : '')}
              onChange={(e) => setEggNestId(e.target.value)}
              className="px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs text-white"
            >
              {nests.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="Egg Name (e.g. Fabric 1.21)"
              value={eggName}
              onChange={(e) => setEggName(e.target.value)}
              className="px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs text-white"
            />
          </div>
          <input
            type="text"
            required
            placeholder="Docker Image (e.g. eclipse-temurin:21-jre)"
            value={eggImage}
            onChange={(e) => setEggImage(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 font-mono text-xs text-white"
          />
          <input
            type="text"
            required
            placeholder="Startup Command"
            value={eggStartup}
            onChange={(e) => setEggStartup(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-800 font-mono text-xs text-white"
          />
          <button
            type="submit"
            disabled={creatingEgg}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Create Egg
          </button>
        </form>
      </div>

      {/* Nests & Eggs Catalog */}
      <div className="space-y-4">
        {nests.map((nest) => (
          <div
            key={nest.id}
            className="bg-[#111827] border border-slate-800/90 rounded-xl overflow-hidden"
          >
            <div className="px-5 py-3.5 bg-[#0B0F19] border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Layers className="w-4 h-4 text-[#00F0FF]" />
                <h3 className="font-display text-sm font-semibold text-white">{nest.name}</h3>
                <span className="text-xs text-slate-500">{nest.description}</span>
              </div>
              <span className="font-mono text-xs text-slate-400">{nest.eggs.length} egg(s)</span>
            </div>

            <div className="divide-y divide-slate-800/70">
              {nest.eggs.map((egg) => (
                <div
                  key={egg.id}
                  className="px-5 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 hover:bg-[#0B0F19]/40"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-white">{egg.name}</span>
                      <code className="px-2 py-0.5 rounded bg-[#0B0F19] border border-slate-800 font-mono text-[11px] text-[#00F0FF]">
                        {egg.docker_image}
                      </code>
                    </div>
                    <p className="text-xs text-slate-400">{egg.description}</p>
                    <code className="block font-mono text-[11px] text-slate-500 truncate">
                      {egg.startup_command}
                    </code>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleExportEgg(egg)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs text-slate-200 hover:border-[#00F0FF] hover:text-[#00F0FF] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteEgg(egg)}
                      aria-label={`Delete egg ${egg.name}`}
                      className="p-1.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 hover:bg-red-500/20 cursor-pointer"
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
