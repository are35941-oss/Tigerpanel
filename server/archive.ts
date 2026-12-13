import AdmZip from 'adm-zip';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as tar from 'tar';
import { resolveSafeServerPath } from './security';

export async function createTarGzArchive(
  baseDir: string,
  relativeEntries: string[],
  outputAbsPath: string
): Promise<{ bytes: number; checksum: string }> {
  const safeBase = path.resolve(baseDir);
  const safeOutput = path.resolve(outputAbsPath);
  fs.mkdirSync(path.dirname(safeOutput), { recursive: true });

  const entries =
    relativeEntries.length > 0
      ? relativeEntries.map((rel) => {
          const resolved = resolveSafeServerPath(safeBase, rel);
          return path.relative(safeBase, resolved);
        })
      : fs.readdirSync(safeBase);

  if (entries.length === 0) {
    // Ensure empty workspace still produces a valid .tar.gz
    const marker = path.join(safeBase, '.keep');
    if (!fs.existsSync(marker)) {
      fs.writeFileSync(marker, '', 'utf8');
    }
    entries.push('.keep');
  }

  await tar.create(
    {
      gzip: true,
      file: safeOutput,
      cwd: safeBase,
      portable: true,
    },
    entries
  );

  const bytes = fs.statSync(safeOutput).size;
  const checksum = await computeFileSha256(safeOutput);
  return { bytes, checksum };
}

export async function createZipArchive(
  baseDir: string,
  relativeEntries: string[],
  outputAbsPath: string
): Promise<{ bytes: number; checksum: string }> {
  const safeBase = path.resolve(baseDir);
  const safeOutput = path.resolve(outputAbsPath);
  fs.mkdirSync(path.dirname(safeOutput), { recursive: true });

  const zip = new AdmZip();
  for (const rel of relativeEntries) {
    const resolved = resolveSafeServerPath(safeBase, rel);
    if (!fs.existsSync(resolved)) continue;
    const stat = fs.statSync(resolved);
    const relPosix = path.relative(safeBase, resolved).split(path.sep).join('/');
    if (stat.isDirectory()) {
      zip.addLocalFolder(resolved, relPosix);
    } else {
      const dirPart = path.dirname(relPosix);
      zip.addLocalFile(resolved, dirPart === '.' ? '' : dirPart);
    }
  }

  zip.writeZip(safeOutput);
  const bytes = fs.statSync(safeOutput).size;
  const checksum = await computeFileSha256(safeOutput);
  return { bytes, checksum };
}

export async function extractArchiveSafely(archiveAbsPath: string, destDir: string): Promise<void> {
  const safeDest = path.resolve(destDir);
  fs.mkdirSync(safeDest, { recursive: true });
  const lower = archiveAbsPath.toLowerCase();

  if (lower.endsWith('.zip')) {
    const zip = new AdmZip(archiveAbsPath);
    const entries = zip.getEntries();
    for (const entry of entries) {
      // Zip-slip guard: verify every entry resolves inside safeDest
      const target = resolveSafeServerPath(safeDest, entry.entryName);
      if (entry.isDirectory) {
        fs.mkdirSync(target, { recursive: true });
      } else {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, entry.getData());
      }
    }
    return;
  }

  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz') || lower.endsWith('.tar')) {
    await tar.extract({
      file: archiveAbsPath,
      cwd: safeDest,
      strict: true,
      preservePaths: false,
      filter: (entryPath) => {
        try {
          resolveSafeServerPath(safeDest, entryPath);
          return true;
        } catch {
          return false;
        }
      },
    });
    return;
  }

  throw new Error('Unsupported archive format. Use .zip or .tar.gz.');
}

export async function computeFileSha256(absPath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(absPath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

export function calculateDirectorySizeBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  const stack = [dirPath];
  while (stack.length > 0) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      try {
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.isFile()) {
          total += fs.statSync(full).size;
        }
      } catch {
        // Ignore transient fs errors
      }
    }
  }
  return total;
}
