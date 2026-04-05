const { getKlines } = require('./market-data');
const { getSelectedSource } = require('./market-data/common');
const { calculatePnL, checkExit } = require('./trading-engine');
const simulationConfig = require('./config-simulation');
const { getDefaultStrategies } = require('./strategy-replay');
const { generateSignal } = require('./trading-functions.round3.baseline');

const klineCache = new Map();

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

function processBarWithBaselineSignal(params) {
  const { symbol, klines, positions, balance, config, currentIdx } = params;
  const currentKline = klines[klines.length - 1];
  const position = positions[symbol];
  const rrRatio = config.rrRatio || 1.0;
  const leverage = config.leverage || 5;
  const takerFee = config.takerFee || 0.0005;

  if (position) {
    if (position.manualOnly) {
      return { action: 'none' };
    }

    if (currentIdx !== undefined && currentIdx <= position.entryIdx) {
      return { action: 'none' };
    }

    const { exitPrice, exitReason } = checkExit(position, currentKline, rrRatio);
    if (exitPrice) {
      const { pnl, profit, totalFee } = calculatePnL(position, exitPrice, balance, leverage, takerFee);
      return {
        action: 'exit',
        data: {
          symbol,
          position,
          exitPrice,
          exitReason,
          pnl,
          profit,
          fee: totalFee,
          exitTime: currentKline.time,
        },
      };
    }

    return { action: 'none' };
  }

  let usedAllocation = 0;
  for (const key in positions) {
    const allocation = positions[key].allocation;
    usedAllocation += (typeof allocation === 'number' && !Number.isNaN(allocation)) ? allocation : 1.0;
  }
  const remainingAllocation = 1.0 - usedAllocation;
  if (remainingAllocation < 0.01) {
    return { action: 'none' };
  }

  const intervalKey = symbol === 'SOLUSDT' ? 'sol_1h' : `${symbol.replace('USDT', '').toLowerCase()}_1h`;
  const initialBalance = config.initialBalance || 100;
  const profitPct = ((balance - initialBalance) / initialBalance) * 100;
  const minRisk = profitPct >= 50 ? 0.10 : 0.05;
  const baseRisk = Math.max(minRisk, Math.min(0.10, 0.05 + Math.floor(profitPct / 10) * 0.01));
  const dynamicConfig = {
    ...config,
    riskSOL: baseRisk,
    riskWithoutBOS: baseRisk,
    riskWithBOS: Math.min(baseRisk * 2, 0.20),
  };

  const signal = generateSignal(klines, intervalKey, dynamicConfig);
  if (!signal) {
    return { action: 'none' };
  }

  if (!signal.entry || signal.entry <= 0 ||
      !signal.stopLoss || signal.stopLoss <= 0 ||
      !signal.priceRisk || signal.priceRisk <= 0 || signal.priceRisk > 0.15 ||
      !signal.riskPerTrade || signal.riskPerTrade <= 0 || signal.riskPerTrade > 0.25) {
    return { action: 'none' };
  }
  if (signal.direction === 'long' && signal.stopLoss >= signal.entry) {
    return { action: 'none' };
  }
  if (signal.direction === 'short' && signal.stopLoss <= signal.entry) {
    return { action: 'none' };
  }

  return {
    action: 'entry',
    data: {
      symbol,
      signal,
      allocation: remainingAllocation,
      entryIdx: currentIdx,
      entryTime: currentKline.time,
    },
  };
}

async function runRound3BaselineReplay(options = {}) {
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
      const result = processBarWithBaselineSignal({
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
  runRound3BaselineReplay,
};
