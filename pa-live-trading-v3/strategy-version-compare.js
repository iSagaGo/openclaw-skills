#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const marketData = require('./market-data');
const { DEFAULT_DB_PATH, DEFAULT_SOURCE, SQLITE_ONLY_HINT, assertSqliteOnlySource } = require('./market-data/common');
const { buildStrategyCompareCases, getCompareModePreset, normalizeCompareSet } = require('./compare-mode-presets');
const { compareReplayResults, PRICE_EPSILON, MONEY_EPSILON } = require('./parity-check');
const { runRound3BaselineReplay } = require('./round3-baseline-replay');
const { runBacktest } = require('./backtest-runner');
const { buildBundles, normalizeJobs, runBundlesInWorkers } = require('./parallel-worker-utils');

const DEFAULT_ORIGINAL_ZIP = path.resolve(__dirname, '../../pa-live-trading-v3-backup-20260404.zip');
const DEFAULT_ORIGINAL_EXTRACT_DIR = path.resolve(__dirname, '../../_compare/pa-live-trading-v3-backup-20260404');
const DEFAULT_ORIGINAL_SKILL_DIR = path.join(DEFAULT_ORIGINAL_EXTRACT_DIR, 'skills', 'pa-live-trading-v3');
const COMPARE_HINT = `${SQLITE_ONLY_HINT} 如需做 legacy-json vs sqlite 对比，请改用 parity-check。`;

function parseArgs(argv) {
  const args = [...argv];
  const readValue = (flag, fallback) => {
    const index = args.indexOf(flag);
    return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
  };

  const compareSet = normalizeCompareSet(readValue('--compare-set', 'baseline-current'));
  const mode = readValue('--mode', 'simple');
  const nowValue = readValue('--now', '');
  const jobsValue = readValue('--jobs', '');

  return {
    compareSet,
    mode,
    source: readValue('--source', process.env.KLINE_DATA_SOURCE || DEFAULT_SOURCE),
    legacyDir: readValue('--legacy-dir', ''),
    dbPath: readValue('--db-path', ''),
    originalZip: readValue('--original-zip', DEFAULT_ORIGINAL_ZIP),
    originalExtractDir: readValue('--original-dir', DEFAULT_ORIGINAL_EXTRACT_DIR),
    jsonReport: readValue('--json-report', defaultReportPath(compareSet, mode, 'json')),
    mdReport: readValue('--md-report', defaultReportPath(compareSet, mode, 'md')),
    progressFile: readValue('--progress-file', defaultReportPath(compareSet, mode, 'progress.ndjson')),
    strict: args.includes('--strict'),
    noParallel: args.includes('--no-parallel'),
    jobs: jobsValue ? parseInt(jobsValue, 10) : undefined,
    now: nowValue ? Number(nowValue) : Date.now(),
  };
}

function validateSqliteOnlyOptions(options = {}, context = 'strategy-version-compare') {
  try {
    assertSqliteOnlySource(options, context);
  } catch (error) {
    throw new Error(`${error.message} 如需做 legacy-json vs sqlite 对比，请改用 parity-check。`);
  }

  if (options.legacyDir) {
    throw new Error(`[${context}] 不支持参数 --legacy-dir。${COMPARE_HINT}`);
  }

  return {
    ...options,
    source: DEFAULT_SOURCE,
    legacyDir: '',
    dbPath: options.dbPath || '',
  };
}


function printUsage() {
  console.log('Usage:');
  console.log('  node strategy-version-compare.js [--compare-set baseline-current|original-current|all] [--mode simple|medium|full]');
  console.log('    [--source sqlite] [--db-path path] [--jobs N] [--no-parallel] [--strict]');
  console.log('');
  console.log('Notes:');
  console.log('  default and only runtime source: sqlite');
  console.log('  legacy-json is not supported here; use parity-check for legacy-json vs sqlite comparisons');
  console.log('  --legacy-dir is kept only for compatibility and will error if provided');
}

