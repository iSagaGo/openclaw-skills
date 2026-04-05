const fs = require('fs');
const path = require('path');

const { fetchAllKlines, fetchKlines } = require('./http-client');
const {
  dedupeAndSortKlines,
  ensureSupportedInterval,
  getCachePath,
  getLegacyCacheDir,
  intervalToMs,
  requiredBarCount,
} = require('./common');

const DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function ensureLegacyDir(legacyDir) {
  if (!fs.existsSync(legacyDir)) {
    fs.mkdirSync(legacyDir, { recursive: true });
  }
}

function readCacheFile(cachePath) {
  if (!fs.existsSync(cachePath)) {
    return [];
  }
  return dedupeAndSortKlines(JSON.parse(fs.readFileSync(cachePath, 'utf8')));
}

function writeCacheFile(cachePath, klines) {
  const tempPath = `${cachePath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(dedupeAndSortKlines(klines)));
  fs.renameSync(tempPath, cachePath);
}

function isCacheValid(cachePath, maxAgeMs = DEFAULT_MAX_AGE_MS) {
  if (!fs.existsSync(cachePath)) {
    return false;
  }
  const stat = fs.statSync(cachePath);
  return Date.now() - stat.mtimeMs < maxAgeMs;
}

function findBestFallback(symbol, interval, days, legacyDir, now = Date.now()) {
  if (!fs.existsSync(legacyDir)) {
    return [];
  }

  const files = fs.readdirSync(legacyDir);
  const pattern = new RegExp(`^${symbol}_${interval}_(\\d+)d\\.json$`);
  let best = [];

  for (const fileName of files) {
    const match = fileName.match(pattern);
    if (!match || parseInt(match[1], 10) < days) {
      continue;
    }

    try {
      const klines = readCacheFile(path.join(legacyDir, fileName));
      if (klines.length > best.length) {
        best = klines;
      }
    } catch (error) {
      // ignore broken fallback files
    }
  }

  if (best.length === 0) {
    return [];
  }

  const cutoff = now - days * 24 * 60 * 60 * 1000;
  return best.filter((kline) => kline.time >= cutoff);
}

async function getKlinesFromLegacy(symbol, interval, days, options = {}) {
  ensureSupportedInterval(interval);
  const legacyDir = getLegacyCacheDir(options);
  ensureLegacyDir(legacyDir);

  const cachePath = getCachePath(symbol, interval, days, legacyDir);
  const requiredCount = requiredBarCount(days, interval);
  const allowFetch = options.allowFetch !== false;
  const maxAgeMs = options.maxAgeMs || DEFAULT_MAX_AGE_MS;
  const logger = options.logger || console;

  if (fs.existsSync(cachePath)) {
    const data = readCacheFile(cachePath);
    if (isCacheValid(cachePath, maxAgeMs) && data.length >= requiredCount * 0.95) {
      if (!options.silent) {
        logger.log(`[kline-cache] loaded from legacy cache ${symbol} ${interval} ${days}d (${data.length} bars)`);
      }
      return data;
    }

    if (!allowFetch) {
      return data;
    }

    try {
      const updated = await updateLegacyCache(symbol, interval, days, options);
      if (updated.length >= requiredCount * 0.95) {
        return updated;
      }
    } catch (error) {
      if (!options.silent) {
        logger.warn(`[kline-cache] legacy incremental update failed for ${symbol} ${interval} ${days}d: ${error.message}`);
      }
    }
  }

  if (!allowFetch) {
    return findBestFallback(symbol, interval, days, legacyDir, options.now);
  }

  try {
    const fetched = await fetchAllKlines(symbol, interval, days, options);
    writeCacheFile(cachePath, fetched);
    return fetched;
  } catch (error) {
    const fallback = findBestFallback(symbol, interval, days, legacyDir, options.now);
    if (fallback.length > 0) {
      if (!options.silent) {
        logger.warn(`[kline-cache] fetch failed, using fallback cache for ${symbol} ${interval} ${days}d`);
      }
      return fallback;
    }
    throw error;
  }
}

async function updateLegacyCache(symbol, interval, days, options = {}) {
  ensureSupportedInterval(interval);
  const legacyDir = getLegacyCacheDir(options);
  ensureLegacyDir(legacyDir);

  const cachePath = getCachePath(symbol, interval, days, legacyDir);
  const intervalMs = intervalToMs(interval);
  const now = options.now || Date.now();
  const startTime = now - days * 24 * 60 * 60 * 1000;
  const logger = options.logger || console;

  let existingKlines = [];
  let fetchStart = startTime;

  if (fs.existsSync(cachePath)) {
    existingKlines = readCacheFile(cachePath).filter((kline) => kline.time >= startTime);
    if (existingKlines.length > 0) {
      fetchStart = existingKlines[existingKlines.length - 1].time;
      if (!options.silent) {
        logger.log(`[kline-cache] incremental legacy update ${symbol} ${interval} ${days}d from ${new Date(fetchStart).toISOString()}`);
      }
    }
  }

  const endTime = now;
  let cursor = fetchStart;
  let batch = 0;
  let newKlines = [];

  while (cursor < endTime) {
    batch += 1;
    const batchEnd = Math.min(cursor + 1500 * intervalMs, endTime);
    const fetched = await fetchKlines(symbol, interval, cursor, batchEnd);
    if (fetched.length === 0) {
      break;
    }

    newKlines = newKlines.concat(fetched);
    cursor = fetched[fetched.length - 1].time + intervalMs;

    if (!options.silent && (batch > 1 || existingKlines.length === 0)) {
      logger.log(`[kline-cache] batch ${batch}: +${fetched.length} new bars for ${symbol} ${interval}`);
    }

    if (cursor < endTime) {
      await new Promise((resolve) => setTimeout(resolve, options.batchDelayMs || 200));
    }
  }

  let merged = [];
  if (existingKlines.length > 0 && newKlines.length > 0) {
    const newStart = newKlines[0].time;
    const kept = existingKlines.filter((kline) => kline.time < newStart);
    merged = kept.concat(newKlines);
  } else if (existingKlines.length > 0) {
    merged = existingKlines;
  } else {
    merged = newKlines;
  }

  merged = dedupeAndSortKlines(merged).filter((kline) => kline.time >= startTime);
  writeCacheFile(cachePath, merged);
  return merged;
}

function listLegacyEntries(options = {}) {
  const legacyDir = getLegacyCacheDir(options);
  if (!fs.existsSync(legacyDir)) {
    return [];
  }

  return fs.readdirSync(legacyDir)
    .filter((fileName) => fileName.endsWith('.json'))
    .map((fileName) => {
      const filePath = path.join(legacyDir, fileName);
      const stat = fs.statSync(filePath);
      const bars = readCacheFile(filePath).length;
      return {
        fileName,
        bars,
        updatedAt: stat.mtimeMs,
        ageHours: (Date.now() - stat.mtimeMs) / (60 * 60 * 1000),
      };
    })
    .sort((left, right) => left.fileName.localeCompare(right.fileName));
}

module.exports = {
  DEFAULT_MAX_AGE_MS,
  findBestFallback,
  getKlinesFromLegacy,
  isCacheValid,
  listLegacyEntries,
  readCacheFile,
  updateLegacyCache,
  writeCacheFile,
};
