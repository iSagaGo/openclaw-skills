const { getKlines } = require('./market-data');
const { getSelectedSource } = require('./market-data/common');
const { buildTrendBosContext, generateSignalWithContext } = require('./trading-functions');

const DAY_MS = 24 * 60 * 60 * 1000;
const datasetCache = new Map();
const trendBosContextCache = new Map();
const templateCache = new Map();

function resolveNow(options = {}) {
  return options.now != null ? Number(options.now) : Date.now();
}

function getSignalConfigSignature(config = {}) {
  return JSON.stringify({
    rapidMoveThreshold: config.rapidMoveThreshold,
    historicalLookback: config.historicalLookback,
    touchTolerance: config.touchTolerance,
    bosLookback: config.bosLookback,
    minBreakAmount: config.minBreakAmount,
    requireCloseConfirm: config.requireCloseConfirm,
    slBuffer: config.slBuffer,
  });
}

function getIntervalKey(strategy) {
  if (strategy.symbol === 'SOLUSDT') {
    return 'sol_1h';
  }
  return `${strategy.symbol.replace('USDT', '').toLowerCase()}_1h`;
}

function buildDatasetCachePrefix(strategy, options = {}) {
  return [
    getSelectedSource(options),
    strategy.symbol,
    strategy.interval,
    options.legacyDir || '',
    options.dbPath || '',
    options.allowFetch === false ? 'no-fetch' : 'fetch',
    resolveNow(options),
  ].join('|');
}

function buildDatasetCacheKey(strategy, days, options = {}) {
  return `${buildDatasetCachePrefix(strategy, options)}|${days}`;
}

function buildTrendBosContextCacheKey(strategy, days, options = {}, baseConfig = {}) {
  return [
    buildDatasetCacheKey(strategy, days, options),
    getSignalConfigSignature(baseConfig),
  ].join('|');
}

function buildTemplateCacheKey(strategy, days, options = {}, baseConfig = {}, startIndex = 100) {
  return [
    buildDatasetCacheKey(strategy, days, options),
    getSignalConfigSignature(baseConfig),
    startIndex,
  ].join('|');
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

function sliceDatasetForDays(klines, days, options = {}) {
  const now = resolveNow(options);
  const cutoff = now - (Number(days) * DAY_MS);
  return klines.filter((kline) => Number(kline.time) >= cutoff);
}

function findReusableDatasetEntry(strategy, days, options = {}) {
  const prefix = buildDatasetCachePrefix(strategy, options);
  const candidates = [];

  for (const entry of datasetCache.values()) {
    if (entry.prefix !== prefix) {
      continue;
    }
    if (entry.days < days) {
      continue;
    }
    candidates.push(entry);
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((left, right) => left.days - right.days);
  return candidates[0];
}

async function loadDataset(strategy, days, options = {}) {
  const cacheKey = buildDatasetCacheKey(strategy, days, options);
  if (datasetCache.has(cacheKey)) {
    return datasetCache.get(cacheKey).klines;
  }

  const reusableEntry = findReusableDatasetEntry(strategy, days, options);
  if (reusableEntry) {
    const derived = sliceDatasetForDays(reusableEntry.klines, days, options);
    datasetCache.set(cacheKey, {
      key: cacheKey,
      prefix: reusableEntry.prefix,
      days,
      klines: derived,
    });
    return derived;
  }

  const klines = await getKlines(strategy.symbol, strategy.interval, days, {
    source: options.source,
    legacyDir: options.legacyDir,
    dbPath: options.dbPath,
    allowFetch: options.allowFetch,
    maxAgeMs: options.maxAgeMs,
    silent: options.silent,
    now: resolveNow(options),
  });

  datasetCache.set(cacheKey, {
    key: cacheKey,
    prefix: buildDatasetCachePrefix(strategy, options),
    days,
    klines,
  });
  return klines;
}

async function getTrendBosContext(strategy, days, options = {}, baseConfig = {}) {
  const cacheKey = buildTrendBosContextCacheKey(strategy, days, options, baseConfig);
  if (!trendBosContextCache.has(cacheKey)) {
    const klines = await loadDataset(strategy, days, options);
    trendBosContextCache.set(cacheKey, buildTrendBosContext(klines, baseConfig));
  }
  return trendBosContextCache.get(cacheKey);
}

async function getSignalTemplates(strategy, days, options = {}, baseConfig = {}, startIndex = 100) {
  const cacheKey = buildTemplateCacheKey(strategy, days, options, baseConfig, startIndex);
  if (!templateCache.has(cacheKey)) {
    const klines = await loadDataset(strategy, days, options);
    const trendBosContext = await getTrendBosContext(strategy, days, options, baseConfig);
    const history = klines.slice(0, startIndex);
    const templates = new Array(klines.length).fill(null);
    const intervalKey = getIntervalKey(strategy);

    for (let index = startIndex; index < klines.length; index += 1) {
      history.push(klines[index]);
      const signal = generateSignalWithContext(history, intervalKey, baseConfig, trendBosContext, index);
      templates[index] = signal ? stripSignalTemplate(signal) : null;
    }

    templateCache.set(cacheKey, templates);
  }

  return templateCache.get(cacheKey);
}

function clearOptimizedCaches() {
  datasetCache.clear();
  trendBosContextCache.clear();
  templateCache.clear();
}

module.exports = {
  buildDatasetCacheKey,
  buildDatasetCachePrefix,
  buildTemplateCacheKey,
  clearOptimizedCaches,
  findReusableDatasetEntry,
  getIntervalKey,
  getSignalConfigSignature,
  getSignalTemplates,
  getTrendBosContext,
  loadDataset,
  resolveNow,
  sliceDatasetForDays,
};
