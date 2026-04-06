const fs = require('node:fs');
const path = require('node:path');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const DEFAULT_SERVICE_CONFIG = Object.freeze({
  launchMode: 'hidden',
  webHost: '127.0.0.1',
  webPort: 8011,
  startupTimeoutSec: 90,
  heartbeatFreshSec: 150,
  logTailLines: 200,
  autoRecoverOnStart: true,
});

function stripBom(text) {
  return text.replace(/^\uFEFF/, '');
}

function decodeTextFile(filePath) {
  const buffer = fs.readFileSync(filePath);
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return stripBom(buffer.toString('utf16le'));
  }

  let zeroBytes = 0;
  for (const byte of buffer) {
    if (byte === 0) {
      zeroBytes += 1;
    }
  }

  if (buffer.length > 0 && zeroBytes / buffer.length > 0.2) {
    return stripBom(buffer.toString('utf16le'));
  }

  return stripBom(buffer.toString('utf8'));
}

function getServiceConfigPath(projectRoot = PROJECT_ROOT) {
  return path.join(projectRoot, 'scripts', 'windows', 'paper-service.config.json');
}

function loadServiceConfig(configPath = getServiceConfigPath()) {
  const file = decodeTextFile(configPath);
  const parsed = JSON.parse(file);
  return {
    ...DEFAULT_SERVICE_CONFIG,
    ...parsed,
  };
}

function getServicePaths(projectRoot = PROJECT_ROOT) {
  const dataDir = path.join(projectRoot, 'data-simulation');
  return {
    projectRoot,
    dataDir,
    dbPath: path.join(path.resolve(projectRoot, '..', '..'), 'market-data.sqlite'),
    coreScript: path.join(projectRoot, 'live-trading-core-dual.js'),
    simulationConfig: path.join(projectRoot, 'config-simulation.js'),
    nodeModulesDir: path.join(projectRoot, 'node_modules'),
    webScript: path.join(projectRoot, 'web-console', 'paper-console.js'),
    runtimeStatusScript: path.join(projectRoot, 'scripts', 'windows', 'paper-runtime-status.js'),
    preflightScript: path.join(projectRoot, 'scripts', 'windows', 'paper-preflight.js'),
    logRotationScript: path.join(projectRoot, 'scripts', 'windows', 'paper-log-rotation.js'),
    coreProcessRecord: path.join(dataDir, 'paper.process.json'),
    webProcessRecord: path.join(dataDir, 'paper-web.process.json'),
    heartbeatFile: path.join(dataDir, 'heartbeat.json'),
    liveStateFile: path.join(dataDir, 'live-state.json'),
    riskStateFile: path.join(dataDir, 'risk-state.json'),
    notificationFile: path.join(dataDir, 'notification.txt'),
    coreLogFile: path.join(dataDir, 'live-trading.log'),
    serviceLogFile: path.join(dataDir, 'paper-service.log'),
    webLogFile: path.join(dataDir, 'paper-web.log'),
  };
}

function ensureDataDir(paths) {
  fs.mkdirSync(paths.dataDir, { recursive: true });
}

function readJsonIfExists(filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    return null;
  }

  return JSON.parse(decodeTextFile(filePath));
}

function writeJsonAtomic(filePath, payload) {
  const tempPath = `${filePath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(payload, null, 2), 'utf8');
  fs.renameSync(tempPath, filePath);
}

function appendServiceLog(logPath, message, now = new Date()) {
  const line = `[${now.toISOString()}] ${message}\n`;
  fs.appendFileSync(logPath, line, 'utf8');
}

function getFileUpdatedAt(filePath) {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  return fs.statSync(filePath).mtime.toISOString();
}

function tailLogFile(filePath, { lines = 200 } = {}) {
  if (!fs.existsSync(filePath)) {
    return {
      targetPath: filePath,
      lines: [],
      truncated: false,
    };
  }

  const content = decodeTextFile(filePath);
  const allLines = content
    .split(/\r?\n/)
    .filter((line, index, list) => !(index === list.length - 1 && line === ''));
  const tail = allLines.slice(-lines);

  return {
    targetPath: filePath,
    lines: tail,
    truncated: allLines.length > tail.length,
  };
}

function buildLogArchiveStamp(now = new Date()) {
  return now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, '').replace('T', '-');
}

function rotateLogFiles(filePaths, { now = new Date() } = {}) {
  const stamp = buildLogArchiveStamp(now);

  return filePaths.map((filePath) => {
    const directory = path.dirname(filePath);
    fs.mkdirSync(directory, { recursive: true });

    let archivedPath = null;
    if (fs.existsSync(filePath)) {
      archivedPath = `${filePath}.bak-${stamp}`;
      fs.renameSync(filePath, archivedPath);
    }

    fs.writeFileSync(filePath, '', 'utf8');

    return {
      targetPath: filePath,
      archivedPath,
    };
  });
}

module.exports = {
  DEFAULT_SERVICE_CONFIG,
  PROJECT_ROOT,
  appendServiceLog,
  buildLogArchiveStamp,
  decodeTextFile,
  ensureDataDir,
  getFileUpdatedAt,
  getServiceConfigPath,
  getServicePaths,
  loadServiceConfig,
  readJsonIfExists,
  rotateLogFiles,
  tailLogFile,
  writeJsonAtomic,
};