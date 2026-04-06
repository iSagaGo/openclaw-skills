const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const {
  DEFAULT_SERVICE_CONFIG,
  PROJECT_ROOT,
  getFileUpdatedAt,
  getServiceConfigPath,
  getServicePaths,
  loadServiceConfig,
  readJsonIfExists,
} = require('./paper-service-lib');
const { STATUS_MESSAGES } = require('../../runtime-text');

function parseDate(value) {
  if (!value) {
    return null;
  }

  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function computePaperStatus({
  now = new Date(),
  config = DEFAULT_SERVICE_CONFIG,
  coreRecord = null,
  webRecord = null,
  coreProcess = { alive: false },
  webProcess = { alive: false },
  heartbeat = null,
  logTimes = {},
  liveStateExists = false,
  riskStateExists = false,
} = {}) {
  const startupTimeoutMs = (config.startupTimeoutSec || DEFAULT_SERVICE_CONFIG.startupTimeoutSec) * 1000;
  const heartbeatFreshMs = (config.heartbeatFreshSec || DEFAULT_SERVICE_CONFIG.heartbeatFreshSec) * 1000;
  const coreProcessAlive = Boolean(coreProcess && coreProcess.alive);
  const webProcessAlive = Boolean(webProcess && webProcess.alive);
  const coreStartedAt = parseDate(
    (coreProcess && coreProcess.creationDate)
    || (coreRecord && coreRecord.createdAt),
  );
  const rawHeartbeatAt = parseDate(heartbeat && (heartbeat.timestamp || heartbeat.time || heartbeat.generatedAt || heartbeat.updatedAt));
  const heartbeatMatchesCurrentCore = Boolean(
    rawHeartbeatAt
    && (
      !coreStartedAt
      || rawHeartbeatAt.getTime() >= coreStartedAt.getTime()
    )
  );
  const heartbeatAt = heartbeatMatchesCurrentCore ? rawHeartbeatAt : null;
  const lastCheckStartedAt = heartbeatMatchesCurrentCore ? parseDate(heartbeat && heartbeat.lastCheckStartedAt) : null;
  const lastCheckCompletedAt = heartbeatMatchesCurrentCore ? parseDate(heartbeat && heartbeat.lastCheckCompletedAt) : null;
  const nextCheckAt = heartbeatMatchesCurrentCore ? parseDate(heartbeat && heartbeat.nextCheckAt) : null;
  const lastCheckReason = heartbeatMatchesCurrentCore && heartbeat && heartbeat.lastCheckReason
    ? String(heartbeat.lastCheckReason)
    : null;
  const hasLastCheckSucceeded = Boolean(
    heartbeatMatchesCurrentCore
    && heartbeat
    && Object.prototype.hasOwnProperty.call(heartbeat, 'lastCheckSucceeded')
  );
  const lastCheckSucceeded = hasLastCheckSucceeded ? heartbeat.lastCheckSucceeded === true : null;
  const lastCheckError = heartbeatMatchesCurrentCore && heartbeat && heartbeat.lastCheckError
    ? String(heartbeat.lastCheckError)
    : null;
  const heartbeatFresh = Boolean(heartbeatAt && (now.getTime() - heartbeatAt.getTime()) <= heartbeatFreshMs);
  const withinStartupWindow = Boolean(
    coreProcessAlive
    && coreStartedAt
    && (now.getTime() - coreStartedAt.getTime()) <= startupTimeoutMs
  );
  const startupCheckObserved = Boolean(
    coreProcessAlive
    && lastCheckReason === 'startup'
    && lastCheckStartedAt
  );
  const startupCheckCompleted = Boolean(startupCheckObserved && lastCheckCompletedAt);
  const startupCheckFailed = Boolean(startupCheckCompleted && lastCheckSucceeded === false);
  const startupCheckSucceeded = Boolean(startupCheckCompleted && lastCheckSucceeded === true);
  const startupReady = Boolean(startupCheckSucceeded || (heartbeatFresh && !startupCheckFailed));
  const startupCheckPending = Boolean(
    coreProcessAlive
    && webProcessAlive
    && withinStartupWindow
    && startupCheckObserved
    && !startupCheckCompleted
  );

  let status = 'not-running';
  let message = STATUS_MESSAGES['not-running'];

  if (coreProcessAlive && webProcessAlive) {
    if (startupCheckPending) {
      status = 'running-awaiting-first-heartbeat';
      message = STATUS_MESSAGES['running-awaiting-startup-check'];
    } else if (startupCheckFailed) {
      status = 'running-stale';
      message = '\u6a21\u62df\u76d8\u5df2\u542f\u52a8\uff0c\u4f46\u542f\u52a8\u9996\u8f6e\u68c0\u67e5\u5931\u8d25';
    } else if (heartbeatFresh) {
      status = 'running-healthy';
      message = lastCheckReason === 'startup' && startupCheckSucceeded
        ? STATUS_MESSAGES['running-healthy-startup-checked']
        : STATUS_MESSAGES['running-healthy'];
    } else if (withinStartupWindow) {
      status = 'running-awaiting-first-heartbeat';
      message = STATUS_MESSAGES['running-awaiting-first-heartbeat'];
    } else {
      status = 'running-stale';
      message = STATUS_MESSAGES['running-stale'];
    }
  } else if (coreProcessAlive && !webProcessAlive) {
    status = 'running-degraded-web-down';
    message = STATUS_MESSAGES['running-degraded-web-down'];
  } else if (!coreProcessAlive && webProcessAlive) {
    status = 'core-down-web-up';
    message = STATUS_MESSAGES['core-down-web-up'];
  }

  return {
    status,
    mode: (coreRecord && coreRecord.mode) || 'simulation',
    message,
    coreProcessAlive,
    webProcessAlive,
    heartbeatFresh,
    startupCheckObserved,
    startupCheckCompleted,
    startupCheckFailed,
    startupReady,
    lastCheckSucceeded,
    lastCheckError,
    heartbeatAt: heartbeatAt ? heartbeatAt.toISOString() : null,
    lastCheckStartedAt: lastCheckStartedAt ? lastCheckStartedAt.toISOString() : null,
    lastCheckCompletedAt: lastCheckCompletedAt ? lastCheckCompletedAt.toISOString() : null,
    lastCheckReason,
    nextCheckAt: nextCheckAt ? nextCheckAt.toISOString() : null,
    coreLogUpdatedAt: logTimes.coreLogUpdatedAt || null,
    serviceLogUpdatedAt: logTimes.serviceLogUpdatedAt || null,
    webLogUpdatedAt: logTimes.webLogUpdatedAt || null,
    liveStateExists,
    riskStateExists,
    coreRecord,
    webRecord,
  };
}

function decideStartAction({
  status,
  autoRecoverOnStart = true,
  webPortOccupied = false,
  webPortOwned = false,
} = {}) {
  if (status === 'running-healthy' || status === 'running-awaiting-first-heartbeat') {
    return { action: 'noop', reason: 'already-healthy' };
  }

  if (status === 'not-running') {
    return { action: 'start', reason: 'cold-start' };
  }

  if (status === 'running-degraded-web-down' || status === 'core-down-web-up' || status === 'running-stale') {
    if (!autoRecoverOnStart) {
      return { action: 'fail', reason: 'auto-recover-disabled' };
    }

    if (webPortOccupied && !webPortOwned) {
      return { action: 'fail', reason: 'foreign-web-port-conflict' };
    }

    return { action: 'recover', reason: 'owned-degraded-state' };
  }

  return { action: 'fail', reason: 'unknown-status' };
}

function httpStatusForPaperStatus(status) {
  return status === 'running-healthy' || status === 'running-awaiting-first-heartbeat'
    ? 200
    : 503;
}

function toPowerShellSingleQuotedString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function normalizeSnapshot(snapshot) {
  if (!snapshot) {
    return { alive: false };
  }

  return {
    alive: true,
    pid: snapshot.pid || snapshot.ProcessId,
    commandLine: snapshot.commandLine || snapshot.CommandLine || '',
    creationDate: snapshot.creationDate || snapshot.CreationDate || null,
  };
}

function getWindowsProcessSnapshot(pid) {
  if (!pid || !Number.isFinite(Number(pid))) {
    return { alive: false };
  }

  const powershell = 'C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
  const command = [
    `$p = Get-CimInstance Win32_Process -Filter \"ProcessId = ${Number(pid)}\" -ErrorAction SilentlyContinue;`,
    'if ($null -eq $p) { exit 3 }',
    '$created = [System.Management.ManagementDateTimeConverter]::ToDateTime($p.CreationDate).ToString("o");',
    '$obj = [PSCustomObject]@{ alive = $true; pid = $p.ProcessId; commandLine = $p.CommandLine; creationDate = $created };',
    '$obj | ConvertTo-Json -Compress',
  ].join(' ');

  const result = spawnSync(powershell, ['-NoLogo', '-NoProfile', '-Command', command], {
    encoding: 'utf8',
    windowsHide: true,
  });

  if (result.status !== 0 || !result.stdout.trim()) {
    return { alive: false };
  }

  try {
    return normalizeSnapshot(JSON.parse(result.stdout.trim()));
  } catch (error) {
    return { alive: false, error: error.message };
  }
}

function findProjectProcessByMarker(projectRoot, scriptMarker) {
  const powershell = 'C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
  const quotedRoot = toPowerShellSingleQuotedString(projectRoot);
  const quotedMarker = toPowerShellSingleQuotedString(scriptMarker);
  const command = [
    `$items = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -and $_.CommandLine.Contains(${quotedRoot}) -and $_.CommandLine.Contains(${quotedMarker}) };`,
    'if ($null -eq $items -or @($items).Count -eq 0) { exit 3 }',
    '$first = @($items | Sort-Object CreationDate | Select-Object -First 1)[0];',
    '$created = [System.Management.ManagementDateTimeConverter]::ToDateTime($first.CreationDate).ToString("o");',
    '$obj = [PSCustomObject]@{ alive = $true; pid = $first.ProcessId; commandLine = $first.CommandLine; creationDate = $created };',
    '$obj | ConvertTo-Json -Compress',
  ].join(' ');

  const result = spawnSync(powershell, ['-NoLogo', '-NoProfile', '-Command', command], {
    encoding: 'utf8',
    windowsHide: true,
  });

  if (result.status !== 0 || !result.stdout.trim()) {
    return { alive: false };
  }

  try {
    return normalizeSnapshot(JSON.parse(result.stdout.trim()));
  } catch (error) {
    return { alive: false, error: error.message };
  }
}

function parseListeningPidFromNetstatOutput(output, { host = '127.0.0.1', port } = {}) {
  if (!output || !port) {
    return null;
  }

  const expectedLocal = `${host}:${Number(port)}`;
  const lines = String(output).split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }

    const parts = trimmed.split(/\s+/);
    if (parts.length < 5) {
      continue;
    }

    const [protocol, localAddress, , state, pidText] = parts;
    if (protocol !== 'TCP' || state !== 'LISTENING' || localAddress !== expectedLocal) {
      continue;
    }

    const pid = Number(pidText);
    if (Number.isFinite(pid) && pid > 0) {
      return pid;
    }
  }

  return null;
}

