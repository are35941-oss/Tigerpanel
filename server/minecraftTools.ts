import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveSafeServerPath,
  sanitizePluginFilename,
  validateMinecraftVersion,
} from './security';

export type MinecraftSoftware = 'paper' | 'purpur' | 'vanilla' | 'velocity';
export type PluginSource = 'modrinth' | 'hangar';

export interface PluginSearchResult {
  source: PluginSource;
  id: string;
  slug: string;
  name: string;
  author: string;
  description: string;
  iconUrl: string | null;
  downloads: number;
  versions: string[];
  projectUrl: string;
}

export interface InstalledPlugin {
  filename: string;
  size: number;
  modifiedAt: string;
}

const USER_AGENT = 'TigerCloudPanel/2.1.0 (https://tigercloud.io)';

const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'api.papermc.io',
  'fill.papermc.io',
  'fill-data.papermc.io',
  'api.purpurmc.org',
  'piston-meta.mojang.com',
  'piston-data.mojang.com',
  'launcher.mojang.com',
  'cdn.modrinth.com',
  'hangarcdn.papermc.io',
  'hangar.papermc.io',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

function assertAllowedUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS download URLs from official repositories are permitted.');
  }
  if (!ALLOWED_DOWNLOAD_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`Blocked untrusted download host: ${parsed.hostname}`);
  }
  return parsed;
}

