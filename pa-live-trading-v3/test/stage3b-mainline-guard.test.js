const test = require('node:test');
const assert = require('node:assert/strict');

const common = require('../market-data/common');
const marketData = require('../market-data');
const backtestRunner = require('../backtest-runner');
const simulationReplay = require('../simulation-replay');
const klineCache = require('../../../kline-cache.js');

function withEnv(name, value, fn) {
  const previous = process.env[name];
  if (value == null) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }

  const finalize = () => {
    if (previous == null) {
      delete process.env[name];
    } else {
      process.env[name] = previous;
    }
  };

  try {
    const result = fn();
    if (result && typeof result.then === 'function') {
      return result.finally(finalize);
    }
    finalize();
    return result;
  } catch (error) {
    finalize();
    throw error;
  }
}

test('assertSqliteOnlySource rejects legacy-json with shared guidance', () => {
  assert.throws(
    () => common.assertSqliteOnlySource({ source: 'legacy-json' }, 'backtest-runner'),
    /backtest-runner.*import-legacy.*verify-source.*parity-check/
  );
});

test('kline-cache mainline exports reject legacy-json from env', async () => {
  await withEnv('KLINE_DATA_SOURCE', 'legacy-json', async () => {
    await assert.rejects(
      () => klineCache.getKlinesFromCache('BTCUSDT', '1h', 100),
      /kline-cache mainline.*legacy-json/
    );
    await assert.rejects(
      () => klineCache.updateCache('BTCUSDT', '1h', 100),
      /kline-cache mainline.*legacy-json/
    );
  });
});

test('market-data CLI rejects legacy-json for sqlite-only daily commands', async () => {
  await assert.rejects(
    () => marketData.runCli(['fetch', 'BTCUSDT', '1h', '100', '--source', 'legacy-json']),
    /kline-cache fetch.*legacy-json/
  );
  await assert.rejects(
    () => marketData.runCli(['list', '--source', 'legacy-json']),
    /kline-cache list.*legacy-json/
  );
});

test('backtest-runner main rejects legacy-json from env and CLI', async () => {
  await withEnv('KLINE_DATA_SOURCE', 'legacy-json', async () => {
    await assert.rejects(
      () => backtestRunner.main(['--btc-only', '--days', '100', '--rr', '1.3']),
      /backtest-runner.*legacy-json/
    );
  });

  await withEnv('KLINE_DATA_SOURCE', null, async () => {
    await assert.rejects(
      () => backtestRunner.main(['--btc-only', '--days', '100', '--rr', '1.3', '--source', 'legacy-json']),
      /backtest-runner.*legacy-json/
    );
  });
});

test('simulation-replay main rejects legacy-json from env and CLI', async () => {
  await withEnv('KLINE_DATA_SOURCE', 'legacy-json', async () => {
    await assert.rejects(
      () => simulationReplay.main(['--btc-only', '--days', '100', '--rr', '1.3']),
      /simulation-replay.*legacy-json/
    );
  });

  await withEnv('KLINE_DATA_SOURCE', null, async () => {
    await assert.rejects(
      () => simulationReplay.main(['--btc-only', '--days', '100', '--rr', '1.3', '--source', 'legacy-json']),
      /simulation-replay.*legacy-json/
    );
  });
});
