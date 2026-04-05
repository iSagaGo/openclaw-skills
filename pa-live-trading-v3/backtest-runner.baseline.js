#!/usr/bin/env node

const simulationConfig = require('./config-simulation');
const { calcDrawdown, getDefaultStrategies, runReplay } = require('./strategy-replay');

function parseArgs(argv) {
  const args = [...argv];
  return {
    btcOnly: args.includes('--btc-only'),
    solOnly: args.includes('--sol-only'),
    showDrawdown: args.includes('--drawdown'),
    rrSweep: args.includes('--rr-sweep'),
    rrRatio: (() => {
      const index = args.indexOf('--rr');
      return index >= 0 ? parseFloat(args[index + 1]) : 1.3;
    })(),
    days: (() => {
      const index = args.indexOf('--days');
      return index >= 0 ? parseInt(args[index + 1], 10) : 180;
    })(),
    source: (() => {
      const index = args.indexOf('--source');
      return index >= 0 ? args[index + 1] : process.env.KLINE_DATA_SOURCE;
    })(),
  };
}

function getStrategies(options = {}) {
  return getDefaultStrategies(options);
}

async function runBacktest(rrRatio, strategies, options = {}) {
  return runReplay({
    ...options,
    strategies,
    rrRatio,
    baseConfig: simulationConfig,
  });
}

function printReport(result, options = {}) {
  const showDrawdown = options.showDrawdown === true;
  console.log('\n' + '='.repeat(60));

  for (const strategy of result.strategies) {
    const stats = result.stats.bySymbol[strategy.symbol];
    if (stats.trades > 0) {
      const winRate = stats.trades > 0 ? (stats.wins / stats.trades) * 100 : 0;
      console.log(`\n[${strategy.name}]`);
      console.log(`Trades: ${stats.trades}`);
      console.log(`Win rate: ${winRate.toFixed(1)}% (${stats.wins}W / ${stats.losses}L)`);
      console.log(`PnL: $${stats.pnl.toFixed(2)}`);
    }
  }

  const totalFee = result.trades.reduce((sum, trade) => sum + trade.fee, 0);
  const totalWinRate = result.stats.totalTrades > 0 ? (result.stats.wins / result.stats.totalTrades) * 100 : 0;

  console.log('\n[Overall]');
  console.log(`Trades: ${result.stats.totalTrades}`);
  console.log(`Win rate: ${totalWinRate.toFixed(1)}% (${result.stats.wins}W / ${result.stats.losses}L)`);
  console.log(`Initial balance: $${result.initialBalance}`);
  console.log(`Final balance: $${result.balance.toFixed(2)}`);
  console.log(`Return: ${(((result.balance - result.initialBalance) / result.initialBalance) * 100).toFixed(1)}%`);
  console.log(`Fees: $${totalFee.toFixed(2)}`);

  const withBOS = result.trades.filter((trade) => trade.hasBOS);
  const noBOS = result.trades.filter((trade) => !trade.hasBOS);
  const bosWinRate = withBOS.length > 0 ? (withBOS.filter((trade) => trade.pnl > 0).length / withBOS.length) * 100 : 0;
  const noBosWinRate = noBOS.length > 0 ? (noBOS.filter((trade) => trade.pnl > 0).length / noBOS.length) * 100 : 0;
  console.log('\n[BOS stats]');
  console.log(`With BOS: ${withBOS.length} trades, win rate ${bosWinRate.toFixed(1)}%`);
  console.log(`Without BOS: ${noBOS.length} trades, win rate ${noBosWinRate.toFixed(1)}%`);

  if (showDrawdown) {
    const drawdown = calcDrawdown(result.trades, result.initialBalance);
    console.log('\n[Drawdown]');
    console.log(`Max DD: ${drawdown.maxDD.toFixed(1)}% ($${drawdown.maxDDFrom.toFixed(2)} -> $${drawdown.maxDDTo.toFixed(2)})`);
    console.log(`Max consecutive losses: ${drawdown.maxConsLoss}`);
    console.log(`Peak balance: $${drawdown.peak.toFixed(2)}`);
  }

  console.log('\n' + '='.repeat(60));
}

async function runSweep(strategies, options = {}) {
  console.log('\nRR sweep: 1.0 ~ 2.0 (step 0.1)\n');
  const results = [];

  for (let current = 1.0; current <= 2.0001; current += 0.1) {
    const rrRatio = Math.round(current * 10) / 10;
    const result = await runBacktest(rrRatio, strategies, options);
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

async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  const strategies = getStrategies(options);

  console.log(`Backtest | ${strategies.map((strategy) => strategy.name).join(' + ')} | ${options.days}d | ${simulationConfig.leverage}x` + (options.rrSweep ? '' : ` | RR ${options.rrRatio}`));
  console.log('='.repeat(60));

  if (options.rrSweep) {
    await runSweep(strategies, options);
    return;
  }

  const result = await runBacktest(options.rrRatio, strategies, options);
  printReport(result, options);
}

module.exports = {
  calcDrawdown,
  getStrategies,
  parseArgs,
  printReport,
  runBacktest,
  runSweep,
};

if (require.main === module) {
  main().catch((error) => {
    console.error('[backtest-runner] error:', error.message);
    process.exit(1);
  });
}