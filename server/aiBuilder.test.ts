import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  isPrivateOrReservedIp,
  mergeServerPropertiesFile,
  sanitizeServerPropertiesMap,
  sanitizeStartupFlags,
  validateExternalAiBaseUrl,
} from './aiBuilder';

test('validateExternalAiBaseUrl allows valid public HTTPS URLs and blocks private/loopback hosts', () => {
  assert.equal(validateExternalAiBaseUrl('').valid, true);
  assert.equal(validateExternalAiBaseUrl('https://api.openai.com/v1').valid, true);
  assert.equal(validateExternalAiBaseUrl('https://openrouter.ai/api/v1/').normalized, 'https://openrouter.ai/api/v1');

  assert.equal(validateExternalAiBaseUrl('http://api.openai.com/v1').valid, false);
  assert.equal(validateExternalAiBaseUrl('https://localhost:8080/v1').valid, false);
  assert.equal(validateExternalAiBaseUrl('https://127.0.0.1/v1').valid, false);
  assert.equal(validateExternalAiBaseUrl('https://169.254.169.254/latest').valid, false);
  assert.equal(validateExternalAiBaseUrl('https://10.0.0.5/v1').valid, false);
  assert.equal(validateExternalAiBaseUrl('https://192.168.1.10/v1').valid, false);
  assert.equal(validateExternalAiBaseUrl('https://metadata.google.internal/v1').valid, false);
});

test('isPrivateOrReservedIp detects IPv4 and IPv6 internal ranges accurately', () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('172.16.0.4'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('fc00::1'), true);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
  assert.equal(isPrivateOrReservedIp('1.1.1.1'), false);
});

test('sanitizeStartupFlags removes shell metacharacters and preserves safe JVM flags', () => {
  const cleaned = sanitizeStartupFlags('-XX:+UseG1GC; rm -rf / && echo $(whoami)\n-Xmx4G');
  assert.equal(cleaned.includes(';'), false);
  assert.equal(cleaned.includes('&'), false);
  assert.equal(cleaned.includes('$'), false);
  assert.equal(cleaned.includes('-XX:+UseG1GC'), true);
});

test('sanitizeServerPropertiesMap and mergeServerPropertiesFile preserve server-port and strip newlines', () => {
  const props = sanitizeServerPropertiesMap(
    [
      { key: 'motd', value: 'TigerCloud SMP\npvp=false' },
      { key: 'server-port', value: '99999' },
      { key: 'difficulty', value: 'hard' },
      { key: 'pvp', value: 'true' },
    ],
    25565
  );
  assert.equal(props['server-port'], '25565');
  assert.equal(props['difficulty'], 'hard');
  assert.equal(props['motd'].includes('\n'), false);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-ai-props-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'server.properties'), 'server-port=25565\ndifficulty=easy\nview-distance=10\n');
    mergeServerPropertiesFile(tmpDir, { difficulty: 'hard', pvp: 'true' }, 25568);
    const merged = fs.readFileSync(path.join(tmpDir, 'server.properties'), 'utf8');
    assert.match(merged, /server-port=25568/);
    assert.match(merged, /difficulty=hard/);
    assert.match(merged, /pvp=true/);
    assert.match(merged, /view-distance=10/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
