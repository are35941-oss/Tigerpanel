import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ChevronRight,
  Download,
  FileCode2,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  RefreshCw,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile } from '../lib/api';
import { FileEntry, ServerItem } from '../types';
import { useToast } from './ToastProvider';

interface ServerFilesTabProps {
  server: ServerItem;
  token: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function isArchiveFile(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith('.zip') || lower.endsWith('.tar.gz') || lower.endsWith('.tgz');
}

function highlightConfigLine(line: string, ext: string): React.ReactNode {
  const trimmed = line.trim();
  if (trimmed.startsWith('#') || trimmed.startsWith('//')) {
    return <span className="text-slate-500">{line}</span>;
  }
  if (ext === 'properties' || ext === 'txt' || ext === 'env') {
    const idx = line.indexOf('=');
    if (idx > 0) {
      return (
        <>
          <span className="text-[#00F0FF]">{line.slice(0, idx)}</span>
          <span className="text-slate-500">=</span>
          <span className="text-emerald-300">{line.slice(idx + 1)}</span>
        </>
      );
    }
  }
  if (ext === 'yml' || ext === 'yaml') {
    const idx = line.indexOf(':');
    if (idx > 0) {
      return (
        <>
          <span className="text-[#00F0FF]">{line.slice(0, idx)}</span>
          <span className="text-slate-500">:</span>
          <span className="text-amber-200">{line.slice(idx + 1)}</span>
        </>
      );
    }
  }
  if (ext === 'json') {
    const match = line.match(/^(\s*)"([^"]+)"(\s*:\s*)(.*)$/);
    if (match) {
      return (
        <>
          <span>{match[1]}</span>
          <span className="text-[#00F0FF]">&quot;{match[2]}&quot;</span>
          <span className="text-slate-500">{match[3]}</span>
          <span className="text-emerald-300">{match[4]}</span>
        </>
      );
    }
  }
  return <span className="text-slate-200">{line}</span>;
}

