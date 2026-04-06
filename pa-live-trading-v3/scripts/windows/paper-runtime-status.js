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
  const heartbeatAt = parseDate(heartbeat && (heartbeat.timestamp || heartbeat.time || heartbeat.generatedAt || heartbeat.updatedAt));
  const heartbeatFresh = Boolean(heartbeatAt && (now.getTime() - heartbeatAt.getTime()) <= heartbeatFreshMs);
  const coreStartedAt = parseDate(coreRecord && coreRecord.createdAt);
  const withinStartupWindow = Boolean(
    coreProcessAlive
    && coreStartedAt
    && (now.getTime() - coreStartedAt.getTime()) <= startupTimeoutMs
  );

  let status = 'not-running';
  let message = '模拟盘未运行';

  if (coreProcessAlive && webProcessAlive) {
    if (heartbeatFresh) {
      status = 'running-healthy';
      message = '模拟盘运行正常';
    } else if (withinStartupWindow) {
      status = 'running-awaiting-first-heartbeat';
      message = '模拟盘已启动，等待首个心跳';
    } else {
      status = 'running-stale';
      message = '模拟盘进程存在，但心跳已过期';
    }
  } else if (coreProcessAlive && !webProcessAlive) {
    status = 'running-degraded-web-down';
    message = '模拟盘交易核心仍在运行，但 Web 控制台不可用';
  } else if (!coreProcessAlive && webProcessAlive) {
    status = 'core-down-web-up';
    message = '策略核心异常：交易核心进程未运行';
  }

  return {
    status,
    mode: (coreRecord && coreRecord.mode) || 'simulation',
    message,
    coreProcessAlive,
    webProcessAlive,
    heartbeatFresh,
    heartbeatAt: heartbeatAt ? heartbeatAt.toISOString() : null,
    coreLogUpdatedAt: logTimes.coreLogUpdatedAt || null,
    serviceLogUpdatedAt: logTimes.serviceLogUpdatedAt || null,
    webLogUpdatedAt: logTimes.webLogUpdatedAt || null,
    liveStateExists,
    riskStateExists,
    coreRecord,
    webRecord,
  };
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

function getListeningProcessSnapshot({ host = '127.0.0.1', port }) {
  if (!port || !Number.isFinite(Number(port))) {
    return { alive: false };
  }

  const powershell = 'C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
  const quotedHost = toPowerShellSingleQuotedString(host);
  const command = [
    `$listener = Get-NetTCPConnection -LocalAddress ${quotedHost} -LocalPort ${Number(port)} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1;`,
    'if ($null -eq $listener) { exit 3 }',
    '$p = Get-CimInstance Win32_Process -Filter ("ProcessId = " + $listener.OwningProcess) -ErrorAction SilentlyContinue;',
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

  return computePaperStatus({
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
}

if (require.main === module) {
  const status = loadRuntimeStatus({
    projectRoot: path.resolve(__dirname, '..', '..'),
  });
  console.log(JSON.stringify(status, null, 2));
}

module.exports = {
  computePaperStatus,
  findProjectProcessByMarker,
  getListeningProcessSnapshot,
  getWindowsProcessSnapshot,
  httpStatusForPaperStatus,
  loadRuntimeStatus,
  matchesProcessRecord,
  matchesProjectCommandLine,
  resolveRoleProcess,
};
