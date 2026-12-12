import React, { useState } from 'react';
import { Save, TerminalSquare } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ServerItem } from '../types';

interface ServerStartupTabProps {
  server: ServerItem;
  token: string;
  onUpdated: (server: ServerItem) => void;
}

const JAVA_VERSIONS = [
  'Java 21 (Temurin)',
  'Java 17 (Temurin)',
  'Java 11 (Temurin)',
  'Java 8 (AdoptOpenJDK)',
  'Node.js 22 LTS',
  'Native Linux x64',
  'SteamRT64',
];

const DOCKER_IMAGES = [
  'ghcr.io/pterodactyl/yolks:java_21',
  'ghcr.io/pterodactyl/yolks:java_17',
  'ghcr.io/pterodactyl/yolks:java_11',
  'ghcr.io/pterodactyl/yolks:nodejs_22',
  'ghcr.io/pterodactyl/games:rust',
  'ghcr.io/pterodactyl/games:source',
];

const AIKAR_FLAGS =
  '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:+AlwaysPreTouch -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40';

export function ServerStartupTab({ server, token, onUpdated }: ServerStartupTabProps) {
  const [javaVersion, setJavaVersion] = useState(server.java_version);
  const [serverJar, setServerJar] = useState(server.server_jar);
  const [startupFlags, setStartupFlags] = useState(server.startup_flags);
  const [dockerImage, setDockerImage] = useState(server.docker_image);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const previewCommand = (() => {
    if (server.egg === 'nodejs-bot') {
      return `node ${startupFlags ? startupFlags + ' ' : ''}${serverJar}`.trim();
    }
    if (server.egg === 'rust-dedicated') {
      return `./RustDedicated -batchmode +server.port ${server.port} ${startupFlags}`.trim();
    }
    if (server.egg === 'cs2-dedicated') {
      return `./game/bin/linuxsteamrt64/cs2 -dedicated +ip 0.0.0.0 -port ${server.port} ${startupFlags}`.trim();
    }
    const javaBin = javaVersion.toLowerCase().includes('21')
      ? '/opt/java/temurin-21/bin/java'
      : javaVersion.toLowerCase().includes('17')
        ? '/opt/java/temurin-17/bin/java'
        : javaVersion.toLowerCase().includes('11')
          ? '/opt/java/temurin-11/bin/java'
          : 'java';
    return `${javaBin} -Xms256M -Xmx${server.memory_mb}M ${startupFlags ? startupFlags + ' ' : ''}-jar ${serverJar || 'server.jar'} nogui`;
  })();

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ server: ServerItem }>(`/api/servers/${server.id}/startup`, {
        method: 'PATCH',
        token,
        body: {
          java_version: javaVersion,
          server_jar: serverJar,
          startup_flags: startupFlags,
          docker_image: dockerImage,
        },
      });
      onUpdated(res.server);
      setNotice('Startup configuration saved. Restart the server to apply changes.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save startup settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-5">
      {/* Resolved Startup Command Preview */}
      <div className="rounded-xl bg-[#0D131F] border border-slate-800/90 p-5">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-400 mb-2.5">
          <TerminalSquare className="w-4 h-4 text-[#00F0FF]" aria-hidden="true" />
          Resolved Startup Command
        </div>
        <div className="p-3.5 rounded-lg bg-[#05080F] border border-slate-800 font-mono text-xs text-[#00F0FF] break-all leading-relaxed">
          {previewCommand}
        </div>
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

      {/* Variables grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="rounded-xl bg-[#0D131F] border border-slate-800/90 p-5 space-y-2">
          <label htmlFor="startup-java" className="block text-sm font-semibold text-white">
            Java / Runtime Version
          </label>
          <p className="text-xs text-slate-400">
            Select the runtime version mounted into the container at boot.
          </p>
          <select
            id="startup-java"
            value={javaVersion}
            onChange={(e) => setJavaVersion(e.target.value)}
            className="w-full mt-2 px-3.5 py-2.5 bg-[#070B12] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
          >
            {JAVA_VERSIONS.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>

        <div className="rounded-xl bg-[#0D131F] border border-slate-800/90 p-5 space-y-2">
          <label htmlFor="startup-docker" className="block text-sm font-semibold text-white">
            Docker Image
          </label>
          <p className="text-xs text-slate-400">
            OCI container image used by the daemon to run this game server.
          </p>
          <select
            id="startup-docker"
            value={dockerImage}
            onChange={(e) => setDockerImage(e.target.value)}
            className="w-full mt-2 px-3.5 py-2.5 bg-[#070B12] border border-slate-800 rounded-lg font-mono text-xs text-slate-100 focus:outline-none focus:border-[#00F0FF]"
          >
            {!DOCKER_IMAGES.includes(dockerImage) && (
              <option value={dockerImage}>{dockerImage}</option>
            )}
            {DOCKER_IMAGES.map((img) => (
              <option key={img} value={img}>
                {img}
              </option>
            ))}
          </select>
        </div>

        <div className="rounded-xl bg-[#0D131F] border border-slate-800/90 p-5 space-y-2">
          <label htmlFor="startup-jar" className="block text-sm font-semibold text-white">
            Server JAR / Executable
          </label>
          <p className="text-xs text-slate-400">
            The target file launched inside <span className="font-mono">/home/container</span>.
          </p>
          <input
            id="startup-jar"
            type="text"
            required
            value={serverJar}
            onChange={(e) => setServerJar(e.target.value)}
            placeholder="server.jar"
            className="w-full mt-2 px-3.5 py-2.5 bg-[#070B12] border border-slate-800 rounded-lg font-mono text-sm text-slate-100 focus:outline-none focus:border-[#00F0FF]"
          />
        </div>

        <div className="rounded-xl bg-[#0D131F] border border-slate-800/90 p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="startup-flags" className="block text-sm font-semibold text-white">
              Startup / JVM Flags
            </label>
            <button
              type="button"
              onClick={() => setStartupFlags(AIKAR_FLAGS)}
              className="text-xs font-medium text-[#00F0FF] hover:underline whitespace-nowrap cursor-pointer"
            >
              Load Aikar&apos;s Flags
            </button>
          </div>
          <p className="text-xs text-slate-400">
            Garbage collection tuning and engine launch arguments.
          </p>
          <input
            id="startup-flags"
            type="text"
            value={startupFlags}
            onChange={(e) => setStartupFlags(e.target.value)}
            placeholder="-XX:+UseG1GC -XX:MaxGCPauseMillis=200"
            className="w-full mt-2 px-3.5 py-2.5 bg-[#070B12] border border-slate-800 rounded-lg font-mono text-xs text-slate-100 focus:outline-none focus:border-[#00F0FF]"
          />
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#00F0FF] text-[#050A14] text-sm font-semibold hover:bg-[#38F5FF] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
        >
          <Save className="w-4 h-4" aria-hidden="true" />
          {saving ? 'Saving...' : 'Save Startup Settings'}
        </button>
      </div>
    </form>
  );
}
