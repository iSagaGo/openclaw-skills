const test = require('node:test');
const assert = require('node:assert/strict');

const parity = require('../parity-check');

test('parity-check parseArgs reads explicit now value', () => {
  const options = parity.parseArgs([
    '--suite', 'simulation-single',
    '--report-file', 'D:\\tmp\\phase2.json',
    '--now', '1775355700138',
  ]);

  assert.equal(options.suite, 'simulation-single');
  assert.equal(options.reportFile, 'D:\\tmp\\phase2.json');
  assert.equal(options.now, 1775355700138);
});

test('executeCase uses one fixed now for legacy and sqlite runs', async () => {
  const seen = [];
  const runner = async (options) => {
    seen.push({
      source: options.source,
      now: options.now,
    });

    return {
      stats: { totalTrades: 0 },
      balance: 100,
      trades: [],
    };
  };

  await parity.executeCase({
    caseId: 'TC-S-BTC-100-RR1.0',
    suite: 'simulation-single',
    symbol: 'BTCUSDT',
    days: 100,
    rrRatio: 1.0,
    strategies: [{ symbol: 'BTCUSDT', interval: '1h', name: 'BTC 1h' }],
  }, runner, { now: 1775355700138 });

  assert.deepEqual(seen, [
    { source: 'legacy-json', now: 1775355700138 },
    { source: 'sqlite', now: 1775355700138 },
  ]);
});
