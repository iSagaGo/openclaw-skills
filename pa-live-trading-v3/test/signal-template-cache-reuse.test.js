const test = require('node:test');
const assert = require('node:assert/strict');

const cache = require('../signal-template-cache.optimized');

test('signal template config signature ignores rr and risk fields', () => {
  const base = {
    rapidMoveThreshold: 0.02,
    historicalLookback: 100,
    touchTolerance: 0.01,
    bosLookback: 20,
    minBreakAmount: 0.001,
    requireCloseConfirm: true,
    slBuffer: 0.0015,
  };

  const left = cache.getSignalConfigSignature({
    ...base,
    rrRatio: 1.0,
    riskWithBOS: 0.04,
    riskWithoutBOS: 0.02,
  });

  const right = cache.getSignalConfigSignature({
    ...base,
    rrRatio: 1.5,
    riskWithBOS: 0.10,
    riskWithoutBOS: 0.05,
  });

  assert.equal(left, right);
});

test('sliceDatasetForDays matches cutoff filtering on reused superset dataset', () => {
  const now = Date.parse('2026-04-05T00:00:00.000Z');
  const hourMs = 60 * 60 * 1000;
  const klines = Array.from({ length: 72 }, (_, index) => ({
    time: now - ((71 - index) * hourMs),
    open: index,
    high: index,
    low: index,
    close: index,
  }));

  const expected = klines.filter((kline) => kline.time >= now - 24 * hourMs);
  const actual = cache.sliceDatasetForDays(klines, 1, { now });

  assert.deepEqual(actual, expected);
});
