const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const httpClientPath = require.resolve('../market-data/http-client');
const sqliteSourcePath = require.resolve('../market-data/sqlite-source');
const httpClient = require(httpClientPath);
const { intervalToMs } = require('../market-data/common');

function buildKlines(count, now, days, basePrice) {
  const step = intervalToMs('1h');
  const startTime = now - (days * 24 * step) + step;
  const klines = [];

  for (let index = 0; index < count; index += 1) {
    const openTime = startTime + (index * step);
    const open = basePrice + index;
    const close = open + 1;
    klines.push({
      time: openTime,
      open,
      high: close + 0.5,
      low: open - 0.5,
      close,
      volume: 100 + index,
      closeTime: openTime + step - 1,
      quoteVolume: (100 + index) * close,
      trades: 10 + index,
      openTime,
    });
  }

  return klines;
}

test('sqlite updateKlines respects allowFetch=false when cached bars already exist', async () => {
  const originalFetchKlines = httpClient.fetchKlines;
  httpClient.fetchKlines = async () => {
    throw new Error('fetchKlines should not be called when allowFetch=false');
  };
  delete require.cache[sqliteSourcePath];
  const sqliteSource = require('../market-data/sqlite-source');

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stage3-sqlite-update-'));
  const legacyDir = path.join(tempRoot, '.kline-cache');
  const dbPath = path.join(tempRoot, 'market-data.sqlite');
  const now = Date.UTC(2026, 3, 5, 2, 0, 0);
  fs.mkdirSync(legacyDir, { recursive: true });

  const bars = buildKlines(12, now, 100, 100000);
  fs.writeFileSync(path.join(legacyDir, 'BTCUSDT_1h_100d.json'), JSON.stringify(bars));

  try {
    await sqliteSource.importLegacyJson({ legacyDir, dbPath, now });
    const updated = await sqliteSource.updateSqliteCache('BTCUSDT', '1h', 100, {
      dbPath,
      allowFetch: false,
      now,
    });

    assert.equal(updated.length, bars.length);
    assert.deepEqual(updated, bars);
  } finally {
    httpClient.fetchKlines = originalFetchKlines;
    delete require.cache[sqliteSourcePath];
  }
});