async function fetchJson<T>(url: string, timeoutMs = 15_000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Upstream API returned HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function downloadFileToTarget(
  url: string,
  targetPath: string,
  maxBytes = 250 * 1024 * 1024
): Promise<{ bytes: number; sha256: string }> {
  assertAllowedUrl(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Download failed with HTTP ${res.status}`);
    }
    // Validate final redirected URL host as well
    if (res.url) {
      assertAllowedUrl(res.url);
    }

    const arrayBuf = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    if (buffer.length === 0) {
      throw new Error('Downloaded file was empty.');
    }
    if (buffer.length > maxBytes) {
      throw new Error(`Downloaded file exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`);
    }

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const tmpPath = `${targetPath}.tmp-${crypto.randomBytes(4).toString('hex')}`;
    fs.writeFileSync(tmpPath, buffer);
    fs.renameSync(tmpPath, targetPath);

    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    return { bytes: buffer.length, sha256 };
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// MINECRAFT VERSION CHANGER (PaperMC, Purpur, Mojang Vanilla)
// ============================================================================

export async function fetchAvailableVersions(software: MinecraftSoftware): Promise<{
  software: MinecraftSoftware;
  versions: string[];
  latest: string | null;
  sourceUrl: string;
}> {
  if (software === 'paper' || software === 'velocity') {
    const apiUrl = `https://fill.papermc.io/v3/projects/${software}`;
    const data = await fetchJson<{ versions: Record<string, string[]> | string[] }>(apiUrl);
    const flatVersions = Array.isArray(data.versions)
      ? [...data.versions].reverse()
      : Object.values(data.versions ?? {}).flat();
    // Prioritize clean release tags (keep all valid versions, stable releases first in natural order)
    const versions = flatVersions.filter((v) => !/(?:-rc|-pre|snapshot)/i.test(v));
    const finalList = versions.length > 0 ? versions : flatVersions;
    return {
      software,
      versions: finalList,
      latest: finalList[0] ?? null,
      sourceUrl: apiUrl,
    };
  }

  if (software === 'purpur') {
    const data = await fetchJson<{ versions: string[] }>('https://api.purpurmc.org/v2/purpur');
    const versions = Array.isArray(data.versions) ? [...data.versions].reverse() : [];
    return {
      software,
      versions,
      latest: versions[0] ?? null,
      sourceUrl: 'https://api.purpurmc.org/v2/purpur',
    };
  }

  // Mojang Vanilla official manifest
  const manifest = await fetchJson<{
    latest?: { release?: string };
    versions?: Array<{ id: string; type: string; url: string }>;
  }>('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');

  const releases = (manifest.versions ?? [])
    .filter((v) => v.type === 'release')
    .map((v) => v.id);

  return {
    software: 'vanilla',
    versions: releases,
    latest: manifest.latest?.release ?? releases[0] ?? null,
    sourceUrl: 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json',
  };
}

export async function installServerVersionJar(params: {
  serverDir: string;
  software: MinecraftSoftware;
  version: string;
  wipeExisting?: boolean;
}): Promise<{
  software: MinecraftSoftware;
  version: string;
  buildLabel: string;
  downloadUrl: string;
  bytes: number;
  sha256: string;
  targetFile: string;
}> {
  const { serverDir, software, version, wipeExisting } = params;
  if (!validateMinecraftVersion(version)) {
    throw new Error('Invalid Minecraft version format.');
  }

  let downloadUrl = '';
  let buildLabel = version;

  if (software === 'paper' || software === 'velocity') {
    const builds = await fetchJson<
      Array<{
        id: number;
        channel?: string;
        downloads?: Record<string, { name?: string; url?: string }>;
      }>
    >(`https://fill.papermc.io/v3/projects/${software}/versions/${encodeURIComponent(version)}/builds`);

    const chosen =
      builds.find((b) => b.channel === 'STABLE' && b.downloads?.['server:default']?.url) ??
      builds.find((b) => b.downloads?.['server:default']?.url);
    const dl = chosen?.downloads?.['server:default'];
    if (!chosen || !dl?.url) {
      throw new Error(`No downloadable ${software === 'velocity' ? 'Velocity' : 'Paper'} build found for ${version}.`);
    }
    buildLabel = `${software === 'velocity' ? 'Velocity' : 'Paper'} ${version} #${chosen.id}`;
    downloadUrl = dl.url;
  } else if (software === 'purpur') {
    const meta = await fetchJson<{ builds?: { latest?: string } }>(
      `https://api.purpurmc.org/v2/purpur/${encodeURIComponent(version)}`
    );
    const latestBuild = meta.builds?.latest;
    if (!latestBuild) {
      throw new Error(`No downloadable Purpur build found for Minecraft ${version}.`);
    }
    buildLabel = `Purpur ${version} #${latestBuild}`;
    downloadUrl = `https://api.purpurmc.org/v2/purpur/${encodeURIComponent(version)}/${encodeURIComponent(
      latestBuild
    )}/download`;
  } else {
    const manifest = await fetchJson<{
      versions?: Array<{ id: string; url: string }>;
    }>('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
    const entry = (manifest.versions ?? []).find((v) => v.id === version);
    if (!entry?.url) {
      throw new Error(`Mojang release ${version} not found in version manifest.`);
    }
    assertAllowedUrl(entry.url);
    const versionMeta = await fetchJson<{
      downloads?: { server?: { url?: string } };
    }>(entry.url);
    const serverJarUrl = versionMeta.downloads?.server?.url;
    if (!serverJarUrl) {
      throw new Error(`Mojang does not provide a dedicated server.jar for version ${version}.`);
    }
    buildLabel = `Vanilla ${version}`;
    downloadUrl = serverJarUrl;
  }

  fs.mkdirSync(serverDir, { recursive: true });
  if (wipeExisting) {
    for (const entry of fs.readdirSync(serverDir)) {
      fs.rmSync(path.join(serverDir, entry), { recursive: true, force: true });
    }
  }

  const targetPath = resolveSafeServerPath(serverDir, 'server.jar');
  const { bytes, sha256 } = await downloadFileToTarget(downloadUrl, targetPath);

  // Ensure eula.txt exists if the directory was wiped
  const eulaPath = resolveSafeServerPath(serverDir, 'eula.txt');
  if (!fs.existsSync(eulaPath)) {
    fs.writeFileSync(
      eulaPath,
      '# By changing the setting below to TRUE you are indicating your agreement to Mojang EULA (https://aka.ms/MinecraftEULA).\neula=true\n',
      'utf8'
    );
  }

  return {
    software,
    version,
    buildLabel,
    downloadUrl,
    bytes,
    sha256,
    targetFile: 'server.jar',
  };
}

// ============================================================================
// PLUGIN INSTALLER (Modrinth & Hangar Official APIs)
// ============================================================================

export async function searchPlugins(params: {
  source: PluginSource;
  query: string;
  mcVersion?: string;
  limit?: number;
}): Promise<PluginSearchResult[]> {
  const { source, query, mcVersion } = params;
  const limit = Math.max(1, Math.min(25, params.limit ?? 18));

  if (source === 'modrinth') {
    const facets: string[][] = [['project_type:plugin']];
    if (mcVersion && validateMinecraftVersion(mcVersion)) {
      facets.push([`versions:${mcVersion}`]);
    }
    const qs = new URLSearchParams({
      query: query.trim(),
      facets: JSON.stringify(facets),
      limit: String(limit),
      index: query.trim() ? 'relevance' : 'downloads',
    });
    const data = await fetchJson<{
      hits?: Array<{
        project_id: string;
        slug: string;
        title: string;
        author: string;
        description: string;
        icon_url: string | null;
        downloads: number;
        versions?: string[];
      }>;
    }>(`https://api.modrinth.com/v2/search?${qs.toString()}`);

    return (data.hits ?? []).map((h) => ({
      source: 'modrinth',
      id: h.project_id,
      slug: h.slug,
      name: h.title,
      author: h.author || 'Unknown',
      description: h.description || '',
      iconUrl: h.icon_url || null,
      downloads: Number(h.downloads ?? 0),
      versions: (h.versions ?? []).slice(-6).reverse(),
      projectUrl: `https://modrinth.com/plugin/${h.slug}`,
    }));
  }

  // Hangar (PaperMC Official Plugin Repository)
  const qs = new URLSearchParams({
    limit: String(limit),
    offset: '0',
    sort: '-downloads',
  });
  if (query.trim()) {
    qs.set('q', query.trim());
  }
  const data = await fetchJson<{
    result?: Array<{
      name: string;
      namespace?: { owner?: string; slug?: string };
      description?: string;
      avatarUrl?: string;
      stats?: { downloads?: number };
    }>;
  }>(`https://hangar.papermc.io/api/v1/projects?${qs.toString()}`);

  return (data.result ?? []).map((p) => {
    const owner = p.namespace?.owner ?? 'PaperMC';
    const slug = p.namespace?.slug ?? p.name;
    return {
      source: 'hangar',
      id: `${owner}/${slug}`,
      slug,
      name: p.name,
      author: owner,
      description: p.description || '',
      iconUrl: p.avatarUrl || null,
      downloads: Number(p.stats?.downloads ?? 0),
      versions: ['Paper / Spigot'],
      projectUrl: `https://hangar.papermc.io/${owner}/${slug}`,
    };
  });
}

export async function installPluginJar(params: {
  serverDir: string;
  source: PluginSource;
  projectId: string;
  slug?: string;
  mcVersion?: string;
  preferredLoaders?: string[];
}): Promise<{
  filename: string;
  versionNumber: string;
  bytes: number;
  sha256: string;
  downloadUrl: string;
}> {
  const { serverDir, source, projectId, slug, mcVersion, preferredLoaders } = params;
  const pluginsDir = resolveSafeServerPath(serverDir, 'plugins');
  fs.mkdirSync(pluginsDir, { recursive: true });

  if (source === 'modrinth') {
    const qs = new URLSearchParams();
    if (mcVersion && validateMinecraftVersion(mcVersion)) {
      qs.set('game_versions', JSON.stringify([mcVersion]));
    }
    const baseUrl = `https://api.modrinth.com/v2/project/${encodeURIComponent(projectId)}/version`;
    let versions = await fetchJson<
      Array<{
        version_number: string;
        loaders?: string[];
        files: Array<{ url: string; filename: string; primary?: boolean }>;
      }>
    >(qs.toString() ? `${baseUrl}?${qs.toString()}` : baseUrl);

    // Fallback to unfiltered versions if strict MC version filter returned empty
    if ((!versions || versions.length === 0) && mcVersion) {
      versions = await fetchJson(baseUrl);
    }

    const jarVersions = (versions ?? []).filter((v) =>
      v.files?.some((f) => f.filename.toLowerCase().endsWith('.jar'))
    );
    const targetLoaders = preferredLoaders && preferredLoaders.length > 0
      ? preferredLoaders.map((l) => l.toLowerCase())
      : ['paper', 'purpur', 'spigot', 'bukkit'];
    const chosen =
      jarVersions.find((v) =>
        (v.loaders ?? []).some((l) => targetLoaders.includes(l.toLowerCase()))
      ) ?? jarVersions[0];
    if (!chosen) {
      throw new Error('No downloadable .jar release found for this Modrinth plugin.');
    }
    const file =
      chosen.files.find((f) => f.primary && f.filename.toLowerCase().endsWith('.jar')) ??
      chosen.files.find((f) => f.filename.toLowerCase().endsWith('.jar'))!;

    const safeName = sanitizePluginFilename(file.filename);
    const targetPath = resolveSafeServerPath(serverDir, `plugins/${safeName}`);
    const { bytes, sha256 } = await downloadFileToTarget(file.url, targetPath, 100 * 1024 * 1024);

    return {
      filename: safeName,
      versionNumber: chosen.version_number,
      bytes,
      sha256,
      downloadUrl: file.url,
    };
  }

  // Hangar plugin download
  const targetSlug = (slug || projectId.split('/').pop() || projectId).trim();
  const verData = await fetchJson<{
    result?: Array<{
      name: string;
      downloads?: Record<
        string,
        {
          fileInfo?: { name?: string };
          downloadUrl?: string | null;
          externalUrl?: string | null;
        }
      >;
    }>;
  }>(`https://hangar.papermc.io/api/v1/projects/${encodeURIComponent(targetSlug)}/versions?limit=10`);

  let selectedUrl = '';
  let selectedFilename = `${targetSlug}.jar`;
  let selectedVer = 'latest';

  for (const v of verData.result ?? []) {
    const dlMap = v.downloads ?? {};
    const platformOrder = ['PAPER', 'VELOCITY', 'WATERFALL'];
    for (const plat of platformOrder) {
      const entry = dlMap[plat];
      const url = entry?.downloadUrl || entry?.externalUrl || '';
      if (url && url.startsWith('https://')) {
        try {
          assertAllowedUrl(url);
          selectedUrl = url;
          selectedFilename = entry?.fileInfo?.name || `${targetSlug}-${v.name}.jar`;
          selectedVer = v.name;
          break;
        } catch {
          // Skip external untrusted URLs
        }
      }
    }
    if (selectedUrl) break;
  }

  if (!selectedUrl) {
    throw new Error('No direct PaperMC/Hangar JAR download was available for this plugin.');
  }

  const safeName = sanitizePluginFilename(selectedFilename);
  const targetPath = resolveSafeServerPath(serverDir, `plugins/${safeName}`);
  const { bytes, sha256 } = await downloadFileToTarget(selectedUrl, targetPath, 100 * 1024 * 1024);

  return {
    filename: safeName,
    versionNumber: selectedVer,
    bytes,
    sha256,
    downloadUrl: selectedUrl,
  };
}

export function listInstalledPlugins(serverDir: string): InstalledPlugin[] {
  const pluginsDir = resolveSafeServerPath(serverDir, 'plugins');
  if (!fs.existsSync(pluginsDir)) return [];

  return fs
    .readdirSync(pluginsDir, { withFileTypes: true })
    .filter((d) => !d.isDirectory() && d.name.toLowerCase().endsWith('.jar'))
    .map((d) => {
      const stat = fs.statSync(path.join(pluginsDir, d.name));
      return {
        filename: d.name,
        size: stat.size,
        modifiedAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => a.filename.localeCompare(b.filename));
}

export function deleteInstalledPlugin(serverDir: string, filename: string): string {
  const safeName = sanitizePluginFilename(filename);
  const full = resolveSafeServerPath(serverDir, `plugins/${safeName}`);
  if (!fs.existsSync(full)) {
    throw new Error('Plugin file not found.');
  }
  fs.rmSync(full, { force: true });
  return safeName;
}
