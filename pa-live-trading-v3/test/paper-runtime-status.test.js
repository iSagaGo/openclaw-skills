const test = require('node:test');
const assert = require('node:assert/strict');

const runtimeStatus = require('../scripts/windows/paper-runtime-status');

test('computePaperStatus reports awaiting first heartbeat during startup grace', () => {
  const now = new Date('2026-04-05T10:00:30.000Z');
  const status = runtimeStatus.computePaperStatus({
    now,
    config: {
      startupTimeoutSec: 90,
      heartbeatFreshSec: 150,
      launchMode: 'console',
      webHost: '127.0.0.1',
      webPort: 8011,
    },
    coreRecord: { pid: 101, createdAt: '2026-04-05T10:00:00.000Z', mode: 'simulation' },
    webRecord: { pid: 202, createdAt: '2026-04-05T10:00:00.000Z', mode: 'simulation' },
    coreProcess: { alive: true },
    webProcess: { alive: true },
    heartbeat: null,
    logTimes: {
      coreLogUpdatedAt: '2026-04-05T10:00:20.000Z',
      serviceLogUpdatedAt: null,
      webLogUpdatedAt: '2026-04-05T10:00:10.000Z',
    },
    liveStateExists: false,
    riskStateExists: false,
  });

  assert.equal(status.status, 'running-awaiting-first-heartbeat');
  assert.equal(status.coreProcessAlive, true);
  assert.equal(status.webProcessAlive, true);
  assert.equal(status.heartbeatFresh, false);
});

test('computePaperStatus reports degraded when core is alive but web is down', () => {
  const now = new Date('2026-04-05T10:05:00.000Z');
  const status = runtimeStatus.computePaperStatus({
    now,
    config: {
      startupTimeoutSec: 90,
      heartbeatFreshSec: 150,
      launchMode: 'console',
      webHost: '127.0.0.1',
      webPort: 8011,
    },
    coreRecord: { pid: 101, createdAt: '2026-04-05T10:00:00.000Z', mode: 'simulation' },
    webRecord: { pid: 202, createdAt: '2026-04-05T10:00:00.000Z', mode: 'simulation' },
    coreProcess: { alive: true },
    webProcess: { alive: false },
    heartbeat: { timestamp: '2026-04-05T10:04:00.000Z' },
    logTimes: {
      coreLogUpdatedAt: '2026-04-05T10:04:30.000Z',
      serviceLogUpdatedAt: null,
      webLogUpdatedAt: '2026-04-05T10:00:10.000Z',
    },
    liveStateExists: true,
    riskStateExists: true,
  });

  assert.equal(status.status, 'running-degraded-web-down');
  assert.match(status.message, /Web/);
});

test('computePaperStatus reports core-down-web-up with strategy core abnormal message', () => {
  const now = new Date('2026-04-05T10:10:00.000Z');
  const status = runtimeStatus.computePaperStatus({
    now,
    config: {
      startupTimeoutSec: 90,
      heartbeatFreshSec: 150,
      launchMode: 'hidden',
      webHost: '127.0.0.1',
      webPort: 8011,
    },
    coreRecord: { pid: 101, createdAt: '2026-04-05T10:00:00.000Z', mode: 'simulation' },
    webRecord: { pid: 202, createdAt: '2026-04-05T10:00:00.000Z', mode: 'simulation' },
    coreProcess: { alive: false },
    webProcess: { alive: true },
    heartbeat: { timestamp: '2026-04-05T10:08:30.000Z' },
    logTimes: {
      coreLogUpdatedAt: '2026-04-05T10:07:00.000Z',
      serviceLogUpdatedAt: null,
      webLogUpdatedAt: '2026-04-05T10:09:00.000Z',
    },
    liveStateExists: true,
    riskStateExists: true,
  });

  assert.equal(status.status, 'core-down-web-up');
  assert.equal(status.coreProcessAlive, false);
  assert.equal(status.webProcessAlive, true);
  assert.match(status.message, /策略核心异常/);
});

test('resolveRoleProcess accepts matching fallback process when wrapper record is gone', () => {
  const resolved = runtimeStatus.resolveRoleProcess({
    projectRoot: 'D:\\codex\\PA交易\\openclaw-skills\\pa-live-trading-v3',
    record: null,
    recordSnapshot: { alive: false },
    fallbackSnapshot: {
      alive: true,
      pid: 14412,
      commandLine: '"C:\\Program Files\\nodejs\\node.exe" D:\\codex\\PA交易\\openclaw-skills\\pa-live-trading-v3\\web-console\\paper-console.js',
      creationDate: '2026-04-05T15:21:11.000Z',
    },
    scriptMarker: 'paper-console.js',
  });

  assert.equal(resolved.alive, true);
  assert.equal(resolved.pid, 14412);
});

test('httpStatusForPaperStatus maps healthy and awaiting states to 200', () => {
  assert.equal(runtimeStatus.httpStatusForPaperStatus('running-healthy'), 200);
  assert.equal(runtimeStatus.httpStatusForPaperStatus('running-awaiting-first-heartbeat'), 200);
  assert.equal(runtimeStatus.httpStatusForPaperStatus('running-degraded-web-down'), 503);
  assert.equal(runtimeStatus.httpStatusForPaperStatus('core-down-web-up'), 503);
  assert.equal(runtimeStatus.httpStatusForPaperStatus('not-running'), 503);
});
