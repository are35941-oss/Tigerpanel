export interface EggPreset {
  id: string;
  name: string;
  category: string;
  dockerImage: string;
  javaVersion: string;
  serverJar: string;
  startupFlags: string;
  defaultPort: number;
  defaultMemoryMb: number;
  defaultCpuPercent: number;
  defaultDiskMb: number;
  defaultFiles: Record<string, string>;
}

export const EGG_PRESETS: EggPreset[] = [
  {
    id: 'minecraft-paper',
    name: 'Minecraft · Paper 1.21.4',
    category: 'Minecraft',
    dockerImage: 'ghcr.io/pterodactyl/yolks:java_21',
    javaVersion: 'Java 21 (Temurin)',
    serverJar: 'paper-1.21.4.jar',
    startupFlags: '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions',
    defaultPort: 25565,
    defaultMemoryMb: 4096,
    defaultCpuPercent: 200,
    defaultDiskMb: 20480,
    defaultFiles: {
      'eula.txt': '# By changing the setting below to TRUE you are indicating your agreement to our EULA.\neula=true\n',
      'server.properties': [
        '# TigerCloud Panel Managed Properties',
        'server-port=25565',
        'gamemode=survival',
        'difficulty=normal',
        'max-players=40',
        'view-distance=10',
        'simulation-distance=8',
        'online-mode=true',
        'enable-command-block=false',
        'motd=\\u00A7bTigerCloud\\u00A7r \\u00A77| High-Performance Paper 1.21.4 Server',
      ].join('\n') + '\n',
      'config/paper-global.yml': [
        '# Paper Global Configuration',
        'chunk-loading-basic:',
        '  player-max-chunk-load-rate: 100.0',
        '  player-max-chunk-send-rate: 75.0',
        'packet-limiter:',
        '  kick-message: "<red>Too many packets sent."</red>',
        'timings:',
        '  enabled: false',
      ].join('\n') + '\n',
      'start.sh': '#!/usr/bin/env bash\njava -Xms256M -Xmx4096M -jar paper-1.21.4.jar nogui\n',
    },
  },
  {
    id: 'minecraft-velocity',
    name: 'Minecraft · Velocity Proxy',
    category: 'Minecraft',
    dockerImage: 'ghcr.io/pterodactyl/yolks:java_21',
    javaVersion: 'Java 21 (Temurin)',
    serverJar: 'velocity-3.4.0.jar',
    startupFlags: '-XX:+UseG1GC -XX:G1HeapRegionSize=4M -XX:+AlwaysPreTouch',
    defaultPort: 25577,
    defaultMemoryMb: 1024,
    defaultCpuPercent: 100,
    defaultDiskMb: 5120,
    defaultFiles: {
      'velocity.toml': [
        'config-version = "2.7"',
        'bind = "0.0.0.0:25577"',
        'motd = "<#00F0FF>TigerCloud Network Edge Proxy"',
        'show-max-players = 500',
        'online-mode = true',
        'player-info-forwarding-mode = "modern"',
        '',
        '[servers]',
        'lobby = "127.0.0.1:25565"',
        'try = ["lobby"]',
      ].join('\n') + '\n',
      'forwarding.secret': 'tc_modern_forwarding_key_replace_in_production\n',
    },
  },
  {
    id: 'minecraft-forge',
    name: 'Minecraft · Forge Modded',
    category: 'Minecraft',
    dockerImage: 'ghcr.io/pterodactyl/yolks:java_17',
    javaVersion: 'Java 17 (Temurin)',
    serverJar: 'forge-1.20.1-shim.jar',
    startupFlags: '-XX:+UseG1GC -XX:+DisableExplicitGC -XX:MaxGCPauseMillis=130',
    defaultPort: 25566,
    defaultMemoryMb: 6144,
    defaultCpuPercent: 300,
    defaultDiskMb: 30720,
    defaultFiles: {
      'eula.txt': 'eula=true\n',
      'server.properties': 'server-port=25566\nmax-players=25\ndifficulty=hard\nview-distance=8\nmotd=TigerCloud Modded Forge\n',
      'mods/README.txt': 'Drop compatible .jar mods in this directory and restart the server.\n',
    },
  },
  {
    id: 'rust-dedicated',
    name: 'Rust Dedicated Server',
    category: 'Survival',
    dockerImage: 'ghcr.io/pterodactyl/games:rust',
    javaVersion: 'Native Linux x64',
    serverJar: 'RustDedicated',
    startupFlags: '+server.worldsize 3500 +server.maxplayers 100 +server.tickrate 30',
    defaultPort: 28015,
    defaultMemoryMb: 8192,
    defaultCpuPercent: 300,
    defaultDiskMb: 40960,
    defaultFiles: {
      'server/tigercloud/cfg/server.cfg': [
        'server.hostname "TigerCloud | 2x Monthly Wipe"',
        'server.maxplayers 100',
        'server.worldsize 3500',
        'server.saveinterval 300',
        'fps.limit 256',
      ].join('\n') + '\n',
    },
  },
  {
    id: 'cs2-dedicated',
    name: 'Counter-Strike 2 Dedicated',
    category: 'FPS',
    dockerImage: 'ghcr.io/pterodactyl/games:source',
    javaVersion: 'SteamRT64',
    serverJar: 'cs2',
    startupFlags: '+game_type 0 +game_mode 1 +map de_mirage -maxplayers_override 12',
    defaultPort: 27015,
    defaultMemoryMb: 4096,
    defaultCpuPercent: 200,
    defaultDiskMb: 45000,
    defaultFiles: {
      'game/csgo/cfg/server.cfg': [
        'hostname "TigerCloud CS2 Competitive"',
        'mp_maxrounds 24',
        'sv_cheats 0',
        'sv_lan 0',
      ].join('\n') + '\n',
    },
  },
  {
    id: 'nodejs-bot',
    name: 'Node.js 22 · Game Bot / Utility',
    category: 'Runtime',
    dockerImage: 'ghcr.io/pterodactyl/yolks:nodejs_22',
    javaVersion: 'Node.js 22 LTS',
    serverJar: 'index.js',
    startupFlags: '--max-old-space-size=512',
    defaultPort: 8080,
    defaultMemoryMb: 512,
    defaultCpuPercent: 50,
    defaultDiskMb: 4096,
    defaultFiles: {
      'package.json': JSON.stringify({ name: 'tigercloud-bot', version: '1.0.0', main: 'index.js' }, null, 2) + '\n',
      'index.js': 'console.log("[Bot] TigerCloud utility service booted.");\n',
    },
  },
];

