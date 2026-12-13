import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  RefreshCw,
  Save,
  Server,
  SlidersHorizontal,
  Terminal,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ServerItem, User } from '../types';
import { useToast } from './ToastProvider';

interface ServerStartupSettingsTabProps {
  server: ServerItem;
  user: User;
  token: string;
  onUpdated: (server: ServerItem) => void;
}

const RUNTIME_VERSIONS = [
  'Java 21 (Temurin)',
  'Java 17 (Temurin)',
  'Java 11 (Temurin)',
  'Node.js 20 LTS',
  'Python 3.11',
  'Ubuntu 22.04',
];

export function ServerStartupSettingsTab({
  server,
  user,
  token,
  onUpdated,
}: ServerStartupSettingsTabProps) {
  const { notify } = useToast();

  // Startup state
  const [dockerImage, setDockerImage] = useState(server.docker_image);
  const [javaVersion, setJavaVersion] = useState(server.java_version);
  const [serverJar, setServerJar] = useState(server.server_jar);
  const [startupFlags, setStartupFlags] = useState(server.startup_flags);
  const [envVars, setEnvVars] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(server.env_vars_json || '{}');
    } catch {
      return {};
    }
  });
  const [savingStartup, setSavingStartup] = useState(false);

  // Settings state
  const [name, setName] = useState(server.name);
  const [description, setDescription] = useState(server.description);
  const [savingSettings, setSavingSettings] = useState(false);
  const [confirmReinstall, setConfirmReinstall] = useState(false);
  const [reinstalling, setReinstalling] = useState(false);

  const imageChoices = useMemo(() => {
    const base = server.egg_docker_images?.length ? server.egg_docker_images : [server.docker_image];
    return Array.from(new Set([...base, dockerImage, 'eclipse-temurin:21-jre', 'eclipse-temurin:17-jre', 'node:20-alpine', 'python:3.11-slim']));
  }, [server.egg_docker_images, server.docker_image, dockerImage]);

  const eggVars = server.egg_variables ?? [];

  const handleSaveStartup = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingStartup(true);
    try {
      const mergedEnv = {
        ...envVars,
        SERVER_JARFILE: serverJar,
        STARTUP_FLAGS: startupFlags,
      };
      const res = await apiRequest<{ server: ServerItem }>(`/api/servers/${server.id}/startup`, {
        method: 'PATCH',
        token,
        body: {
          docker_image: dockerImage,
          java_version: javaVersion,
          server_jar: serverJar,
          startup_flags: startupFlags,
          env_vars: mergedEnv,
        },
      });
      onUpdated(res.server);
      notify('Startup configuration and Docker image saved.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save startup parameters.', 'error');
    } finally {
      setSavingStartup(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await apiRequest<{ server: ServerItem }>(`/api/servers/${server.id}/settings`, {
        method: 'PATCH',
        token,
        body: { name, description },
      });
      onUpdated(res.server);
      notify('Server identity updated.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save settings.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleReinstall = async () => {
    setReinstalling(true);
    try {
      const res = await apiRequest<{ message: string }>(`/api/servers/${server.id}/reinstall`, {
        method: 'POST',
        token,
      });
      setConfirmReinstall(false);
      notify(res.message, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Reinstall failed.', 'error');
    } finally {
      setReinstalling(false);
    }
  };

  const sftpHost = `sftp://${server.node_fqdn ?? server.ip_address}:${server.node_sftp_port ?? 2022}`;
  const sftpUser = `${user.username}.${server.uuid}`;

  const copyText = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      notify(`Copied ${label}.`, 'info');
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6">
      {/* Startup Command & Docker Image */}
      <form
        onSubmit={handleSaveStartup}
        className="bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-5"
      >
        <div className="flex items-center gap-2.5 border-b border-slate-800/80 pb-3">
          <SlidersHorizontal className="w-4 h-4 text-[#00F0FF]" aria-hidden="true" />
          <h2 className="font-display text-base font-semibold text-white">
            Startup Parameters & Runtime Image
          </h2>
        </div>

        {/* Live Startup Command Preview */}
        <div className="p-3.5 rounded-lg bg-[#060911] border border-slate-800 space-y-1.5">
          <div className="flex items-center gap-2 text-[11px] font-medium text-slate-400">
            <Terminal className="w-3.5 h-3.5 text-[#00F0FF]" />
            <span>Resolved Startup Command</span>
          </div>
          <code className="block font-mono text-xs text-emerald-300 break-all">
            {server.startup_command}
          </code>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="st-docker" className="block text-xs font-medium text-slate-300 mb-1.5">
              Docker Image
            </label>
            <select
              id="st-docker"
              value={dockerImage}
              onChange={(e) => setDockerImage(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[#0B0F19] border border-slate-800 rounded-lg font-mono text-xs text-white focus:outline-none focus:border-[#00F0FF]"
            >
              {imageChoices.map((img) => (
                <option key={img} value={img}>
                  {img}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="st-java" className="block text-xs font-medium text-slate-300 mb-1.5">
              Runtime / Java Version
            </label>
            <select
              id="st-java"
              value={javaVersion}
              onChange={(e) => setJavaVersion(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[#0B0F19] border border-slate-800 rounded-lg text-xs text-white focus:outline-none focus:border-[#00F0FF]"
            >
              {RUNTIME_VERSIONS.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="st-jar" className="block text-xs font-medium text-slate-300 mb-1.5">
              SERVER_JARFILE / Entrypoint
            </label>
            <input
              id="st-jar"
              type="text"
              required
              value={serverJar}
              onChange={(e) => {
                setServerJar(e.target.value);
                setEnvVars((prev) => ({ ...prev, SERVER_JARFILE: e.target.value }));
              }}
              className="w-full px-3.5 py-2.5 bg-[#0B0F19] border border-slate-800 rounded-lg font-mono text-xs text-white focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          <div>
            <label htmlFor="st-ram" className="block text-xs font-medium text-slate-300 mb-1.5">
              MAX_RAM (Assigned Limit)
            </label>
            <input
              id="st-ram"
              type="text"
              readOnly
              value={`${server.memory_mb} MiB`}
              className="w-full px-3.5 py-2.5 bg-[#0B0F19]/60 border border-slate-800 rounded-lg font-mono text-xs text-slate-400"
            />
          </div>
        </div>

        <div>
          <label htmlFor="st-flags" className="block text-xs font-medium text-slate-300 mb-1.5">
            STARTUP_FLAGS (JVM / Runtime Arguments)
          </label>
          <input
            id="st-flags"
            type="text"
            value={startupFlags}
            onChange={(e) => {
              setStartupFlags(e.target.value);
              setEnvVars((prev) => ({ ...prev, STARTUP_FLAGS: e.target.value }));
            }}
            className="w-full px-3.5 py-2.5 bg-[#0B0F19] border border-slate-800 rounded-lg font-mono text-xs text-white focus:outline-none focus:border-[#00F0FF]"
          />
        </div>

        {/* Dynamic Egg Variables */}
        {eggVars.filter((v) => v.env_variable !== 'SERVER_JARFILE' && v.env_variable !== 'STARTUP_FLAGS').length > 0 && (
          <div className="pt-2 border-t border-slate-800/80 space-y-3">
            <h3 className="text-xs font-semibold text-slate-300">Egg Environment Variables</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {eggVars
                .filter((v) => v.env_variable !== 'SERVER_JARFILE' && v.env_variable !== 'STARTUP_FLAGS')
                .map((v) => (
                  <div key={v.env_variable}>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      {v.name}{' '}
                      <span className="font-mono text-[11px] text-[#00F0FF]">
                        ({v.env_variable})
                      </span>
                    </label>
                    <input
                      type="text"
                      value={envVars[v.env_variable] ?? v.default_value}
                      onChange={(e) =>
                        setEnvVars((prev) => ({ ...prev, [v.env_variable]: e.target.value }))
                      }
                      className="w-full px-3 py-2 bg-[#0B0F19] border border-slate-800 rounded-lg font-mono text-xs text-white focus:outline-none focus:border-[#00F0FF]"
                    />
                    {v.description && (
                      <p className="text-[11px] text-slate-500 mt-1">{v.description}</p>
                    )}
                  </div>
                ))}
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={savingStartup}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          {savingStartup ? 'Saving...' : 'Save Startup Variables'}
        </button>
      </form>

      {/* Server Details + SFTP + Reinstall */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleSaveSettings}
          className="bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2.5 border-b border-slate-800/80 pb-3">
            <Server className="w-4 h-4 text-[#00F0FF]" />
            <h2 className="font-display text-base font-semibold text-white">Rename Server</h2>
          </div>

          <div>
            <label htmlFor="set-name" className="block text-xs font-medium text-slate-300 mb-1.5">
              Server Name
            </label>
            <input
              id="set-name"
              type="text"
              required
              minLength={2}
              maxLength={64}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[#0B0F19] border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          <div>
            <label htmlFor="set-desc" className="block text-xs font-medium text-slate-300 mb-1.5">
              Description
            </label>
            <textarea
              id="set-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2 bg-[#0B0F19] border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          <button
            type="submit"
            disabled={savingSettings}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00F0FF] text-[#050A14] text-xs font-semibold hover:bg-[#38F5FF] cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {savingSettings ? 'Updating...' : 'Save Server Details'}
          </button>
        </form>

        <div className="space-y-6">
          {/* SFTP Details */}
          <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-3">
            <h2 className="font-display text-base font-semibold text-white border-b border-slate-800/80 pb-3">
              SFTP Connection Details
            </h2>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-[#0B0F19] border border-slate-800">
                <span className="text-slate-400">Server Address</span>
                <button
                  type="button"
                  onClick={() => copyText('SFTP address', sftpHost)}
                  className="font-mono text-slate-100 hover:text-[#00F0FF] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>{sftpHost}</span>
                  <Copy className="w-3.5 h-3.5 text-slate-500" />
                </button>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-[#0B0F19] border border-slate-800">
                <span className="text-slate-400">Username</span>
                <button
                  type="button"
                  onClick={() => copyText('SFTP username', sftpUser)}
                  className="font-mono text-slate-100 hover:text-[#00F0FF] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>{sftpUser}</span>
                  <Copy className="w-3.5 h-3.5 text-slate-500" />
                </button>
              </div>
              <p className="text-[11px] text-slate-500 pt-1">
                Authenticate with your TigerCloud Panel password in FileZilla or WinSCP.
              </p>
            </div>
          </div>

          {/* Reinstall Server */}
          <div className="bg-[#111827] border border-red-500/25 rounded-xl p-6 space-y-3">
            <div className="flex items-center gap-2 text-red-300">
              <AlertTriangle className="w-4 h-4" />
              <h2 className="font-display text-base font-semibold">Reinstall Server</h2>
            </div>
            <p className="text-xs text-slate-400">
              Stops the server and restores default Egg configuration files inside{' '}
              <code className="font-mono text-slate-300">/home/container</code>.
            </p>
            {!confirmReinstall ? (
              <button
                type="button"
                onClick={() => setConfirmReinstall(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-500/15 border border-red-500/35 text-red-300 text-xs font-semibold hover:bg-red-500/25 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Reinstall Server
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={reinstalling}
                  onClick={handleReinstall}
                  className="px-3.5 py-2 rounded-lg bg-red-500 text-white text-xs font-semibold hover:bg-red-400 cursor-pointer"
                >
                  {reinstalling ? 'Reinstalling...' : 'Yes, Reinstall Now'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReinstall(false)}
                  className="px-3 py-2 rounded-lg border border-slate-700 text-xs text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
