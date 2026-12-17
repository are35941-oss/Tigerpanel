import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createTarGzArchive, extractArchiveSafely } from './archive';
import { getHostHardwareSpecs, parseDfMegabytesOutput, upsertEnvFileVars } from './systemSpecs';
import {
  buildStartupCommand,
  canDeleteUser,
  canModifyUserRole,
  checkApplicationApiPermission,
  computeJoinAddress,
  computeNodeEndpointUrl,
  DEFAULT_DAEMON_PORT,
  determineInitialRole,
  findNextAvailableDaemonPort,
  generateApplicationApiKey,
  generateClientApiKey,
  hashApiKey,
  hasServerPermission,
  maskSecretToken,
  normalizeApplicationApiPermissions,
  parsePortRange,
  resolveSafeServerPath,
  safeTokenEqual,
  sanitizeNodeSlug,
  sanitizePluginFilename,
  validateCloudflaredToken,
  validateDaemonPort,
  validateEmail,
  validateFqdn,
  validateLogoUrl,
  validateMinecraftVersion,
  validatePinggyToken,
  validatePort,
  validateSafeMountPath,
  validateSubdomain,
  validateTheme,
  validateUsername,
} from './security';

test('determineInitialRole assigns OWNER and is_owner:true when database has 0 users', () => {
  const first = determineInitialRole(0);
  assert.equal(first.role, 'OWNER');
  assert.equal(first.is_owner, true);

  const second = determineInitialRole(1);
  assert.equal(second.role, 'USER');
  assert.equal(second.is_owner, false);

  const tenth = determineInitialRole(9);
  assert.equal(tenth.role, 'USER');
  assert.equal(tenth.is_owner, false);
});

test('RBAC guards protect OWNER account and prevent self-modification', () => {
  assert.equal(canModifyUserRole('OWNER', 1, 2, false, 'ADMIN').allowed, true);
  assert.equal(canModifyUserRole('OWNER', 1, 2, false, 'USER').allowed, true);
  assert.equal(canModifyUserRole('OWNER', 1, 1, true, 'USER').allowed, false);
  assert.equal(canModifyUserRole('ADMIN', 2, 1, true, 'USER').allowed, false);
  assert.equal(canModifyUserRole('USER', 3, 2, false, 'ADMIN').allowed, false);
  assert.equal(canModifyUserRole('OWNER', 1, 2, false, 'OWNER').allowed, false);

  assert.equal(canDeleteUser('OWNER', 1, 2, false).allowed, true);
  assert.equal(canDeleteUser('ADMIN', 2, 1, true).allowed, false);
  assert.equal(canDeleteUser('ADMIN', 2, 2, false).allowed, false);
  assert.equal(canDeleteUser('USER', 3, 2, false).allowed, false);
});

test('resolveSafeServerPath confines files inside baseDir and blocks traversal', () => {
  const baseDir = path.resolve('/tmp/tigercloud-test/abc12345');

  assert.equal(resolveSafeServerPath(baseDir, ''), baseDir);
  assert.equal(
    resolveSafeServerPath(baseDir, 'config/paper-global.yml'),
    path.join(baseDir, 'config', 'paper-global.yml')
  );
  assert.equal(
    resolveSafeServerPath(baseDir, '/server.properties'),
    path.join(baseDir, 'server.properties')
  );

  assert.throws(() => resolveSafeServerPath(baseDir, '../other-server/secret.txt'), /traversal/i);
  assert.throws(() => resolveSafeServerPath(baseDir, '../../etc/passwd'), /traversal/i);
  assert.throws(() => resolveSafeServerPath(baseDir, '../abc12345-sibling/file.txt'), /traversal/i);
  assert.throws(() => resolveSafeServerPath(baseDir, 'file\0.txt'), /invalid characters/i);
});

test('parsePortRange expands ranges, lists, and rejects out-of-range ports', () => {
  assert.deepEqual(parsePortRange('25565-25567'), [25565, 25566, 25567]);
  assert.deepEqual(parsePortRange('25565, 25570-25571, 25565'), [25565, 25570, 25571]);
  assert.throws(() => parsePortRange('80-85'), /1024/);
  assert.throws(() => parsePortRange('25570-25565'), /Invalid port range/);
});

