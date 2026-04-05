const test = require('node:test');
const assert = require('node:assert/strict');

const { buildBundles, normalizeJobs } = require('../parallel-worker-utils');

test('normalizeJobs respects no-parallel and defaults', () => {
  assert.equal(normalizeJobs({ noParallel: true, jobs: 8, cpuCount: 16 }), 1);
  assert.equal(normalizeJobs({ jobs: 8, cpuCount: 16 }), 8);
  assert.equal(normalizeJobs({ cpuCount: 8 }), 4);
  assert.equal(normalizeJobs({ cpuCount: 2 }), 1);
});

test('buildBundles groups definitions by stable bundle key', () => {
  const definitions = [
    { caseId: 'A', symbol: 'BTCUSDT', days: 30 },
    { caseId: 'B', symbol: 'BTCUSDT', days: 30 },
    { caseId: 'C', symbol: 'SOLUSDT', days: 90 },
  ];

  const bundles = buildBundles(definitions, (item) => `${item.symbol}-${item.days}`);
  assert.equal(bundles.length, 2);
  assert.equal(bundles[0].bundleId, 'BTCUSDT-30');
  assert.deepEqual(bundles[0].definitions.map((item) => item.caseId), ['A', 'B']);
  assert.equal(bundles[1].bundleId, 'SOLUSDT-90');
  assert.deepEqual(bundles[1].definitions.map((item) => item.caseId), ['C']);
});
