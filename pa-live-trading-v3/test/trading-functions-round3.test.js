const test = require('node:test');
const assert = require('node:assert/strict');

const simulationConfig = require('../config-simulation');
const baseline = require('../trading-functions.round3.baseline');
const current = require('../trading-functions');
const { getKlines } = require('../market-data');

async function load(symbol) {
  return getKlines(symbol, '1h', 90, {
    source: 'legacy-json',
    allowFetch: false,
    silent: true,
  });
}

function getIntervalKey(symbol) {
  return symbol === 'SOLUSDT' ? 'sol_1h' : `${symbol.replace('USDT', '').toLowerCase()}_1h`;
}

async function verifyEnhancedSlices(symbol, sampleSizes) {
  assert.equal(typeof current.enhanceConsolidationZonesOptimized, 'function');
  const klines = await load(symbol);

  for (const size of sampleSizes) {
    const slice = klines.slice(0, size);
    const zones = baseline.findConsolidationZones(slice);
    const expected = baseline.enhanceConsolidationZones(slice, zones, simulationConfig);
    const actual = current.enhanceConsolidationZonesOptimized(slice, zones, simulationConfig);
    assert.deepEqual(actual, expected, `${symbol} enhance slice ${size} mismatch`);
  }
}

async function verifyGenerateSignalParity(symbol) {
  const intervalKey = getIntervalKey(symbol);
  const klines = await load(symbol);

  for (let size = 100; size <= klines.length; size += 1) {
    const slice = klines.slice(0, size);
    const expected = baseline.generateSignal(slice, intervalKey, simulationConfig);
    const actual = current.generateSignal(slice, intervalKey, simulationConfig);
    assert.deepEqual(actual, expected, `${symbol} generateSignal slice ${size} mismatch`);
  }
}

test('round3 optimized enhance helper matches baseline on BTC slices', async () => {
  await verifyEnhancedSlices('BTCUSDT', [240, 720, 1440, 2124]);
});

test('round3 optimized enhance helper matches baseline on SOL slices', async () => {
  await verifyEnhancedSlices('SOLUSDT', [240, 720, 1440, 2124]);
});

test('round3 generateSignal matches baseline on full BTC 90d replay slices', async () => {
  await verifyGenerateSignalParity('BTCUSDT');
});

test('round3 generateSignal matches baseline on full SOL 90d replay slices', async () => {
  await verifyGenerateSignalParity('SOLUSDT');
});


test('round3 baseline generateSignal does not throw on SOL 180d signal slice', async () => {
  const klines = await getKlines('SOLUSDT', '1h', 180, {
    source: 'legacy-json',
    allowFetch: false,
    silent: true,
  });

  delete global.hasBOS;

  assert.doesNotThrow(() => {
    const signal = baseline.generateSignal(klines.slice(0, 126), 'sol_1h', simulationConfig);
    assert.ok(signal);
    assert.equal(signal.hasBOS, false);
    assert.equal(signal.riskPerTrade, simulationConfig.riskWithoutBOS);
  });
});

