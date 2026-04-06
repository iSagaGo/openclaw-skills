const http = require('node:http');
const path = require('node:path');

const {
  PROJECT_ROOT,
  getServiceConfigPath,
  getServicePaths,
  loadServiceConfig,
  tailLogFile,
} = require('../scripts/windows/paper-service-lib');
const runtimeStatus = require('../scripts/windows/paper-runtime-status');
const { WEB_COPY, normalizeKnownMojibake } = require('../runtime-text');

const SHANGHAI_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatDisplayTimeInShanghai(value) {
  if (!value) {
    return WEB_COPY.labels.emptyValue;
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  const parts = Object.fromEntries(
    SHANGHAI_FORMATTER.formatToParts(date)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value]),
  );

  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

function formatLogLineForDisplay(line) {
  const normalized = normalizeKnownMojibake(String(line ?? ''));
  const match = normalized.match(/^\[(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?(?:Z|[+-]\d{2}:\d{2}))\](.*)$/);
  if (!match) {
    return normalized;
  }

  return `[${formatDisplayTimeInShanghai(match[1])}]${match[2]}`;
}

function buildInfoCards(status) {
  const cards = [
    [WEB_COPY.labels.status, status.status],
    [WEB_COPY.labels.mode, status.mode || 'simulation'],
    [WEB_COPY.labels.heartbeatAt, formatDisplayTimeInShanghai(status.heartbeatAt)],
    [WEB_COPY.labels.coreLogUpdatedAt, formatDisplayTimeInShanghai(status.coreLogUpdatedAt)],
  ];

  if (status.lastCheckCompletedAt) {
    cards.push([WEB_COPY.labels.lastCheckCompletedAt, formatDisplayTimeInShanghai(status.lastCheckCompletedAt)]);
  }

  if (status.nextCheckAt) {
    cards.push([WEB_COPY.labels.nextCheckAt, formatDisplayTimeInShanghai(status.nextCheckAt)]);
  }

  return cards.map(([label, value]) => (
    `<div class="card"><div class="label">${escapeHtml(label)}</div><div class="value">${escapeHtml(value || WEB_COPY.labels.emptyValue)}</div></div>`
  )).join('');
}

function buildHtmlPage(status, logs) {
  const banner = status.status === 'core-down-web-up'
    ? `<div style="padding:12px;background:#7f1d1d;color:#fff;border-radius:8px;margin-bottom:16px;">${WEB_COPY.coreAbnormalBanner}</div>`
    : '';
  const logLines = Array.isArray(logs.lines) ? logs.lines.slice().reverse().map(formatLogLineForDisplay) : [];
  const logText = escapeHtml(logLines.join('\n'));

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>${WEB_COPY.title}</title>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    body { font-family: "Microsoft YaHei", sans-serif; background: #111827; color: #e5e7eb; margin: 0; padding: 24px; }
    .card { background: #1f2937; border-radius: 12px; padding: 16px; margin-bottom: 16px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
    pre { background: #0f172a; border-radius: 12px; padding: 16px; overflow: auto; min-height: 320px; }
    .label { color: #9ca3af; font-size: 12px; text-transform: uppercase; }
    .value { font-size: 18px; margin-top: 6px; }
  </style>
</head>
<body>
  <h1>${WEB_COPY.title}</h1>
  ${banner}
  <div class="grid">
    ${buildInfoCards(status)}
  </div>
  <div class="card">
    <div class="label">${WEB_COPY.labels.statusMessage}</div>
    <div class="value">${escapeHtml(normalizeKnownMojibake(status.message || ''))}</div>
  </div>
  <div class="card">
    <div class="label">${WEB_COPY.labels.logTail}</div>
    <pre>${logText}</pre>
  </div>
</body>
</html>`;
}

function createPaperConsoleServer({
  statusProvider,
  logReader,
} = {}) {
  const resolvedStatusProvider = statusProvider || (async () => runtimeStatus.loadRuntimeStatus({
    projectRoot: PROJECT_ROOT,
  }));
  const paths = getServicePaths(PROJECT_ROOT);
  const resolvedLogReader = logReader || (async (target) => {
    const fileMap = {
      core: paths.coreLogFile,
      service: paths.serviceLogFile,
      web: paths.webLogFile,
    };
    const selected = fileMap[target] || fileMap.core;
    return {
      target,
      ...tailLogFile(selected, { lines: loadServiceConfig(getServiceConfigPath(PROJECT_ROOT)).logTailLines }),
    };
  });

  return http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://127.0.0.1');
      const status = await resolvedStatusProvider();

      if (url.pathname === '/healthz') {
        const statusCode = runtimeStatus.httpStatusForPaperStatus(status.status);
        response.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify(status, null, 2));
        return;
      }

      if (url.pathname === '/api/status') {
        response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify(status, null, 2));
        return;
      }

      if (url.pathname === '/api/logs') {
        const target = url.searchParams.get('target') || 'core';
        const logs = await resolvedLogReader(target);
        response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify(logs, null, 2));
        return;
      }

      if (url.pathname === '/') {
        const logs = await resolvedLogReader('core');
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end(buildHtmlPage(status, logs));
        return;
      }

      response.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ error: 'not-found' }));
    } catch (error) {
      response.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ error: error.message }));
    }
  });
}

function startPaperConsole({
  projectRoot = PROJECT_ROOT,
  configPath = getServiceConfigPath(projectRoot),
} = {}) {
  const config = loadServiceConfig(configPath);
  const server = createPaperConsoleServer();
  server.listen(config.webPort, config.webHost, () => {
    console.log(`[paper-console] listening on http://${config.webHost}:${config.webPort}`);
  });
  return server;
}

if (require.main === module) {
  startPaperConsole({
    projectRoot: path.resolve(__dirname, '..'),
  });
}

module.exports = {
  buildHtmlPage,
  createPaperConsoleServer,
  formatDisplayTimeInShanghai,
  formatLogLineForDisplay,
  startPaperConsole,
};