test('hasServerPermission grants full access to owner/admin and checks granular subuser permissions', () => {
  assert.equal(hasServerPermission({ id: 1, role: 'OWNER' }, 99, null, 'backup.manage'), true);
  assert.equal(hasServerPermission({ id: 5, role: 'USER' }, 5, null, 'backup.manage'), true);
  assert.equal(
    hasServerPermission({ id: 7, role: 'USER' }, 5, ['console.read', 'files.read'], 'files.read'),
    true
  );
  assert.equal(
    hasServerPermission({ id: 7, role: 'USER' }, 5, ['console.read', 'files.read'], 'files.write'),
    false
  );
  assert.equal(hasServerPermission({ id: 7, role: 'USER' }, 5, null, 'console.read'), false);
});

test('generateClientApiKey produces ptlc_-prefixed token with matching SHA-256 hash', () => {
  const generated = generateClientApiKey();
  assert.ok(generated.fullKey.startsWith('ptlc_'));
  assert.ok(generated.identifier.startsWith('ptlc_'));
  assert.equal(hashApiKey(generated.fullKey), generated.keyHash);
});

test('input validators enforce expected bounds', () => {
  assert.equal(validateUsername('tiger_owner'), null);
  assert.notEqual(validateUsername('ab'), null);
  assert.notEqual(validateUsername('bad name!'), null);

  assert.equal(validateEmail('owner@tigercloud.io'), null);
  assert.notEqual(validateEmail('not-an-email'), null);

  assert.equal(validatePort(25565), true);
  assert.equal(validatePort(80), false);
  assert.equal(validatePort(70000), false);

  assert.equal(validateFqdn('us-east-01.tigercloud.io'), true);
  assert.equal(validateFqdn('-bad.host'), false);
});

test('buildStartupCommand interpolates {{VAR}} Egg templates and handles fallbacks', () => {
  const templated = buildStartupCommand({
    egg: 'minecraft-paper',
    javaVersion: 'Java 21 (Temurin)',
    memoryMb: 4096,
    serverJar: 'paper-1.21.4.jar',
    startupFlags: '-XX:+UseG1GC',
    port: 25565,
    template: 'java -Xms128M -Xmx{{SERVER_MEMORY}}M {{STARTUP_FLAGS}} -jar {{SERVER_JARFILE}} nogui',
    envVars: { SERVER_JARFILE: 'paper-1.21.4.jar', STARTUP_FLAGS: '-XX:+UseG1GC' },
  });
  assert.equal(
    templated,
    'java -Xms128M -Xmx4096M -XX:+UseG1GC -jar paper-1.21.4.jar nogui'
  );

  const bot = buildStartupCommand({
    egg: 'nodejs-bot',
    javaVersion: 'Node.js 20 LTS',
    memoryMb: 512,
    serverJar: 'index.js',
    startupFlags: '--max-old-space-size=512',
    port: 8080,
  });
  assert.equal(bot, 'node --max-old-space-size=512 index.js');
});

