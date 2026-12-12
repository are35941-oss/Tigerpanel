import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
  buildStartupCommand,
  canDeleteUser,
  canModifyUserRole,
  determineInitialRole,
  resolveSafeServerPath,
  validateEmail,
  validateFqdn,
  validatePort,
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

test('buildStartupCommand constructs accurate command per egg type', () => {
  const mc = buildStartupCommand({
    egg: 'minecraft-paper',
    javaVersion: 'Java 21 (Temurin)',
    memoryMb: 4096,
    serverJar: 'paper-1.21.4.jar',
    startupFlags: '-XX:+UseG1GC',
    port: 25565,
  });
  assert.match(mc, /temurin-21\/bin\/java/);
  assert.match(mc, /-Xmx4096M/);
  assert.match(mc, /-jar paper-1\.21\.4\.jar nogui/);

  const bot = buildStartupCommand({
    egg: 'nodejs-bot',
    javaVersion: 'Node.js 22 LTS',
    memoryMb: 512,
    serverJar: 'index.js',
    startupFlags: '--max-old-space-size=512',
    port: 8080,
  });
  assert.equal(bot, 'node --max-old-space-size=512 index.js');
});
