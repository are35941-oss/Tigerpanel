import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { db } from './db';
import { validatePinggyToken } from './security';

export type TunnelProvider = 'playit' | 'pinggy';

export interface TunnelStatus {
  serverId: number;
  provider: TunnelProvider | null;
  status: 'stopped' | 'starting' | 'connected' | 'error';
  publicAddress: string | null;
  claimUrl: string | null;
  binaryMissing: boolean;
  errorMessage: string | null;
  logs: string[];
  startedAt: string | null;
}

interface ActiveTunnel {
  serverId: number;
  provider: TunnelProvider;
  proc: ChildProcessWithoutNullStreams;
  status: 'starting' | 'connected' | 'error';
  publicAddress: string | null;
  claimUrl: string | null;
  errorMessage: string | null;
  logs: string[];
  startedAt: number;
}

const MAX_TUNNEL_LOGS = 60;

// Clean ANSI escape codes from CLI tunnel output
export function stripAnsi(input: string): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '').replace(/\r/g, '');
}

export function extractPlayitClaimUrl(line: string): string | null {
  const m = line.match(/https:\/\/playit\.gg\/claim\/[a-zA-Z0-9_-]+/i);
  return m ? m[0] : null;
}

export function extractPublicTunnelAddress(line: string): string | null {
  // Pinggy TCP format: tcp://rnxxx-xx-xx-xx.a.free.pinggy.link:41234
  const pinggyTcp = line.match(/tcp:\/\/([a-zA-Z0-9.-]+\.pinggy\.(?:link|io|online):\d+)/i);
  if (pinggyTcp) return pinggyTcp[1];

  // Pinggy bare host:port
  const pinggyBare = line.match(/\b([a-zA-Z0-9.-]+\.a\.free\.pinggy\.link:\d+)\b/i);
  if (pinggyBare) return pinggyBare[1];

  // Playit.gg tunnel formats: something.gl.joinmc.link or something.at.ply.gg:12345
  const playitAddr = line.match(/\b([a-zA-Z0-9.-]+\.(?:gl\.)?(?:joinmc\.link|at\.ply\.gg)(?::\d+)?)\b/i);
  if (playitAddr) return playitAddr[1];

  return null;
}

export class TunnelManager {
  private active = new Map<number, ActiveTunnel>();

  private persistTunnel(
    serverId: number,
    provider: TunnelProvider,
    authToken: string,
    publicAddress: string,
    claimUrl: string
  ) {
    try {
      db.prepare(
        `INSERT INTO server_tunnels (server_id, provider, auth_token, public_address, claim_url, updated_at)
         VALUES (?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(server_id) DO UPDATE SET
           provider = excluded.provider,
           auth_token = excluded.auth_token,
           public_address = excluded.public_address,
           claim_url = excluded.claim_url,
           updated_at = datetime('now')`
      ).run(serverId, provider, authToken, publicAddress, claimUrl);
    } catch {
      // Ignore SQLite errors if server was deleted or DB closing
    }
  }

  public getTunnelStatus(serverId: number): TunnelStatus {
    const live = this.active.get(serverId);
    if (live) {
      return {
        serverId,
        provider: live.provider,
        status: live.status,
        publicAddress: live.publicAddress,
        claimUrl: live.claimUrl,
        binaryMissing: false,
        errorMessage: live.errorMessage,
        logs: live.logs,
        startedAt: new Date(live.startedAt).toISOString(),
      };
    }

    let row: { provider: TunnelProvider; public_address: string; claim_url: string } | undefined;
    try {
      row = db
        .prepare('SELECT provider, public_address, claim_url FROM server_tunnels WHERE server_id = ?')
        .get(serverId) as { provider: TunnelProvider; public_address: string; claim_url: string } | undefined;
    } catch {
      row = undefined;
    }

    return {
      serverId,
      provider: row?.provider ?? null,
      status: 'stopped',
      publicAddress: null, // Never show stale address as live when stopped
      claimUrl: row?.claim_url || null,
      binaryMissing: false,
      errorMessage: null,
      logs: [],
      startedAt: null,
    };
  }