function defaultReportPath(compareSet, mode, extension) {
  return path.resolve(__dirname, `../../strategy-version-compare-${compareSet}-${mode}.${extension}`);
}

function escapePwshLiteral(value) {
  return String(value).replace(/'/g, "''");
}

function normalizeTradingFunctionsFeatureLabels(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  let text = fs.readFileSync(filePath, 'utf8');
  const originalText = text;
  text = text.replace(/features\.push\('.*?'\);/, "features.push('rapid-move-zone');");
  text = text.replace(/strength \+= 3;\r?\n\s+features\.push\('rapid-move-zone'\);/, "strength += 3;\n      features.push('historical-level');");
  text = text.replace(/features\.push\(`\$\{touches\}.*?\);/, 'features.push(`${touches} touches`);');

  if (text !== originalText) {
    fs.writeFileSync(filePath, text, 'utf8');
  }
}

function ensureOriginalSkillDir(options) {
  const extractDir = path.resolve(options.originalExtractDir || DEFAULT_ORIGINAL_EXTRACT_DIR);
  const skillDir = path.join(extractDir, 'skills', 'pa-live-trading-v3');
  if (!fs.existsSync(skillDir)) {
    const zipPath = path.resolve(options.originalZip || DEFAULT_ORIGINAL_ZIP);
    if (!fs.existsSync(zipPath)) {
      throw new Error(`Original backup zip not found: ${zipPath}`);
    }

    fs.mkdirSync(extractDir, { recursive: true });
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Expand-Archive -LiteralPath '${escapePwshLiteral(zipPath)}' -DestinationPath '${escapePwshLiteral(extractDir)}' -Force`,
      ],
      { stdio: 'pipe' }
    );
  }

  normalizeTradingFunctionsFeatureLabels(path.join(skillDir, 'trading-functions.js'));
  return skillDir;
}

function clearRequireCache(modulePath) {
  const resolvedPath = require.resolve(modulePath);
  delete require.cache[resolvedPath];
}

function loadOriginalModules(options) {
  const skillDir = ensureOriginalSkillDir(options);
  const tradingFunctionsPath = path.join(skillDir, 'trading-functions.js');
  const tradingEnginePath = path.join(skillDir, 'trading-engine.js');
  const configPath = path.join(skillDir, 'config-simulation.js');

  clearRequireCache(tradingFunctionsPath);
  clearRequireCache(tradingEnginePath);
  clearRequireCache(configPath);

  return {
    skillDir,
    config: require(configPath),
    engine: require(tradingEnginePath),
  };
}

function calcTakeProfit(position, rrRatio) {
  if (!position) {
    return null;
  }
  if (position.direction === 'long') {
    return position.entry + (position.entry * position.priceRisk * rrRatio);
  }
  return position.entry - (position.entry * position.priceRisk * rrRatio);
}

function createOriginalStats(symbol) {
  return {
    totalTrades: 0,
    wins: 0,
    losses: 0,
    bySymbol: {
      [symbol]: {
        trades: 0,
        wins: 0,
        losses: 0,
        pnl: 0,
      },
    },
  };
}

