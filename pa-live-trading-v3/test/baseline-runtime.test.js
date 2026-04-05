const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { loadBaselineRuntime } = require('../baseline-runtime');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('loadBaselineRuntime loads modules from baseline directory', async () => {
  const baselineDir = makeTempDir('baseline-runtime-');

  fs.writeFileSync(path.join(baselineDir, 'manifest.json'), JSON.stringify({ name: 'round4-start' }), 'utf8');
  fs.writeFileSync(path.join(baselineDir, 'backtest-runner.js'), "module.exports = { runBacktest: async (rr, strategies, options) => ({ rr, strategies, options, kind: 'backtest' }) };\n", 'utf8');
  fs.writeFileSync(path.join(baselineDir, 'simulation-replay.js'), "module.exports = { runSimulationReplay: async (options) => ({ options, kind: 'simulation' }) };\n", 'utf8');
  fs.writeFileSync(path.join(baselineDir, 'trading-functions.js'), "module.exports = { marker: 'baseline-trading-functions' };\n", 'utf8');

  const runtime = loadBaselineRuntime(baselineDir);
  const backtest = await runtime.runBacktest(1.3, [{ symbol: 'BTCUSDT' }], { days: 90 });
  const simulation = await runtime.runSimulationReplay({ days: 90 });

  assert.equal(runtime.manifest.name, 'round4-start');
  assert.equal(runtime.tradingFunctions.marker, 'baseline-trading-functions');
  assert.equal(backtest.kind, 'backtest');
  assert.equal(backtest.rr, 1.3);
  assert.equal(simulation.kind, 'simulation');
});
