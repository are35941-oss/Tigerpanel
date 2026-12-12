export type UserRole = 'OWNER' | 'ADMIN' | 'USER';

export interface User {
  id: number;
  username: string;
  email: string;
  role: UserRole;
  is_owner: boolean;
  created_at: string;
  server_count?: number;
}

export interface TelemetryPoint {
  ts: number;
  cpu: number;
  memoryMb: number;
  diskMb: number;
  netInKbps: number;
  netOutKbps: number;
}

export interface ConsoleLogEntry {
  id: string;
  ts: string;
  level: 'info' | 'warn' | 'error' | 'system' | 'input';
  text: string;
}

export interface ServerItem {
  id: number;
  uuid: string;
  name: string;
  description: string;
  owner_id: number;
  node_id: number;
  ip_address: string;
  port: number;
  memory_mb: number;
  cpu_percent: number;
  disk_mb: number;
  egg: string;
  docker_image: string;
  java_version: string;
  server_jar: string;
  startup_flags: string;
  startup_command: string;
  status: 'offline' | 'starting' | 'online' | 'stopping';
  created_at: string;
  owner_username?: string;
  node_name?: string;
  node_fqdn?: string;
  node_location?: string;
  uptimeSec?: number;
  playersOnline?: number;
  liveStats?: TelemetryPoint;
}

export interface NodeItem {
  id: number;
  name: string;
  location: string;
  fqdn: string;
  scheme: 'https' | 'http';
  memory_mb: number;
  disk_mb: number;
  daemon_port: number;
  daemon_token: string;
  description: string;
  created_at: string;
  server_count?: number;
  allocated_memory_mb?: number;
  allocated_disk_mb?: number;
}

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
}

export interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: string;
}

export interface AdminOverview {
  usersCount: number;
  nodesCount: number;
  serversCount: number;
  onlineServers: number;
  totalRamMb: number;
  allocatedRamMb: number;
  totalDiskMb: number;
  allocatedDiskMb: number;
}
