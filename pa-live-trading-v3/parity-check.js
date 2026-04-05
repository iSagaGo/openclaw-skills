#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

const { runBacktest } = require('./backtest-runner');
const { runSimulationReplay } = require('./simulation-replay');
const { getDefaultStrategies } = require('./strategy-replay');
const marketData = require('./market-data');

const PRICE_EPSILON = 1e-8;
const MONEY_EPSILON = 1e-6;
const RR_VALUES = Array.from({ length: 11 }, (_, index) => Number((1.0 + index * 0.1).toFixed(1)));
const WINDOWS = [100, 180];
const SYMBOLS = ['BTCUSDT', 'SOLUSDT'];

function parseArgs(argv) {
  const args = [...argv];
  const readValue = (flag, fallback) => {
    const index = args.indexOf(flag);
    return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
  };

  return {
    suite: readValue('--suite', 'all'),
    reportFile: readValue('--report-file', ''),
    prepare: args.includes('--prepare'),
    now: (() => {
      const raw = readValue('--now', '');
      return raw === '' ? null : Number(raw);
    })(),
  };
}

function createSingleStrategy(symbol) {
  return [{ symbol, interval: '1h', name: `${symbol.replace('USDT', '')} 1h` }];
}

function compareNumbers(left, right, epsilon) {
  return Math.abs(Number(left) - Number(right)) <= epsilon;
}

function compareTradeField(leftTrade, rightTrade, field) {
  const priceFields = new Set(['entry', 'stopLoss', 'takeProfit', 'exitPrice']);
  const moneyFields = new Set(['fee', 'pnl', 'profit', 'balance']);

  if (priceFields.has(field)) {
    return compareNumbers(leftTrade[field], rightTrade[field], PRICE_EPSILON);
  }
  if (moneyFields.has(field)) {
    return compareNumbers(leftTrade[field], rightTrade[field], MONEY_EPSILON);
  }
  return leftTrade[field] === rightTrade[field];
}

function compareReplayResults(left, right) {
  if (left.stats.totalTrades !== right.stats.totalTrades) {
    return {
      type: 'total-trades',
      left: left.stats.totalTrades,
      right: right.stats.totalTrades,
      tradeIndex: null,
    };
  }

  if (!compareNumbers(left.balance, right.balance, MONEY_EPSILON)) {
    return {
      type: 'final-balance',
      left: left.balance,
      right: right.balance,
      tradeIndex: null,
    };
  }

  const tradeCount = Math.min(left.trades.length, right.trades.length);
  const fields = ['symbol', 'direction', 'entryTime', 'exitTime', 'entry', 'stopLoss', 'takeProfit', 'exitPrice', 'fee', 'pnl', 'profit', 'balance'];

  for (let index = 0; index < tradeCount; index += 1) {
    const leftTrade = left.trades[index];
    const rightTrade = right.trades[index];

    for (const field of fields) {
      if (!compareTradeField(leftTrade, rightTrade, field)) {
        return {
          type: 'trade-field',
          field,
          tradeIndex: index + 1,
          left: leftTrade[field],
          right: rightTrade[field],
          leftTrade,
          rightTrade,
        };
      }
    }
  }

  if (left.trades.length !== right.trades.length) {
    return {
      type: 'trade-count',
      tradeIndex: tradeCount + 1,
      left: left.trades.length,
      right: right.trades.length,
    };
  }

  return null;
}

async function executeCase(definition, runner, sharedOptions = {}) {
  const baseOptions = {
    days: definition.days,
    rrRatio: definition.rrRatio,
    strategies: definition.strategies,
    allowFetch: false,
    now: sharedOptions.now,
  };

  const legacy = await runner({ ...baseOptions, source: 'legacy-json' });
  const sqlite = await runner({ ...baseOptions, source: 'sqlite' });
  const firstDifference = compareReplayResults(legacy, sqlite);

  return {
    caseId: definition.caseId,
    suite: definition.suite,
    symbol: definition.symbol || null,
    interval: '1h',
    days: definition.days,
    rr: definition.rrRatio,
    passed: firstDifference === null,
    firstDifference,
    summary: {
      legacyTrades: legacy.stats.totalTrades,
      sqliteTrades: sqlite.stats.totalTrades,
      legacyFinalBalance: legacy.balance,
      sqliteFinalBalance: sqlite.balance,
    },
  };
}

function appendProgress(progressFile, result) {
  if (!progressFile) {
    return;
  }
  fs.appendFileSync(progressFile, JSON.stringify(result) + '\\n');
}

function summarizeCases(name, results) {
  const failures = results.filter((result) => !result.passed);
  return {
    name,
    total: results.length,
    passed: results.length - failures.length,
    failed: failures.length,
    failures,
  };
}

function buildBacktestSingleCases() {
  const cases = [];
  for (const symbol of SYMBOLS) {
    const short = symbol.replace('USDT', '');
    for (const days of WINDOWS) {
      for (const rrRatio of RR_VALUES) {
        cases.push({
          caseId: `TC-B-${short}-${days}-RR${rrRatio.toFixed(1)}`,
          suite: 'backtest-single',
          symbol,
          days,
          rrRatio,
          strategies: createSingleStrategy(symbol),
        });
      }
    }
  }
  return cases;
}

function buildBacktestDualCases() {
  const strategies = getDefaultStrategies({});
  const cases = [];
  for (const days of WINDOWS) {
    for (const rrRatio of RR_VALUES) {
      cases.push({
        caseId: `TC-B-DUAL-${days}-RR${rrRatio.toFixed(1)}`,
        suite: 'backtest-dual',
        days,
        rrRatio,
        strategies,
      });
    }
  }
  return cases;
}

