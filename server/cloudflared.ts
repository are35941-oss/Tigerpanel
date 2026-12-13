import { ChildProcess, spawn, spawnSync } from 'node:child_process';
import { validateCloudflaredToken } from './security';

export type CloudflaredState = 'inactive' | 'starting' | 'active' | 'error';

export interface CloudflaredStatusSnapshot {
  active: boolean;
  status: CloudflaredState;
  binaryInstalled: boolean;
  pid: number | null;
  startedAt: string | null;
  errorMessage: string | null;
  logs: string[];
}

function detectCloudflaredBinary(): boolean {
  try {
    const res = spawnSync('cloudflared', ['--version'], {
      stdio: 'ignore',
      timeout: 2500,
      shell: false,
    });
    return !res.error && res.status === 0;
  } catch {
    return false;
  }
}

export class CloudflaredManager {
  private proc: ChildProcess | null = null;
  private currentToken = '';
  private status: CloudflaredState = 'inactive';
  private binaryInstalled: boolean = detectCloudflaredBinary();
  private startedAt: string | null = null;
  private errorMessage: string | null = null;
  private logs: string[] = [];
  private label: string;
  private onChange?: (snapshot: CloudflaredStatusSnapshot) => void;

  constructor(label: string, onChange?: (snapshot: CloudflaredStatusSnapshot) => void) {
    this.label = label;
    this.onChange = onChange;
  }

  private pushLog(line: string) {
    const cleaned = this.currentToken
      ? line.split(this.currentToken).join('[REDACTED_CF_TOKEN]')
      : line;
    const trimmed = cleaned.trim();
    if (!trimmed) return;
    this.logs.push(trimmed);
    if (this.logs.length > 60) {
      this.logs.splice(0, this.logs.length - 60);
    }
  }

  private emitChange() {
    this.onChange?.(this.getStatus());
  }

  public getStatus(): CloudflaredStatusSnapshot {
    return {
      active: this.status === 'active',
      status: this.status,
      binaryInstalled: this.binaryInstalled,
      pid: this.proc?.pid ?? null,
      startedAt: this.startedAt,
      errorMessage: this.errorMessage,
      logs: [...this.logs],
    };
  }

  public stop(): CloudflaredStatusSnapshot {
    const oldProc = this.proc;
    this.proc = null;
    this.currentToken = '';
    this.status = 'inactive';
    this.startedAt = null;
    this.errorMessage = null;

    if (oldProc && !oldProc.killed) {
      try {
        oldProc.kill('SIGTERM');
        setTimeout(() => {
          if (!oldProc.killed) {
            try {
              oldProc.kill('SIGKILL');
            } catch {
              // ignore
            }
          }
        }, 2000);
      } catch {
        // ignore
      }
    }

    this.pushLog(`[${this.label}] Cloudflared tunnel stopped.`);
    this.emitChange();
    return this.getStatus();
  }

  public start(rawToken: string): CloudflaredStatusSnapshot {
    const token = rawToken.trim();
    if (!token) {
      return this.stop();
    }
    if (!validateCloudflaredToken(token)) {
      this.stop();
      this.status = 'error';
      this.errorMessage = 'Invalid Cloudflared Tunnel token format.';
      this.emitChange();
      return this.getStatus();
    }

    // Re-check binary availability in case user just installed cloudflared
    this.binaryInstalled = detectCloudflaredBinary();
    if (!this.binaryInstalled) {
      if (this.proc) {
        try {
          this.proc.kill('SIGTERM');
        } catch {
          // ignore
        }
        this.proc = null;
      }
      this.currentToken = token;
      this.status = 'inactive';
      this.startedAt = null;
      this.errorMessage =
        'cloudflared binary is not installed on this host. Run setup.sh on your VPS to install it automatically.';
      this.pushLog(`[${this.label}] ${this.errorMessage}`);
      this.emitChange();
      return this.getStatus();
    }

    if (this.proc && this.currentToken === token && (this.status === 'active' || this.status === 'starting')) {
      return this.getStatus();
    }

    // Stop any previous tunnel process first
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.kill('SIGTERM');
      } catch {
        // ignore
      }
      this.proc = null;
    }

    this.currentToken = token;
    this.status = 'starting';
    this.startedAt = new Date().toISOString();
    this.errorMessage = null;
    this.logs = [];
    this.pushLog(`[${this.label}] Starting cloudflared tunnel...`);

    const child = spawn(
      'cloudflared',
      ['tunnel', '--no-autoupdate', 'run', '--token', token],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
      }
    );

    this.proc = child;

    const handleOutput = (chunk: Buffer) => {
      if (this.proc !== child) return;
      const lines = chunk.toString('utf8').split(/\r?\n/).filter(Boolean);
      for (const line of lines) {
        this.pushLog(line);
        if (
          /Registered tunnel connection/i.test(line) ||
          /Connection .* registered/i.test(line) ||
          /Updated to new configuration/i.test(line)
        ) {
          if (this.status !== 'active') {
            this.status = 'active';
            this.errorMessage = null;
            this.emitChange();
          }
        } else if (
          /Unauthorized|Invalid tunnel token|failed to sufficiently|ERR failed/i.test(line)
        ) {
          this.errorMessage = 'Cloudflared reported a connection or token error. Check tunnel logs.';
          this.emitChange();
        }
      }
    };

    child.stdout?.on('data', handleOutput);
    child.stderr?.on('data', handleOutput);

    child.on('error', (err) => {
      if (this.proc !== child) return;
      this.proc = null;
      this.status = 'error';
      this.errorMessage = err.message || 'Failed to launch cloudflared process.';
      this.pushLog(`[${this.label}] Process error: ${this.errorMessage}`);
      this.emitChange();
    });

    child.on('exit', (code, signal) => {
      if (this.proc !== child) return;
      this.proc = null;
      const wasActive = this.status === 'active';
      this.status = code === 0 || signal === 'SIGTERM' ? 'inactive' : 'error';
      if (this.status === 'error' && !this.errorMessage) {
        this.errorMessage = `cloudflared exited with code ${code ?? 'unknown'}.`;
      }
      this.pushLog(
        `[${this.label}] cloudflared exited (${wasActive ? 'was active' : 'during startup'}, code=${code ?? 'null'}, signal=${signal ?? 'none'}).`
      );
      this.emitChange();
    });

    this.emitChange();
    return this.getStatus();
  }

  public syncToken(rawToken: string): CloudflaredStatusSnapshot {
    const trimmed = rawToken.trim();
    if (!trimmed) {
      return this.stop();
    }
    if (trimmed === this.currentToken && this.proc && (this.status === 'active' || this.status === 'starting')) {
      return this.getStatus();
    }
    return this.start(trimmed);
  }
}
