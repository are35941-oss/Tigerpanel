import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  FileCode2,
  FilePlus,
  Folder,
  FolderPlus,
  Save,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatBytes, formatShortDate } from '../lib/format';
import { FileEntry } from '../types';

interface ServerFilesTabProps {
  serverId: number;
  token: string;
}

export function ServerFilesTab({ serverId, token }: ServerFilesTabProps) {
  const [currentPath, setCurrentPath] = useState('');
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Editor state
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const [editorContent, setEditorContent] = useState('');
  const [originalContent, setOriginalContent] = useState('');
  const [saving, setSaving] = useState(false);

  // Create modal state
  const [createMode, setCreateMode] = useState<'file' | 'directory' | null>(null);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);

  const loadDirectory = async (dirPath: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = dirPath ? `?path=${encodeURIComponent(dirPath)}` : '';
      const data = await apiRequest<{ currentPath: string; entries: FileEntry[] }>(
        `/api/servers/${serverId}/files${qs}`,
        { token }
      );
      setCurrentPath(data.currentPath);
      setEntries(data.entries);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load directory.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setEditingPath(null);
    loadDirectory('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverId, token]);

  const openFile = async (entryPath: string) => {
    setError(null);
    setNotice(null);
    try {
      const data = await apiRequest<{ path: string; content: string }>(
        `/api/servers/${serverId}/files/content?path=${encodeURIComponent(entryPath)}`,
        { token }
      );
      setEditingPath(data.path);
      setEditorContent(data.content);
      setOriginalContent(data.content);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to open file.');
    }
  };

  const handleSaveFile = async () => {
    if (!editingPath) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/servers/${serverId}/files`, {
        method: 'PUT',
        token,
        body: { path: editingPath, content: editorContent },
      });
      setOriginalContent(editorContent);
      setNotice(`Saved ${editingPath}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save file.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createMode || !newName.trim()) return;
    setCreating(true);
    setError(null);
    setNotice(null);

    const targetPath = currentPath ? `${currentPath}/${newName.trim()}` : newName.trim();
    try {
      await apiRequest(`/api/servers/${serverId}/files`, {
        method: 'POST',
        token,
        body: {
          path: targetPath,
          type: createMode,
          content: createMode === 'file' ? '' : undefined,
        },
      });
      setCreateMode(null);
      setNewName('');
      await loadDirectory(currentPath);
      if (createMode === 'file') {
        await openFile(targetPath);
      } else {
        setNotice(`Created folder ${targetPath}`);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Creation failed.');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (entry: FileEntry) => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(
        `/api/servers/${serverId}/files?path=${encodeURIComponent(entry.path)}`,
        { method: 'DELETE', token }
      );
      setNotice(`Deleted ${entry.name}`);
      await loadDirectory(currentPath);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to delete entry.');
    }
  };

  const pathSegments = currentPath ? currentPath.split('/').filter(Boolean) : [];
  const isDirty = editingPath !== null && editorContent !== originalContent;

  if (editingPath !== null) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0D131F] border border-slate-800/90 rounded-xl p-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                setEditingPath(null);
                setNotice(null);
                loadDirectory(currentPath);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#131C2E] border border-slate-700 text-xs font-medium text-slate-200 hover:border-[#00F0FF] transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Back to Files
            </button>
            <div className="font-mono text-sm text-slate-100 truncate">
              /{editingPath}
              {isDirty && <span className="ml-2 text-xs text-amber-400">(Unsaved)</span>}
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={handleSaveFile}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            {saving ? 'Saving...' : 'Save File'}
          </button>
        </div>

        {error && (
          <div role="alert" className="px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/35 text-sm text-red-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="px-4 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/35 text-sm text-emerald-300">
            {notice}
          </div>
        )}

        <div className="rounded-xl bg-[#05080F] border border-slate-800/90 overflow-hidden">
          <textarea
            aria-label={`Edit contents of ${editingPath}`}
            value={editorContent}
            onChange={(e) => setEditorContent(e.target.value)}
            spellCheck={false}
            rows={20}
            className="w-full p-4 bg-transparent font-mono text-[13px] leading-relaxed text-slate-100 focus:outline-none resize-y"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0D131F] border border-slate-800/90 rounded-xl p-4">
        <nav aria-label="Directory breadcrumb" className="flex flex-wrap items-center gap-1 font-mono text-xs">
          <button
            type="button"
            onClick={() => loadDirectory('')}
            className="px-2 py-1 rounded text-[#00F0FF] hover:bg-slate-800/70 transition-colors cursor-pointer"
          >
            /home/container
          </button>
          {pathSegments.map((seg, idx) => {
            const target = pathSegments.slice(0, idx + 1).join('/');
            return (
              <React.Fragment key={target}>
                <ChevronRight className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => loadDirectory(target)}
                  className="px-2 py-1 rounded text-slate-200 hover:text-[#00F0FF] hover:bg-slate-800/70 transition-colors cursor-pointer"
                >
                  {seg}
                </button>
              </React.Fragment>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCreateMode('directory');
              setNewName('');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#131C2E] border border-slate-700 text-xs font-medium text-slate-200 hover:border-[#00F0FF] transition-colors whitespace-nowrap cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
            New Folder
          </button>
          <button
            type="button"
            onClick={() => {
              setCreateMode('file');
              setNewName('');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] transition-colors whitespace-nowrap cursor-pointer"
          >
            <FilePlus className="w-3.5 h-3.5" aria-hidden="true" />
            New File
          </button>
        </div>
      </div>

      {/* Inline create form */}
      {createMode && (
        <form
          onSubmit={handleCreate}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 bg-[#0D131F] border border-[#00F0FF]/40 rounded-xl p-4"
        >
          <label htmlFor="new-entry-name" className="text-xs font-medium text-slate-300 whitespace-nowrap">
            {createMode === 'directory' ? 'Folder name:' : 'File name:'}
          </label>
          <input
            id="new-entry-name"
            type="text"
            required
            autoFocus
            placeholder={createMode === 'directory' ? 'plugins' : 'config.yml'}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="flex-1 px-3 py-2 bg-[#070B12] border border-slate-700 rounded-lg font-mono text-xs text-slate-100 focus:outline-none focus:border-[#00F0FF]"
          />
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] transition-colors whitespace-nowrap cursor-pointer"
            >
              {creating ? 'Creating...' : 'Create'}
            </button>
            <button
              type="button"
              onClick={() => setCreateMode(null)}
              className="px-3.5 py-2 rounded-lg bg-slate-800 text-slate-300 text-xs font-medium hover:text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {error && (
        <div role="alert" className="px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/35 text-sm text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="px-4 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/35 text-sm text-emerald-300">
          {notice}
        </div>
      )}

      {/* File table */}
      <div className="rounded-xl bg-[#0D131F] border border-slate-800/90 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading server filesystem...</div>
        ) : entries.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            This directory is empty. Create a file or folder above.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-500">
                  <th className="py-3 px-4">Name</th>
                  <th className="py-3 px-4 text-right">Size</th>
                  <th className="py-3 px-4 text-right hidden sm:table-cell">Modified</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-sm">
                {currentPath && (
                  <tr className="hover:bg-[#131C2E]/70 transition-colors">
                    <td colSpan={4} className="py-2.5 px-4">
                      <button
                        type="button"
                        onClick={() => {
                          const parent = pathSegments.slice(0, -1).join('/');
                          loadDirectory(parent);
                        }}
                        className="inline-flex items-center gap-2 font-mono text-xs text-slate-400 hover:text-[#00F0FF] cursor-pointer"
                      >
                        <Folder className="w-4 h-4 text-slate-500" aria-hidden="true" />
                        ..
                      </button>
                    </td>
                  </tr>
                )}
                {entries.map((entry) => (
                  <tr key={entry.path} className="hover:bg-[#131C2E]/70 transition-colors">
                    <td className="py-2.5 px-4">
                      <button
                        type="button"
                        onClick={() =>
                          entry.isDirectory ? loadDirectory(entry.path) : openFile(entry.path)
                        }
                        className="inline-flex items-center gap-2.5 text-left font-mono text-xs text-slate-200 hover:text-[#00F0FF] transition-colors cursor-pointer"
                      >
                        {entry.isDirectory ? (
                          <Folder className="w-4 h-4 text-[#3B82F6] shrink-0" aria-hidden="true" />
                        ) : (
                          <FileCode2 className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                        )}
                        <span>{entry.name}</span>
                      </button>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-400">
                      {entry.isDirectory ? '—' : formatBytes(entry.size)}
                    </td>
                    <td className="py-2.5 px-4 text-right text-xs text-slate-400 hidden sm:table-cell">
                      {formatShortDate(entry.modifiedAt)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleDelete(entry)}
                        aria-label={`Delete ${entry.name}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span className="hidden sm:inline">Delete</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