async function runOriginalBacktest(definition, options, originalModules) {
  const symbol = definition.symbol;
  const configSource = originalModules.config;
  const processBar = originalModules.engine.processBar;

  const klines = await marketData.getKlines(symbol, '1h', definition.days, {
    source: options.source,
    dbPath: options.dbPath || undefined,
    allowFetch: false,
    silent: true,
    now: options.now,
  });

  const config = {
    riskWithBOS: configSource.riskWithBOS,
    riskWithoutBOS: configSource.riskWithoutBOS,
    riskSOL: configSource.riskWithoutBOS,
    rapidMoveThreshold: configSource.rapidMoveThreshold,
    historicalLookback: configSource.historicalLookback,
    touchTolerance: configSource.touchTolerance,
    bosLookback: configSource.bosLookback,
    minBreakAmount: configSource.minBreakAmount,
    requireCloseConfirm: configSource.requireCloseConfirm,
    slBuffer: configSource.slBuffer,
    takerFee: configSource.takerFee,
    rrRatio: definition.rrRatio,
    leverage: configSource.leverage,
    initialBalance: configSource.initialBalance,
  };

  let balance = configSource.initialBalance;
  let peakProfitPct = 0;
  const positions = {};
  const trades = [];
  const stats = createOriginalStats(symbol);

  for (let index = 100; index < klines.length; index += 1) {
    const currentProfitPct = ((balance - configSource.initialBalance) / configSource.initialBalance) * 100;
    if (currentProfitPct > peakProfitPct) {
      peakProfitPct = currentProfitPct;
    }
    config.peakProfitPct = peakProfitPct;

    const result = processBar({
      symbol,
      klines: klines.slice(0, index + 1),
      positions,
      balance,
      config,
      currentIdx: index,
    });

    if (result.action === 'exit') {
      const details = result.data;
      const takeProfit = calcTakeProfit(details.position, definition.rrRatio);
      balance += details.profit;
      stats.totalTrades += 1;
      stats.bySymbol[symbol].trades += 1;
      if (details.pnl > 0) {
        stats.wins += 1;
        stats.bySymbol[symbol].wins += 1;
      } else {
        stats.losses += 1;
        stats.bySymbol[symbol].losses += 1;
      }
      stats.bySymbol[symbol].pnl += details.profit;

      trades.push({
        tradeIndex: trades.length + 1,
        symbol,
        direction: details.position.direction,
        entryTime: details.position.entryTime || null,
        exitTime: details.exitTime,
        entry: details.position.entry,
        stopLoss: details.position.stopLoss,
        takeProfit,
        exitPrice: details.exitPrice,
        exitReason: details.exitReason,
        fee: details.fee,
        pnl: details.pnl,
        profit: details.profit,
        balance,
        hasBOS: Boolean(details.position.hasBOS),
        allocation: details.position.allocation,
        riskPerTrade: details.position.riskPerTrade,
        priceRisk: details.position.priceRisk,
      });
      delete positions[symbol];
    } else if (result.action === 'entry') {
      const details = result.data;
      positions[symbol] = {
        ...details.signal,
        symbol,
        allocation: details.allocation,
        entryIdx: details.entryIdx,
        entryTime: details.entryTime || details.signal.entryTime || null,
      };
    }
  }

  return {
    balance,
    trades,
    stats,
    initialBalance: configSource.initialBalance,
    strategies: definition.strategies,
    rrRatio: definition.rrRatio,
  };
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

function collectTradeDifferences(left, right) {
  const differences = [];
  const fields = ['symbol', 'direction', 'entryTime', 'exitTime', 'entry', 'stopLoss', 'takeProfit', 'exitPrice', 'fee', 'pnl', 'profit', 'balance'];
  const tradeCount = Math.min(left.trades.length, right.trades.length);

  for (let index = 0; index < tradeCount; index += 1) {
    const leftTrade = left.trades[index];
    const rightTrade = right.trades[index];

    for (const field of fields) {
      if (!compareTradeField(leftTrade, rightTrade, field)) {
        differences.push({
          tradeIndex: index + 1,
          field,
          left: leftTrade[field],
          right: rightTrade[field],
        });
      }
    }
  }

  if (left.trades.length !== right.trades.length) {
    differences.push({ type: 'trade-count', left: left.trades.length, right: right.trades.length });
  }

  return differences;
}

function summarizeResult(label, result) {
  const totalFee = result.trades.reduce((sum, trade) => sum + Number(trade.fee || 0), 0);
  const totalTrades = result.stats.totalTrades || 0;
  const wins = result.stats.wins || 0;
  const losses = result.stats.losses || 0;
  const initialBalance = Number(result.initialBalance || 100);
  const finalBalance = Number(result.balance || initialBalance);
  const totalReturnPct = initialBalance > 0 ? ((finalBalance - initialBalance) / initialBalance) * 100 : 0;

  return {
    label,
    trades: totalTrades,
    wins,
    losses,
    winRatePct: totalTrades > 0 ? Number(((wins / totalTrades) * 100).toFixed(1)) : 0,
    totalReturnPct: Number(totalReturnPct.toFixed(1)),
    finalBalance: Number(finalBalance.toFixed(2)),
    fees: Number(totalFee.toFixed(2)),
  };
}

function buildDeltaSummary(leftSummary, rightSummary) {
  return {
    tradeDelta: rightSummary.trades - leftSummary.trades,
    winDelta: rightSummary.wins - leftSummary.wins,
    lossDelta: rightSummary.losses - leftSummary.losses,
    winRateDeltaPct: Number((rightSummary.winRatePct - leftSummary.winRatePct).toFixed(1)),
    returnDeltaPct: Number((rightSummary.totalReturnPct - leftSummary.totalReturnPct).toFixed(1)),
    finalBalanceDelta: Number((rightSummary.finalBalance - leftSummary.finalBalance).toFixed(2)),
    feeDelta: Number((rightSummary.fees - leftSummary.fees).toFixed(2)),
  };
}

function formatSummaryLine(caseResult) {
  const left = caseResult.summaries[caseResult.leftLabel];
  const right = caseResult.summaries[caseResult.rightLabel];
  return `${caseResult.passed ? 'PASS' : 'FAIL'} ${caseResult.caseId} | ${caseResult.leftLabel} ${left.trades} trades / $${left.finalBalance.toFixed(2)} | ${caseResult.rightLabel} ${right.trades} trades / $${right.finalBalance.toFixed(2)}`;
}

function appendProgress(progressFile, payload) {
  if (!progressFile) {
    return;
  }
  fs.appendFileSync(progressFile, JSON.stringify(payload) + '\n');
}

function createSerializableOptions(options) {
  return {
    mode: options.mode,
    source: options.source,
    dbPath: options.dbPath,
    originalZip: options.originalZip,
    originalExtractDir: options.originalExtractDir,
    now: options.now,
  };
}

function buildCompareSetRunner(compareSet, options) {
  if (compareSet === 'baseline-current') {
    return {
      leftLabel: 'baseline',
      rightLabel: 'current',
      leftRunner: (definition) => runRound3BaselineReplay({
        strategies: definition.strategies,
        days: definition.days,
        rrRatio: definition.rrRatio,
        source: options.source,
        dbPath: options.dbPath || undefined,
        allowFetch: false,
        silent: true,
        now: options.now,
      }),
      rightRunner: (definition) => runBacktest(definition.rrRatio, definition.strategies, {
        days: definition.days,
        source: options.source,
        dbPath: options.dbPath || undefined,
        allowFetch: false,
        silent: true,
        now: options.now,
      }),
    };
  }

  if (compareSet === 'original-current') {
    const originalModules = loadOriginalModules(options);
    return {
      leftLabel: 'original',
      rightLabel: 'current',
      leftRunner: (definition) => runOriginalBacktest(definition, options, originalModules),
      rightRunner: (definition) => runBacktest(definition.rrRatio, definition.strategies, {
        days: definition.days,
        source: options.source,
        dbPath: options.dbPath || undefined,
        allowFetch: false,
        silent: true,
        now: options.now,
      }),
    };
  }

  throw new Error(`Unsupported compare set: ${compareSet}`);
}

async function executeCompareCase(definition, compareSet, options) {
  const preset = getCompareModePreset(options.mode);
  const runner = buildCompareSetRunner(compareSet, options);
  const leftResult = await runner.leftRunner(definition);
  const rightResult = await runner.rightRunner(definition);
  const leftSummary = summarizeResult(runner.leftLabel, leftResult);
  const rightSummary = summarizeResult(runner.rightLabel, rightResult);
  const firstDifference = compareReplayResults(leftResult, rightResult);

  const caseResult = {
    caseId: definition.caseId,
    compareSet,
    mode: options.mode,
    symbol: definition.symbol,
    interval: preset.interval,
    days: definition.days,
    rr: definition.rrRatio,
    leftLabel: runner.leftLabel,
    rightLabel: runner.rightLabel,
    passed: firstDifference === null,
    summaries: {
      [runner.leftLabel]: leftSummary,
      [runner.rightLabel]: rightSummary,
    },
    deltas: buildDeltaSummary(leftSummary, rightSummary),
  };

  if (options.mode !== 'simple') {
    caseResult.firstDifference = firstDifference;
  }
  if (options.mode === 'full') {
    caseResult.tradeDifferences = collectTradeDifferences(leftResult, rightResult);
  }

  return caseResult;
}

async function executeCompareBundle(definitions, compareSet, options) {
  const caseResults = [];
  for (const definition of definitions) {
    caseResults.push(await executeCompareCase(definition, compareSet, options));
  }
  return caseResults;
}

async function runCompareSet(compareSet, options) {
  const definitions = buildStrategyCompareCases(options.mode, compareSet);
  const startedAt = process.hrtime.bigint();
  let caseResults = [];
  const jobs = normalizeJobs({ jobs: options.jobs, noParallel: options.noParallel });

  if (jobs > 1 && definitions.length > 1) {
    const bundles = buildBundles(definitions, (definition) => `${definition.symbol}|${definition.days}`);
    const bundleResults = await runBundlesInWorkers({
      scriptPath: __filename,
      cwd: __dirname,
      bundles,
      jobs,
      noParallel: false,
      payload: {
        type: 'compare',
        compareSet,
        options: createSerializableOptions(options),
      },
    });
    caseResults = bundleResults.flatMap((result) => result.caseResults);
  } else {
    caseResults = await executeCompareBundle(definitions, compareSet, options);
  }

  for (const caseResult of caseResults) {
    appendProgress(options.progressFile, caseResult);
    console.log(formatSummaryLine(caseResult));
    if (!caseResult.passed && caseResult.firstDifference) {
      console.log(JSON.stringify(caseResult.firstDifference, null, 2));
    }
  }

  const failures = caseResults.filter((item) => !item.passed);
  return {
    compareSet,
    mode: options.mode,
    source: options.source,
    dbPath: options.dbPath || DEFAULT_DB_PATH,
    jobs,
    elapsedMs: Number(process.hrtime.bigint() - startedAt) / 1e6,
    totalCases: caseResults.length,
    passedCases: caseResults.length - failures.length,
    failedCases: failures.length,
    failures,
    caseResults,
  };
}

function buildMarkdownReport(output) {
  const sections = [];
  sections.push('# Strategy Version Compare Report');
  sections.push('');
  sections.push(`- Generated at: ${output.generatedAt}`);
  sections.push(`- Compare set: ${output.compareSet}`);
  sections.push(`- Mode: ${output.mode}`);
  sections.push(`- Source: ${output.source}`);
  sections.push(`- DB path: ${output.dbPath || DEFAULT_DB_PATH}`);
  sections.push(`- Jobs: ${output.jobs}`);
  sections.push(`- All matched: ${output.allMatched ? 'yes' : 'no'}`);
  sections.push('');

  for (const report of output.reports) {
    sections.push(`## ${report.compareSet}`);
    sections.push('');
    sections.push(`- Total: ${report.totalCases}`);
    sections.push(`- Passed: ${report.passedCases}`);
    sections.push(`- Failed: ${report.failedCases}`);
    sections.push(`- Elapsed: ${((report.elapsedMs || 0)).toFixed(2)} ms`);
    sections.push('');
    sections.push('| Case | Match | Left trades | Right trades | Left balance | Right balance | Delta return |');
    sections.push('| --- | --- | --- | --- | --- | --- | --- |');

    for (const item of report.caseResults) {
      const left = item.summaries[item.leftLabel];
      const right = item.summaries[item.rightLabel];
      sections.push(`| ${item.caseId} | ${item.passed ? 'PASS' : 'FAIL'} | ${left.trades} | ${right.trades} | $${left.finalBalance.toFixed(2)} | $${right.finalBalance.toFixed(2)} | ${item.deltas.returnDeltaPct.toFixed(1)}% |`);
      if (!item.passed && item.firstDifference) {
        sections.push(`First difference: \`${JSON.stringify(item.firstDifference)}\``);
      }
    }

    sections.push('');
  }

  return sections.join('\n');
}

function buildOutput(reports, options) {
  return {
    generatedAt: new Date().toISOString(),
    compareSet: options.compareSet,
    mode: options.mode,
    source: options.source,
    dbPath: options.dbPath || DEFAULT_DB_PATH,
    jobs: normalizeJobs({ jobs: options.jobs, noParallel: options.noParallel }),
    now: options.now,
    tolerances: {
      price: PRICE_EPSILON,
      money: MONEY_EPSILON,
    },
    reports,
    allMatched: reports.every((report) => report.failedCases === 0),
  };
}

async function runWorker() {
  process.on('message', async (message) => {
    try {
      if (!message || message.type !== 'compare') {
        throw new Error('Unsupported worker payload');
      }
      const options = validateSqliteOnlyOptions(message.options || {}, 'strategy-version-compare worker');
      const caseResults = await executeCompareBundle(message.bundle.definitions, message.compareSet, options);
      process.send({ bundleId: message.bundle.bundleId, caseResults });
    } catch (error) {
      console.error('[strategy-version-compare worker] error:', error.message);
      process.exit(1);
    }
  });
}

async function main(argv = process.argv.slice(2)) {
  if (argv.includes('--help')) {
    printUsage();
    return;
  }

  if (argv.includes('--worker')) {
    await runWorker();
    return;
  }

  const options = validateSqliteOnlyOptions(parseArgs(argv));
  if (options.progressFile && fs.existsSync(options.progressFile)) {
    fs.unlinkSync(options.progressFile);
  }

  const compareSets = options.compareSet === 'all'
    ? ['original-current', 'baseline-current']
    : [options.compareSet];

  const reports = [];
  for (const compareSet of compareSets) {
    reports.push(await runCompareSet(compareSet, options));
  }

  const output = buildOutput(reports, options);

  if (options.jsonReport) {
    fs.writeFileSync(path.resolve(options.jsonReport), JSON.stringify(output, null, 2));
  }
  if (options.mdReport) {
    fs.writeFileSync(path.resolve(options.mdReport), buildMarkdownReport(output));
  }

  console.log(JSON.stringify(output, null, 2));

  if (options.strict && !output.allMatched) {
    process.exitCode = 1;
  }
}

module.exports = {
  DEFAULT_ORIGINAL_EXTRACT_DIR,
  DEFAULT_ORIGINAL_SKILL_DIR,
  DEFAULT_ORIGINAL_ZIP,
  buildDeltaSummary,
  buildMarkdownReport,
  buildOutput,
  collectTradeDifferences,
  ensureOriginalSkillDir,
  executeCompareBundle,
  executeCompareCase,
  formatSummaryLine,
  loadOriginalModules,
  main,
  normalizeTradingFunctionsFeatureLabels,
  parseArgs,
  printUsage,
  runCompareSet,
  runOriginalBacktest,
  summarizeResult,
  validateSqliteOnlyOptions,
};

if (require.main === module) {
  main().catch((error) => {
    console.error('[strategy-version-compare] error:', error.message);
    process.exit(1);
  });
}