function getListeningProcessSnapshot({ host = '127.0.0.1', port }) {
  if (!port || !Number.isFinite(Number(port))) {
    return { alive: false };
  }

  const result = spawnSync('netstat', ['-ano', '-p', 'tcp'], {
    encoding: 'utf8',
    windowsHide: true,
  });

  if (result.status !== 0 || !result.stdout.trim()) {
    return { alive: false };
  }

  const pid = parseListeningPidFromNetstatOutput(result.stdout, { host, port });
  if (!pid) {
    return { alive: false };
  }

  const snapshot = getWindowsProcessSnapshot(pid);
  if (snapshot && snapshot.alive) {
    return snapshot;
  }

  return {
    alive: false,
    pid,
    commandLine: '',
    creationDate: null,
  };
}

function matchesProjectCommandLine(projectRoot, snapshot, scriptMarker) {
  if (!snapshot || !snapshot.alive) {
    return false;
  }

  const commandLine = snapshot.commandLine || '';
  return commandLine.includes(projectRoot) && commandLine.includes(scriptMarker);
}

function matchesProcessRecord(record, snapshot) {
  if (!record || !snapshot || !snapshot.alive) {
    return false;
  }

  const commandLine = snapshot.commandLine || '';
  const createdAt = parseDate(record.createdAt);
  const snapshotCreatedAt = parseDate(snapshot.creationDate);
  const createdAtMatches = !createdAt || !snapshotCreatedAt
    ? true
    : Math.abs(snapshotCreatedAt.getTime() - createdAt.getTime()) <= 120000;

  return Boolean(
    createdAtMatches
    && commandLine.includes(record.instanceTag || '')
    && commandLine.includes(record.script || '')
  );
}

