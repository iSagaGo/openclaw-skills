const test = require('node:test');
const assert = require('node:assert/strict');

const compare = require('../strategy-version-compare');

test('strategy-version-compare parseArgs reads fixed legacy dir and parallel flags', () => {
  const options = compare.parseArgs([
    '--compare-set', 'original-current',
    '--mode', 'medium',
    '--legacy-dir', 'D:\\tmp\\fixed-cache',
    '--jobs', '3',
    '--no-parallel',
  ]);

  assert.equal(options.compareSet, 'original-current');
  assert.equal(options.mode, 'medium');
  assert.equal(options.legacyDir, 'D:\\tmp\\fixed-cache');
  assert.equal(options.jobs, 3);
  assert.equal(options.noParallel, true);
});

test('strategy-version-compare markdown report includes fixed input metadata', () => {
  const markdown = compare.buildMarkdownReport({
    generatedAt: '2026-04-05T00:00:00.000Z',
    compareSet: 'original-current',
    mode: 'simple',
    source: 'legacy-json',
    legacyDir: 'D:\\tmp\\fixed-cache',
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

  assert.match(markdown, /Legacy dir: D:\\tmp\\fixed-cache/);
  assert.match(markdown, /Jobs: 1/);
});
