#!/usr/bin/env node

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const simulationConfig = require('./config-simulation');
const { buildOptimizationSuites, getCompareModePreset } = require('./compare-mode-presets');
const { compareReplayResults } = require('./parity-check');
const { runRound3BaselineReplay } = require('./round3-baseline-replay');
const { runBacktest } = require('./backtest-runner');
const { getKlines } = require('./market-data');
const { DEFAULT_DB_PATH, DEFAULT_SOURCE, SQLITE_ONLY_HINT, assertSqliteOnlySource } = require('./market-data/common');
const round3Baseline = require('./trading-functions.round3.baseline');
const tradingFunctions = require('./trading-functions');
const { clearOptimizedCaches } = require('./signal-template-cache.optimized');
const { buildBundles, normalizeJobs, runBundlesInWorkers } = require('./parallel-worker-utils');

function hrtimeMs(start) {
  return Number(process.hrtime.bigint() - start) / 1e6;
}

function defaultReportPath(mode, extension) {
  return path.resolve(__dirname, `../../performance-optimization-batch-${mode}.${extension}`);
}

function parseArgs(argv) {
  const args = [...argv];
  const readValue = (flag, fallback) => {
    const index = args.indexOf(flag);
    return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
  };

  const jobsValue = readValue('--jobs', '');
  const nowValue = readValue('--now', '');

  return {
    mode: readValue('--mode', 'simple'),
    source: readValue('--source', process.env.KLINE_DATA_SOURCE || DEFAULT_SOURCE),
    legacyDir: readValue('--legacy-dir', ''),
    dbPath: readValue('--db-path', ''),
    jsonReport: readValue('--json-report', defaultReportPath(readValue('--mode', 'simple'), 'json')),
    mdReport: readValue('--md-report', defaultReportPath(readValue('--mode', 'simple'), 'md')),
    progressFile: readValue('--progress-file', defaultReportPath(readValue('--mode', 'simple'), 'progress.ndjson')),
    noParallel: args.includes('--no-parallel'),
    jobs: jobsValue ? parseInt(jobsValue, 10) : undefined,
    now: nowValue ? Number(nowValue) : Date.now(),
  };
}

const OPTIMIZATION_HINT = `${SQLITE_ONLY_HINT} 如需做 legacy-json vs sqlite 对比，请改用 parity-check。`;

