const { getKlines } = require('./market-data');
const { generateSignal } = require('./trading-functions');

const datasetCache = new Map();
const templateCache = new Map();

function getStaticConfigSignature(config = {}) {
  return JSON.stringify({
    rapidMoveThreshold: config.rapidMoveThreshold,
    historicalLookback: config.historicalLookback,
    touchTolerance: config.touchTolerance,
    bosLookback: config.bosLookback,
    minBreakAmount: config.minBreakAmount,
    requireCloseConfirm: config.requireCloseConfirm,
    slBuffer: config.slBuffer,
    rrRatio: config.rrRatio,
    riskWithBOS: config.riskWithBOS,
    riskWithoutBOS: config.riskWithoutBOS,
  });
}

function getIntervalKey(strategy) {
  if (strategy.symbol === 'SOLUSDT') {
    return 'sol_1h';
  }
  return `${strategy.symbol.replace('USDT', '').toLowerCase()}_1h`;
}

function buildDatasetCacheKey(strategy, days, options = {}) {
  return [
    options.source || 'legacy-json',
    strategy.symbol,
    strategy.interval,
    days,
    options.legacyDir || '',
    options.dbPath || '',
    options.allowFetch === false ? 'no-fetch' : 'fetch',
  ].join('|');
}

function buildTemplateCacheKey(strategy, days, options = {}, baseConfig = {}, startIndex = 100) {
  return [
    buildDatasetCacheKey(strategy, days, options),
    getStaticConfigSignature(baseConfig),
    startIndex,
  ].join('|');
}

async function loadDataset(strategy, days, options = {}) {
  const cacheKey = buildDatasetCacheKey(strategy, days, options);
  if (!datasetCache.has(cacheKey)) {
    const klines = await getKlines(strategy.symbol, strategy.interval, days, {
      source: options.source,
      legacyDir: options.legacyDir,
      dbPath: options.dbPath,
      allowFetch: options.allowFetch,
      maxAgeMs: options.maxAgeMs,
      silent: options.silent,
    });
    datasetCache.set(cacheKey, klines);
  }
  return datasetCache.get(cacheKey);
}

function stripSignalTemplate(signal) {
  return {
    direction: signal.direction,
    entry: signal.entry,
    stopLoss: signal.stopLoss,
    priceRisk: signal.priceRisk,
    entryTime: signal.entryTime,
    hasBOS: Boolean(signal.hasBOS),
    interval: signal.interval,
    zoneStrength: signal.zoneStrength,
    zoneFeatures: Array.isArray(signal.zoneFeatures) ? [...signal.zoneFeatures] : [],
  };
}

async function getSignalTemplates(strategy, days, options = {}, baseConfig = {}, startIndex = 100) {
  const cacheKey = buildTemplateCacheKey(strategy, days, options, baseConfig, startIndex);
  if (!templateCache.has(cacheKey)) {
    const klines = await loadDataset(strategy, days, options);
    const history = klines.slice(0, startIndex);
    const templates = new Array(klines.length).fill(null);
    const intervalKey = getIntervalKey(strategy);

    for (let index = startIndex; index < klines.length; index += 1) {
      history.push(klines[index]);
      const signal = generateSignal(history, intervalKey, baseConfig);
      templates[index] = signal ? stripSignalTemplate(signal) : null;
    }

    templateCache.set(cacheKey, templates);
  }

  return templateCache.get(cacheKey);
}

function clearOptimizedCaches() {
  datasetCache.clear();
  templateCache.clear();
}

module.exports = {
  buildDatasetCacheKey,
  clearOptimizedCaches,
  buildTemplateCacheKey,
  getSignalTemplates,
  loadDataset,
};