  public startTunnel(params: {
    serverId: number;
    port: number;
    provider: TunnelProvider;
    authToken?: string;
    onLog?: (line: string) => void;
  }): TunnelStatus {
    const { serverId, port, provider, authToken = '', onLog } = params;

    // Stop existing active tunnel for this server first
    this.stopTunnel(serverId);

    if (provider === 'pinggy' && authToken && !validatePinggyToken(authToken)) {
      throw new Error('Invalid Pinggy token format. Use alphanumeric characters, dashes, or underscores only.');
    }

    let bin: string;
    let args: string[];

    if (provider === 'playit') {
      bin = process.env.PLAYIT_BIN || 'playit';
      args = ['--stdout'];
    } else {
      bin = process.env.SSH_BIN || 'ssh';
      const sshUser = authToken.trim() ? `${authToken.trim()}+tcp` : 'tcp';
      args = [
        '-p',
        '443',
        '-o',
        'StrictHostKeyChecking=no',
        '-o',
        'UserKnownHostsFile=/dev/null',
        '-o',
        'ServerAliveInterval=30',
        '-o',
        'ExitOnForwardFailure=yes',
        '-o',
        'BatchMode=yes',
        '-T',
        `-R0:127.0.0.1:${port}`,
        `${sshUser}@a.pinggy.io`,
      ];
    }

    const proc = spawn(bin, args, {
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const entry: ActiveTunnel = {
      serverId,
      provider,
      proc,
      status: 'starting',
      publicAddress: null,
      claimUrl: null,
      errorMessage: null,
      logs: [`[Tunnel] Launching ${provider === 'playit' ? 'Playit.gg agent' : `Pinggy.io TCP tunnel -> 127.0.0.1:${port}`}...`],
      startedAt: Date.now(),
    };

    this.active.set(serverId, entry);
    this.persistTunnel(serverId, provider, authToken.trim(), '', '');

    const pushLine = (raw: string) => {
      const cleaned = stripAnsi(raw).trim();
      if (!cleaned) return;
      entry.logs.push(cleaned);
      if (entry.logs.length > MAX_TUNNEL_LOGS) {
        entry.logs.splice(0, entry.logs.length - MAX_TUNNEL_LOGS);
      }

      const claim = extractPlayitClaimUrl(cleaned);
      if (claim && claim !== entry.claimUrl) {
        entry.claimUrl = claim;
        this.persistTunnel(serverId, provider, authToken.trim(), entry.publicAddress ?? '', claim);
        onLog?.(`[Tunnel:${provider}] Claim agent URL: ${claim}`);
      }

      const addr = extractPublicTunnelAddress(cleaned);
      if (addr && addr !== entry.publicAddress) {
        entry.publicAddress = addr;
        entry.status = 'connected';
        this.persistTunnel(serverId, provider, authToken.trim(), addr, entry.claimUrl ?? '');
        onLog?.(`[Tunnel:${provider}] Public tunnel online: ${addr}`);
      }
    };

    proc.stdout.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) {
        pushLine(line);
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) {
        pushLine(line);
      }
    });

    proc.on('error', (err: NodeJS.ErrnoException) => {
      const missing = err.code === 'ENOENT';
      entry.status = 'error';
      entry.errorMessage = missing
        ? provider === 'playit'
          ? 'The "playit" binary is not installed on this host. Install Playit.gg using setup.sh or the Ubuntu PPA command shown below.'
          : 'OpenSSH client ("ssh") is not installed on this host. Run: sudo apt install -y openssh-client'
        : `Tunnel process error: ${err.message}`;
      entry.logs.push(`[Tunnel] ${entry.errorMessage}`);
      if (missing) {
        this.active.delete(serverId);
      }
    });

    proc.on('close', (code) => {
      const current = this.active.get(serverId);
      if (current && current.proc === proc) {
        this.active.delete(serverId);
        try {
          db.prepare("UPDATE server_tunnels SET public_address = '', updated_at = datetime('now') WHERE server_id = ?").run(
            serverId
          );
        } catch {
          // Ignore DB error on close
        }
        onLog?.(`[Tunnel:${provider}] Tunnel process exited (code ${code ?? 0}).`);
      }
    });

    return {
      serverId,
      provider,
      status: entry.status,
      publicAddress: entry.publicAddress,
      claimUrl: entry.claimUrl,
      binaryMissing: false,
      errorMessage: entry.errorMessage,
      logs: entry.logs,
      startedAt: new Date(entry.startedAt).toISOString(),
    };
  }

  public stopTunnel(serverId: number): void {
    const entry = this.active.get(serverId);
    if (entry) {
      this.active.delete(serverId);
      try {
        entry.proc.kill('SIGTERM');
      } catch {
        // Ignore already-exited
      }
    }
    try {
      db.prepare("UPDATE server_tunnels SET public_address = '', updated_at = datetime('now') WHERE server_id = ?").run(
        serverId
      );
    } catch {
      // Ignore DB error on stop
    }
  }

  public shutdown(): void {
    for (const [serverId, entry] of this.active.entries()) {
      try {
        entry.proc.kill('SIGTERM');
      } catch {
        // Ignore
      }
      this.active.delete(serverId);
    }
  }
}