function validateSqliteOnlyOptions(options = {}, context = 'optimization-compare') {
  try {
    assertSqliteOnlySource(options, context);
  } catch (error) {
    throw new Error(`${error.message} 如需做 legacy-json vs sqlite 对比，请改用 parity-check。`);
  }

  if (options.legacyDir) {
    throw new Error(`[${context}] 不支持参数 --legacy-dir。${OPTIMIZATION_HINT}`);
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
  console.log('  node optimization-compare.js [--mode simple|medium|full] [--source sqlite] [--db-path path] [--jobs N] [--no-parallel]');
  console.log('');
  console.log('Notes:');
  console.log('  default and only runtime source: sqlite');
  console.log('  legacy-json is not supported here; use parity-check for legacy-json vs sqlite comparisons');
  console.log('  --legacy-dir is kept only for compatibility and will error if provided');
}

function createSerializableOptions(options) {
  return {
    mode: options.mode,
    source: options.source,
    dbPath: options.dbPath,
    now: options.now,
  };
}

function appendProgress(progressFile, payload) {
  if (!progressFile) {
    return;
  }
  fs.appendFileSync(progressFile, JSON.stringify(payload) + '\n');
}

async function runBaseline(definition, options) {
  return runRound3BaselineReplay({
    strategies: definition.strategies,
    days: definition.days,
    rrRatio: definition.rrRatio,
    source: options.source,
    dbPath: options.dbPath || undefined,
    allowFetch: false,
    silent: true,
    now: options.now,
  });
}

async function runOptimized(definition, options) {
  return runBacktest(definition.rrRatio, definition.strategies, {
    days: definition.days,
    source: options.source,
    dbPath: options.dbPath || undefined,
    allowFetch: false,
    silent: true,
    now: options.now,
  });
}

async function benchmarkRepresentativeCase(mode, options) {
  const preset = getCompareModePreset(mode);
  const definition = {
    caseId: `REP-${preset.symbols[0]}-${preset.windows[0]}-RR${preset.rrValues[0].toFixed(1)}`,
    type: 'backtest-single',
    symbol: preset.symbols[0],
    days: preset.windows[0],
    rrRatio: preset.rrValues[0],
    strategies: [{ symbol: preset.symbols[0], interval: '1h', name: `${preset.symbols[0].replace('USDT', '')} 1h` }],
  };

  clearOptimizedCaches();
  let start = process.hrtime.bigint();
  const baseline = await runBaseline(definition, options);
  const baselineMs = hrtimeMs(start);

  clearOptimizedCaches();
  start = process.hrtime.bigint();
  const optimizedCold = await runOptimized(definition, options);
  const optimizedColdMs = hrtimeMs(start);

  start = process.hrtime.bigint();
  const optimizedWarm = await runOptimized(definition, options);
  const optimizedWarmMs = hrtimeMs(start);

  return {
    definition,
    parity: compareReplayResults(baseline, optimizedCold),
    baselineMs,
    optimizedColdMs,
    optimizedWarmMs,
  };
}

async function benchmarkEnhanceConsolidationZones(mode, options) {
  const preset = getCompareModePreset(mode);
  const caseResults = [];
  let totalBaselineMs = 0;
  let totalOptimizedMs = 0;

  for (const symbol of preset.symbols) {
    for (const days of preset.windows) {
      const klines = await getKlines(symbol, '1h', days, {
        source: options.source,
        dbPath: options.dbPath || undefined,
        allowFetch: false,
        silent: true,
        now: options.now,
      });
      const zones = round3Baseline.findConsolidationZones(klines);

      let start = process.hrtime.bigint();
      const baselineEnhanced = round3Baseline.enhanceConsolidationZones(klines, zones, simulationConfig);
      const baselineMs = hrtimeMs(start);
      totalBaselineMs += baselineMs;

      start = process.hrtime.bigint();
      const optimizedEnhanced = tradingFunctions.enhanceConsolidationZonesOptimized(klines, zones, simulationConfig);
      const optimizedMs = hrtimeMs(start);
      totalOptimizedMs += optimizedMs;

      let passed = true;
      let differenceSummary = null;
      try {
        assert.deepEqual(optimizedEnhanced, baselineEnhanced);
      } catch (error) {
        passed = false;
        differenceSummary = error.message;
      }

      caseResults.push({
        caseId: `ENH-${symbol}-${days}`,
        symbol,
        days,
        zoneCount: zones.length,
        baselineMs,
        optimizedMs,
        speedup: optimizedMs > 0 ? baselineMs / optimizedMs : null,
        improvementPct: baselineMs > 0 ? ((baselineMs - optimizedMs) / baselineMs) * 100 : null,
        passed,
        differenceSummary,
      });
    }
  }

  const failures = caseResults.filter((item) => !item.passed);
  return {
    name: 'enhanceConsolidationZones',
    totalCases: caseResults.length,
    passedCases: caseResults.length - failures.length,
    failedCases: failures.length,
    totalBaselineMs,
    totalOptimizedMs,
    speedup: totalOptimizedMs > 0 ? totalBaselineMs / totalOptimizedMs : null,
    improvementPct: totalBaselineMs > 0 ? ((totalBaselineMs - totalOptimizedMs) / totalBaselineMs) * 100 : null,
    failures,
    caseResults,
  };
}

async function executeSuiteCase(definition, options) {
  const baselineStart = process.hrtime.bigint();
  const baselineOutput = await runBaseline(definition, options);
  const baselineMs = hrtimeMs(baselineStart);

  const optimizedStart = process.hrtime.bigint();
  const optimizedOutput = await runOptimized(definition, options);
  const optimizedMs = hrtimeMs(optimizedStart);

  const difference = compareReplayResults(baselineOutput, optimizedOutput);
  return {
    caseId: definition.caseId,
    type: definition.type,
    symbol: definition.symbol || null,
    days: definition.days,
    rr: definition.rrRatio,
    passed: difference === null,
    firstDifference: difference,
    baselineMs,
    optimizedMs,
    baselineTrades: baselineOutput.stats.totalTrades,
    optimizedTrades: optimizedOutput.stats.totalTrades,
    baselineBalance: baselineOutput.balance,
    optimizedBalance: optimizedOutput.balance,
  };
}

async function executeSuiteBundle(definitions, options) {
  const caseResults = [];
  let totalBaselineMs = 0;
  let totalOptimizedMs = 0;

  for (const definition of definitions) {
    const result = await executeSuiteCase(definition, options);
    totalBaselineMs += result.baselineMs;
    totalOptimizedMs += result.optimizedMs;
    caseResults.push(result);
  }

  return {
    caseResults,
    totalBaselineMs,
    totalOptimizedMs,
  };
}

function getSuiteBundleKey(definition) {
  if (definition.type.endsWith('single')) {
    return `${definition.type}|${definition.symbol}|${definition.days}`;
  }
  return `${definition.type}|${definition.days}`;
}

async function runSuite(suite, options) {
  clearOptimizedCaches();
  const startedAt = process.hrtime.bigint();
  const jobs = normalizeJobs({ jobs: options.jobs, noParallel: options.noParallel });
  let caseResults = [];
  let totalBaselineMs = 0;
  let totalOptimizedMs = 0;

  if (jobs > 1 && suite.definitions.length > 1) {
    const bundles = buildBundles(suite.definitions, getSuiteBundleKey);
    const bundleResults = await runBundlesInWorkers({
      scriptPath: __filename,
      cwd: __dirname,
      bundles,
      jobs,
      noParallel: false,
      payload: {
        type: 'optimization-suite',
        options: createSerializableOptions(options),
      },
    });

    for (const result of bundleResults) {
      totalBaselineMs += result.totalBaselineMs;
      totalOptimizedMs += result.totalOptimizedMs;
      caseResults = caseResults.concat(result.caseResults);
    }
  } else {
    const result = await executeSuiteBundle(suite.definitions, options);
    totalBaselineMs = result.totalBaselineMs;
    totalOptimizedMs = result.totalOptimizedMs;
    caseResults = result.caseResults;
  }

  for (const caseResult of caseResults) {
    appendProgress(options.progressFile, { suite: suite.name, ...caseResult });
  }

  const failures = caseResults.filter((result) => !result.passed);
  return {
    name: suite.name,
    totalCases: suite.definitions.length,
    passedCases: caseResults.length - failures.length,
    failedCases: failures.length,
    totalBaselineMs,
    totalOptimizedMs,
    wallClockMs: hrtimeMs(startedAt),
    speedup: totalOptimizedMs > 0 ? totalBaselineMs / totalOptimizedMs : null,
    improvementPct: totalBaselineMs > 0 ? ((totalBaselineMs - totalOptimizedMs) / totalBaselineMs) * 100 : null,
    failures,
    caseResults,
  };
}

function buildMarkdownReport(output) {
  const lines = [];
  lines.push('# Batch Backtest Optimization Report');
  lines.push('');
  lines.push(`- Generated at: ${output.generatedAt}`);
  lines.push(`- Mode: ${output.mode}`);
  lines.push(`- Source: ${output.source}`);
  lines.push(`- DB path: ${output.dbPath || DEFAULT_DB_PATH}`);
  lines.push(`- Jobs: ${output.jobs}`);
  lines.push(`- All passed: ${output.allPassed ? 'yes' : 'no'}`);
  lines.push('');

  const fnBench = output.functionBenchmarks.enhanceConsolidationZones;
  lines.push('## Function Benchmark');
  lines.push('');
  lines.push(`- Name: ${fnBench.name}`);
  lines.push(`- Passed: ${fnBench.passedCases}/${fnBench.totalCases}`);
  lines.push(`- Baseline total: ${fnBench.totalBaselineMs.toFixed(2)} ms`);
  lines.push(`- Optimized total: ${fnBench.totalOptimizedMs.toFixed(2)} ms`);
  lines.push(`- Speedup: ${fnBench.speedup.toFixed(2)}x`);
  lines.push(`- Improvement: ${fnBench.improvementPct.toFixed(2)}%`);
  lines.push('');
  lines.push('| Case | Match | Baseline ms | Optimized ms | Speedup | Improvement |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const item of fnBench.caseResults) {
    lines.push(`| ${item.caseId} | ${item.passed ? 'PASS' : 'FAIL'} | ${item.baselineMs.toFixed(2)} | ${item.optimizedMs.toFixed(2)} | ${(item.speedup || 0).toFixed(2)}x | ${(item.improvementPct || 0).toFixed(2)}% |`);
  }
  lines.push('');

  lines.push('## Representative Case');
  lines.push('');
  lines.push(`- Case: ${output.representativeCase.definition.caseId}`);
  lines.push(`- Baseline: ${output.representativeCase.baselineMs.toFixed(2)} ms`);
  lines.push(`- Optimized cold: ${output.representativeCase.optimizedColdMs.toFixed(2)} ms`);
  lines.push(`- Optimized warm: ${output.representativeCase.optimizedWarmMs.toFixed(2)} ms`);
  lines.push(`- Parity: ${output.representativeCase.parity === null ? 'PASS' : 'FAIL'}`);
  lines.push('');

  lines.push('## Backtest Suite Summary');
  lines.push('');
  lines.push('| Suite | Passed | Baseline ms | Optimized ms | Wall clock ms | Speedup | Improvement |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- |');
  for (const suite of output.suites) {
    lines.push(`| ${suite.name} | ${suite.passedCases}/${suite.totalCases} | ${suite.totalBaselineMs.toFixed(2)} | ${suite.totalOptimizedMs.toFixed(2)} | ${((suite.wallClockMs || 0)).toFixed(2)} | ${(suite.speedup || 0).toFixed(2)}x | ${(suite.improvementPct || 0).toFixed(2)}% |`);
  }
  lines.push('');

  return lines.join('\n');
}

async function runWorker() {
  process.on('message', async (message) => {
    try {
      if (!message || message.type !== 'optimization-suite') {
        throw new Error('Unsupported worker payload');
      }
      const options = validateSqliteOnlyOptions(message.options || {}, 'optimization-compare worker');
      const result = await executeSuiteBundle(message.bundle.definitions, options);
      process.send({ bundleId: message.bundle.bundleId, ...result });
    } catch (error) {
      console.error('[optimization-compare worker] error:', error.message);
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

  const representativeCase = await benchmarkRepresentativeCase(options.mode, options);
  const functionBenchmarks = {
    enhanceConsolidationZones: await benchmarkEnhanceConsolidationZones(options.mode, options),
  };
  const suites = [];
  for (const suite of buildOptimizationSuites(options.mode).filter((item) => item.name.startsWith('backtest'))) {
    suites.push(await runSuite(suite, options));
  }

  const output = {
    generatedAt: new Date().toISOString(),
    mode: options.mode,
    source: options.source,
    dbPath: options.dbPath || DEFAULT_DB_PATH,
    jobs: normalizeJobs({ jobs: options.jobs, noParallel: options.noParallel }),
    now: options.now,
    representativeCase,
    functionBenchmarks,
    suites,
    allPassed: representativeCase.parity === null &&
      functionBenchmarks.enhanceConsolidationZones.failedCases === 0 &&
      suites.every((suite) => suite.failedCases === 0),
  };

  if (options.jsonReport) {
    fs.writeFileSync(path.resolve(options.jsonReport), JSON.stringify(output, null, 2));
  }
  if (options.mdReport) {
    fs.writeFileSync(path.resolve(options.mdReport), buildMarkdownReport(output));
  }

  console.log(JSON.stringify(output, null, 2));

  if (!output.allPassed) {
    process.exitCode = 1;
  }
}

module.exports = {
  benchmarkEnhanceConsolidationZones,
  benchmarkRepresentativeCase,
  buildMarkdownReport,
  executeSuiteBundle,
  main,
  parseArgs,
  printUsage,
  runSuite,
  validateSqliteOnlyOptions,
};

if (require.main === module) {
  main().catch((error) => {
    console.error('[optimization-compare] error:', error.message);
    process.exit(1);
  });
}



