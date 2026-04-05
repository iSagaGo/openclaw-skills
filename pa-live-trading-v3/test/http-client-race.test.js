const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const https = require('https');

const httpClient = require('../market-data/http-client');

function withProxyEnv(callback) {
  const previous = {
    KLINE_PROXY_URL: process.env.KLINE_PROXY_URL,
    HTTPS_PROXY: process.env.HTTPS_PROXY,
    HTTP_PROXY: process.env.HTTP_PROXY,
    KLINE_PROXY_MODE: process.env.KLINE_PROXY_MODE,
  };

  delete process.env.KLINE_PROXY_URL;
  delete process.env.HTTPS_PROXY;
  delete process.env.HTTP_PROXY;
  delete process.env.KLINE_PROXY_MODE;

  return Promise.resolve()
    .then(callback)
    .finally(() => {
      Object.entries(previous).forEach(([key, value]) => {
        if (value == null) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      });
    });
}

function createMockRequest(options, callback, behavior) {
  const req = new EventEmitter();
  let timer = null;
  let aborted = false;

  req.setTimeout = () => req;

  req.destroy = (error) => {
    aborted = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (error && (behavior.emitAbortError || (error.name !== 'AbortError' && error.code !== 'ABORT_ERR'))) {
      process.nextTick(() => req.emit('error', error));
    }
  };

  req.end = () => {
    timer = setTimeout(() => {
      if (aborted) {
        return;
      }

      if (behavior.type === 'success') {
        const res = new EventEmitter();
        res.statusCode = 200;
        callback(res);
        process.nextTick(() => {
          res.emit('data', JSON.stringify([
            [1710000000000, '100', '110', '90', '105', '1000', 1710003599999, '105000', 123],
          ]));
          res.emit('end');
        });
        return;
      }

      if (behavior.type === 'timeout') {
        req.emit('timeout');
        return;
      }

      req.emit('error', new Error(behavior.message));
    }, behavior.delayMs);
  };

  if (options.signal) {
    if (options.signal.aborted) {
      aborted = !behavior.ignoreAbort;
    } else {
      options.signal.addEventListener('abort', () => {
        if (behavior.ignoreAbort) {
          return;
        }
        const error = new Error('The operation was aborted');
        error.name = 'AbortError';
        error.code = 'ABORT_ERR';
        req.destroy(error);
      }, { once: true });
    }
  }

  return req;
}

test('fetchKlines races direct and default 8800 proxy, choosing the successful path', async () => {
  await withProxyEnv(async () => {
    const originalRequest = https.request;
    const calls = [];
    const warnings = [];
    const originalWarn = console.warn;

    console.warn = (...args) => warnings.push(args.join(' '));
    https.request = (options, callback) => {
      const isProxy = Boolean(options.agent);
      calls.push({ isProxy });
      return createMockRequest(options, callback, isProxy
        ? { type: 'success', delayMs: 5 }
        : { type: 'timeout', delayMs: 30 });
    };

    try {
      const result = await httpClient.fetchKlines('BTCUSDT', '1h', 1, 2, 1);
      assert.equal(result.length, 1);
      assert.equal(result[0].time, 1710000000000);
      assert.equal(calls.length, 2);
      assert.equal(calls.some((call) => call.isProxy), true);
      assert.equal(calls.some((call) => !call.isProxy), true);
      assert.deepEqual(warnings, []);
    } finally {
      https.request = originalRequest;
      console.warn = originalWarn;
    }
  });
});

test('race mode logs non-abort peer failure details even after another path succeeds', async () => {
  await withProxyEnv(async () => {
    const originalRequest = https.request;
    const warnings = [];
    const originalWarn = console.warn;

    console.warn = (...args) => warnings.push(args.join(' '));
    https.request = (options, callback) => createMockRequest(
      options,
      callback,
      options.agent
        ? { type: 'timeout', delayMs: 30, ignoreAbort: true }
        : { type: 'success', delayMs: 5 },
    );

    try {
      const result = await httpClient.fetchKlines('BTCUSDT', '1h', 1, 2, 1);
      assert.equal(result.length, 1);
      await new Promise((resolve) => setTimeout(resolve, 50));
      assert.equal(warnings.some((entry) => entry.includes('proxy http://127.0.0.1:8800')), true);
      assert.equal(warnings.some((entry) => entry.includes('Request timeout (30s)')), true);
    } finally {
      https.request = originalRequest;
      console.warn = originalWarn;
    }
  });
});

test('race mode does not log ABORT_ERR from the cancelled loser path', async () => {
  await withProxyEnv(async () => {
    const originalRequest = https.request;
    const warnings = [];
    const originalWarn = console.warn;

    console.warn = (...args) => warnings.push(args.join(' '));
    https.request = (options, callback) => createMockRequest(
      options,
      callback,
      options.agent
        ? { type: 'success', delayMs: 5 }
        : { type: 'timeout', delayMs: 30, emitAbortError: true },
    );

    try {
      const result = await httpClient.fetchKlines('BTCUSDT', '1h', 1, 2, 1);
      assert.equal(result.length, 1);
      await new Promise((resolve) => setTimeout(resolve, 50));
      assert.equal(warnings.some((entry) => entry.includes('ABORT_ERR')), false);
    } finally {
      https.request = originalRequest;
      console.warn = originalWarn;
    }
  });
});

test('race mode ignores inherited HTTPS_PROXY and still tests default 8800', async () => {
  await withProxyEnv(async () => {
    const originalRequest = https.request;
    process.env.HTTPS_PROXY = 'http://env-proxy:9999';

    https.request = (options, callback) => createMockRequest(
      options,
      callback,
      options.agent
        ? { type: 'timeout', delayMs: 5 }
        : { type: 'error', delayMs: 5, message: 'direct boom' },
    );

    try {
      await assert.rejects(
        () => httpClient.httpGet('https://fapi.binance.com/fapi/v1/ping'),
        (error) => {
          assert.match(error.message, /proxy http:\/\/127\.0\.0\.1:8800:/);
          assert.doesNotMatch(error.message, /env-proxy:9999/);
          return true;
        },
      );
    } finally {
      https.request = originalRequest;
    }
  });
});

test('httpGet returns combined failure logs when direct and default 8800 proxy both fail', async () => {
  await withProxyEnv(async () => {
    const originalRequest = https.request;

    https.request = (options, callback) => createMockRequest(
      options,
      callback,
      options.agent
        ? { type: 'timeout', delayMs: 5 }
        : { type: 'error', delayMs: 5, message: 'direct boom' },
    );

    try {
      await assert.rejects(
        () => httpClient.httpGet('https://fapi.binance.com/fapi/v1/ping'),
        (error) => {
          assert.match(error.message, /direct:/);
          assert.match(error.message, /proxy http:\/\/127\.0\.0\.1:8800:/);
          return true;
        },
      );
    } finally {
      https.request = originalRequest;
    }
  });
});
