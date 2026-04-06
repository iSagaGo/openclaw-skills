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

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function buildHtmlPage(status, logs) {
  const banner = status.status === 'core-down-web-up'
    ? '<div style="padding:12px;background:#7f1d1d;color:#fff;border-radius:8px;margin-bottom:16px;">策略核心异常</div>'
    : '';
  const logText = escapeHtml((logs.lines || []).join('\n'));

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>PA 模拟盘控制台</title>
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
  <h1>PA 模拟盘控制台</h1>
  ${banner}
  <div class="grid">
    <div class="card"><div class="label">状态</div><div class="value">${escapeHtml(status.status)}</div></div>
    <div class="card"><div class="label">模式</div><div class="value">${escapeHtml(status.mode || 'simulation')}</div></div>
    <div class="card"><div class="label">最近心跳</div><div class="value">${escapeHtml(status.heartbeatAt || '暂无')}</div></div>
    <div class="card"><div class="label">最近核心日志</div><div class="value">${escapeHtml(status.coreLogUpdatedAt || '暂无')}</div></div>
  </div>
  <div class="card">
    <div class="label">状态说明</div>
    <div class="value">${escapeHtml(status.message || '')}</div>
  </div>
  <div class="card">
    <div class="label">日志尾部</div>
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
        const logs = await resolvedLogReader('service');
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
  startPaperConsole,
};
