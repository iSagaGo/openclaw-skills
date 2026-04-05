const { DEFAULT_FETCH_SYMBOLS, assertSqliteOnlySource, getSelectedSource } = require('./common');
const { fetchAllKlines } = require('./http-client');
const { getKlinesFromLegacy, listLegacyEntries, updateLegacyCache } = require('./legacy-source');
const { getKlinesFromSqlite, importLegacyJson, listSqliteEntries, updateSqliteCache, verifySource } = require('./sqlite-source');

function getBackend(source) {
  if (source === 'sqlite') {
    return {
      getKlines: getKlinesFromSqlite,
      updateKlines: updateSqliteCache,
      listEntries: listSqliteEntries,
    };
  }

  if (source === 'legacy-json') {
    return {
      getKlines: getKlinesFromLegacy,
      updateKlines: updateLegacyCache,
      listEntries: listLegacyEntries,
    };
  }

  throw new Error(`Unsupported KLINE_DATA_SOURCE: ${source}`);
}

async function getKlines(symbol, interval, days, options = {}) {
  const source = getSelectedSource(options);
  return getBackend(source).getKlines(symbol, interval, days, options);
}

async function updateKlines(symbol, interval, days, options = {}) {
  const source = getSelectedSource(options);
  return getBackend(source).updateKlines(symbol, interval, days, options);
}

async function syncUniverse(symbols, intervals, days, options = {}) {
  const results = [];
  for (const symbol of symbols) {
    for (const interval of intervals) {
      const bars = await updateKlines(symbol, interval, days, options);
      results.push({ symbol, interval, days, bars: bars.length });
    }
  }
  return results;
}

async function listEntries(options = {}) {
  const source = getSelectedSource(options);
  return getBackend(source).listEntries(options);
}

function parseCliArgs(argv) {
  const args = [...argv];
  const options = {};

  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--source' && args[index + 1]) {
      options.source = args[index + 1];
      args.splice(index, 2);
      index -= 1;
    } else if (args[index] === '--db' && args[index + 1]) {
      options.dbPath = args[index + 1];
      args.splice(index, 2);
      index -= 1;
    } else if (args[index] === '--legacy-dir' && args[index + 1]) {
      options.legacyDir = args[index + 1];
      args.splice(index, 2);
      index -= 1;
    }
  }

  return { args, options };
}

async function runCli(argv = process.argv.slice(2)) {
  const { args, options } = parseCliArgs(argv);
  const command = args[0];

  if (command === 'fetch') {
    assertSqliteOnlySource(options, 'kline-cache fetch');
    const symbol = args[1] || 'BTCUSDT';
    const interval = args[2] || '1h';
    const days = parseInt(args[3] || '360', 10);
    const bars = await updateKlines(symbol, interval, days, options);
    console.log(`[kline-cache] synced ${symbol} ${interval} ${days}d => ${bars.length} bars`);
    return;
  }

  if (command === 'fetch-all') {
    assertSqliteOnlySource(options, 'kline-cache fetch-all');
    const interval = args[1] || '1h';
    const days = parseInt(args[2] || '360', 10);
    const results = await syncUniverse(DEFAULT_FETCH_SYMBOLS, [interval], days, options);
    for (const result of results) {
      console.log(`[kline-cache] synced ${result.symbol} ${result.interval} ${result.days}d => ${result.bars} bars`);
    }
    return;
  }

  if (command === 'import-legacy') {
    const result = await importLegacyJson(options);
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === 'verify-source') {
    const symbol = args[1] || 'BTCUSDT';
    const interval = args[2] || '1h';
    const days = parseInt(args[3] || '100', 10);
    const result = await verifySource(symbol, interval, days, {
      ...options,
      allowFetch: false,
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === 'list') {
    assertSqliteOnlySource(options, 'kline-cache list');
    const result = await listEntries(options);
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  console.log('Usage:');
  console.log('  node kline-cache.js fetch <symbol> <interval> <days>  # sqlite-only');
  console.log('  node kline-cache.js fetch-all [interval] [days]  # sqlite-only');
  console.log('  node kline-cache.js import-legacy [--db path] [--legacy-dir path]');
  console.log('  node kline-cache.js verify-source <symbol> <interval> <days> [--db path] [--legacy-dir path]');
  console.log('  node kline-cache.js list  # sqlite-only');
  console.log('');
  console.log('Fetch behavior:');
  console.log('  default data source: sqlite');
  console.log('  legacy-json is only kept for import-legacy / verify-source / parity-check');
  console.log('  refill mode default: race (direct + http://127.0.0.1:8800)');
  console.log('  if both refill paths fail, the error log will include both direct and proxy reasons');
  console.log('  optional: set KLINE_PROXY_MODE=direct-first|proxy-first|race');
  console.log('  optional: set KLINE_PROXY_URL=http://127.0.0.1:8800  # used by direct-first/proxy-first');
}

module.exports = {
  fetchAllKlines,
  getKlines,
  getKlinesFromCache: getKlines,
  importLegacyJson,
  listEntries,
  runCli,
  syncUniverse,
  updateCache: updateKlines,
  updateKlines,
  verifySource,
};
