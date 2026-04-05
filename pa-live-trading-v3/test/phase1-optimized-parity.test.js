const test = require('node:test');
const assert = require('node:assert/strict');

const { compareReplayResults } = require('../parity-check');
const { runBacktest: runBacktestBaseline } = require('../backtest-runner.baseline');
const { runBacktest } = require('../backtest-runner');
const { runSimulationReplay: runSimulationReplayBaseline } = require('../simulation-replay.baseline');
const { runSimulationReplay } = require('../simulation-replay');

const btcStrategy = [{ symbol: 'BTCUSDT', interval: '1h', name: 'BTC 1h' }];

test('current backtest matches baseline backtest for BTC 100d RR1.0', async () => {
  const baseline = await runBacktestBaseline(1.0, btcStrategy, {
    days: 100,
    source: 'legacy-json',
    allowFetch: false,
  });

  const current = await runBacktest(1.0, btcStrategy, {
    days: 100,
    source: 'legacy-json',
    allowFetch: false,
  });

  assert.equal(compareReplayResults(baseline, current), null);
});

test('current simulation replay matches baseline simulation replay for BTC 100d RR1.0', async () => {
  const baseline = await runSimulationReplayBaseline({
    strategies: btcStrategy,
    days: 100,
    rrRatio: 1.0,
    source: 'legacy-json',
    allowFetch: false,
  });

  const current = await runSimulationReplay({
    strategies: btcStrategy,
    days: 100,
    rrRatio: 1.0,
    source: 'legacy-json',
    allowFetch: false,
  });

  assert.equal(compareReplayResults(baseline, current), null);
});
