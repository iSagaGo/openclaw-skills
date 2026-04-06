const test = require('node:test');
const assert = require('node:assert/strict');

const runtimeStatus = require('../scripts/windows/paper-runtime-status');

function createConfig() {
  return {
    startupTimeoutSec: 90,
    heartbeatFreshSec: 150,
    launchMode: 'hidden',
    webHost: '127.0.0.1',
    webPort: 8011,
  };
}

test('computePaperStatus reports awaiting first heartbeat during startup grace', () => {
  const now = new Date('2026-04-05T10:00:30.000Z');
  const status = runtimeStatus.computePaperStatus({
    now,
    config: createConfig(),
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
  assert.equal(status.startupCheckObserved, false);
  assert.equal(status.startupCheckCompleted, false);
  assert.equal(status.startupReady, false);
});

test('computePaperStatus ignores stale heartbeat metadata from a previous core instance', () => {
  const now = new Date('2026-04-05T10:00:30.000Z');
  const status = runtimeStatus.computePaperStatus({
    now,
    config: createConfig(),
    coreRecord: { pid: 101, createdAt: '2026-04-05T10:00:20.000Z', mode: 'simulation' },
    webRecord: { pid: 202, createdAt: '2026-04-05T10:00:20.000Z', mode: 'simulation' },
    coreProcess: { alive: true, creationDate: '2026-04-05T10:00:20.000Z' },
    webProcess: { alive: true, creationDate: '2026-04-05T10:00:20.000Z' },
    heartbeat: {
      timestamp: '2026-04-05T10:00:05.000Z',
      lastCheckStartedAt: '2026-04-05T10:00:03.000Z',
      lastCheckCompletedAt: '2026-04-05T10:00:04.000Z',
      lastCheckReason: 'startup',
      lastCheckSucceeded: true,
      nextCheckAt: '2026-04-05T10:10:10.000Z',
    },
    logTimes: {
      coreLogUpdatedAt: '2026-04-05T10:00:25.000Z',
      serviceLogUpdatedAt: null,
      webLogUpdatedAt: '2026-04-05T10:00:25.000Z',
    },
    liveStateExists: true,
    riskStateExists: true,
  });

  assert.equal(status.status, 'running-awaiting-first-heartbeat');
  assert.equal(status.heartbeatFresh, false);
  assert.equal(status.startupCheckObserved, false);
  assert.equal(status.startupCheckCompleted, false);
  assert.equal(status.startupCheckFailed, false);
  assert.equal(status.startupReady, false);
  assert.equal(status.lastCheckReason, null);
  assert.equal(status.lastCheckCompletedAt, null);
  assert.equal(status.lastCheckSucceeded, null);
});

test('computePaperStatus keeps awaiting status while the startup check is still in progress', () => {
  const now = new Date('2026-04-05T10:00:20.000Z');
  const status = runtimeStatus.computePaperStatus({
    now,
    config: createConfig(),
    coreRecord: { pid: 101, createdAt: '2026-04-05T10:00:00.000Z', mode: 'simulation' },
    webRecord: { pid: 202, createdAt: '2026-04-05T10:00:00.000Z', mode: 'simulation' },
    coreProcess: { alive: true },
    webProcess: { alive: true },
    heartbeat: {
      timestamp: '2026-04-05T10:00:18.000Z',
      lastCheckStartedAt: '2026-04-05T10:00:05.000Z',
      lastCheckCompletedAt: null,
      lastCheckReason: 'startup',
      nextCheckAt: null,
    },
    logTimes: {
      coreLogUpdatedAt: '2026-04-05T10:00:18.000Z',
      serviceLogUpdatedAt: null,
      webLogUpdatedAt: '2026-04-05T10:00:10.000Z',
    },
    liveStateExists: true,
    riskStateExists: true,
  });

  assert.equal(status.status, 'running-awaiting-first-heartbeat');
  assert.match(status.message, /启动首轮检查/);
});

test('computePaperStatus reports degraded when core is alive but web is down', () => {
  const now = new Date('2026-04-05T10:05:00.000Z');
  const status = runtimeStatus.computePaperStatus({
    now,
    config: createConfig(),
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
    config: createConfig(),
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

test('computePaperStatus surfaces startup-check metadata after the immediate startup run', () => {
  const now = new Date('2026-04-05T10:01:00.000Z');
  const status = runtimeStatus.computePaperStatus({
    now,
    config: createConfig(),
    coreRecord: { pid: 101, createdAt: '2026-04-05T10:00:00.000Z', mode: 'simulation' },
    webRecord: { pid: 202, createdAt: '2026-04-05T10:00:00.000Z', mode: 'simulation' },
    coreProcess: { alive: true },
    webProcess: { alive: true },
    heartbeat: {
      timestamp: '2026-04-05T10:00:20.000Z',
      lastCheckStartedAt: '2026-04-05T10:00:05.000Z',
      lastCheckCompletedAt: '2026-04-05T10:00:18.000Z',
      lastCheckReason: 'startup',
      lastCheckSucceeded: true,
      nextCheckAt: '2026-04-05T10:10:10.000Z',
    },
    logTimes: {
      coreLogUpdatedAt: '2026-04-05T10:00:19.000Z',
      serviceLogUpdatedAt: null,
      webLogUpdatedAt: '2026-04-05T10:00:10.000Z',
    },
    liveStateExists: true,
    riskStateExists: true,
  });

  assert.equal(status.status, 'running-healthy');
  assert.equal(status.lastCheckReason, 'startup');
  assert.equal(status.lastCheckCompletedAt, '2026-04-05T10:00:18.000Z');
  assert.equal(status.lastCheckSucceeded, true);
  assert.equal(status.nextCheckAt, '2026-04-05T10:10:10.000Z');
  assert.match(status.message, /启动首轮检查/);
});

test('computePaperStatus does not report startup-check failure as a healthy completed startup', () => {
  const now = new Date('2026-04-05T10:01:00.000Z');
  const status = runtimeStatus.computePaperStatus({
    now,
    config: createConfig(),
    coreRecord: { pid: 101, createdAt: '2026-04-05T10:00:00.000Z', mode: 'simulation' },
    webRecord: { pid: 202, createdAt: '2026-04-05T10:00:00.000Z', mode: 'simulation' },
    coreProcess: { alive: true },
    webProcess: { alive: true },
    heartbeat: {
      timestamp: '2026-04-05T10:00:20.000Z',
      lastCheckStartedAt: '2026-04-05T10:00:05.000Z',
      lastCheckCompletedAt: '2026-04-05T10:00:18.000Z',
      lastCheckReason: 'startup',
      lastCheckSucceeded: false,
      lastCheckError: 'startup failed',
      nextCheckAt: '2026-04-05T10:10:10.000Z',
    },
    logTimes: {
      coreLogUpdatedAt: '2026-04-05T10:00:19.000Z',
      serviceLogUpdatedAt: null,
      webLogUpdatedAt: '2026-04-05T10:00:10.000Z',
    },
    liveStateExists: true,
    riskStateExists: true,
  });

  assert.equal(status.status, 'running-stale');
  assert.equal(status.startupCheckObserved, true);
  assert.equal(status.startupCheckCompleted, true);
  assert.equal(status.startupCheckFailed, true);
  assert.equal(status.startupReady, false);
  assert.equal(status.lastCheckSucceeded, false);
  assert.equal(status.lastCheckError, 'startup failed');
  assert.equal(status.message, '模拟盘已启动，但启动首轮检查失败');
});

test('resolveRoleProcess accepts matching fallback process when wrapper record is gone', () => {
  const resolved = runtimeStatus.resolveRoleProcess({
    projectRoot: 'D:\\codex\\PA浜ゆ槗\\openclaw-skills\\pa-live-trading-v3',
    record: null,
    recordSnapshot: { alive: false },
    fallbackSnapshot: {
      alive: true,
      pid: 14412,
      commandLine: '"C:\\Program Files\\nodejs\\node.exe" D:\\codex\\PA浜ゆ槗\\openclaw-skills\\pa-live-trading-v3\\web-console\\paper-console.js',
      creationDate: '2026-04-05T15:21:11.000Z',
    },
    scriptMarker: 'paper-console.js',
  });

  assert.equal(resolved.alive, true);
  assert.equal(resolved.pid, 14412);
});

test('parseListeningPidFromNetstatOutput extracts the listening pid for the configured host and port', () => {
  const output = [
    '  TCP    127.0.0.1:8011         0.0.0.0:0              LISTENING       42328',
    '  TCP    127.0.0.1:9229         0.0.0.0:0              LISTENING       11111',
  ].join('\n');

  assert.equal(runtimeStatus.parseListeningPidFromNetstatOutput(output, { host: '127.0.0.1', port: 8011 }), 42328);
  assert.equal(runtimeStatus.parseListeningPidFromNetstatOutput(output, { host: '127.0.0.1', port: 8012 }), null);
});

test('httpStatusForPaperStatus maps healthy and awaiting states to 200', () => {
  assert.equal(runtimeStatus.httpStatusForPaperStatus('running-healthy'), 200);
  assert.equal(runtimeStatus.httpStatusForPaperStatus('running-awaiting-first-heartbeat'), 200);
  assert.equal(runtimeStatus.httpStatusForPaperStatus('running-degraded-web-down'), 503);
  assert.equal(runtimeStatus.httpStatusForPaperStatus('core-down-web-up'), 503);
  assert.equal(runtimeStatus.httpStatusForPaperStatus('not-running'), 503);
});

test('decideStartAction auto-recovers owned degraded states but refuses foreign web port conflicts', () => {
  assert.deepEqual(
    runtimeStatus.decideStartAction({
      status: 'running-degraded-web-down',
      autoRecoverOnStart: true,
      webPortOccupied: false,
      webPortOwned: false,
    }),
    { action: 'recover', reason: 'owned-degraded-state' },
  );

  assert.deepEqual(
    runtimeStatus.decideStartAction({
      status: 'running-degraded-web-down',
      autoRecoverOnStart: true,
      webPortOccupied: true,
      webPortOwned: false,
    }),
    { action: 'fail', reason: 'foreign-web-port-conflict' },
  );
});
