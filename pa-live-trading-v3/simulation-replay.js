#!/usr/bin/env node

const simulationConfig = require('./config-simulation');
const { assertSqliteOnlySource } = require('./market-data/common');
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

async function runSimulationReplay(options = {}) {
  const strategies = getDefaultStrategies(options);
  return runReplayOptimized({
    ...options,
    strategies,
    baseConfig: simulationConfig,
  });
}

async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  assertSqliteOnlySource(options, 'simulation-replay');
  const result = await runSimulationReplay(options);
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
}

module.exports = {
  main,
  parseArgs,
  runSimulationReplay,
};

if (require.main === module) {
  main().catch((error) => {
    console.error('[simulation-replay] error:', error.message);
    process.exit(1);
  });
}

