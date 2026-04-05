const test = require('node:test');
const assert = require('node:assert/strict');

const simulationConfig = require('../config-simulation');
const baseline = require('../trading-functions.round3.baseline');
const current = require('../trading-functions');
const { getKlines } = require('../market-data');

const FIXED_LEGACY_DIR = 'D:\\codex\\PA½»Ò×\\_tmp_legacy_180d_only';

function getIntervalKey(symbol) {
  return symbol === 'SOLUSDT' ? 'sol_1h' : `${symbol.replace('USDT', '').toLowerCase()}_1h`;
}

async function load(symbol) {
  return getKlines(symbol, '1h', 90, {
    source: 'legacy-json',
    legacyDir: FIXED_LEGACY_DIR,
    allowFetch: false,
    silent: true,
  });
}

async function verifyContextParity(symbol) {
  assert.equal(typeof current.buildTrendBosContext, 'function');
  assert.equal(typeof current.generateSignalWithContext, 'function');

  const intervalKey = getIntervalKey(symbol);
  const klines = await load(symbol);
  const context = current.buildTrendBosContext(klines, simulationConfig);

  for (let size = 100; size <= klines.length; size += 1) {
    const history = klines.slice(0, size);
    const expected = baseline.generateSignal(history, intervalKey, simulationConfig);
    const actual = current.generateSignalWithContext(history, intervalKey, simulationConfig, context, size - 1);
    assert.deepEqual(actual, expected, `${symbol} context slice ${size} mismatch`);
  }
}

test('trend/BOS precompute helpers match baseline on BTC 90d slices', async () => {
  await verifyContextParity('BTCUSDT');
});

test('trend/BOS precompute helpers match baseline on SOL 90d slices', async () => {
  await verifyContextParity('SOLUSDT');
});
