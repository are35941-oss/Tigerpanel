export interface TelemetryPoint {
  ts: number;
  cpu: number;
  memoryMb: number;
  diskMb: number;
  netInKbps: number;
  netOutKbps: number;
}

export interface MinecraftQueryResult {
  online: boolean;
  host: string;
  port: number;
  playersOnline: number;
  playersMax: number;
  playerList: Array<{ name: string; id: string }>;
  motd: string;
  version: string;
  latencyMs: number;
  checkedAt: number;
}

export function createZeroTelemetryPoint(diskMb: number): TelemetryPoint {
  return {
    ts: Date.now(),
    cpu: 0,
    memoryMb: 0,
    diskMb: Math.max(0, Number(diskMb.toFixed(2))),
    netInKbps: 0,
    netOutKbps: 0,
  };
}

export function createOfflineQueryResult(host: string, port: number): MinecraftQueryResult {
  return {
    online: false,
    host,
    port,
    playersOnline: 0,
    playersMax: 0,
    playerList: [],
    motd: '',
    version: '',
    latencyMs: 0,
    checkedAt: Date.now(),
  };
}