export function ServerFilesTab({ server, token }: ServerFilesTabProps) {
  const { notify } = useToast();
  const [currentPath, setCurrentPath] = useState('');
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);

  // Active editor state
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showSyntaxPreview, setShowSyntaxPreview] = useState(false);

  // Create file / folder / rename states
  const [createMode, setCreateMode] = useState<'file' | 'directory' | null>(null);
  const [newName, setNewName] = useState('');
  const [renameTarget, setRenameTarget] = useState<FileEntry | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  const fileUploadRef = useRef<HTMLInputElement | null>(null);
  const canWrite = !server.user_permissions || server.user_permissions.includes('files.write');

  const loadDirectory = useCallback(
    async (dirPath: string) => {
      setLoading(true);
      try {
        const res = await apiRequest<{ currentPath: string; entries: FileEntry[] }>(
          `/api/servers/${server.id}/files?path=${encodeURIComponent(dirPath)}`,
          { token }
        );
        setCurrentPath(res.currentPath);
        setEntries(res.entries);
        setSelectedPaths([]);
      } catch (err: unknown) {
        notify(err instanceof Error ? err.message : 'Unable to load directory.', 'error');
      } finally {
        setLoading(false);
      }
    },
    [server.id, token, notify]
  );

  useEffect(() => {
    loadDirectory('');
  }, [loadDirectory]);

  const openFile = async (entry: FileEntry) => {
    if (entry.isDirectory) {
      await loadDirectory(entry.path);
      return;
    }
    try {
      const res = await apiRequest<{ path: string; content: string }>(
        `/api/servers/${server.id}/files/content?path=${encodeURIComponent(entry.path)}`,
        { token }
      );
      setActiveFile(res.path);
      setFileContent(res.content);
      setDirty(false);
      setShowSyntaxPreview(false);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to open file.', 'error');
    }
  };

  const handleSaveFile = async () => {
    if (!activeFile) return;
    setSaving(true);
    try {
      await apiRequest(`/api/servers/${server.id}/files`, {
        method: 'PUT',
        token,
        body: { path: activeFile, content: fileContent },
      });
      setDirty(false);
      notify(`Saved ${activeFile}`, 'success');
      await loadDirectory(currentPath);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to save file.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newName.trim().replace(/^\/+/, '');
    if (!cleaned || !createMode) return;
    const relPath = currentPath ? `${currentPath}/${cleaned}` : cleaned;
    try {
      await apiRequest(`/api/servers/${server.id}/files`, {
        method: 'POST',
        token,
        body: { path: relPath, type: createMode, content: '' },
      });
      setCreateMode(null);
      setNewName('');
      notify(`Created ${createMode === 'directory' ? 'folder' : 'file'} ${cleaned}`, 'success');
      await loadDirectory(currentPath);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create entry.', 'error');
    }
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      notify('File exceeds 10 MB upload limit.', 'error');
      return;
    }
    setBusyAction(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result ?? '');
          resolve(result.includes(',') ? result.split(',')[1] : result);
        };
        reader.onerror = () => reject(new Error('Failed to read file.'));
        reader.readAsDataURL(file);
      });
      await apiRequest(`/api/servers/${server.id}/files/upload`, {
        method: 'POST',
        token,
        body: { directory: currentPath, filename: file.name, contentBase64: base64 },
      });
      notify(`Uploaded ${file.name}`, 'success');
      await loadDirectory(currentPath);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setBusyAction(false);
      if (fileUploadRef.current) fileUploadRef.current.value = '';
    }
  };

  const handleDownload = async (entry: FileEntry) => {
    try {
      await downloadAuthenticatedFile(
        `/api/servers/${server.id}/files/download?path=${encodeURIComponent(entry.path)}`,
        token,
        entry.name
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Download failed.', 'error');
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget) return;
    const trimmed = renameValue.trim().replace(/^\/+/, '');
    if (!trimmed) return;
    const parent = renameTarget.path.includes('/')
      ? renameTarget.path.slice(0, renameTarget.path.lastIndexOf('/'))
      : '';
    const toPath = parent ? `${parent}/${trimmed}` : trimmed;
    try {
      await apiRequest(`/api/servers/${server.id}/files/rename`, {
        method: 'POST',
        token,
        body: { from: renameTarget.path, to: toPath },
      });
      if (activeFile === renameTarget.path) setActiveFile(toPath);
      setRenameTarget(null);
      setRenameValue('');
      notify(`Renamed to ${trimmed}`, 'success');
      await loadDirectory(currentPath);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Rename failed.', 'error');
    }
  };

  const handleDeleteSingle = async (entry: FileEntry) => {
    try {
      await apiRequest(
        `/api/servers/${server.id}/files?path=${encodeURIComponent(entry.path)}`,
        { method: 'DELETE', token }
      );
      if (activeFile === entry.path) {
        setActiveFile(null);
        setFileContent('');
        setDirty(false);
      }
      notify(`Deleted ${entry.name}`, 'info');
      await loadDirectory(currentPath);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  const handleBulkDelete = async () => {
    if (selectedPaths.length === 0) return;
    setBusyAction(true);
    try {
      const res = await apiRequest<{ deletedCount: number }>(
        `/api/servers/${server.id}/files/bulk-delete`,
        { method: 'POST', token, body: { paths: selectedPaths } }
      );
      if (activeFile && selectedPaths.includes(activeFile)) {
        setActiveFile(null);
        setFileContent('');
      }
      notify(`Deleted ${res.deletedCount} item(s).`, 'info');
      await loadDirectory(currentPath);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Bulk delete failed.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleArchiveSelected = async (format: 'tar.gz' | 'zip') => {
    if (selectedPaths.length === 0) return;
    setBusyAction(true);
    try {
      const res = await apiRequest<{ path: string }>(`/api/servers/${server.id}/files/archive`, {
        method: 'POST',
        token,
        body: { paths: selectedPaths, directory: currentPath, format },
      });
      notify(`Created archive ${res.path}`, 'success');
      await loadDirectory(currentPath);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Archive failed.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleUnarchive = async (entry: FileEntry) => {
    setBusyAction(true);
    try {
      await apiRequest(`/api/servers/${server.id}/files/unarchive`, {
        method: 'POST',
        token,
        body: { path: entry.path },
      });
      notify(`Extracted ${entry.name}`, 'success');
      await loadDirectory(currentPath);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Extraction failed.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const toggleSelect = (p: string) => {
    setSelectedPaths((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  };

  const toggleSelectAll = () => {
    if (selectedPaths.length === entries.length) {
      setSelectedPaths([]);
    } else {
      setSelectedPaths(entries.map((e) => e.path));
    }
  };

  const pathParts = currentPath ? currentPath.split('/') : [];
  const activeExt = useMemo(() => {
    if (!activeFile) return '';
    const dot = activeFile.lastIndexOf('.');
    return dot >= 0 ? activeFile.slice(dot + 1).toLowerCase() : '';
  }, [activeFile]);

  const lines = useMemo(() => fileContent.split('\n'), [fileContent]);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        {/* Breadcrumbs */}
        <nav aria-label="Directory breadcrumb" className="flex flex-wrap items-center gap-1 text-xs font-mono">
          <button
            type="button"
            onClick={() => loadDirectory('')}
            className="px-2 py-1 rounded bg-[#0B0F19] border border-slate-800 text-[#00F0FF] hover:border-[#00F0FF] cursor-pointer"
          >
            /home/container
          </button>
          {pathParts.map((part, idx) => {
            const target = pathParts.slice(0, idx + 1).join('/');
            return (
              <React.Fragment key={target}>
                <ChevronRight className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => loadDirectory(target)}
                  className="px-2 py-1 rounded bg-[#0B0F19] border border-slate-800 text-slate-200 hover:text-[#00F0FF] cursor-pointer"
                >
                  {part}
                </button>
              </React.Fragment>
            );
          })}
        </nav>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileUploadRef}
            type="file"
            onChange={handleUploadFile}
            className="hidden"
            aria-label="Upload file to server"
          />
          {canWrite && (
            <>
              <button
                type="button"
                onClick={() => {
                  setCreateMode('directory');
                  setNewName('');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs font-medium text-slate-200 hover:border-slate-600 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5 text-[#00F0FF]" aria-hidden="true" />
                New Folder
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreateMode('file');
                  setNewName('');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-800 text-xs font-medium text-slate-200 hover:border-slate-600 cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5 text-[#00F0FF]" aria-hidden="true" />
                New File
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => fileUploadRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Upload
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => loadDirectory(currentPath)}
            aria-label="Refresh directory"
            className="p-1.5 rounded-lg bg-[#0B0F19] border border-slate-800 text-slate-300 hover:text-white cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {canWrite && selectedPaths.length > 0 && (
        <div className="bg-[#111827] border border-[#00F0FF]/35 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-medium text-[#00F0FF]">
            {selectedPaths.length} item(s) selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => handleArchiveSelected('tar.gz')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs font-medium text-slate-200 hover:border-[#00F0FF] cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5 text-[#00F0FF]" />
              Archive (.tar.gz)
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={() => handleArchiveSelected('zip')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs font-medium text-slate-200 hover:border-[#00F0FF] cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5 text-amber-400" />
              Archive (.zip)
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={handleBulkDelete}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/15 border border-red-500/35 text-xs font-semibold text-red-300 hover:bg-red-500/25 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Selected
            </button>
          </div>
        </div>
      )}

      {/* Inline Create Modal Bar */}
      {createMode && (
        <form
          onSubmit={handleCreateEntry}
          className="bg-[#111827] border border-[#00F0FF]/35 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3"
        >
          <span className="text-xs font-semibold text-[#00F0FF] whitespace-nowrap">
            New {createMode === 'directory' ? 'Folder' : 'File'}:
          </span>
          <input
            type="text"
            required
            autoFocus
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={createMode === 'directory' ? 'e.g. plugins' : 'e.g. custom.yml'}
            className="flex-1 px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs font-mono text-white focus:outline-none focus:border-[#00F0FF]"
          />
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold cursor-pointer"
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => setCreateMode(null)}
              className="p-1.5 rounded-lg border border-slate-700 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </form>
      )}

      {/* Inline Rename Bar */}
      {renameTarget && (
        <form
          onSubmit={handleRenameSubmit}
          className="bg-[#111827] border border-amber-500/35 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3"
        >
          <span className="text-xs font-semibold text-amber-300 whitespace-nowrap">
            Rename &quot;{renameTarget.name}&quot;:
          </span>
          <input
            type="text"
            required
            autoFocus
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            className="flex-1 px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs font-mono text-white focus:outline-none focus:border-amber-400"
          />
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-lg bg-amber-400 text-[#050A14] text-xs font-semibold cursor-pointer"
            >
              Rename
            </button>
            <button
              type="button"
              onClick={() => setRenameTarget(null)}
              className="p-1.5 rounded-lg border border-slate-700 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </form>
      )}

      {/* File Table or Code Editor */}
      {activeFile ? (
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-mono text-xs text-white">
              <FileCode2 className="w-4 h-4 text-[#00F0FF]" aria-hidden="true" />
              <span>/home/container/{activeFile}</span>
              {dirty && <span className="text-amber-400">(unsaved)</span>}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowSyntaxPreview((v) => !v)}
                className="px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer"
              >
                {showSyntaxPreview ? 'Edit Code' : 'Syntax Highlight View'}
              </button>
              {canWrite && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveFile}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" aria-hidden="true" />
                  {saving ? 'Saving...' : 'Save Content'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setActiveFile(null);
                  setDirty(false);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>

          {showSyntaxPreview ? (
            <div className="h-[460px] overflow-auto bg-[#060911] p-4 font-mono text-xs leading-6">
              {lines.map((line, i) => (
                <div key={i} className="flex gap-4">
                  <span className="w-10 text-right text-slate-600 select-none shrink-0">
                    {i + 1}
                  </span>
                  <span className="whitespace-pre">{highlightConfigLine(line, activeExt)}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex bg-[#060911]">
              <div
                aria-hidden="true"
                className="py-4 pl-3 pr-2 text-right font-mono text-xs leading-6 text-slate-600 select-none border-r border-slate-800/70 bg-[#090D16] overflow-hidden"
              >
                {lines.map((_, idx) => (
                  <div key={idx}>{idx + 1}</div>
                ))}
              </div>
              <textarea
                value={fileContent}
                readOnly={!canWrite}
                onChange={(e) => {
                  setFileContent(e.target.value);
                  setDirty(true);
                }}
                spellCheck={false}
                aria-label={`Editing ${activeFile}`}
                className="flex-1 min-h-[460px] p-4 bg-transparent font-mono text-xs leading-6 text-slate-100 focus:outline-none resize-y"
              />
            </div>
          )}
        </div>
      ) : (
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#0B0F19] border-b border-slate-800 text-xs text-slate-400">
                <tr>
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      checked={entries.length > 0 && selectedPaths.length === entries.length}
                      onChange={toggleSelectAll}
                      aria-label="Select all files"
                      className="rounded border-slate-700 bg-[#111827]"
                    />
                  </th>
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Size</th>
                  <th className="px-4 py-3 font-medium">Modified</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {currentPath && (
                  <tr className="hover:bg-[#0B0F19]/60">
                    <td className="px-4 py-2.5" />
                    <td colSpan={4} className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          const parent = currentPath.includes('/')
                            ? currentPath.slice(0, currentPath.lastIndexOf('/'))
                            : '';
                          loadDirectory(parent);
                        }}
                        className="inline-flex items-center gap-2 font-mono text-xs text-[#00F0FF] hover:underline cursor-pointer"
                      >
                        <FolderOpen className="w-4 h-4" />
                        .. (Parent Directory)
                      </button>
                    </td>
                  </tr>
                )}

                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-500">
                      Loading directory contents...
                    </td>
                  </tr>
                ) : entries.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-500">
                      This directory is empty.
                    </td>
                  </tr>
                ) : (
                  entries.map((entry) => (
                    <tr key={entry.path} className="hover:bg-[#0B0F19]/50 transition-colors">
                      <td className="px-4 py-2.5">
                        <input
                          type="checkbox"
                          checked={selectedPaths.includes(entry.path)}
                          onChange={() => toggleSelect(entry.path)}
                          aria-label={`Select ${entry.name}`}
                          className="rounded border-slate-700 bg-[#111827]"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => openFile(entry)}
                          className="inline-flex items-center gap-2.5 text-left font-mono text-xs text-slate-100 hover:text-[#00F0FF] cursor-pointer"
                        >
                          {entry.isDirectory ? (
                            <Folder className="w-4 h-4 text-[#FFD700] shrink-0" />
                          ) : isArchiveFile(entry.name) ? (
                            <Archive className="w-4 h-4 text-amber-400 shrink-0" />
                          ) : (
                            <FileCode2 className="w-4 h-4 text-[#00F0FF] shrink-0" />
                          )}
                          <span>{entry.name}</span>
                        </button>
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-xs text-slate-400 whitespace-nowrap">
                        {entry.isDirectory ? '—' : formatBytes(entry.size)}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-500 whitespace-nowrap">
                        {new Date(entry.modifiedAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {!entry.isDirectory && (
                            <button
                              type="button"
                              onClick={() => handleDownload(entry)}
                              title="Download file"
                              aria-label={`Download ${entry.name}`}
                              className="p-1.5 rounded bg-[#0B0F19] border border-slate-800 text-slate-300 hover:border-[#00F0FF] hover:text-[#00F0FF] cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canWrite && !entry.isDirectory && isArchiveFile(entry.name) && (
                            <button
                              type="button"
                              onClick={() => handleUnarchive(entry)}
                              title="Extract archive here"
                              className="px-2 py-1 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px] font-medium hover:bg-amber-500/20 cursor-pointer"
                            >
                              Unarchive
                            </button>
                          )}
                          {canWrite && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenameTarget(entry);
                                  setRenameValue(entry.name);
                                }}
                                title="Rename"
                                aria-label={`Rename ${entry.name}`}
                                className="p-1.5 rounded bg-[#0B0F19] border border-slate-800 text-slate-300 hover:border-slate-600 hover:text-white cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteSingle(entry)}
                                title="Delete"
                                aria-label={`Delete ${entry.name}`}
                                className="p-1.5 rounded bg-red-500/10 border border-red-500/25 text-red-400 hover:bg-red-500/20 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
