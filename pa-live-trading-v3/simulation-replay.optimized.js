#!/usr/bin/env node

const simulationConfig = require('./config-simulation');
const { calcDrawdown, runReplayOptimized } = require('./strategy-replay.optimized');
const { getDefaultStrategies } = require('./strategy-replay');

function parseArgs(argv) {
  const args = [...argv];
  return {
    btcOnly: args.includes('--btc-only'),
    solOnly: args.includes('--sol-only'),
    days: (() => {
      const index = args.indexOf('--days');
      return index >= 0 ? parseInt(args[index + 1], 10) : 180;
    })(),
    rrRatio: (() => {
      const index = args.indexOf('--rr');
      return index >= 0 ? parseFloat(args[index + 1]) : simulationConfig.rrRatio;
    })(),
    source: (() => {
      const index = args.indexOf('--source');
      return index >= 0 ? args[index + 1] : process.env.KLINE_DATA_SOURCE;
    })(),
  };
}

async function runSimulationReplayOptimized(options = {}) {
  const strategies = getDefaultStrategies(options);
  return runReplayOptimized({
    ...options,
    strategies,
    baseConfig: simulationConfig,
  });
}

module.exports = {
  runSimulationReplayOptimized,
};

if (require.main === module) {
  (async () => {
    const options = parseArgs(process.argv.slice(2));
    const result = await runSimulationReplayOptimized(options);
    const drawdown = calcDrawdown(result.trades, result.initialBalance);
    console.log(JSON.stringify({
      strategies: result.strategies,
      days: options.days,
      rrRatio: result.rrRatio,
      finalBalance: result.balance,
      totalTrades: result.stats.totalTrades,
      winRate: result.stats.totalTrades > 0 ? result.stats.wins / result.stats.totalTrades : 0,
      drawdown,
    }, null, 2));
  })().catch((error) => {
    console.error('[simulation-replay.optimized] error:', error.message);
    process.exit(1);
  });
}