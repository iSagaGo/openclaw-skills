const { getKlines } = require('./market-data');
const { getSelectedSource } = require('./market-data/common');
const { processBar } = require('./trading-engine');
const simulationConfig = require('./config-simulation');

const klineCache = new Map();

function getDefaultStrategies(options = {}) {
  if (Array.isArray(options.strategies) && options.strategies.length > 0) {
    return options.strategies;
  }

  const strategies = [];
  if (!options.btcOnly) {
    strategies.push({ symbol: 'SOLUSDT', interval: '1h', name: 'SOL 1h' });
  }
  if (!options.solOnly) {
    strategies.push({ symbol: 'BTCUSDT', interval: '1h', name: 'BTC 1h' });
  }
  return strategies;
}

function buildReplayConfig(baseConfig, rrRatio, leverage, takerFee, initialBalance) {
  return {
    riskWithBOS: baseConfig.riskWithBOS,
    riskWithoutBOS: baseConfig.riskWithoutBOS,
    riskSOL: baseConfig.riskWithoutBOS,
    rapidMoveThreshold: baseConfig.rapidMoveThreshold,
    historicalLookback: baseConfig.historicalLookback,
    touchTolerance: baseConfig.touchTolerance,
    bosLookback: baseConfig.bosLookback,
    minBreakAmount: baseConfig.minBreakAmount,
    requireCloseConfirm: baseConfig.requireCloseConfirm,
    slBuffer: baseConfig.slBuffer,
    takerFee,
    leverage,
    rrRatio,
    initialBalance,
  };
}

async function loadKlinesMap(strategies, days, options = {}) {
  const klinesMap = {};
  let minLen = Infinity;

  for (const strategy of strategies) {
    const cacheKey = [
      getSelectedSource(options),
      strategy.symbol,
      strategy.interval,
      days,
      options.legacyDir || '',
      options.dbPath || '',
      options.allowFetch === false ? 'no-fetch' : 'fetch',
    ].join('|');

    if (!klineCache.has(cacheKey)) {
      const klines = await getKlines(strategy.symbol, strategy.interval, days, {
        source: options.source,
        legacyDir: options.legacyDir,
        dbPath: options.dbPath,
        allowFetch: options.allowFetch,
        maxAgeMs: options.maxAgeMs,
        silent: options.silent,
      });
      klineCache.set(cacheKey, klines);
    }

    const klines = klineCache.get(cacheKey);
    klinesMap[strategy.symbol] = klines;
    minLen = Math.min(minLen, klines.length);
  }

  return { klinesMap, minLen: Number.isFinite(minLen) ? minLen : 0 };
}

function createStats(strategies) {
  const stats = {
    totalTrades: 0,
    wins: 0,
    losses: 0,
    bySymbol: {},
  };

  for (const strategy of strategies) {
    stats.bySymbol[strategy.symbol] = {
      trades: 0,
      wins: 0,
      losses: 0,
      pnl: 0,
    };
  }

  return stats;
}

function calcTakeProfit(position, rrRatio) {
  if (!position) {
    return null;
  }
  if (position.direction === 'long') {
    return position.entry + (position.entry * position.priceRisk * rrRatio);
  }
  return position.entry - (position.entry * position.priceRisk * rrRatio);
}

function calcDrawdown(trades, initialBalance = 100) {
  let peak = initialBalance;
  let maxDD = 0;
  let maxDDFrom = initialBalance;
  let maxDDTo = initialBalance;
  let maxConsLoss = 0;
  let currentConsLoss = 0;

  for (const trade of trades) {
    if (trade.balance > peak) {
      peak = trade.balance;
    }

    const drawdown = peak > 0 ? ((peak - trade.balance) / peak) * 100 : 0;
    if (drawdown > maxDD) {
      maxDD = drawdown;
      maxDDFrom = peak;
      maxDDTo = trade.balance;
    }

    if (trade.pnl > 0) {
      currentConsLoss = 0;
    } else {
      currentConsLoss += 1;
      if (currentConsLoss > maxConsLoss) {
        maxConsLoss = currentConsLoss;
      }
    }
  }

  return { maxDD, maxDDFrom, maxDDTo, maxConsLoss, peak };
}

async function runReplay(options = {}) {
  const strategies = getDefaultStrategies(options);
  const days = options.days || 180;
  const baseConfig = options.baseConfig || simulationConfig;
  const rrRatio = options.rrRatio != null ? options.rrRatio : (baseConfig.rrRatio || 1.3);
  const leverage = options.leverage != null ? options.leverage : (baseConfig.leverage || 5);
  const takerFee = options.takerFee != null ? options.takerFee : (baseConfig.takerFee || 0.0005);
  const initialBalance = options.initialBalance != null ? options.initialBalance : (baseConfig.initialBalance || 100);
  const startIndex = options.startIndex != null ? options.startIndex : 100;

  const { klinesMap, minLen } = await loadKlinesMap(strategies, days, options);
  const config = buildReplayConfig(baseConfig, rrRatio, leverage, takerFee, initialBalance);
  const positions = {};
  const trades = [];
  const stats = createStats(strategies);
  const histories = {};
  for (const strategy of strategies) {
    histories[strategy.symbol] = klinesMap[strategy.symbol].slice(0, startIndex);
  }
  let balance = initialBalance;
  let peakProfitPct = 0;

  for (let index = startIndex; index < minLen; index += 1) {
    const currentProfitPct = ((balance - initialBalance) / initialBalance) * 100;
    if (currentProfitPct > peakProfitPct) {
      peakProfitPct = currentProfitPct;
    }
    config.peakProfitPct = peakProfitPct;

    for (const strategy of strategies) {
      const symbol = strategy.symbol;
      histories[symbol].push(klinesMap[symbol][index]);
      const klines = histories[symbol];
      const result = processBar({
        symbol,
        klines,
        positions,
        balance,
        config,
        currentIdx: index,
      });

      if (result.action === 'exit') {
        const details = result.data;
        const takeProfit = calcTakeProfit(details.position, rrRatio);
        balance += details.profit;
        stats.totalTrades += 1;
        stats.bySymbol[symbol].trades += 1;
        if (details.pnl > 0) {
          stats.wins += 1;
          stats.bySymbol[symbol].wins += 1;
        } else {
          stats.losses += 1;
          stats.bySymbol[symbol].losses += 1;
        }
        stats.bySymbol[symbol].pnl += details.profit;

        trades.push({
          tradeIndex: trades.length + 1,
          symbol,
          direction: details.position.direction,
          entryTime: details.position.entryTime || null,
          exitTime: details.exitTime,
          entry: details.position.entry,
          stopLoss: details.position.stopLoss,
          takeProfit,
          exitPrice: details.exitPrice,
          exitReason: details.exitReason,
          fee: details.fee,
          pnl: details.pnl,
          profit: details.profit,
          balance,
          hasBOS: Boolean(details.position.hasBOS),
          allocation: details.position.allocation,
          riskPerTrade: details.position.riskPerTrade,
          priceRisk: details.position.priceRisk,
        });

        delete positions[symbol];
      } else if (result.action === 'entry') {
        const details = result.data;
        positions[symbol] = {
          ...details.signal,
          symbol,
          allocation: details.allocation,
          entryIdx: details.entryIdx,
          entryTime: details.entryTime,
        };
      }
    }
  }

  return {
    balance,
    trades,
    stats,
    minLen,
    strategies,
    initialBalance,
    leverage,
    takerFee,
    rrRatio,
    klinesMap,
  };
}

module.exports = {
  calcDrawdown,
  getDefaultStrategies,
  loadKlinesMap,
  runReplay,
};