const path = require('path');

const { loadBaselineManifest } = require('./baseline-utils');

function clearModuleCache(modulePath) {
  const resolved = require.resolve(modulePath);
  delete require.cache[resolved];
}

function loadBaselineModule(baselineDir, relativePath) {
  const modulePath = path.join(path.resolve(baselineDir), relativePath);
  clearModuleCache(modulePath);
  return require(modulePath);
}

function loadBaselineRuntime(baselineDir) {
  const manifest = loadBaselineManifest(baselineDir);
  const backtestRunner = loadBaselineModule(baselineDir, 'backtest-runner.js');
  const simulationReplay = loadBaselineModule(baselineDir, 'simulation-replay.js');
  const tradingFunctions = loadBaselineModule(baselineDir, 'trading-functions.js');

  return {
    manifest,
    tradingFunctions,
    loadModule(relativePath) {
      return loadBaselineModule(baselineDir, relativePath);
    },
    runBacktest(rrRatio, strategies, options = {}) {
      return backtestRunner.runBacktest(rrRatio, strategies, options);
    },
    runSimulationReplay(options = {}) {
      return simulationReplay.runSimulationReplay(options);
    },
  };
}

module.exports = {
  loadBaselineRuntime,
};
