const test = require('node:test');
const assert = require('node:assert/strict');

const compare = require('../strategy-version-compare');
const { DEFAULT_DB_PATH } = require('../market-data/common');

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

test('strategy-version-compare parseArgs keeps sqlite defaults and advanced sqlite flags', () => {
  const options = compare.parseArgs([
    '--compare-set', 'original-current',
    '--mode', 'medium',
    '--source', 'sqlite',
    '--db-path', 'D:\\tmp\\market-data.sqlite',
    '--jobs', '3',
    '--no-parallel',
  ]);

  assert.equal(options.compareSet, 'original-current');
  assert.equal(options.mode, 'medium');
  assert.equal(options.source, 'sqlite');
  assert.equal(options.dbPath, 'D:\\tmp\\market-data.sqlite');
  assert.equal(options.jobs, 3);
  assert.equal(options.noParallel, true);
});

test('strategy-version-compare parseArgs preserves legacy source from env for rejection', () => {
  withEnv('KLINE_DATA_SOURCE', 'legacy-json', () => {
    const options = compare.parseArgs([]);
    assert.equal(options.source, 'legacy-json');
  });
});

test('strategy-version-compare validateSqliteOnlyOptions rejects legacy source from args', () => {
  assert.throws(
    () => compare.validateSqliteOnlyOptions({ source: 'legacy-json' }),
    /parity-check/
  );
});

test('strategy-version-compare validateSqliteOnlyOptions rejects legacy source from env', () => {
  withEnv('KLINE_DATA_SOURCE', 'legacy-json', () => {
    assert.throws(
      () => compare.validateSqliteOnlyOptions({}),
      /parity-check/
    );
  });
});

test('strategy-version-compare validateSqliteOnlyOptions rejects legacy-dir with guidance', () => {
  assert.throws(
    () => compare.validateSqliteOnlyOptions({ legacyDir: 'D:\\tmp\\fixed-cache' }),
    /legacy-dir.*parity-check/
  );
});

test('strategy-version-compare buildOutput falls back to default sqlite db path', () => {
  const output = compare.buildOutput([], {
    compareSet: 'baseline-current',
    mode: 'simple',
    source: 'sqlite',
    dbPath: '',
    jobs: 1,
    noParallel: false,
    now: '2026-04-05T00:00:00.000Z',
  });

  assert.equal(output.dbPath, DEFAULT_DB_PATH);
  assert.equal(output.source, 'sqlite');
});

test('strategy-version-compare markdown report uses sqlite db metadata', () => {
  const markdown = compare.buildMarkdownReport({
    generatedAt: '2026-04-05T00:00:00.000Z',
    compareSet: 'original-current',
    mode: 'simple',
    source: 'sqlite',
    dbPath: 'D:\\tmp\\market-data.sqlite',
    jobs: 1,
    allMatched: true,
    reports: [{
      compareSet: 'original-current',
      totalCases: 1,
      passedCases: 1,
      failedCases: 0,
      caseResults: [{
        caseId: 'CMP-TEST',
        passed: true,
        leftLabel: 'original',
        rightLabel: 'current',
        summaries: {
          original: { trades: 1, finalBalance: 100 },
          current: { trades: 1, finalBalance: 100 },
        },
        deltas: { returnDeltaPct: 0 },
      }],
    }],
  });

  assert.match(markdown, /DB path: D:\\tmp\\market-data\.sqlite/);
  assert.doesNotMatch(markdown, /Legacy dir/);
  assert.match(markdown, /Jobs: 1/);
});


