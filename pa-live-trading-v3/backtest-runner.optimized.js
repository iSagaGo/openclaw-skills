#!/usr/bin/env node

const simulationConfig = require('./config-simulation');
const { calcDrawdown, runReplayOptimized } = require('./strategy-replay.optimized');
const { getStrategies, parseArgs, printReport } = require('./backtest-runner.baseline');

async function runBacktestOptimized(rrRatio, strategies, options = {}) {
  return runReplayOptimized({
    ...options,
    strategies,
    rrRatio,
    baseConfig: simulationConfig,
  });
}

async function runSweepOptimized(strategies, options = {}) {
  console.log('\nRR sweep: 1.0 ~ 2.0 (step 0.1)\n');
  const results = [];

  for (let current = 1.0; current <= 2.0001; current += 0.1) {
    const rrRatio = Math.round(current * 10) / 10;
    const result = await runBacktestOptimized(rrRatio, strategies, options);
    const drawdown = calcDrawdown(result.trades, result.initialBalance);
    const ret = ((result.balance - result.initialBalance) / result.initialBalance) * 100;
    const ratio = drawdown.maxDD > 0 ? ret / drawdown.maxDD : 0;
    results.push({ rrRatio, result, drawdown, ret, ratio });
    const winRate = result.stats.totalTrades > 0 ? (result.stats.wins / result.stats.totalTrades) * 100 : 0;
    console.log(`RR ${rrRatio.toFixed(1)} | trades ${result.stats.totalTrades} | win ${winRate.toFixed(1)}% | return ${ret.toFixed(1)}% | DD ${drawdown.maxDD.toFixed(1)}% | ratio ${ratio.toFixed(2)}`);
  }

  const bestReturn = results.reduce((best, current) => (current.ret > best.ret ? current : best));
  const lowestDrawdown = results.reduce((best, current) => (current.drawdown.maxDD < best.drawdown.maxDD ? current : best));
  const bestRatio = results.reduce((best, current) => (current.ratio > best.ratio ? current : best));
  console.log(`\nBest return: RR ${bestReturn.rrRatio.toFixed(1)} (${bestReturn.ret.toFixed(1)}%)`);
  console.log(`Lowest drawdown: RR ${lowestDrawdown.rrRatio.toFixed(1)} (${lowestDrawdown.drawdown.maxDD.toFixed(1)}%)`);
  console.log(`Best return/DD ratio: RR ${bestRatio.rrRatio.toFixed(1)} (${bestRatio.ratio.toFixed(2)})`);

  return results;
}

module.exports = {
  calcDrawdown,
  getStrategies,
  parseArgs,
  printReport,
  runBacktestOptimized,
  runSweep: runSweepOptimized,
  runSweepOptimized,
};

if (require.main === module) {
  (async () => {
    const options = parseArgs(process.argv.slice(2));
    const strategies = getStrategies(options);

    console.log(`Backtest (optimized) | ${strategies.map((strategy) => strategy.name).join(' + ')} | ${options.days}d | ${simulationConfig.leverage}x` + (options.rrSweep ? '' : ` | RR ${options.rrRatio}`));
    console.log('='.repeat(60));

    if (options.rrSweep) {
      await runSweepOptimized(strategies, options);
      return;
    }

    const result = await runBacktestOptimized(options.rrRatio, strategies, options);
    printReport(result, options);
  })().catch((error) => {
    console.error('[backtest-runner.optimized] error:', error.message);
    process.exit(1);
  });
}
