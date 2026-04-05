const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3');

const { fetchKlines } = require('./http-client');
const { getKlinesFromLegacy, listLegacyEntries, readCacheFile } = require('./legacy-source');
const {
  compareKlineSets,
  dedupeAndSortKlines,
  ensureSupportedInterval,
  getDbPath,
  getLegacyCacheDir,
  intervalToMs,
  requiredBarCount,
} = require('./common');

const RETENTION_DAYS = 400;
const SCHEMA_VERSION = 'phase1-v2';

function openDatabase(dbPath) {
  return new Promise((resolve, reject) => {
    const database = new sqlite3.Database(dbPath, (error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(database);
    });
  });
}

function run(database, sql, params = []) {
  return new Promise((resolve, reject) => {
    database.run(sql, params, function onRun(error) {
      if (error) {
        reject(error);
        return;
      }
      resolve(this);
    });
  });
}

function get(database, sql, params = []) {
  return new Promise((resolve, reject) => {
    database.get(sql, params, (error, row) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(row || null);
    });
  });
}

function all(database, sql, params = []) {
  return new Promise((resolve, reject) => {
    database.all(sql, params, (error, rows) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(rows || []);
    });
  });
}

function exec(database, sql) {
  return new Promise((resolve, reject) => {
    database.exec(sql, (error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

function close(database) {
  return new Promise((resolve, reject) => {
    database.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

async function withDatabase(dbPath, callback) {
  const database = await openDatabase(dbPath);
  try {
    await initSchema(database);
    return await callback(database);
  } finally {
    await close(database);
  }
}

async function ensureColumn(database, tableName, columnName, columnDefinition) {
  const columns = await all(database, `PRAGMA table_info(${tableName})`);
  if (!columns.some((column) => column.name === columnName)) {
    await exec(database, `ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDefinition}`);
  }
}

async function initSchema(database) {
  await exec(database, `
    CREATE TABLE IF NOT EXISTS klines (
      symbol TEXT NOT NULL,
      interval TEXT NOT NULL,
      open_time INTEGER NOT NULL,
      open REAL NOT NULL,
      high REAL NOT NULL,
      low REAL NOT NULL,
      close REAL NOT NULL,
      volume REAL NOT NULL,
      close_time INTEGER NOT NULL,
      quote_volume REAL NOT NULL,
      trades INTEGER NOT NULL,
      PRIMARY KEY (symbol, interval, open_time)
    );

    CREATE TABLE IF NOT EXISTS market_sync_state (
      symbol TEXT NOT NULL,
      interval TEXT NOT NULL,
      window_days INTEGER NOT NULL,
      source TEXT NOT NULL DEFAULT 'unknown',
      first_open_time INTEGER,
      last_open_time INTEGER,
      row_count INTEGER NOT NULL DEFAULT 0,
      last_success_at INTEGER,
      updated_at INTEGER NOT NULL,
      snapshot_json TEXT,
      PRIMARY KEY (symbol, interval, window_days)
    );

    CREATE TABLE IF NOT EXISTS market_data_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_klines_symbol_interval_time
      ON klines(symbol, interval, open_time);
  `);

  await ensureColumn(database, 'market_sync_state', 'snapshot_json', 'TEXT');

  await run(
    database,
    `INSERT INTO market_data_meta (key, value, updated_at)
     VALUES ('schema_version', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [SCHEMA_VERSION, Date.now()],
  );
}

function rowToKline(row) {
  return {
    time: Number(row.open_time),
    open: Number(row.open),
    high: Number(row.high),
    low: Number(row.low),
    close: Number(row.close),
    volume: Number(row.volume),
    closeTime: Number(row.close_time),
    quoteVolume: Number(row.quote_volume),
    trades: Number(row.trades),
    openTime: Number(row.open_time),
  };
}

async function insertKlines(database, symbol, interval, klines) {
  const normalized = dedupeAndSortKlines(klines);
  if (normalized.length === 0) {
    return 0;
  }

  await exec(database, 'BEGIN TRANSACTION');
  try {
    for (const kline of normalized) {
      await run(
        database,
        `INSERT INTO klines (
          symbol, interval, open_time, open, high, low, close,
          volume, close_time, quote_volume, trades
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(symbol, interval, open_time) DO UPDATE SET
          open = excluded.open,
          high = excluded.high,
          low = excluded.low,
          close = excluded.close,
          volume = excluded.volume,
          close_time = excluded.close_time,
          quote_volume = excluded.quote_volume,
          trades = excluded.trades`,
        [
          symbol,
          interval,
          kline.time,
          kline.open,
          kline.high,
          kline.low,
          kline.close,
          kline.volume,
          kline.closeTime,
          kline.quoteVolume,
          kline.trades,
        ],
      );
    }
    await exec(database, 'COMMIT');
  } catch (error) {
    await exec(database, 'ROLLBACK');
    throw error;
  }

  return normalized.length;
}

async function pruneKlines(database, now = Date.now()) {
  const cutoff = now - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  await run(database, 'DELETE FROM klines WHERE open_time < ?', [cutoff]);
}

async function getSyncState(database, symbol, interval, days) {
  return get(
    database,
    `SELECT symbol, interval, window_days, source, first_open_time, last_open_time, row_count, last_success_at, updated_at, snapshot_json
     FROM market_sync_state
     WHERE symbol = ? AND interval = ? AND window_days = ?`,
    [symbol, interval, days],
  );
}

async function upsertSyncState(database, payload) {
  await run(
    database,
    `INSERT INTO market_sync_state (
       symbol, interval, window_days, source,
       first_open_time, last_open_time, row_count,
       last_success_at, updated_at, snapshot_json
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(symbol, interval, window_days) DO UPDATE SET
       source = excluded.source,
       first_open_time = excluded.first_open_time,
       last_open_time = excluded.last_open_time,
       row_count = excluded.row_count,
       last_success_at = excluded.last_success_at,
       updated_at = excluded.updated_at,
       snapshot_json = excluded.snapshot_json`,
    [
      payload.symbol,
      payload.interval,
      payload.days,
      payload.source,
      payload.firstOpenTime,
      payload.lastOpenTime,
      payload.rowCount,
      payload.lastSuccessAt,
      payload.updatedAt,
      payload.snapshotJson,
    ],
  );
}

async function loadKlinesByRange(database, symbol, interval, firstOpenTime, lastOpenTime) {
  const rows = await all(
    database,
    `SELECT symbol, interval, open_time, open, high, low, close, volume, close_time, quote_volume, trades
     FROM klines
     WHERE symbol = ? AND interval = ? AND open_time >= ? AND open_time <= ?
     ORDER BY open_time ASC`,
    [symbol, interval, firstOpenTime, lastOpenTime],
  );
  return rows.map(rowToKline);
}

async function loadKlinesByCutoff(database, symbol, interval, days, now = Date.now()) {
  const cutoff = now - days * 24 * 60 * 60 * 1000;
  const rows = await all(
    database,
    `SELECT symbol, interval, open_time, open, high, low, close, volume, close_time, quote_volume, trades
     FROM klines
     WHERE symbol = ? AND interval = ? AND open_time >= ?
     ORDER BY open_time ASC`,
    [symbol, interval, cutoff],
  );
  return rows.map(rowToKline);
}

function parseSnapshot(snapshotJson) {
  if (!snapshotJson) {
    return null;
  }
  try {
    const parsed = JSON.parse(snapshotJson);
    return dedupeAndSortKlines(parsed);
  } catch (error) {
    return null;
  }
}

async function readWindow(database, symbol, interval, days, options = {}) {
  const state = await getSyncState(database, symbol, interval, days);
  const snapshot = state ? parseSnapshot(state.snapshot_json) : null;
  if (snapshot && snapshot.length > 0) {
    return { state, bars: snapshot };
  }

  if (state && state.first_open_time != null && state.last_open_time != null) {
    const bars = await loadKlinesByRange(database, symbol, interval, state.first_open_time, state.last_open_time);
    return { state, bars: dedupeAndSortKlines(bars) };
  }

  const bars = await loadKlinesByCutoff(database, symbol, interval, days, options.now);
  return { state, bars: dedupeAndSortKlines(bars) };
}
async function loadFallbackSnapshot(database, symbol, interval, days, now = Date.now()) {
  const rows = await all(
    database,
    `SELECT symbol, interval, window_days, row_count, snapshot_json
     FROM market_sync_state
     WHERE symbol = ? AND interval = ? AND window_days >= ?
     ORDER BY row_count DESC, window_days DESC`,
    [symbol, interval, days],
  );

  const cutoff = now - days * 24 * 60 * 60 * 1000;
  for (const row of rows) {
    const snapshot = parseSnapshot(row.snapshot_json);
    if (!snapshot || snapshot.length === 0) {
      continue;
    }
    const filtered = snapshot.filter((kline) => kline.time >= cutoff);
    if (filtered.length > 0) {
      return filtered;
    }
  }

  return [];
}

async function updateSqliteCache(symbol, interval, days, options = {}) {
  ensureSupportedInterval(interval);
  const dbPath = getDbPath(options);
  const now = options.now || Date.now();
  const startTime = now - days * 24 * 60 * 60 * 1000;
  const intervalMs = intervalToMs(interval);

  return withDatabase(dbPath, async (database) => {
    const current = await readWindow(database, symbol, interval, days, { now });
    const existing = current.bars.filter((kline) => kline.time >= startTime);
    if (options.allowFetch === false) {
      return dedupeAndSortKlines(existing);
    }

    let cursor = existing.length > 0 ? existing[existing.length - 1].time : startTime;
    const endTime = now;
    let fetched = [];

    while (cursor < endTime) {
      const batchEnd = Math.min(cursor + 1500 * intervalMs, endTime);
      const chunk = await fetchKlines(symbol, interval, cursor, batchEnd);
      if (chunk.length === 0) {
        break;
      }
      fetched = fetched.concat(chunk);
      cursor = chunk[chunk.length - 1].time + intervalMs;
      if (cursor < endTime) {
        await new Promise((resolve) => setTimeout(resolve, options.batchDelayMs || 200));
      }
    }

    let merged = [];
    if (existing.length > 0 && fetched.length > 0) {
      const fetchedStart = fetched[0].time;
      merged = existing.filter((kline) => kline.time < fetchedStart).concat(fetched);
    } else if (existing.length > 0) {
      merged = existing;
    } else {
      merged = fetched;
    }

    merged = dedupeAndSortKlines(merged).filter((kline) => kline.time >= startTime);

    await insertKlines(database, symbol, interval, merged);
    await pruneKlines(database, now);
    await upsertSyncState(database, {
      symbol,
      interval,
      days,
      source: 'sqlite-sync',
      firstOpenTime: merged[0] ? merged[0].time : null,
      lastOpenTime: merged[merged.length - 1] ? merged[merged.length - 1].time : null,
      rowCount: merged.length,
      lastSuccessAt: now,
      updatedAt: now,
      snapshotJson: JSON.stringify(merged),
    });

    return merged;
  });
}

async function getKlinesFromSqlite(symbol, interval, days, options = {}) {
  ensureSupportedInterval(interval);
  const dbPath = getDbPath(options);
  const requiredCount = requiredBarCount(days, interval);
  const maxAgeMs = options.maxAgeMs || 24 * 60 * 60 * 1000;
  const allowFetch = options.allowFetch !== false;
  const now = options.now || Date.now();

  const current = await withDatabase(dbPath, async (database) => readWindow(database, symbol, interval, days, { now }));
  const isFresh = current.state ? (now - (current.state.last_success_at || 0) < maxAgeMs) : false;

  if (current.bars.length >= requiredCount * 0.95 && (isFresh || !allowFetch)) {
    return current.bars;
  }

  if (!allowFetch) {
    return current.bars;
  }

  try {
    return await updateSqliteCache(symbol, interval, days, options);
  } catch (error) {
    const fallback = await withDatabase(dbPath, async (database) => loadFallbackSnapshot(database, symbol, interval, days, now));
    if (fallback.length > 0) {
      return fallback;
    }
    if (current.bars.length >= requiredCount * 0.95) {
      return current.bars;
    }
    throw error;
  }
}

async function importLegacyJson(options = {}) {
  const legacyDir = getLegacyCacheDir(options);
  const dbPath = getDbPath(options);
  if (!fs.existsSync(legacyDir)) {
    return { importedFiles: 0, totalBars: 0, files: [] };
  }

  const files = listLegacyEntries({ legacyDir })
    .map((entry) => entry.fileName)
    .filter((fileName) => /^([A-Z0-9]+)_1h_(\d+)d\.json$/.test(fileName));

  const imported = [];

  await withDatabase(dbPath, async (database) => {
    for (const fileName of files) {
      const match = fileName.match(/^([A-Z0-9]+)_(1h)_(\d+)d\.json$/);
      if (!match) {
        continue;
      }

      const symbol = match[1];
      const interval = match[2];
      const days = parseInt(match[3], 10);
      const filePath = path.join(legacyDir, fileName);
      const stat = fs.statSync(filePath);
      const bars = dedupeAndSortKlines(readCacheFile(filePath));

      await insertKlines(database, symbol, interval, bars);
      await upsertSyncState(database, {
        symbol,
        interval,
        days,
        source: 'legacy-import',
        firstOpenTime: bars[0] ? bars[0].time : null,
        lastOpenTime: bars[bars.length - 1] ? bars[bars.length - 1].time : null,
        rowCount: bars.length,
        lastSuccessAt: Math.floor(stat.mtimeMs),
        updatedAt: Date.now(),
        snapshotJson: JSON.stringify(bars),
      });

      imported.push({ fileName, symbol, interval, days, bars: bars.length });
    }

    await pruneKlines(database, options.now || Date.now());
  });

  return {
    importedFiles: imported.length,
    totalBars: imported.reduce((sum, entry) => sum + entry.bars, 0),
    files: imported,
  };
}

function compareNumbers(left, right, epsilon) {
  return Math.abs(Number(left) - Number(right)) <= epsilon;
}

function findFirstDifference(left, right) {
  const count = Math.min(left.length, right.length);
  for (let index = 0; index < count; index += 1) {
    const leftBar = left[index];
    const rightBar = right[index];
    if (
      leftBar.time !== rightBar.time ||
      !compareNumbers(leftBar.open, rightBar.open, 1e-12) ||
      !compareNumbers(leftBar.high, rightBar.high, 1e-12) ||
      !compareNumbers(leftBar.low, rightBar.low, 1e-12) ||
      !compareNumbers(leftBar.close, rightBar.close, 1e-12) ||
      !compareNumbers(leftBar.volume, rightBar.volume, 1e-12) ||
      leftBar.closeTime !== rightBar.closeTime ||
      !compareNumbers(leftBar.quoteVolume, rightBar.quoteVolume, 1e-9) ||
      leftBar.trades !== rightBar.trades
    ) {
      return { index, left: leftBar, right: rightBar };
    }
  }

  if (left.length !== right.length) {
    return {
      index: count,
      left: left[count] || null,
      right: right[count] || null,
    };
  }

  return null;
}

async function verifySource(symbol, interval, days, options = {}) {
  const legacy = await getKlinesFromLegacy(symbol, interval, days, {
    legacyDir: getLegacyCacheDir(options),
    allowFetch: options.allowFetch,
    maxAgeMs: options.maxAgeMs,
    now: options.now,
    silent: true,
  });
  const sqlite = await getKlinesFromSqlite(symbol, interval, days, {
    dbPath: getDbPath(options),
    allowFetch: options.allowFetch,
    maxAgeMs: options.maxAgeMs,
    now: options.now,
  });

  const summary = compareKlineSets(legacy, sqlite, interval);
  const firstDifference = findFirstDifference(legacy, sqlite);
  return {
    ...summary,
    symbol,
    interval,
    days,
    firstDifference,
    exactMatch: firstDifference === null,
  };
}

async function listSqliteEntries(options = {}) {
  const dbPath = getDbPath(options);
  return withDatabase(dbPath, async (database) => {
    const rows = await all(
      database,
      `SELECT symbol, interval, window_days, source, first_open_time, last_open_time, row_count, last_success_at, updated_at
       FROM market_sync_state
       ORDER BY symbol ASC, interval ASC, window_days ASC`,
      [],
    );
    return rows.map((row) => ({
      symbol: row.symbol,
      interval: row.interval,
      days: row.window_days,
      source: row.source,
      firstOpenTime: row.first_open_time,
      lastOpenTime: row.last_open_time,
      rowCount: row.row_count,
      lastSuccessAt: row.last_success_at,
      updatedAt: row.updated_at,
    }));
  });
}

module.exports = {
  RETENTION_DAYS,
  SCHEMA_VERSION,
  getKlinesFromSqlite,
  importLegacyJson,
  initSchema,
  listSqliteEntries,
  updateSqliteCache,
  verifySource,
  withDatabase,
};