function resolveRoleProcess({
  projectRoot,
  record,
  recordSnapshot,
  fallbackSnapshot,
  scriptMarker,
}) {
  if (matchesProcessRecord(record, recordSnapshot)) {
    return recordSnapshot;
  }

  if (matchesProjectCommandLine(projectRoot, fallbackSnapshot, scriptMarker)) {
    return fallbackSnapshot;
  }

  return { alive: false };
}

function loadRuntimeStatus({
  projectRoot = PROJECT_ROOT,
  configPath = getServiceConfigPath(projectRoot),
  now = new Date(),
} = {}) {
  const config = loadServiceConfig(configPath);
  const paths = getServicePaths(projectRoot);
  const coreRecord = readJsonIfExists(paths.coreProcessRecord);
  const webRecord = readJsonIfExists(paths.webProcessRecord);
  const coreRecordSnapshot = coreRecord ? getWindowsProcessSnapshot(coreRecord.pid) : { alive: false };
  const webRecordSnapshot = webRecord ? getWindowsProcessSnapshot(webRecord.pid) : { alive: false };
  const coreFallbackSnapshot = findProjectProcessByMarker(projectRoot, 'live-trading-core-dual.js');
  const webListenerSnapshot = getListeningProcessSnapshot({ host: config.webHost, port: Number(config.webPort) });
  const webPortOccupied = Boolean(webListenerSnapshot.alive || webListenerSnapshot.pid);
  const webFallbackSnapshot = webListenerSnapshot.alive
    ? webListenerSnapshot
    : findProjectProcessByMarker(projectRoot, 'paper-console.js');

  const coreProcess = resolveRoleProcess({
    projectRoot,
    record: coreRecord,
    recordSnapshot: coreRecordSnapshot,
    fallbackSnapshot: coreFallbackSnapshot,
    scriptMarker: 'live-trading-core-dual.js',
  });

  const webProcess = resolveRoleProcess({
    projectRoot,
    record: webRecord,
    recordSnapshot: webRecordSnapshot,
    fallbackSnapshot: webFallbackSnapshot,
    scriptMarker: 'paper-console.js',
  });
  const webPortOwned = Boolean(
    (webPortOccupied && matchesProjectCommandLine(projectRoot, webListenerSnapshot, 'paper-console.js'))
    || (webPortOccupied && webProcess.alive)
  );

  const status = computePaperStatus({
    now,
    config,
    coreRecord,
    webRecord,
    coreProcess,
    webProcess,
    heartbeat: readJsonIfExists(paths.heartbeatFile),
    logTimes: {
      coreLogUpdatedAt: getFileUpdatedAt(paths.coreLogFile),
      serviceLogUpdatedAt: getFileUpdatedAt(paths.serviceLogFile),
      webLogUpdatedAt: getFileUpdatedAt(paths.webLogFile),
    },
    liveStateExists: fs.existsSync(paths.liveStateFile),
    riskStateExists: fs.existsSync(paths.riskStateFile),
  });

  return {
    ...status,
    coreOwned: Boolean(coreProcess.alive),
    webOwned: Boolean(webProcess.alive),
    webPortOccupied,
    webPortOwned,
  };
}

if (require.main === module) {
  const status = loadRuntimeStatus({
    projectRoot: path.resolve(__dirname, '..', '..'),
  });
  console.log(JSON.stringify(status, null, 2));
}

module.exports = {
  computePaperStatus,
  decideStartAction,
  findProjectProcessByMarker,
  getListeningProcessSnapshot,
  parseListeningPidFromNetstatOutput,
  getWindowsProcessSnapshot,
  httpStatusForPaperStatus,
  loadRuntimeStatus,
  matchesProcessRecord,
  matchesProjectCommandLine,
  resolveRoleProcess,
};