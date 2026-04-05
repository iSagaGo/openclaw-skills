const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const marketData = require('../market-data/index.js');

const rootCacheDir = path.resolve(__dirname, '..', '..', '..', '.kline-cache');
const requiredFiles = [
  'BTCUSDT_1h_100d.json',
  'BTCUSDT_1h_180d.json',
  'SOLUSDT_1h_100d.json',
  'SOLUSDT_1h_180d.json',
];

function hasRequiredFiles() {
  return requiredFiles.every((fileName) => fs.existsSync(path.join(rootCacheDir, fileName)));
}

test('real cache import preserves exact BTC/SOL 100d and 180d snapshots', async (t) => {
  if (!hasRequiredFiles()) {
    t.skip('Required project cache fixtures are missing');
    return;
  }

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'phase1-real-cache-'));
  const dbPath = path.join(tempRoot, 'market-data.sqlite');

  const importResult = await marketData.importLegacyJson({
    legacyDir: rootCacheDir,
    dbPath,
  });

  assert.ok(importResult.importedFiles >= 4);

  const cases = [
    ['BTCUSDT', 100],
    ['BTCUSDT', 180],
    ['SOLUSDT', 100],
    ['SOLUSDT', 180],
  ];

  for (const [symbol, days] of cases) {
    const result = await marketData.verifySource(symbol, '1h', days, {
      legacyDir: rootCacheDir,
      dbPath,
      allowFetch: false,
    });

    assert.equal(result.matches, true, `${symbol} ${days}d summary should match`);
    assert.equal(result.exactMatch, true, `${symbol} ${days}d exact snapshot should match`);
    assert.equal(result.firstDifference, null, `${symbol} ${days}d should not have a first difference`);
  }
});