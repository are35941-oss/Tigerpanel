import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { getPanelSetting } from './db';
import { fetchAvailableVersions, MinecraftSoftware } from './minecraftTools';
import { resolveSafeServerPath, validateMinecraftVersion } from './security';

export type AiProviderType = 'gemini' | 'openai';

export interface AiRuntimeConfig {
  enabled: boolean;
  configured: boolean;
  provider: AiProviderType;
  apiKey: string;
  model: string;
  baseUrl: string;
  lastTestedOk: boolean;
}

export interface AiSmpBuildPlan {
  software: MinecraftSoftware;
  version: string;
  plugins: string[];
  serverProperties: Record<string, string>;
  startupFlags: string;
  summary: string;
}

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';

const AIKAR_DEFAULT_FLAGS =
  '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:+AlwaysPreTouch -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20 -XX:G1HeapWastePercent=5 -XX:G1MixedGCCountTarget=4 -XX:InitiatingHeapOccupancyPercent=15 -XX:G1MixedGCLiveThresholdPercent=90 -XX:G1RSetUpdatingPauseTimePercent=5 -XX:SurvivorRatio=32 -XX:+PerfDisableSharedMem -XX:MaxTenuringThreshold=1';

export const AI_CONFIG_MISSING_ERROR =
  'AI SMP Builder is not configured. Ask the Admin to add an AI API Key in Settings.';

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  if (ip.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(ip.slice('::ffff:'.length));
  }

  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (family === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
    if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) return true;
    if (ip.startsWith('ff')) return true;
    return false;
  }

  return true;
}

