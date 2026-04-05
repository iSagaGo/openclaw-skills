const test = require('node:test');
const assert = require('node:assert/strict');

const optimizationCompare = require('../optimization-compare');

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

test('optimization-compare parseArgs keeps sqlite defaults and advanced sqlite flags', () => {
  const options = optimizationCompare.parseArgs([
    '--mode', 'medium',
    '--source', 'sqlite',
    '--db-path', 'D:\\tmp\\market-data.sqlite',
    '--jobs', '4',
    '--no-parallel',
  ]);

  assert.equal(options.mode, 'medium');
  assert.equal(options.source, 'sqlite');
  assert.equal(options.dbPath, 'D:\\tmp\\market-data.sqlite');
  assert.equal(options.jobs, 4);
  assert.equal(options.noParallel, true);
});

test('optimization-compare parseArgs preserves legacy source from env for rejection', () => {
  withEnv('KLINE_DATA_SOURCE', 'legacy-json', () => {
    const options = optimizationCompare.parseArgs([]);
    assert.equal(options.source, 'legacy-json');
  });
});

test('optimization-compare validateSqliteOnlyOptions rejects legacy source from args', () => {
  assert.throws(
    () => optimizationCompare.validateSqliteOnlyOptions({ source: 'legacy-json' }),
    /parity-check/
  );
});

test('optimization-compare validateSqliteOnlyOptions rejects legacy source from env', () => {
  withEnv('KLINE_DATA_SOURCE', 'legacy-json', () => {
    assert.throws(
      () => optimizationCompare.validateSqliteOnlyOptions({}),
      /parity-check/
    );
  });
});

test('optimization-compare validateSqliteOnlyOptions rejects legacy-dir with guidance', () => {
  assert.throws(
    () => optimizationCompare.validateSqliteOnlyOptions({ legacyDir: 'D:\\tmp\\fixed-cache' }),
    /legacy-dir.*parity-check/
  );
});

test('optimization-compare markdown report uses sqlite db metadata', () => {
  const markdown = optimizationCompare.buildMarkdownReport({
    generatedAt: '2026-04-05T00:00:00.000Z',
    mode: 'simple',
    source: 'sqlite',
    dbPath: 'D:\\tmp\\market-data.sqlite',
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

  assert.match(markdown, /DB path: D:\\tmp\\market-data\.sqlite/);
  assert.doesNotMatch(markdown, /Legacy dir/);
  assert.match(markdown, /Jobs: 2/);
});
