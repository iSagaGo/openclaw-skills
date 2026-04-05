const test = require('node:test');
const assert = require('node:assert/strict');

const optimizationCompare = require('../optimization-compare');

test('optimization-compare parseArgs reads fixed legacy dir and parallel flags', () => {
  const options = optimizationCompare.parseArgs([
    '--mode', 'medium',
    '--legacy-dir', 'D:\\tmp\\fixed-cache',
    '--jobs', '4',
    '--no-parallel',
  ]);

  assert.equal(options.mode, 'medium');
  assert.equal(options.legacyDir, 'D:\\tmp\\fixed-cache');
  assert.equal(options.jobs, 4);
  assert.equal(options.noParallel, true);
});

test('optimization-compare markdown report includes fixed input metadata', () => {
  const markdown = optimizationCompare.buildMarkdownReport({
    generatedAt: '2026-04-05T00:00:00.000Z',
    mode: 'simple',
    source: 'legacy-json',
    legacyDir: 'D:\\tmp\\fixed-cache',
    jobs: 2,
    allPassed: true,
    functionBenchmarks: {
      enhanceConsolidationZones: {
        name: 'enhanceConsolidationZones',
        totalCases: 1,
        passedCases: 1,
        totalBaselineMs: 10,
        totalOptimizedMs: 5,
        speedup: 2,
        improvementPct: 50,
        caseResults: [{ caseId: 'ENH-TEST', passed: true, baselineMs: 10, optimizedMs: 5, speedup: 2, improvementPct: 50 }],
      },
    },
    representativeCase: {
      definition: { caseId: 'REP-TEST' },
      baselineMs: 10,
      optimizedColdMs: 8,
      optimizedWarmMs: 2,
      parity: null,
    },
    suites: [{
      name: 'backtest-single',
      passedCases: 1,
      totalCases: 1,
      totalBaselineMs: 10,
      totalOptimizedMs: 8,
      speedup: 1.25,
      improvementPct: 20,
    }],
  });

  assert.match(markdown, /Legacy dir: D:\\tmp\\fixed-cache/);
  assert.match(markdown, /Jobs: 2/);
});