export function validateExternalAiBaseUrl(rawUrl: string): {
  valid: boolean;
  normalized?: string;
  error?: string;
} {
  const trimmed = String(rawUrl ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { valid: true, normalized: DEFAULT_OPENAI_BASE_URL };
  }
  if (trimmed.length > 300) {
    return { valid: false, error: 'Base URL must be 300 characters or fewer.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Enter a valid HTTPS Base URL (e.g. https://api.openai.com/v1).' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'Custom AI Base URL must use https://.' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Credentials inside Base URL are not permitted.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return { valid: false, error: 'Private, loopback, and local hostnames are blocked.' };
  }
  if (net.isIP(host) !== 0 && isPrivateOrReservedIp(host)) {
    return { valid: false, error: 'Private and loopback IP addresses are blocked.' };
  }

  return { valid: true, normalized: trimmed };
}

async function assertSafeOutboundAiUrl(urlStr: string): Promise<URL> {
  const check = validateExternalAiBaseUrl(urlStr);
  if (!check.valid || !check.normalized) {
    throw new Error(check.error || 'Invalid AI provider URL.');
  }
  const parsed = new URL(check.normalized);
  if (net.isIP(parsed.hostname) === 0) {
    const resolved = await dns.lookup(parsed.hostname, { all: true });
    if (!resolved || resolved.length === 0) {
      throw new Error(`Unable to resolve AI host "${parsed.hostname}".`);
    }
    for (const addr of resolved) {
      if (isPrivateOrReservedIp(addr.address)) {
        throw new Error('AI provider hostname resolves to a blocked internal network address.');
      }
    }
  }
  return parsed;
}

export function getStoredAiConfig(): AiRuntimeConfig {
  const providerRaw = getPanelSetting('ai_provider').trim().toLowerCase();
  const provider: AiProviderType = providerRaw === 'openai' ? 'openai' : 'gemini';
  const apiKey = getPanelSetting('ai_api_key').trim();
  const rawModel = getPanelSetting('ai_model').trim();
  const defaultModel = provider === 'openai' ? DEFAULT_OPENAI_MODEL : DEFAULT_GEMINI_MODEL;
  const model = rawModel || defaultModel;
  const rawBaseUrl = getPanelSetting('ai_base_url').trim();
  const baseUrl = rawBaseUrl || DEFAULT_OPENAI_BASE_URL;
  const configured = apiKey.length > 0;
  const enabled = configured && getPanelSetting('ai_enabled') === 'true';
  const lastTestedOk = configured && getPanelSetting('ai_last_tested_ok') === 'true';

  return {
    enabled,
    configured,
    provider,
    apiKey,
    model,
    baseUrl,
    lastTestedOk,
  };
}

export function sanitizeStartupFlags(rawFlags: unknown): string {
  const text = String(rawFlags ?? '')
    .replace(/[\r\n\0]+/g, ' ')
    .replace(/[;&|`$><()\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
  return text || AIKAR_DEFAULT_FLAGS;
}

export function sanitizeServerPropertiesMap(
  raw: unknown,
  assignedPort: number
): Record<string, string> {
  const out: Record<string, string> = {};
  const assignEntry = (rawKey: unknown, rawVal: unknown) => {
    const key = String(rawKey ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_.-]/g, '');
    if (!key || key.length > 64) return;
    if (key === 'server-port' || key === 'query.port' || key === 'rcon.port' || key === 'server-ip') {
      return;
    }
    const val = String(rawVal ?? '')
      .replace(/[\r\n\0]/g, ' ')
      .trim()
      .slice(0, 240);
    out[key] = val;
  };

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        assignEntry(rec.key, rec.value);
      }
    }
  } else if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      assignEntry(k, v);
    }
  }

  out['server-port'] = String(assignedPort);
  return out;
}

export function mergeServerPropertiesFile(
  serverDir: string,
  updates: Record<string, string>,
  assignedPort: number
): string {
  const propsPath = resolveSafeServerPath(serverDir, 'server.properties');
  const existingLines = fs.existsSync(propsPath)
    ? fs.readFileSync(propsPath, 'utf8').split(/\r?\n/)
    : ['# Minecraft server properties (Configured by TigerCloud AI SMP Builder)'];

  const normalized = sanitizeServerPropertiesMap(updates, assignedPort);
  const writtenKeys = new Set<string>();
  const nextLines: string[] = [];

  for (const line of existingLines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      nextLines.push(line);
      continue;
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) {
      nextLines.push(line);
      continue;
    }
    const key = line.slice(0, eqIdx).trim().toLowerCase();
    if (Object.prototype.hasOwnProperty.call(normalized, key)) {
      nextLines.push(`${key}=${normalized[key]}`);
      writtenKeys.add(key);
    } else {
      nextLines.push(line);
    }
  }

  for (const [key, val] of Object.entries(normalized)) {
    if (!writtenKeys.has(key)) {
      nextLines.push(`${key}=${val}`);
    }
  }

  const output = nextLines.filter((l, idx) => idx === 0 || l.length > 0).join('\n') + '\n';
  fs.mkdirSync(path.dirname(propsPath), { recursive: true });
  fs.writeFileSync(propsPath, output, 'utf8');
  return 'server.properties';
}

export function writeVelocityConfigSummary(
  serverDir: string,
  updates: Record<string, string>,
  assignedPort: number
): string {
  const tomlPath = resolveSafeServerPath(serverDir, 'velocity.toml');
  const motd = (updates.motd || '<#00F0FF>TigerCloud Velocity Proxy').replace(/"/g, '\\"');
  const maxPlayers = Math.max(10, Math.min(5000, Number(updates['max-players']) || 500));
  const onlineMode = String(updates['online-mode'] ?? 'true').toLowerCase() === 'false' ? 'false' : 'true';

  if (!fs.existsSync(tomlPath)) {
    const content = [
      'config-version = "2.7"',
      `bind = "0.0.0.0:${assignedPort}"`,
      `motd = "${motd}"`,
      `show-max-players = ${maxPlayers}`,
      `online-mode = ${onlineMode}`,
      'player-info-forwarding-mode = "modern"',
      'forwarding-secret-file = "forwarding.secret"',
      '',
      '[servers]',
      'lobby = "127.0.0.1:25565"',
      'try = ["lobby"]',
      '',
    ].join('\n');
    fs.writeFileSync(tomlPath, content, 'utf8');
  } else {
    let existing = fs.readFileSync(tomlPath, 'utf8');
    existing = existing.replace(/^bind\s*=.*$/m, `bind = "0.0.0.0:${assignedPort}"`);
    existing = existing.replace(/^motd\s*=.*$/m, `motd = "${motd}"`);
    existing = existing.replace(/^show-max-players\s*=.*$/m, `show-max-players = ${maxPlayers}`);
    existing = existing.replace(/^online-mode\s*=.*$/m, `online-mode = ${onlineMode}`);
    fs.writeFileSync(tomlPath, existing, 'utf8');
  }

  const secretPath = resolveSafeServerPath(serverDir, 'forwarding.secret');
  if (!fs.existsSync(secretPath)) {
    fs.writeFileSync(secretPath, `tc_${Math.random().toString(36).slice(2, 14)}${Date.now().toString(36)}\n`, 'utf8');
  }
  return 'velocity.toml';
}

function formatAiProviderError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? 'Unknown AI error');
  if (/API_KEY_INVALID|API key not valid|401|Incorrect API key/i.test(msg)) {
    return 'Invalid AI API Key. Double-check the key and provider selected.';
  }
  if (/403|permission/i.test(msg)) {
    return `AI API Key was rejected (403 Forbidden): ${msg.slice(0, 180)}`;
  }
  if (/429|quota|rate limit/i.test(msg)) {
    return 'AI provider rate limit or quota exceeded. Check billing/quota and retry.';
  }
  if (/404|model.*not found/i.test(msg)) {
    return `Requested AI model was not found: ${msg.slice(0, 180)}`;
  }
  return msg.slice(0, 260);
}

export async function testAiConnection(params: {
  provider: AiProviderType;
  apiKey: string;
  model: string;
  baseUrl?: string;
}): Promise<{ ok: boolean; latencyMs: number; model: string; message: string }> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    throw new Error('Enter an AI API Key before testing.');
  }
  const model = params.model.trim() || (params.provider === 'openai' ? DEFAULT_OPENAI_MODEL : DEFAULT_GEMINI_MODEL);
  const start = Date.now();

  if (params.provider === 'gemini') {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    try {
      const interaction = await ai.interactions.create({
        model,
        input: 'Reply with exact word: CONNECTED',
        store: false,
      });
      const reply = (interaction.output_text || '').trim();
      return {
        ok: true,
        latencyMs: Date.now() - start,
        model,
        message: `Connected to Google Gemini (${model}) in ${Date.now() - start}ms${reply ? ` — "${reply.slice(0, 40)}"` : ''}.`,
      };
    } catch (err: unknown) {
      throw new Error(formatAiProviderError(err));
    }
  }

  const parsedBase = await assertSafeOutboundAiUrl(params.baseUrl || DEFAULT_OPENAI_BASE_URL);
  const endpoint = `${parsedBase.toString().replace(/\/+$/, '')}/chat/completions`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Reply with exact word: CONNECTED' }],
        max_tokens: 16,
      }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
      choices?: Array<{ message?: { content?: string } }>;
    };
    if (!res.ok) {
      throw new Error(body?.error?.message || `HTTP ${res.status}`);
    }
    const reply = String(body?.choices?.[0]?.message?.content ?? '').trim();
    return {
      ok: true,
      latencyMs: Date.now() - start,
      model,
      message: `Connected to OpenAI-Compatible endpoint (${model}) in ${Date.now() - start}ms${reply ? ` — "${reply.slice(0, 40)}"` : ''}.`,
    };
  } catch (err: unknown) {
    throw new Error(formatAiProviderError(err));
  } finally {
    clearTimeout(timer);
  }
}

export interface AiModelOption {
  id: string;
  label: string;
  description?: string;
}

export async function fetchAvailableAiModels(params: {
  provider: AiProviderType;
  apiKey: string;
  baseUrl?: string;
}): Promise<AiModelOption[]> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    throw new Error('Enter or save an AI API Key to fetch available models.');
  }

  if (params.provider === 'gemini') {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    try {
      const pager = await ai.models.list({ config: { pageSize: 100 } });
      const collected: AiModelOption[] = [];
      const seen = new Set<string>();

      for await (const m of pager) {
        const rawName = String(m.name ?? '').trim();
        const id = rawName.replace(/^models\//, '');
        if (!id || seen.has(id)) continue;

        const actions = Array.isArray(m.supportedActions) ? m.supportedActions : [];
        if (actions.length > 0 && !actions.includes('generateContent')) {
          continue;
        }
        if (/embedding|imagen|veo|lyria|aqa|tts|native-audio|robotics|bisheng/i.test(id)) {
          continue;
        }

        seen.add(id);
        const displayName = String(m.displayName ?? '').trim();
        collected.push({
          id,
          label: displayName && displayName !== id ? `${displayName} (${id})` : id,
          description: typeof m.description === 'string' ? m.description.slice(0, 140) : undefined,
        });
        if (collected.length >= 100) break;
      }

      const priorityRank = (id: string): number => {
        if (id === 'gemini-2.5-flash') return 0;
        if (id === 'gemini-2.5-pro') return 1;
        if (id === 'gemini-2.5-flash-lite') return 2;
        if (id === 'gemini-flash-latest') return 3;
        if (id.includes('flash')) return 4;
        if (id.includes('pro')) return 5;
        return 10;
      };

      collected.sort((a, b) => {
        const diff = priorityRank(a.id) - priorityRank(b.id);
        return diff !== 0 ? diff : a.id.localeCompare(b.id);
      });

      return collected;
    } catch (err: unknown) {
      throw new Error(formatAiProviderError(err));
    }
  }

  const parsedBase = await assertSafeOutboundAiUrl(params.baseUrl || DEFAULT_OPENAI_BASE_URL);
  const endpoint = `${parsedBase.toString().replace(/\/+$/, '')}/models`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
      data?: Array<{ id?: string }>;
    };
    if (!res.ok) {
      throw new Error(body?.error?.message || `HTTP ${res.status}`);
    }

    const rawList = Array.isArray(body?.data) ? body.data : [];
    const seen = new Set<string>();
    const options: AiModelOption[] = [];

    for (const item of rawList) {
      const id = String(item?.id ?? '').trim();
      if (!id || seen.has(id)) continue;
      if (/^(whisper|tts-|dall-e|text-embedding|omni-moderation|babbage|davinci)/i.test(id)) {
        continue;
      }
      seen.add(id);
      options.push({ id, label: id });
      if (options.length >= 120) break;
    }

    const priorityRank = (id: string): number => {
      if (id === 'gpt-4o-mini') return 0;
      if (id === 'gpt-4o') return 1;
      if (id === 'gpt-4.1-mini') return 2;
      if (id === 'gpt-4.1') return 3;
      if (id.startsWith('gpt-4') || id.startsWith('gpt-5') || id.includes('gemini')) return 4;
      return 10;
    };

    options.sort((a, b) => {
      const diff = priorityRank(a.id) - priorityRank(b.id);
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });

    return options;
  } catch (err: unknown) {
    throw new Error(formatAiProviderError(err));
  } finally {
    clearTimeout(timer);
  }
}

const GEMINI_PLAN_SCHEMA = {
  type: 'object',
  properties: {
    software: {
      type: 'string',
      enum: ['paper', 'purpur', 'vanilla', 'velocity'],
      description: 'Target Minecraft server or proxy software',
    },
    version: {
      type: 'string',
      description: 'Exact Minecraft version string like 1.21.4 or Velocity version like 3.4.0-SNAPSHOT',
    },
    plugins: {
      type: 'array',
      items: { type: 'string' },
      description: 'Up to 10 real Bukkit/Paper/Velocity plugin names searchable on Modrinth',
    },
    serverPropertiesList: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          value: { type: 'string' },
        },
        required: ['key', 'value'],
      },
      description: 'Key-value server.properties entries (motd, difficulty, pvp, max-players, view-distance, etc.)',
    },
    startupFlags: {
      type: 'string',
      description: 'Optimized JVM startup flags such as Aikar flags',
    },
    summary: {
      type: 'string',
      description: 'Concise one-sentence summary of the SMP build',
    },
  },
  required: ['software', 'version', 'plugins', 'serverPropertiesList', 'startupFlags', 'summary'],
};

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

async function resolveSupportedVersion(software: MinecraftSoftware, requestedVersion: string): Promise<string> {
  const cleaned = requestedVersion.trim();
  try {
    const catalog = await fetchAvailableVersions(software);
    if (catalog.versions.length === 0) {
      return validateMinecraftVersion(cleaned) ? cleaned : software === 'velocity' ? '3.4.0-SNAPSHOT' : '1.21.4';
    }
    if (cleaned && catalog.versions.includes(cleaned)) {
      return cleaned;
    }
    if (cleaned) {
      const prefix = cleaned.split('.').slice(0, 2).join('.');
      const nearMatch = catalog.versions.find((v) => v === cleaned || v.startsWith(prefix + '.') || v.startsWith(cleaned));
      if (nearMatch) return nearMatch;
    }
    return catalog.latest || catalog.versions[0];
  } catch {
    return validateMinecraftVersion(cleaned) ? cleaned : software === 'velocity' ? '3.4.0-SNAPSHOT' : '1.21.4';
  }
}

export async function generateSmpBuildPlan(params: {
  config: AiRuntimeConfig;
  prompt: string;
  serverName: string;
  memoryMb: number;
  assignedPort: number;
}): Promise<AiSmpBuildPlan> {
  const { config, prompt, serverName, memoryMb, assignedPort } = params;
  const userPrompt = prompt.trim().slice(0, 1500);
  if (userPrompt.length < 4) {
    throw new Error('Describe the SMP or server setup you want AI to build.');
  }

  const systemInstruction = [
    'You are a senior Minecraft systems engineer designing production server builds for TigerCloud Panel.',
    'Generate a structured JSON configuration matching the user prompt.',
    'Rules:',
    '- software must be one of: paper, purpur, vanilla, velocity.',
    '- Default to paper (or purpur if requested) for plugin SMPs, and velocity for network proxies.',
    '- Use popular, real, free plugins downloadable from Modrinth/Hangar (e.g. EssentialsX, LuckPerms, ViaVersion, Vault, WorldEdit, WorldGuard, EconomyShopGUI, LifestealZ, SimpleClaimSystem, DecentHolograms, TAB, ClearLagg, Spark). Never invent fake plugin names.',
    '- Keep plugins to 3–8 core, compatible plugins (or [] for vanilla).',
    '- Recommend balanced serverPropertiesList entries (motd, difficulty, pvp, max-players, view-distance, simulation-distance, online-mode, spawn-protection, allow-nether, allow-flight).',
    `- Server name: "${serverName}", allocated RAM: ${memoryMb} MB.`,
    '- Recommend clean Aikar JVM startupFlags without shell operators.',
  ].join('\n');

  let rawJsonText = '';

  if (config.provider === 'gemini') {
    const ai = new GoogleGenAI({
      apiKey: config.apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    try {
      const interaction = await ai.interactions.create({
        model: config.model || DEFAULT_GEMINI_MODEL,
        system_instruction: systemInstruction,
        input: userPrompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: GEMINI_PLAN_SCHEMA,
        },
      });
      rawJsonText = interaction.output_text || '';
    } catch (err: unknown) {
      throw new Error(`AI generation failed: ${formatAiProviderError(err)}`);
    }
  } else {
    const parsedBase = await assertSafeOutboundAiUrl(config.baseUrl || DEFAULT_OPENAI_BASE_URL);
    const endpoint = `${parsedBase.toString().replace(/\/+$/, '')}/chat/completions`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35_000);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model || DEFAULT_OPENAI_MODEL,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content:
                systemInstruction +
                '\nReturn ONLY valid JSON with keys: software, version, plugins (string[]), serverProperties (object), startupFlags (string), summary (string).',
            },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.3,
        }),
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
        choices?: Array<{ message?: { content?: string } }>;
      };
      if (!res.ok) {
        throw new Error(body?.error?.message || `HTTP ${res.status}`);
      }
      rawJsonText = String(body?.choices?.[0]?.message?.content ?? '');
    } catch (err: unknown) {
      throw new Error(`AI generation failed: ${formatAiProviderError(err)}`);
    } finally {
      clearTimeout(timer);
    }
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(stripJsonCodeFences(rawJsonText)) as Record<string, unknown>;
  } catch {
    throw new Error('AI returned an invalid JSON build plan. Please try again.');
  }

  const rawSoftware = String(parsed.software ?? 'paper').trim().toLowerCase();
  const software: MinecraftSoftware =
    rawSoftware === 'purpur'
      ? 'purpur'
      : rawSoftware === 'vanilla'
        ? 'vanilla'
        : rawSoftware === 'velocity'
          ? 'velocity'
          : 'paper';

  const requestedVersion = String(parsed.version ?? (software === 'velocity' ? '3.4.0-SNAPSHOT' : '1.21.4')).trim();
  const version = await resolveSupportedVersion(software, requestedVersion);

  const rawPlugins = Array.isArray(parsed.plugins) ? parsed.plugins : [];
  const seenPlugins = new Set<string>();
  const plugins: string[] = [];
  if (software !== 'vanilla') {
    for (const item of rawPlugins) {
      const clean = String(item ?? '')
        .replace(/[^a-zA-Z0-9 ._-]/g, '')
        .trim()
        .slice(0, 48);
      if (clean.length >= 2 && !seenPlugins.has(clean.toLowerCase())) {
        seenPlugins.add(clean.toLowerCase());
        plugins.push(clean);
      }
      if (plugins.length >= 10) break;
    }
  }

  const rawPropsSource = parsed.serverPropertiesList ?? parsed.serverProperties ?? {};
  const serverProperties = sanitizeServerPropertiesMap(rawPropsSource, assignedPort);
  const startupFlags = sanitizeStartupFlags(parsed.startupFlags);
  const summary =
    String(parsed.summary ?? '').trim().slice(0, 260) ||
    `Configured ${software.toUpperCase()} ${version} server with ${plugins.length} plugin(s).`;

  return {
    software,
    version,
    plugins,
    serverProperties,
    startupFlags,
    summary,
  };
}