test('createTarGzArchive and extractArchiveSafely round-trip server files with SHA-256 checksum', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-archive-test-'));
  try {
    const srcDir = path.join(tmpRoot, 'src');
    const dstDir = path.join(tmpRoot, 'dst');
    fs.mkdirSync(srcDir, { recursive: true });
    fs.mkdirSync(dstDir, { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'server.properties'), 'server-port=25565\n', 'utf8');

    const archivePath = path.join(tmpRoot, 'backup.tar.gz');
    const meta = await createTarGzArchive(srcDir, [], archivePath);
    assert.ok(meta.bytes > 0);
    assert.equal(meta.checksum.length, 64);

    await extractArchiveSafely(archivePath, dstDir);
    const extracted = fs.readFileSync(path.join(dstDir, 'server.properties'), 'utf8');
    assert.equal(extracted, 'server-port=25565\n');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('daemon token comparison, MC version validation, plugin filename sanitization, and Pinggy token validation', () => {
  assert.equal(safeTokenEqual('tc_node_abc123', 'tc_node_abc123'), true);
  assert.equal(safeTokenEqual('tc_node_abc123', 'tc_node_xyz789'), false);
  assert.equal(safeTokenEqual('short', 'longer_token'), false);

  assert.equal(validateMinecraftVersion('1.21.4'), true);
  assert.equal(validateMinecraftVersion('1.8.8'), true);
  assert.equal(validateMinecraftVersion('../etc/passwd'), false);

  assert.equal(sanitizePluginFilename('LuckPerms-Bukkit-5.4.jar'), 'LuckPerms-Bukkit-5.4.jar');
  assert.equal(sanitizePluginFilename('../../evil/WorldEdit'), 'WorldEdit.jar');

  assert.equal(validatePinggyToken(''), true);
  assert.equal(validatePinggyToken('my_pinggy-token123'), true);
  assert.equal(validatePinggyToken('bad; rm -rf /'), false);
});

test('subdomain validation, Cloudflared token safety, masking, and join_address computation', () => {
  assert.equal(validateSubdomain(''), true);
  assert.equal(validateSubdomain('node1.tigercloud.in'), true);
  assert.equal(validateSubdomain('play.sub.example.com'), true);
  assert.equal(validateSubdomain('not a domain'), false);
  assert.equal(validateSubdomain('http://node1.tigercloud.in'), false);
  assert.equal(validateSubdomain('singlelabel'), false);

  assert.equal(validateCloudflaredToken(''), true);
  assert.equal(
    validateCloudflaredToken('eyJhIjoiMTIzNDU2Nzg5MCIsInQiOiJhYmNkZWZnaGlqa2xtbm9wIn0='),
    true
  );
  assert.equal(validateCloudflaredToken('-flag-injection-attempt-123456'), false);
  assert.equal(validateCloudflaredToken('token_with_shell;whoami_1234567890'), false);
  assert.equal(validateCloudflaredToken('too_short'), false);

  assert.equal(maskSecretToken(''), '');
  assert.equal(
    maskSecretToken('eyJhIjoiMTIzNDU2Nzg5MCIsInQiOiJhYmNkZWZnaGlqa2xtbm9wIn0='),
    'eyJhIj••••••In0='
  );

  assert.equal(computeJoinAddress('node1.tigercloud.in', '123.45.67.89', 25565), 'node1.tigercloud.in:25565');
  assert.equal(computeJoinAddress('', '123.45.67.89', 25565), '123.45.67.89:25565');
  assert.equal(computeJoinAddress(null, '123.45.67.89', 25570), '123.45.67.89:25570');

  assert.equal(DEFAULT_DAEMON_PORT, 1020);
  assert.equal(validateDaemonPort(1020), true);
  assert.equal(validateDaemonPort(2048), true);
  assert.equal(validateDaemonPort(80), false);
  assert.equal(validateDaemonPort(70000), false);

  assert.equal(
    computeNodeEndpointUrl('https', 'node1.tigercloud.in', '123.45.67.89', 1020),
    'https://node1.tigercloud.in:1020'
  );
  assert.equal(
    computeNodeEndpointUrl('http', 'node1.tigercloud.in', '123.45.67.89', 1020),
    'http://node1.tigercloud.in:1020'
  );
  assert.equal(
    computeNodeEndpointUrl('https', '', '123.45.67.89', null),
    'https://123.45.67.89:1020'
  );
});

test('VPS hardware specs detection parses df -m / output, reads real host RAM/Disk/CPU, and safely updates .env', () => {
  const sampleDf = [
    'Filesystem     1M-blocks  Used Available Use% Mounted on',
    '/dev/vda1          50000 12345     37655  25% /',
  ].join('\n');
  const parsed = parseDfMegabytesOutput(sampleDf);
  assert.deepEqual(parsed, { diskTotalMb: 50000, diskUsedMb: 12345, diskFreeMb: 37655 });

  const specs = getHostHardwareSpecs();
  assert.ok(specs.cpuCount >= 1);
  assert.ok(specs.memTotalMb >= 128);
  assert.ok(specs.diskTotalMb > 0);
  assert.ok(specs.memFreeMb >= 0 && specs.memUsedMb >= 0);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-env-test-'));
  try {
    const envPath = path.join(tmpDir, '.env');
    fs.writeFileSync(envPath, 'MODE=both\nPORT=3000\n', 'utf8');
    const ok = upsertEnvFileVars(envPath, { NODE_TOKEN: 'tc_node_abc123', DAEMON_PORT: '1020' });
    assert.equal(ok, true);
    const updated = fs.readFileSync(envPath, 'utf8');
    assert.ok(updated.includes('MODE=both'));
    assert.ok(updated.includes('NODE_TOKEN="tc_node_abc123"'));
    assert.ok(updated.includes('DAEMON_PORT="1020"'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('multi-node daemon port auto-increment and node slug sanitization prevent conflicts and path traversal', () => {
  assert.equal(validateDaemonPort(1020), true);
  assert.equal(validateDaemonPort(1021), true);
  assert.equal(validateDaemonPort(1022), true);
  assert.equal(validateDaemonPort(1019), false);

  assert.equal(findNextAvailableDaemonPort([]), 1020);
  assert.equal(findNextAvailableDaemonPort([1020]), 1021);
  assert.equal(findNextAvailableDaemonPort([1020, 1021]), 1022);
  assert.equal(findNextAvailableDaemonPort([1020, 1022]), 1021);

  assert.equal(sanitizeNodeSlug('node-1'), 'node-1');
  assert.equal(sanitizeNodeSlug('Node_2!! '), 'node_2');
  assert.equal(sanitizeNodeSlug('../../etc/passwd'), 'etc-passwd');
  assert.equal(sanitizeNodeSlug(''), 'node-1');
});

test('5-theme validator, Application API key permissions, mount path safety, and logo URL validation', () => {
  assert.equal(validateTheme('cyber'), 'cyber');
  assert.equal(validateTheme('pterodactyl'), 'pterodactyl');
  assert.equal(validateTheme('emerald'), 'emerald');
  assert.equal(validateTheme('royal'), 'royal');
  assert.equal(validateTheme('light'), 'light');
  assert.equal(validateTheme('neon-invalid'), null);

  const appKey = generateApplicationApiKey();
  assert.ok(appKey.fullKey.startsWith('ptla_'));
  assert.ok(appKey.identifier.startsWith('ptla_'));
  assert.equal(hashApiKey(appKey.fullKey), appKey.keyHash);

  const perms = normalizeApplicationApiPermissions({ nodes: 'read', servers: 'read_write', users: 'none' });
  assert.equal(checkApplicationApiPermission(perms, '/nodes', 'GET').allowed, true);
  assert.equal(checkApplicationApiPermission(perms, '/nodes', 'POST').allowed, false);
  assert.equal(checkApplicationApiPermission(perms, '/servers/1', 'DELETE').allowed, true);
  assert.equal(checkApplicationApiPermission(perms, '/users', 'GET').allowed, false);
  assert.equal(checkApplicationApiPermission(perms, '/api-keys', 'POST').allowed, false);

  assert.equal(validateSafeMountPath('/mnt/shared-worlds').valid, true);
  assert.equal(validateSafeMountPath('/home/container/shared').valid, true);
  assert.equal(validateSafeMountPath('relative/path').valid, false);
  assert.equal(validateSafeMountPath('/mnt/../etc/shadow').valid, false);
  assert.equal(validateSafeMountPath('/etc/passwd').valid, false);

  assert.equal(validateLogoUrl(''), true);
  assert.equal(validateLogoUrl('https://cdn.tigercloud.in/logo.png'), true);
  assert.equal(validateLogoUrl('/assets/logo.png'), true);
  assert.equal(validateLogoUrl('//evil.example/logo.png'), false);
  assert.equal(validateLogoUrl('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='), true);
  assert.equal(validateLogoUrl('data:image/webp;base64,UklGRh4AAABXRUJQVlA4'), true);
  assert.equal(validateLogoUrl('data:image/x-icon;base64,AAABAAEAEBAAAAEAIABoBAAAFgAA'), true);
  assert.equal(validateLogoUrl('data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+'), false);
  assert.equal(validateLogoUrl(`data:image/png;base64,${'A'.repeat(760_000)}`), false);
  assert.equal(validateLogoUrl('javascript:alert(1)'), false);
});
