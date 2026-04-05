const test = require('node:test');
const assert = require('node:assert/strict');

const common = require('../market-data/common');
const compare = require('../strategy-version-compare');
const optimization = require('../optimization-compare');
const templateCache = require('../signal-template-cache.optimized');

test('market-data defaults to sqlite when no source is provided', () => {
  const previous = process.env.KLINE_DATA_SOURCE;
  delete process.env.KLINE_DATA_SOURCE;

  try {
    assert.equal(common.DEFAULT_SOURCE, 'sqlite');
    assert.equal(common.getSelectedSource({}), 'sqlite');
  } finally {
    if (previous == null) {
      delete process.env.KLINE_DATA_SOURCE;
    } else {
      process.env.KLINE_DATA_SOURCE = previous;
    }
  }
});

test('strategy-version-compare defaults to sqlite source', () => {
  const options = compare.parseArgs(['--mode', 'simple']);
  assert.equal(options.source, 'sqlite');
});

test('optimization-compare defaults to sqlite source', () => {
  const options = optimization.parseArgs(['--mode', 'simple']);
  assert.equal(options.source, 'sqlite');
});

test('signal template cache key follows sqlite default source', () => {
  const previous = process.env.KLINE_DATA_SOURCE;
  delete process.env.KLINE_DATA_SOURCE;

  try {
    const key = templateCache.buildDatasetCachePrefix(
      { symbol: 'BTCUSDT', interval: '1h' },
      { now: 1775356040626 }
    );
    assert.match(key, /^sqlite\|BTCUSDT\|1h\|/);
  } finally {
    if (previous == null) {
      delete process.env.KLINE_DATA_SOURCE;
    } else {
      process.env.KLINE_DATA_SOURCE = previous;
    }
  }
});
