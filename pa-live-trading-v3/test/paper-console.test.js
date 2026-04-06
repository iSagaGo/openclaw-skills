const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { createPaperConsoleServer } = require('../web-console/paper-console');

async function startServer(overrides = {}) {
  const requestedTargets = [];
  const server = createPaperConsoleServer({
    statusProvider: async () => ({
      status: 'running-healthy',
      mode: 'simulation',
      message: '模拟盘运行正常',
      coreProcessAlive: true,
      webProcessAlive: true,
      heartbeatFresh: true,
      heartbeatAt: '2026-04-05T10:00:00.000Z',
      coreLogUpdatedAt: '2026-04-05T10:00:00.000Z',
      ...overrides.status,
    }),
    logReader: overrides.logReader || (async (target) => {
      requestedTargets.push(target);
      return {
        target,
        lines: ['line 1', 'line 2'],
        truncated: false,
      };
    }),
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
    requestedTargets,
  };
}

function requestJson(urlPath, baseUrl) {
  return new Promise((resolve, reject) => {
    http.get(`${baseUrl}${urlPath}`, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => {
        resolve({
          statusCode: response.statusCode,
          body,
          json: JSON.parse(body),
        });
      });
    }).on('error', reject);
  });
}

function requestText(urlPath, baseUrl) {
  return new Promise((resolve, reject) => {
    http.get(`${baseUrl}${urlPath}`, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => {
        resolve({
          statusCode: response.statusCode,
          body,
        });
      });
    }).on('error', reject);
  });
}

test('paper console healthz mirrors runtime status http semantics', async () => {
  const { server, baseUrl } = await startServer();
  try {
    const healthy = await requestJson('/healthz', baseUrl);
    assert.equal(healthy.statusCode, 200);
    assert.equal(healthy.json.status, 'running-healthy');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('paper console root page shows strategy core abnormal banner', async () => {
  const { server, baseUrl, requestedTargets } = await startServer({
    status: {
      status: 'core-down-web-up',
      message: '策略核心异常：交易核心进程未运行',
      coreProcessAlive: false,
      webProcessAlive: true,
      heartbeatFresh: false,
    },
  });
  try {
    const page = await requestText('/', baseUrl);
    assert.equal(page.statusCode, 200);
    assert.match(page.body, /策略核心异常/);
    assert.match(page.body, /core-down-web-up/);
    assert.match(page.body, /PA 模拟盘控制台/);
    assert.deepEqual(requestedTargets, ['core']);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('paper console root page renders Asia/Shanghai time and newest log entries first', async () => {
  const { server, baseUrl } = await startServer({
    status: {
      heartbeatAt: '2026-04-05T10:00:00.000Z',
      coreLogUpdatedAt: '2026-04-05T10:05:00.000Z',
      message: '模拟盘运行正常，已完成启动首轮检查',
    },
    logReader: async () => ({
      target: 'core',
      lines: [
        '[2026-04-05T10:00:00.000Z] older line',
        '[2026-04-05T10:01:00.000Z] newer line',
      ],
      truncated: false,
    }),
  });
  try {
    const page = await requestText('/', baseUrl);
    assert.equal(page.statusCode, 200);
    assert.match(page.body, /2026-04-05 18:00:00/);
    assert.match(page.body, /2026-04-05 18:05:00/);
    assert.ok(page.body.indexOf('newer line') < page.body.indexOf('older line'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('paper console root page also normalizes offset ISO timestamps into Beijing local time', async () => {
  const { server, baseUrl } = await startServer({
    logReader: async () => ({
      target: 'core',
      lines: [
        '[2026-04-05T10:00:00.000Z] utc line',
        '[2026-04-05T18:01:02.1234567+08:00] local offset line',
      ],
      truncated: false,
    }),
  });
  try {
    const page = await requestText('/', baseUrl);
    assert.equal(page.statusCode, 200);
    assert.match(page.body, /2026-04-05 18:01:02/);
    assert.doesNotMatch(page.body, /\+08:00/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('paper console api logs returns tail payload without reordering raw API lines', async () => {
  const { server, baseUrl } = await startServer({
    logReader: async (target) => ({
      target,
      lines: ['older line', 'newer line'],
      truncated: false,
    }),
  });
  try {
    const logs = await requestJson('/api/logs?target=service', baseUrl);
    assert.equal(logs.statusCode, 200);
    assert.equal(logs.json.target, 'service');
    assert.deepEqual(logs.json.lines, ['older line', 'newer line']);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});