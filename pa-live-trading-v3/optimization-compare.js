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
const { runSimulationReplay } = require('./simulation-replay');
const round3Baseline = require('./trading-functions.round3.baseline');
const tradingFunctions = require('./trading-functions');
const { clearOptimizedCaches } = require('./signal-template-cache.optimized');

function hrtimeMs(start) {
  return Number(process.hrtime.bigint() - start) / 1e6;
}

function defaultReportPath(mode, extension) {
  return path.resolve(__dirname, `../../performance-optimization-round3-${mode}.${extension}`);
}

function parseArgs(argv) {
  const args = [...argv];
  const readValue = (flag, fallback) => {
    const index = args.indexOf(flag);
    return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
  };

  const mode = readValue('--mode', 'simple');
  return {
    mode,
    source: readValue('--source', 'legacy-json'),
    jsonReport: readValue('--json-report', defaultReportPath(mode, 'json')),
    mdReport: readValue('--md-report', defaultReportPath(mode, 'md')),
    progressFile: readValue('--progress-file', defaultReportPath(mode, 'progress.ndjson')),
  };
}

async function runBaseline(definition, source) {
  return runRound3BaselineReplay({
    strategies: definition.strategies,
    days: definition.days,
    rrRatio: definition.rrRatio,
    source,
    allowFetch: false,
    silent: true,
  });
}

async function runOptimized(definition, source) {
  if (definition.type.startsWith('backtest')) {
    return runBacktest(definition.rrRatio, definition.strategies, {
      days: definition.days,
      source,
      allowFetch: false,
      silent: true,
    });
  }
  return runSimulationReplay({
    strategies: definition.strategies,
    days: definition.days,
    rrRatio: definition.rrRatio,
    source,
    allowFetch: false,
    silent: true,
  });
}

function appendProgress(progressFile, payload) {
  if (!progressFile) {
    return;
  }
  fs.appendFileSync(progressFile, JSON.stringify(payload) + '\n');
}

async function benchmarkRepresentativeCase(mode, source) {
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
  const baseline = await runBaseline(definition, source);
  const baselineMs = hrtimeMs(start);

  clearOptimizedCaches();
  start = process.hrtime.bigint();
  const optimizedCold = await runOptimized(definition, source);
  const optimizedColdMs = hrtimeMs(start);

  start = process.hrtime.bigint();
  const optimizedWarm = await runOptimized(definition, source);
  const optimizedWarmMs = hrtimeMs(start);

  return {
    definition,
    parity: compareReplayResults(baseline, optimizedCold),
    baselineMs,
    optimizedColdMs,
    optimizedWarmMs,
  };
}

async function benchmarkEnhanceConsolidationZones(mode, source) {
  const preset = getCompareModePreset(mode);
  const caseResults = [];
  let totalBaselineMs = 0;
  let totalOptimizedMs = 0;

  for (const symbol of preset.symbols) {
    for (const days of preset.windows) {
      const klines = await getKlines(symbol, '1h', days, {
        source,
        allowFetch: false,
        silent: true,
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

async function runSuite(suite, source, progressFile) {
  clearOptimizedCaches();
  const caseResults = [];

  const baselineStart = process.hrtime.bigint();
  const baselineOutputs = [];
  for (const definition of suite.definitions) {
    baselineOutputs.push(await runBaseline(definition, source));
  }
  const totalBaselineMs = hrtimeMs(baselineStart);

  clearOptimizedCaches();
  const optimizedStart = process.hrtime.bigint();
  for (let index = 0; index < suite.definitions.length; index += 1) {
    const definition = suite.definitions[index];
    const start = process.hrtime.bigint();
    const optimizedOutput = await runOptimized(definition, source);
    const optimizedMs = hrtimeMs(start);
    const baselineOutput = baselineOutputs[index];
    const difference = compareReplayResults(baselineOutput, optimizedOutput);

    const caseResult = {
      caseId: definition.caseId,
      type: definition.type,
      symbol: definition.symbol || null,
      days: definition.days,
      rr: definition.rrRatio,
      passed: difference === null,
      firstDifference: difference,
      optimizedMs,
      baselineTrades: baselineOutput.stats.totalTrades,
      optimizedTrades: optimizedOutput.stats.totalTrades,
      baselineBalance: baselineOutput.balance,
      optimizedBalance: optimizedOutput.balance,
    };

    caseResults.push(caseResult);
    appendProgress(progressFile, { suite: suite.name, ...caseResult });
  }
  const totalOptimizedMs = hrtimeMs(optimizedStart);

  const failures = caseResults.filter((result) => !result.passed);
  return {
    name: suite.name,
    totalCases: suite.definitions.length,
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

function buildMarkdownReport(output) {
  const lines = [];
  lines.push('# Performance Optimization Round3 Report');
  lines.push('');
  lines.push(`- Generated at: ${output.generatedAt}`);
  lines.push(`- Mode: ${output.mode}`);
  lines.push(`- Source: ${output.source}`);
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

  lines.push('## Suite Summary');
  lines.push('');
  lines.push('| Suite | Passed | Baseline ms | Optimized ms | Speedup | Improvement |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const suite of output.suites) {
    lines.push(`| ${suite.name} | ${suite.passedCases}/${suite.totalCases} | ${suite.totalBaselineMs.toFixed(2)} | ${suite.totalOptimizedMs.toFixed(2)} | ${(suite.speedup || 0).toFixed(2)}x | ${(suite.improvementPct || 0).toFixed(2)}% |`);
  }
  lines.push('');

  return lines.join('\n');
}

async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.progressFile && fs.existsSync(options.progressFile)) {
    fs.unlinkSync(options.progressFile);
  }

  const representativeCase = await benchmarkRepresentativeCase(options.mode, options.source);
  const functionBenchmarks = {
    enhanceConsolidationZones: await benchmarkEnhanceConsolidationZones(options.mode, options.source),
  };
  const suites = [];
  for (const suite of buildOptimizationSuites(options.mode)) {
    suites.push(await runSuite(suite, options.source, options.progressFile));
  }

  const output = {
    generatedAt: new Date().toISOString(),
    mode: options.mode,
    source: options.source,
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
  main,
  runSuite,
};

if (require.main === module) {
  main().catch((error) => {
    console.error('[optimization-compare] error:', error.message);
    process.exit(1);
  });
}

