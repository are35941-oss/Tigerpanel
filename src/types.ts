export type UserRole = 'OWNER' | 'ADMIN' | 'USER';

export type SubuserPermission =
  | 'console.read'
  | 'console.write'
  | 'power.control'
  | 'files.read'
  | 'files.write'
  | 'database.manage'
  | 'schedule.manage'
  | 'subuser.manage'
  | 'backup.manage'
  | 'network.manage'
  | 'startup.edit'
  | 'settings.edit';

export interface User {
  id: number;
  username: string;
  email: string;
  role: UserRole;
  is_owner: boolean;
  totp_enabled: boolean;
  created_at: string;
  server_count?: number;
}

export interface ApiKeyItem {
  id: number;
  identifier: string;
  description: string;
  allowed_ips: string;
  last_used_at: string | null;
  created_at: string;
}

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

export interface TunnelStatus {
  serverId: number;
  provider: 'playit' | 'pinggy' | null;
  status: 'stopped' | 'starting' | 'connected' | 'error';
  publicAddress: string | null;
  claimUrl: string | null;
  binaryMissing: boolean;
  errorMessage: string | null;
  logs: string[];
  startedAt: string | null;
}

export type CloudflaredState = 'inactive' | 'starting' | 'active' | 'error';

export interface CloudflaredStatus {
  active: boolean;
  status: CloudflaredState;
  binaryInstalled: boolean;
  pid: number | null;
  startedAt: string | null;
  errorMessage: string | null;
  logs: string[];
}

export interface PanelSettingsData {
  panel_domain: string;
  has_cloudflared_token: boolean;
  cloudflared_token_preview: string;
  cloudflared: CloudflaredStatus;
}

export interface NodeDaemonStatus {
  isOnline: boolean;
  connectedAt: string | null;
  lastHeartbeatAt: string | null;
  hostname: string | null;
  dockerAvailable: boolean;
  cpuCount: number;
  cpuLoadPercent?: number;
  loadAvg1m?: number;
  memTotalMb: number;
  memFreeMb?: number;
  memUsedMb: number;
  diskTotalMb?: number;
  diskFreeMb?: number;
  diskUsedMb?: number;
  runningContainers: number;
  agentVersion: string | null;
  cloudflaredActive?: boolean;
  cloudflaredStatus?: CloudflaredState;
  cloudflaredBinaryInstalled?: boolean;
  cloudflaredError?: string | null;
}

export interface PluginSearchResult {
  source: 'modrinth' | 'hangar';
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

export interface ConsoleLogEntry {
  id: string;
  ts: string;
  level: 'info' | 'warn' | 'error' | 'system' | 'input';
  text: string;
}

export interface EggVariable {
  name: string;
  description: string;
  env_variable: string;
  default_value: string;
  rules: string;
}

export interface EggItem {
  id: number;
  nest_id: number;
  uuid: string;
  slug: string;
  name: string;
  description: string;
  author: string;
  docker_image: string;
  docker_images: string[];
  startup_command: string;
  config_files: Record<string, unknown>;
  variables: EggVariable[];
  default_port: number;
  default_memory_mb: number;
  default_cpu_percent: number;
  default_disk_mb: number;
  created_at: string;
}

export interface NestItem {
  id: number;
  name: string;
  description: string;
  created_at: string;
  eggs: EggItem[];
}

export interface LocationItem {
  id: number;
  short_code: string;
  description: string;
  node_count?: number;
  created_at: string;
}

export interface NodeAllocation {
  id: number;
  node_id: number;
  ip: string;
  port: number;
  alias: string;
  notes: string;
  server_id: number | null;
  server_name?: string | null;
  is_primary: boolean;
}

export interface NodeItem {
  id: number;
  name: string;
  location_id: number | null;
  location: string;
  location_code?: string | null;
  fqdn: string;
  scheme: 'https' | 'http';
  memory_mb: number;
  memory_overallocate: number;
  disk_mb: number;
  disk_overallocate: number;
  daemon_port: number;
  endpoint_url?: string;
  sftp_port: number;
  daemon_token: string;
  subdomain?: string;
  has_cloudflared_token?: boolean;
  cloudflared_token_preview?: string;
  description: string;
  last_heartbeat_at?: string | null;
  created_at: string;
  server_count?: number;
  allocated_memory_mb?: number;
  allocated_disk_mb?: number;
  total_allocations?: number;
  free_allocations?: number;
  localDaemonActive?: boolean;
  daemonStatus?: NodeDaemonStatus;
}

export interface ServerItem {
  id: number;
  uuid: string;
  name: string;
  description: string;
  owner_id: number;
  node_id: number;
  egg_id: number | null;
  ip_address: string;
  port: number;
  memory_mb: number;
  cpu_percent: number;
  disk_mb: number;
  database_limit: number;
  backup_limit: number;
  egg: string;
  docker_image: string;
  java_version: string;
  server_jar: string;
  startup_flags: string;
  startup_command: string;
  env_vars_json: string;
  suspended: boolean;
  status: 'offline' | 'starting' | 'online' | 'stopping';
  created_at: string;
  owner_username?: string;
  node_name?: string;
  node_fqdn?: string;
  node_subdomain?: string;
  node_location?: string;
  node_sftp_port?: number;
  join_address?: string;
  egg_name?: string;
  nest_name?: string;
  uptimeSec?: number;
  playersOnline?: number;
  playersMax?: number;
  playerList?: Array<{ name: string; id: string }>;
  liveStats?: TelemetryPoint;
  nodeConnected?: boolean;
  engineMode?: 'daemon' | 'docker' | 'offline';
  activeTunnel?: TunnelStatus;
  user_permissions?: SubuserPermission[];
  egg_variables?: EggVariable[];
  egg_docker_images?: string[];
  egg_startup_template?: string;
}

export interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: string;
}

export interface DatabaseItem {
  id: number;
  server_id: number;
  name: string;
  username: string;
  password: string;
  host: string;
  port: number;
  remote: string;
  created_at: string;
}

export interface ScheduleTaskItem {
  id: number;
  schedule_id: number;
  sequence_id: number;
  action: 'command' | 'power' | 'backup';
  payload: string;
  time_offset_sec: number;
}

export interface ScheduleItem {
  id: number;
  server_id: number;
  name: string;
  cron_minute: string;
  cron_hour: string;
  cron_day_of_month: string;
  cron_month: string;
  cron_day_of_week: string;
  is_active: boolean;
  only_when_online: boolean;
  last_run_at: string | null;
  next_run_at: string | null;
  created_at: string;
  tasks: ScheduleTaskItem[];
}

export interface SubuserItem {
  id: number;
  server_id: number;
  user_id: number;
  username: string;
  email: string;
  role: UserRole;
  permissions: SubuserPermission[];
  created_at?: string;
}

export interface BackupItem {
  id: number;
  server_id: number;
  uuid: string;
  name: string;
  filename: string;
  bytes: number;
  checksum: string;
  is_locked: boolean;
  status: string;
  created_at: string;
}

export interface AdminOverview {
  usersCount: number;
  locationsCount: number;
  nodesCount: number;
  onlineNodes: number;
  nestsCount: number;
  eggsCount: number;
  serversCount: number;
  onlineServers: number;
  suspendedServers: number;
  totalRamMb: number;
  allocatedRamMb: number;
  totalDiskMb: number;
  allocatedDiskMb: number;
  engine: {
    mode: 'daemon' | 'docker' | 'offline';
    dockerAvailable: boolean;
    connectedNodes: number;
    dockerInfo: string;
  };
  panelVersion: string;
  nodeRuntime: string;
  uptimeSec: number;
}
