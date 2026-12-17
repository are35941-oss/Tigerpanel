export type UserRole = 'OWNER' | 'ADMIN' | 'USER';

export type ThemeId = 'cyber' | 'pterodactyl' | 'emerald' | 'royal' | 'light';

export type ApplicationApiResource = 'servers' | 'nodes' | 'users' | 'locations' | 'eggs';
export type ApplicationApiLevel = 'none' | 'read' | 'read_write';
export type ApplicationApiPermissions = Record<ApplicationApiResource, ApplicationApiLevel>;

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
  theme?: ThemeId;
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

export interface ApplicationApiKeyItem {
  id: number;
  identifier: string;
  memo: string;
  permissions: ApplicationApiPermissions;
  last_used_at: string | null;
  created_at: string;
  creator_username?: string;
}

export interface DatabaseHostItem {
  id: number;
  name: string;
  host: string;
  port: number;
  username: string;
  has_password: boolean;
  max_databases: number;
  node_id: number | null;
  node_name?: string | null;
  database_count: number;
  created_at: string;
}

export interface MountItem {
  id: number;
  uuid: string;
  name: string;
  description: string;
  source_path: string;
  target_path: string;
  read_only: boolean;
  user_mountable: boolean;
  egg_ids: number[];
  node_ids: number[];
  server_count: number;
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

export type AiProviderType = 'gemini' | 'openai';

export interface AiModelOption {
  id: string;
  label: string;
  description?: string;
}

export interface PanelSettingsData {
  panel_name: string;
  panel_logo_url: string;
  default_theme: ThemeId;
  registration_enabled: boolean;
  smtp_host: string;
  smtp_port: number;
  smtp_username: string;
  has_smtp_password: boolean;
  smtp_encryption: 'tls' | 'ssl' | 'none';
  smtp_from_address: string;
  smtp_from_name: string;
  panel_domain: string;
  default_daemon_port: number;
  tunnels_enabled: boolean;
  has_cloudflared_token: boolean;
  cloudflared_token_preview: string;
  cloudflared: CloudflaredStatus;
  ai_enabled?: boolean;
  ai_provider?: AiProviderType;
  ai_model?: string;
  ai_base_url?: string;
  has_ai_api_key?: boolean;
  ai_api_key_preview?: string;
  ai_last_tested_ok?: boolean;
}

export interface AiPublicStatus {
  enabled: boolean;
  configured: boolean;
  provider: AiProviderType;
  model: string;
}

export interface AiSmpBuildPlan {
  software: 'paper' | 'purpur' | 'vanilla' | 'velocity';
  version: string;
  plugins: string[];
  serverProperties: Record<string, string>;
  startupFlags: string;
  summary: string;
}

export type AiBuildStreamEvent =
  | {
      type: 'step';
      step: string;
      status: 'running' | 'done' | 'warn';
      message: string;
      plugin?: string;
      filename?: string;
    }
  | {
      type: 'plan';
      plan: AiSmpBuildPlan;
    }
  | {
      type: 'done';
      previewOnly?: boolean;
      message: string;
      plan: AiSmpBuildPlan;
      installedJar?: {
        software: string;
        version: string;
        buildLabel: string;
        bytes: number;
        sha256: string;
        targetFile: string;
      };
      installedPlugins?: Array<{
        requested: string;
        filename: string;
        versionNumber: string;
        source: string;
      }>;
      failedPlugins?: Array<{ requested: string; reason: string }>;
    }
  | {
      type: 'error';
      message: string;
    };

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
  stop_command?: string;
  log_config?: Record<string, unknown>;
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
  server_count?: number;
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
  node_slug?: string;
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
  swap_mb?: number;
  io_weight?: number;
  cpu_percent: number;
  disk_mb: number;
  allocation_limit?: number;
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
  mountsCount?: number;
  databaseHostsCount?: number;
  apiKeysCount?: number;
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
  upToDate?: boolean;
  nodeRuntime: string;
  uptimeSec: number;
}
