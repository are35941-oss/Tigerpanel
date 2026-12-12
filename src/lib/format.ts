export function formatMemoryMb(mb: number): string {
  if (mb >= 1024) {
    const gb = mb / 1024;
    return Number.isInteger(gb) ? `${gb} GiB` : `${gb.toFixed(1)} GiB`;
  }
  return `${Math.round(mb)} MiB`;
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val < 10 && idx > 0 ? val.toFixed(1) : Math.round(val)} ${units[idx]}`;
}

export function formatUptime(seconds: number): string {
  if (!seconds || seconds <= 0) return '0m 0s';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
  return `${mins}m ${secs}s`;
}

export function formatShortDate(iso: string): string {
  const d = new Date(iso.endsWith('Z') ? iso : iso + 'Z');
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatEggLabel(eggId: string): string {
  const map: Record<string, string> = {
    'minecraft-paper': 'Paper 1.21.4',
    'minecraft-velocity': 'Velocity Proxy',
    'minecraft-forge': 'Forge Modded',
    'rust-dedicated': 'Rust Dedicated',
    'cs2-dedicated': 'Counter-Strike 2',
    'nodejs-bot': 'Node.js 22',
  };
  return map[eggId] ?? eggId;
}
