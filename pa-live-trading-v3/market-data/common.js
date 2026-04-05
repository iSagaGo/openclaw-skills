const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..', '..', '..');
const DEFAULT_CACHE_DIR = path.join(ROOT_DIR, '.kline-cache');
const DEFAULT_DB_PATH = path.join(ROOT_DIR, 'market-data.sqlite');
const DEFAULT_SOURCE = 'sqlite';
const SUPPORTED_INTERVALS = new Set(['1h']);
const DEFAULT_FETCH_SYMBOLS = ['BTCUSDT', 'SOLUSDT'];
const SQLITE_ONLY_HINT = '主链路仅支持 sqlite；legacy-json 仅用于 import-legacy、verify-source、parity-check';

function ensureSupportedInterval(interval) {
  if (!SUPPORTED_INTERVALS.has(interval)) {
    throw new Error(`Unsupported interval for phase 1: ${interval}`);
  }
}

function intervalToMs(interval) {
  const map = {
    '1m': 60 * 1000,
    '3m': 3 * 60 * 1000,
    '5m': 5 * 60 * 1000,
    '15m': 15 * 60 * 1000,
    '30m': 30 * 60 * 1000,
    '1h': 60 * 60 * 1000,
    '2h': 2 * 60 * 60 * 1000,
    '4h': 4 * 60 * 60 * 1000,
    '6h': 6 * 60 * 60 * 1000,
    '8h': 8 * 60 * 60 * 1000,
    '12h': 12 * 60 * 60 * 1000,
    '1d': 24 * 60 * 60 * 1000,
    '1w': 7 * 24 * 60 * 60 * 1000,
  };
  return map[interval] || map['1h'];
}

function requiredBarCount(days, interval) {
  return Math.ceil((days * 24 * 60 * 60 * 1000) / intervalToMs(interval));
}

function normalizeKline(kline) {
  return {
    time: Number(kline.time),
    open: Number(kline.open),
    high: Number(kline.high),
    low: Number(kline.low),
    close: Number(kline.close),
    volume: Number(kline.volume),
    closeTime: Number(kline.closeTime),
    quoteVolume: Number(kline.quoteVolume),
    trades: Number(kline.trades),
    openTime: Number(kline.openTime || kline.time),
  };
}

function dedupeAndSortKlines(klines) {
  const byTime = new Map();
  for (const kline of klines) {
    const normalized = normalizeKline(kline);
    byTime.set(normalized.time, normalized);
  }
  return Array.from(byTime.values()).sort((left, right) => left.time - right.time);
}

function getSelectedSource(options = {}) {
  return options.source || process.env.KLINE_DATA_SOURCE || DEFAULT_SOURCE;
}

function assertSqliteOnlySource(options = {}, context = '主链路') {
  const source = getSelectedSource(options);
  if (source !== DEFAULT_SOURCE) {
    throw new Error(`[${context}] 不支持数据源 ${source}。${SQLITE_ONLY_HINT}`);
  }
  return DEFAULT_SOURCE;
}

function getLegacyCacheDir(options = {}) {
  return options.legacyDir || DEFAULT_CACHE_DIR;
}

function getDbPath(options = {}) {
  return options.dbPath || process.env.KLINE_DB_PATH || DEFAULT_DB_PATH;
}

function getCachePath(symbol, interval, days, cacheDir = DEFAULT_CACHE_DIR) {
  return path.join(cacheDir, `${symbol}_${interval}_${days}d.json`);
}

function summarizeKlines(klines, interval) {
  const bars = dedupeAndSortKlines(klines);
  if (bars.length === 0) {
    return {
      count: 0,
      firstOpenTime: null,
      lastOpenTime: null,
      gapCount: 0,
      gaps: [],
    };
  }

  const expectedDelta = intervalToMs(interval);
  const gaps = [];
  for (let index = 1; index < bars.length; index += 1) {
    const diff = bars[index].time - bars[index - 1].time;
    if (diff !== expectedDelta) {
      gaps.push({
        index,
        expected: expectedDelta,
        actual: diff,
        previousTime: bars[index - 1].time,
        currentTime: bars[index].time,
      });
    }
  }

  return {
    count: bars.length,
    firstOpenTime: bars[0].time,
    lastOpenTime: bars[bars.length - 1].time,
    gapCount: gaps.length,
    gaps,
  };
}

function compareKlineSets(left, right, interval) {
  const leftSummary = summarizeKlines(left, interval);
  const rightSummary = summarizeKlines(right, interval);
  return {
    matches: (
      leftSummary.count === rightSummary.count &&
      leftSummary.firstOpenTime === rightSummary.firstOpenTime &&
      leftSummary.lastOpenTime === rightSummary.lastOpenTime &&
      leftSummary.gapCount === rightSummary.gapCount
    ),
    left: leftSummary,
    right: rightSummary,
  };
}

module.exports = {
  DEFAULT_CACHE_DIR,
  DEFAULT_DB_PATH,
  DEFAULT_FETCH_SYMBOLS,
  DEFAULT_SOURCE,
  SQLITE_ONLY_HINT,
  SUPPORTED_INTERVALS,
  assertSqliteOnlySource,
  compareKlineSets,
  dedupeAndSortKlines,
  ensureSupportedInterval,
  getCachePath,
  getDbPath,
  getLegacyCacheDir,
  getSelectedSource,
  intervalToMs,
  normalizeKline,
  requiredBarCount,
  summarizeKlines,
};
