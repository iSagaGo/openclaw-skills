const { getDefaultStrategies } = require('./strategy-replay');

const SYMBOLS = ['BTCUSDT', 'SOLUSDT'];
const INTERVAL = '1h';

function buildRange(start, end, step) {
  const values = [];
  for (let current = start; current <= end + 1e-9; current += step) {
    values.push(Number(current.toFixed(10)));
  }
  return values;
}

const MODE_PRESETS = Object.freeze({
  simple: Object.freeze({
    mode: 'simple',
    symbols: SYMBOLS,
    interval: INTERVAL,
    windows: [90],
    rrValues: [1.3],
  }),
  medium: Object.freeze({
    mode: 'medium',
    symbols: SYMBOLS,
    interval: INTERVAL,
    windows: [30, 90],
    rrValues: buildRange(1.0, 1.5, 0.1),
  }),
  full: Object.freeze({
    mode: 'full',
    symbols: SYMBOLS,
    interval: INTERVAL,
    windows: [30, 90, 180, 360],
    rrValues: buildRange(1.0, 2.0, 0.1),
  }),
});

function getCompareModePreset(mode = 'simple') {
  const preset = MODE_PRESETS[mode];
  if (!preset) {
    throw new Error(`Unsupported compare mode: ${mode}`);
  }
  return {
    ...preset,
    symbols: [...preset.symbols],
    windows: [...preset.windows],
    rrValues: [...preset.rrValues],
  };
}

function normalizeCompareSet(compareSet = 'baseline-current') {
  const normalized = String(compareSet || 'baseline-current').toLowerCase();
  if (!['original-current', 'baseline-current', 'all'].includes(normalized)) {
    throw new Error(`Unsupported compare set: ${compareSet}`);
  }
  return normalized;
}

function createSingleStrategy(symbol) {
  return [{ symbol, interval: INTERVAL, name: `${symbol.replace('USDT', '')} 1h` }];
}

function buildStrategyCompareCases(mode = 'simple', compareSet = 'baseline-current') {
  const preset = getCompareModePreset(mode);
  const normalizedSet = normalizeCompareSet(compareSet);
  if (normalizedSet === 'all') {
    throw new Error('buildStrategyCompareCases does not accept compareSet=all');
  }

  const prefix = normalizedSet.toUpperCase().replace(/[^A-Z0-9]+/g, '-');
  const cases = [];

  for (const symbol of preset.symbols) {
    const short = symbol.replace('USDT', '');
    for (const days of preset.windows) {
      for (const rrRatio of preset.rrValues) {
        cases.push({
          caseId: `CMP-${prefix}-${short}-${days}-RR${rrRatio.toFixed(1)}`,
          compareSet: normalizedSet,
          symbol,
          interval: preset.interval,
          days,
          rrRatio,
          strategies: createSingleStrategy(symbol),
        });
      }
    }
  }

  return cases;
}

function buildOptimizationSuites(mode = 'simple') {
  const preset = getCompareModePreset(mode);
  const suites = [];

  const backtestSingle = [];
  for (const symbol of preset.symbols) {
    for (const days of preset.windows) {
      for (const rrRatio of preset.rrValues) {
        backtestSingle.push({
          caseId: `BACKTEST-SINGLE-${symbol}-${days}-RR${rrRatio.toFixed(1)}`,
          type: 'backtest-single',
          symbol,
          days,
          rrRatio,
          strategies: createSingleStrategy(symbol),
        });
      }
    }
  }
  suites.push({ name: 'backtest-single', definitions: backtestSingle });

  const defaultStrategies = getDefaultStrategies({});

  const backtestDual = [];
  for (const days of preset.windows) {
    for (const rrRatio of preset.rrValues) {
      backtestDual.push({
        caseId: `BACKTEST-DUAL-${days}-RR${rrRatio.toFixed(1)}`,
        type: 'backtest-dual',
        days,
        rrRatio,
        strategies: defaultStrategies,
      });
    }
  }
  suites.push({ name: 'backtest-dual', definitions: backtestDual });

  const simulationSingle = [];
  for (const symbol of preset.symbols) {
    for (const days of preset.windows) {
      for (const rrRatio of preset.rrValues) {
        simulationSingle.push({
          caseId: `SIM-SINGLE-${symbol}-${days}-RR${rrRatio.toFixed(1)}`,
          type: 'simulation-single',
          symbol,
          days,
          rrRatio,
          strategies: createSingleStrategy(symbol),
        });
      }
    }
  }
  suites.push({ name: 'simulation-single', definitions: simulationSingle });

  const simulationDual = [];
  for (const days of preset.windows) {
    for (const rrRatio of preset.rrValues) {
      simulationDual.push({
        caseId: `SIM-DUAL-${days}-RR${rrRatio.toFixed(1)}`,
        type: 'simulation-dual',
        days,
        rrRatio,
        strategies: defaultStrategies,
      });
    }
  }
  suites.push({ name: 'simulation-dual', definitions: simulationDual });

  return suites;
}

module.exports = {
  INTERVAL,
  SYMBOLS,
  buildOptimizationSuites,
  buildRange,
  buildStrategyCompareCases,
  createSingleStrategy,
  getCompareModePreset,
  normalizeCompareSet,
};
