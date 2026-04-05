const test = require('node:test');
const assert = require('node:assert/strict');

const baseline = require('../trading-functions.baseline');
const current = require('../trading-functions');
const { getKlines } = require('../market-data');

async function load(symbol) {
  return getKlines(symbol, '1h', 90, {
    source: 'legacy-json',
    allowFetch: false,
    silent: true,
  });
}

async function verifySlices(symbol, sampleSizes) {
  assert.equal(typeof current.findConsolidationZonesOptimized, 'function');
  const klines = await load(symbol);

  for (const size of sampleSizes) {
    const slice = klines.slice(0, size);
    const expected = baseline.findConsolidationZones(slice);
    const actual = current.findConsolidationZonesOptimized(slice);
    assert.deepEqual(actual, expected, `${symbol} slice ${size} mismatch`);
  }
}

test('round2 optimized consolidation helper matches baseline on BTC slices', async () => {
  await verifySlices('BTCUSDT', [240, 720, 1440, 2124]);
});

test('round2 optimized consolidation helper matches baseline on SOL slices', async () => {
  await verifySlices('SOLUSDT', [240, 720, 1440, 2124]);
});
