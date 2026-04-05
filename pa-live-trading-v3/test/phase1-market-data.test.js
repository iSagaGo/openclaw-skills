const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { intervalToMs } = require('../market-data/common.js');
const marketData = require('../market-data/index.js');

function buildKlines(count, startTime, basePrice) {
  const step = intervalToMs('1h');
  const klines = [];
  for (let index = 0; index < count; index += 1) {
    const openTime = startTime + index * step;
    const open = basePrice + index;
    const close = open + 0.5;
    klines.push({
      time: openTime,
      open,
      high: close + 0.2,
      low: open - 0.2,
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

test('market-data can import legacy json into sqlite and read back identical bars', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'phase1-market-data-'));
  const legacyDir = path.join(tempRoot, '.kline-cache');
  const dbPath = path.join(tempRoot, 'market-data.sqlite');
  fs.mkdirSync(legacyDir, { recursive: true });

  const btcBars = buildKlines(5, Date.UTC(2026, 0, 1, 0, 0, 0), 100000);
  const solBars = buildKlines(7, Date.UTC(2026, 0, 1, 0, 0, 0), 200);

  fs.writeFileSync(path.join(legacyDir, 'BTCUSDT_1h_100d.json'), JSON.stringify(btcBars));
  fs.writeFileSync(path.join(legacyDir, 'SOLUSDT_1h_180d.json'), JSON.stringify(solBars));

  await marketData.importLegacyJson({ legacyDir, dbPath });

  const btcFromSqlite = await marketData.getKlines('BTCUSDT', '1h', 100, {
    source: 'sqlite',
    dbPath,
    allowFetch: false,
  });
  const btcFromLegacy = await marketData.getKlines('BTCUSDT', '1h', 100, {
    source: 'legacy-json',
    legacyDir,
    allowFetch: false,
  });

  assert.equal(btcFromSqlite.length, btcFromLegacy.length);
  assert.deepEqual(btcFromSqlite, btcFromLegacy);

  const verify = await marketData.verifySource('BTCUSDT', '1h', 100, { legacyDir, dbPath, allowFetch: false });
  assert.equal(verify.matches, true);
  assert.equal(verify.left.count, 5);
  assert.equal(verify.right.count, 5);
});
