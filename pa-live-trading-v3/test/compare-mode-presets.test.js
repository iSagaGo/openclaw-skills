const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildOptimizationSuites,
  buildStrategyCompareCases,
  getCompareModePreset,
} = require('../compare-mode-presets');

test('simple mode uses BTC/SOL 1h 90d RR1.3', () => {
  const preset = getCompareModePreset('simple');

  assert.deepEqual(preset.symbols, ['BTCUSDT', 'SOLUSDT']);
  assert.equal(preset.interval, '1h');
  assert.deepEqual(preset.windows, [90]);
  assert.deepEqual(preset.rrValues, [1.3]);

  const cases = buildStrategyCompareCases('simple', 'baseline-current');
  assert.equal(cases.length, 2);
  assert.equal(cases[0].caseId, 'CMP-BASELINE-CURRENT-BTC-90-RR1.3');
  assert.equal(cases[1].caseId, 'CMP-BASELINE-CURRENT-SOL-90-RR1.3');
});

test('medium mode expands 30/90 and RR1.0~1.5', () => {
  const preset = getCompareModePreset('medium');

  assert.deepEqual(preset.windows, [30, 90]);
  assert.deepEqual(preset.rrValues, [1.0, 1.1, 1.2, 1.3, 1.4, 1.5]);

  const cases = buildStrategyCompareCases('medium', 'baseline-current');
  assert.equal(cases.length, 24);
  assert.equal(cases[0].caseId, 'CMP-BASELINE-CURRENT-BTC-30-RR1.0');
  assert.equal(cases.at(-1).caseId, 'CMP-BASELINE-CURRENT-SOL-90-RR1.5');
});

test('full mode fans out to 88 compare cases and full perf suites', () => {
  const preset = getCompareModePreset('full');

  assert.deepEqual(preset.windows, [30, 90, 180, 360]);
  assert.equal(preset.rrValues.length, 11);
  assert.equal(preset.rrValues[0], 1.0);
  assert.equal(preset.rrValues.at(-1), 2.0);

  const compareCases = buildStrategyCompareCases('full', 'original-current');
  assert.equal(compareCases.length, 88);
  assert.equal(compareCases[0].caseId, 'CMP-ORIGINAL-CURRENT-BTC-30-RR1.0');
  assert.equal(compareCases.at(-1).caseId, 'CMP-ORIGINAL-CURRENT-SOL-360-RR2.0');

  const suites = buildOptimizationSuites('full');
  const summary = Object.fromEntries(suites.map((suite) => [suite.name, suite.definitions.length]));
  assert.deepEqual(summary, {
    'backtest-single': 88,
    'backtest-dual': 44,
    'simulation-single': 88,
    'simulation-dual': 44,
  });
});
