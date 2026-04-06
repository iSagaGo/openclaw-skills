const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { createPaperConsoleServer } = require('../web-console/paper-console');

async function startServer(overrides = {}) {
  const server = createPaperConsoleServer({
    statusProvider: async () => ({
      status: 'running-healthy',
      mode: 'simulation',
      message: 'ok',
      coreProcessAlive: true,
      webProcessAlive: true,
      heartbeatFresh: true,
      heartbeatAt: '2026-04-05T10:00:00.000Z',
      coreLogUpdatedAt: '2026-04-05T10:00:00.000Z',
      ...overrides.status,
    }),
    logReader: async (target) => ({
      target,
      lines: ['line 1', 'line 2'],
      truncated: false,
    }),
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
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
  const { server, baseUrl } = await startServer({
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
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('paper console api logs returns tail payload without reading whole file', async () => {
  const { server, baseUrl } = await startServer();
  try {
    const logs = await requestJson('/api/logs?target=service', baseUrl);
    assert.equal(logs.statusCode, 200);
    assert.equal(logs.json.target, 'service');
    assert.deepEqual(logs.json.lines, ['line 1', 'line 2']);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
