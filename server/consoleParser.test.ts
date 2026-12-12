import assert from 'node:assert/strict';
import test from 'node:test';
import { computeNextTelemetry, processConsoleCommand } from './consoleParser';

test('processConsoleCommand handles built-in commands when online', () => {
  const onlineState = {
    status: 'online',
    playersOnline: 3,
    uptimeSec: 125,
    memoryUsageMb: 1800,
    memoryLimitMb: 4096,
  };

  const tps = processConsoleCommand('minecraft-paper', 'TigerSMP', 'tps', onlineState);
  assert.equal(tps.lines.length, 2);
  assert.match(tps.lines[0].text, /TPS from last 1m/);
  assert.match(tps.lines[1].text, /1800 MiB \/ 4096 MiB/);

  const say = processConsoleCommand('minecraft-paper', 'TigerSMP', 'say Welcome to TigerCloud', onlineState);
  assert.equal(say.lines[0].text, '[Server] Welcome to TigerCloud');

  const stop = processConsoleCommand('minecraft-paper', 'TigerSMP', 'stop', onlineState);
  assert.equal(stop.action, 'stop');

  const clear = processConsoleCommand('minecraft-paper', 'TigerSMP', 'clear', onlineState);
  assert.equal(clear.action, 'clear');
});

test('processConsoleCommand warns when server is offline', () => {
  const offlineState = {
    status: 'offline',
    playersOnline: 0,
    uptimeSec: 0,
    memoryUsageMb: 0,
    memoryLimitMb: 4096,
  };
  const res = processConsoleCommand('minecraft-paper', 'TigerSMP', 'tps', offlineState);
  assert.equal(res.lines[0].level, 'warn');
  assert.match(res.lines[0].text, /currently offline/i);
});

test('computeNextTelemetry stays strictly within configured server limits', () => {
  const limits = { memoryMb: 2048, cpuPercent: 150, diskMb: 10240 };

  const offline = computeNextTelemetry('offline', limits);
  assert.equal(offline.cpu, 0);
  assert.equal(offline.memoryMb, 0);

  let prev = computeNextTelemetry('online', limits);
  for (let i = 0; i < 20; i++) {
    const pt = computeNextTelemetry('online', limits, prev);
    assert.ok(pt.cpu >= 0 && pt.cpu <= limits.cpuPercent, `CPU ${pt.cpu} out of bounds`);
    assert.ok(pt.memoryMb >= 0 && pt.memoryMb <= limits.memoryMb, `RAM ${pt.memoryMb} out of bounds`);
    assert.ok(pt.diskMb >= 0 && pt.diskMb <= limits.diskMb, `Disk ${pt.diskMb} out of bounds`);
    prev = pt;
  }
});
