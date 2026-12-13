import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface HostDiskStatsMb {
  diskTotalMb: number;
  diskUsedMb: number;
  diskFreeMb: number;
}

export interface HostHardwareSpecs extends HostDiskStatsMb {
  hostname: string;
  osPlatform: string;
  cpuCount: number;
  loadAvg1m: number;
  cpuLoadPercent: number;
  memTotalMb: number;
  memFreeMb: number;
  memUsedMb: number;
}

/**
 * Parses `df -m /` output to retrieve exact root partition total, used, and free MB.
 * Falls back to Node.js `fs.statfsSync('/')` if `df` is unavailable.
 */
export function parseDfMegabytesOutput(output: string): HostDiskStatsMb | null {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;

  // Handle wrapped filesystem lines by joining columns from line 2 onward
  const dataTokens = lines.slice(1).join(' ').split(/\s+/);
  // Standard POSIX `df -m /` columns: Filesystem 1M-blocks Used Available Use% Mounted
  for (let i = 1; i + 2 < dataTokens.length; i += 1) {
    const total = Number(dataTokens[i]);
    const used = Number(dataTokens[i + 1]);
    const free = Number(dataTokens[i + 2]);
    if (
      Number.isFinite(total) &&
      total > 0 &&
      Number.isFinite(used) &&
      used >= 0 &&
      Number.isFinite(free) &&
      free >= 0
    ) {
      return {
        diskTotalMb: Math.floor(total),
        diskUsedMb: Math.floor(used),
        diskFreeMb: Math.floor(free),
      };
    }
  }
  return null;
}

export function getHostDiskStatsMb(): HostDiskStatsMb {
  try {
    const out = execFileSync('df', ['-m', '/'], {
      encoding: 'utf8',
      timeout: 2500,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const parsed = parseDfMegabytesOutput(out);
    if (parsed) return parsed;
  } catch {
    // Fallback to statfsSync below
  }

  try {
    if (typeof fs.statfsSync === 'function') {
      const stat = fs.statfsSync('/');
      const blockSize = Number(stat.bsize) || 4096;
      const totalMb = Math.floor((Number(stat.blocks) * blockSize) / (1024 * 1024));
      const freeMb = Math.floor((Number(stat.bavail) * blockSize) / (1024 * 1024));
      const usedMb = Math.max(0, totalMb - freeMb);
      if (totalMb > 0) {
        return { diskTotalMb: totalMb, diskUsedMb: usedMb, diskFreeMb: freeMb };
      }
    }
  } catch {
    // Ignore fallback failure
  }

  return { diskTotalMb: 0, diskUsedMb: 0, diskFreeMb: 0 };
}

export function getHostHardwareSpecs(): HostHardwareSpecs {
  const cpuCount = Math.max(1, os.cpus().length || 1);
  const loadAvg1m = Number((os.loadavg()[0] || 0).toFixed(2));
  const cpuLoadPercent = Math.min(100, Math.max(0, Number(((loadAvg1m / cpuCount) * 100).toFixed(1))));

  const memTotalMb = Math.floor(os.totalmem() / 1024 / 1024);
  const memFreeMb = Math.floor(os.freemem() / 1024 / 1024);
  const memUsedMb = Math.max(0, memTotalMb - memFreeMb);
  const disk = getHostDiskStatsMb();

  return {
    hostname: os.hostname(),
    osPlatform: `${os.platform()} ${os.release()}`,
    cpuCount,
    loadAvg1m,
    cpuLoadPercent,
    memTotalMb,
    memFreeMb,
    memUsedMb,
    ...disk,
  };
}

/**
 * Safely updates or appends key=value entries in an .env file without shell execution.
 */
export function upsertEnvFileVars(envFilePath: string, updates: Record<string, string>): boolean {
  try {
    const resolved = path.resolve(envFilePath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });

    const existing = fs.existsSync(resolved) ? fs.readFileSync(resolved, 'utf8') : '';
    const lines = existing ? existing.split(/\r?\n/) : [];
    const seen = new Set<string>();

    const sanitizeVal = (v: string) => String(v).replace(/[\r\n"]/g, '').trim();

    const nextLines = lines.map((line) => {
      for (const [key, val] of Object.entries(updates)) {
        if (/^[A-Z0-9_]+$/.test(key) && line.startsWith(`${key}=`)) {
          seen.add(key);
          return `${key}="${sanitizeVal(val)}"`;
        }
      }
      return line;
    });

    for (const [key, val] of Object.entries(updates)) {
      if (/^[A-Z0-9_]+$/.test(key) && !seen.has(key)) {
        nextLines.push(`${key}="${sanitizeVal(val)}"`);
      }
    }

    const content = nextLines.filter((l, idx) => idx < nextLines.length - 1 || l !== '').join('\n') + '\n';
    fs.writeFileSync(resolved, content, { mode: 0o600 });
    try {
      fs.chmodSync(resolved, 0o600);
    } catch {
      // Ignore chmod errors on non-POSIX filesystems
    }
    return true;
  } catch {
    return false;
  }
}
