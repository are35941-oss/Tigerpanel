import assert from 'node:assert/strict';
import test from 'node:test';
import { createOfflineQueryResult, createZeroTelemetryPoint } from './consoleParser';
import {
  extractPlayitClaimUrl,
  extractPublicTunnelAddress,
  stripAnsi,
} from './tunnels';

test('createZeroTelemetryPoint returns strictly zero CPU/RAM/Network when offline', () => {
  const pt = createZeroTelemetryPoint(14.5);
  assert.equal(pt.cpu, 0);
  assert.equal(pt.memoryMb, 0);
  assert.equal(pt.diskMb, 14.5);
  assert.equal(pt.netInKbps, 0);
  assert.equal(pt.netOutKbps, 0);
});

test('createOfflineQueryResult returns zero players and empty playerList', () => {
  const q = createOfflineQueryResult('127.0.0.1', 25565);
  assert.equal(q.online, false);
  assert.equal(q.playersOnline, 0);
  assert.equal(q.playersMax, 0);
  assert.deepEqual(q.playerList, []);
});

test('tunnel parsers extract real Playit.gg claim URLs and Pinggy/Playit public addresses', () => {
  assert.equal(
    extractPlayitClaimUrl('Visit https://playit.gg/claim/ab12CD34_ef to link your agent'),
    'https://playit.gg/claim/ab12CD34_ef'
  );
  assert.equal(
    extractPublicTunnelAddress('Allocated TCP tunnel: tcp://rn123-45-67-89.a.free.pinggy.link:43122'),
    'rn123-45-67-89.a.free.pinggy.link:43122'
  );
  assert.equal(
    extractPublicTunnelAddress('Tunnel ready -> tiger-smp.gl.joinmc.link'),
    'tiger-smp.gl.joinmc.link'
  );
  assert.equal(stripAnsi('\x1B[32mOnline\x1B[0m'), 'Online');
});