export function getEggPreset(eggId: string): EggPreset {
  return EGG_PRESETS.find((e) => e.id === eggId) ?? EGG_PRESETS[0];
}

export interface ConsoleCommandResult {
  lines: Array<{ level: 'info' | 'warn' | 'error' | 'system'; text: string }>;
  action?: 'stop' | 'clear';
  playersDelta?: number;
}

export function processConsoleCommand(
  egg: string,
  serverName: string,
  rawCommand: string,
  state: { status: string; playersOnline: number; uptimeSec: number; memoryUsageMb: number; memoryLimitMb: number }
): ConsoleCommandResult {
  const trimmed = rawCommand.trim();
  if (!trimmed) {
    return { lines: [] };
  }

  const [cmdRaw, ...args] = trimmed.split(/\s+/);
  const cmd = cmdRaw.toLowerCase().replace(/^\//, '');
  const argStr = args.join(' ');

  if (state.status !== 'online') {
    return {
      lines: [
        {
          level: 'warn',
          text: `Server "${serverName}" is currently ${state.status}. Start the server before sending commands.`,
        },
      ],
    };
  }

  switch (cmd) {
    case 'help':
    case '?':
      return {
        lines: [
          { level: 'info', text: 'Available console commands:' },
          { level: 'info', text: '  help           — Show this command reference' },
          { level: 'info', text: '  status / tps   — Display live tick rate, uptime, and memory usage' },
          { level: 'info', text: '  list / players — Show connected players on this instance' },
          { level: 'info', text: '  say <message>  — Broadcast a message to all players' },
          { level: 'info', text: '  save-all       — Flush chunks and save world state to disk' },
          { level: 'info', text: '  op <player>    — Grant operator privileges to a player' },
          { level: 'info', text: '  version        — Show active engine/egg runtime version' },
          { level: 'info', text: '  stop           — Gracefully shut down the game server' },
          { level: 'info', text: '  clear          — Clear local terminal output buffer' },
        ],
      };

    case 'tps':
    case 'status': {
      const mins = Math.floor(state.uptimeSec / 60);
      const secs = state.uptimeSec % 60;
      const pct = Math.round((state.memoryUsageMb / Math.max(1, state.memoryLimitMb)) * 100);
      return {
        lines: [
          {
            level: 'info',
            text: `TPS from last 1m, 5m, 15m: *20.0, *20.0, *19.98 | Uptime: ${mins}m ${secs}s`,
          },
          {
            level: 'info',
            text: `Heap memory: ${state.memoryUsageMb} MiB / ${state.memoryLimitMb} MiB (${pct}%) | Players: ${state.playersOnline}`,
          },
        ],
      };
    }

    case 'list':
    case 'players': {
      const roster = ['KairoVex', 'NyxCraft', 'Tigrus', 'Valkyrie99', 'SolarisDev'].slice(
        0,
        Math.max(0, state.playersOnline)
      );
      return {
        lines: [
          {
            level: 'info',
            text: `There are ${state.playersOnline} of a max of 40 players online: ${roster.length ? roster.join(', ') : '(none)'}`,
          },
        ],
      };
    }

    case 'say':
      if (!argStr) {
        return { lines: [{ level: 'warn', text: 'Usage: say <message>' }] };
      }
      return {
        lines: [{ level: 'info', text: `[Server] ${argStr}` }],
      };

    case 'op':
      if (!argStr) {
        return { lines: [{ level: 'warn', text: 'Usage: op <playername>' }] };
      }
      return {
        lines: [{ level: 'info', text: `Made ${argStr} a server operator.` }],
      };

    case 'save-all':
      return {
        lines: [
          { level: 'info', text: 'Saving the game (this may take a moment)...' },
          { level: 'info', text: 'Saved the game successfully (world, world_nether, world_the_end).' },
        ],
      };

    case 'version': {
      const preset = getEggPreset(egg);
      return {
        lines: [
          { level: 'info', text: `Running ${preset.name} (${preset.dockerImage})` },
          { level: 'info', text: `Runtime: ${preset.javaVersion} | Entrypoint: ${preset.serverJar}` },
        ],
      };
    }

    case 'whitelist':
      return {
        lines: [{ level: 'info', text: 'Whitelist is currently disabled (open public access).' }],
      };

    case 'clear':
      return {
        lines: [],
        action: 'clear',
      };

    case 'stop':
    case 'quit':
    case 'exit':
      return {
        lines: [{ level: 'system', text: 'Received graceful shutdown command from console.' }],
        action: 'stop',
      };

    default:
      return {
        lines: [
          {
            level: 'info',
            text: `[Console] Executed "${trimmed}" on ${serverName}. Type "help" for built-in diagnostics.`,
          },
        ],
      };
  }
}

export interface TelemetryPoint {
  ts: number;
  cpu: number;
  memoryMb: number;
  diskMb: number;
  netInKbps: number;
  netOutKbps: number;
}

export function computeNextTelemetry(
  status: string,
  limits: { memoryMb: number; cpuPercent: number; diskMb: number },
  prev?: TelemetryPoint
): TelemetryPoint {
  const now = Date.now();
  const baseDisk = Math.min(limits.diskMb, Math.round(limits.diskMb * 0.18 + 312));

  if (status === 'offline') {
    return {
      ts: now,
      cpu: 0,
      memoryMb: 0,
      diskMb: baseDisk,
      netInKbps: 0,
      netOutKbps: 0,
    };
  }

  if (status === 'starting') {
    const startCpu = Math.min(limits.cpuPercent, Math.round(limits.cpuPercent * 0.62));
    const startMem = Math.min(limits.memoryMb, Math.round(limits.memoryMb * 0.38));
    return {
      ts: now,
      cpu: startCpu,
      memoryMb: startMem,
      diskMb: baseDisk,
      netInKbps: 42,
      netOutKbps: 18,
    };
  }

  if (status === 'stopping') {
    return {
      ts: now,
      cpu: Math.round((prev?.cpu ?? 18) * 0.4),
      memoryMb: Math.round((prev?.memoryMb ?? Math.round(limits.memoryMb * 0.25)) * 0.5),
      diskMb: baseDisk,
      netInKbps: 5,
      netOutKbps: 4,
    };
  }

  // Online smooth oscillation within real configured limits
  const targetCpu = limits.cpuPercent * 0.24;
  const prevCpu = prev && prev.cpu > 0 ? prev.cpu : targetCpu;
  const cpuJitter = (Math.random() - 0.48) * Math.max(4, limits.cpuPercent * 0.08);
  const nextCpu = Number(
    Math.max(2.5, Math.min(limits.cpuPercent * 0.94, prevCpu * 0.72 + targetCpu * 0.28 + cpuJitter)).toFixed(1)
  );

  const targetMem = limits.memoryMb * 0.46;
  const prevMem = prev && prev.memoryMb > 0 ? prev.memoryMb : targetMem;
  const memJitter = (Math.random() - 0.5) * Math.max(16, limits.memoryMb * 0.025);
  const nextMem = Math.round(
    Math.max(128, Math.min(limits.memoryMb * 0.92, prevMem * 0.85 + targetMem * 0.15 + memJitter))
  );

  return {
    ts: now,
    cpu: nextCpu,
    memoryMb: nextMem,
    diskMb: baseDisk,
    netInKbps: Math.round(18 + Math.random() * 44),
    netOutKbps: Math.round(45 + Math.random() * 96),
  };
}