function buildSimulationSingleCases() {
  const cases = [];
  for (const symbol of SYMBOLS) {
    const short = symbol.replace('USDT', '');
    for (const days of WINDOWS) {
      for (const rrRatio of RR_VALUES) {
        cases.push({
          caseId: `TC-S-${short}-${days}-RR${rrRatio.toFixed(1)}`,
          suite: 'simulation-single',
          symbol,
          days,
          rrRatio,
          strategies: createSingleStrategy(symbol),
        });
      }
    }
  }
  return cases;
}

function buildSimulationDualCases() {
  const strategies = getDefaultStrategies({});
  const cases = [];
  for (const days of WINDOWS) {
    for (const rrRatio of RR_VALUES) {
      cases.push({
        caseId: `TC-S-DUAL-${days}-RR${rrRatio.toFixed(1)}`,
        suite: 'simulation-dual',
        days,
        rrRatio,
        strategies,
      });
    }
  }
  return cases;
}

async function runCaseList(definitions, runner, progressFile = '', sharedOptions = {}) {
  const results = [];
  for (const definition of definitions) {
    const result = await executeCase(definition, runner, sharedOptions);
    results.push(result);
    appendProgress(progressFile, result);
    const status = result.passed ? 'PASS' : 'FAIL';
    console.log(`${status} ${definition.caseId}`);
    if (!result.passed) {
      console.log(JSON.stringify(result.firstDifference, null, 2));
    }
  }
  return results;
}

async function runBacktestSuite(kind, progressFile = '', sharedOptions = {}) {
  const runner = async (options) => runBacktest(options.rrRatio, options.strategies, options);
  if (kind === 'single') {
    return summarizeCases('backtest-single', await runCaseList(buildBacktestSingleCases(), runner, progressFile, sharedOptions));
  }
  if (kind === 'dual') {
    return summarizeCases('backtest-dual', await runCaseList(buildBacktestDualCases(), runner, progressFile, sharedOptions));
  }
  const single = await runCaseList(buildBacktestSingleCases(), runner, progressFile, sharedOptions);
  const dual = await runCaseList(buildBacktestDualCases(), runner, progressFile, sharedOptions);
  return {
    single: summarizeCases('backtest-single', single),
    dual: summarizeCases('backtest-dual', dual),
  };
}

async function runSimulationSuite(kind, progressFile = '', sharedOptions = {}) {
  const runner = async (options) => runSimulationReplay(options);
  if (kind === 'single') {
    return summarizeCases('simulation-single', await runCaseList(buildSimulationSingleCases(), runner, progressFile, sharedOptions));
  }
  if (kind === 'dual') {
    return summarizeCases('simulation-dual', await runCaseList(buildSimulationDualCases(), runner, progressFile, sharedOptions));
  }
  const single = await runCaseList(buildSimulationSingleCases(), runner, progressFile, sharedOptions);
  const dual = await runCaseList(buildSimulationDualCases(), runner, progressFile, sharedOptions);
  return {
    single: summarizeCases('simulation-single', single),
    dual: summarizeCases('simulation-dual', dual),
  };
}

function isAllPassed(report) {
  if (report.total != null) {
    return report.failed === 0;
  }
  return Object.values(report).every((section) => isAllPassed(section));
}

async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  const executionNow = options.now != null ? options.now : Date.now();

  if (options.prepare) {
    await marketData.importLegacyJson({});
  }

  const generatedAt = new Date().toISOString();
  const suite = options.suite;
  const progressFile = options.reportFile ? options.reportFile + '.progress.ndjson' : '';
  if (progressFile && fs.existsSync(progressFile)) {
    fs.unlinkSync(progressFile);
  }
  let report;

  if (suite === 'backtest-single') {
    report = await runBacktestSuite('single', progressFile, { now: executionNow });
  } else if (suite === 'backtest-dual') {
    report = await runBacktestSuite('dual', progressFile, { now: executionNow });
  } else if (suite === 'backtest') {
    report = await runBacktestSuite('all', progressFile, { now: executionNow });
  } else if (suite === 'simulation-single') {
    report = await runSimulationSuite('single', progressFile, { now: executionNow });
  } else if (suite === 'simulation-dual') {
    report = await runSimulationSuite('dual', progressFile, { now: executionNow });
  } else if (suite === 'simulation') {
    report = await runSimulationSuite('all', progressFile, { now: executionNow });
  } else {
    report = {
      backtest: await runBacktestSuite('all', progressFile, { now: executionNow }),
      simulation: await runSimulationSuite('all', progressFile, { now: executionNow }),
    };
  }

  const output = {
    generatedAt,
    suite,
    now: executionNow,
    tolerances: {
      price: PRICE_EPSILON,
      money: MONEY_EPSILON,
    },
    report,
    allPassed: isAllPassed(report),
  };

  if (options.reportFile) {
    fs.writeFileSync(path.resolve(options.reportFile), JSON.stringify(output, null, 2));
  }

  console.log(JSON.stringify(output, null, 2));

  if (!output.allPassed) {
    process.exitCode = 1;
  }
}

module.exports = {
  PRICE_EPSILON,
  MONEY_EPSILON,
  compareReplayResults,
  executeCase,
  main,
  parseArgs,
};

if (require.main === module) {
  main().catch((error) => {
    console.error('[parity-check] error:', error.message);
    process.exit(1);
  });
}
