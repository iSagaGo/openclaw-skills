const simulationConfig = require('./config-simulation');
const { checkExit, calculatePnL } = require('./trading-engine');
const { getDefaultStrategies, calcDrawdown } = require('./strategy-replay');
const { getSignalTemplates, loadDataset } = require('./signal-template-cache.optimized');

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

function calcTakeProfit(position, rrRatio) {
  if (!position) {
    return null;
  }
  if (position.direction === 'long') {
    return position.entry + (position.entry * position.priceRisk * rrRatio);
  }
  return position.entry - (position.entry * position.priceRisk * rrRatio);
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

function buildDynamicRiskConfig(baseConfig, balance, peakProfitPct) {
  const initialBalance = baseConfig.initialBalance || 100;
  const profitPct = ((balance - initialBalance) / initialBalance) * 100;
  const minRisk = profitPct >= 50 ? 0.10 : 0.05;
  const baseRisk = Math.max(minRisk, Math.min(0.10, 0.05 + Math.floor(profitPct / 10) * 0.01));
  return {
    ...baseConfig,
    peakProfitPct,
    riskSOL: baseRisk,
    riskWithoutBOS: baseRisk,
    riskWithBOS: Math.min(baseRisk * 2, 0.20),
  };
}

function validateTemplateSignal(signal) {
  if (!signal.entry || signal.entry <= 0) {
    return false;
  }
  if (!signal.stopLoss || signal.stopLoss <= 0) {
    return false;
  }
  if (!signal.priceRisk || signal.priceRisk <= 0 || signal.priceRisk > 0.15) {
    return false;
  }
  if (!signal.riskPerTrade || signal.riskPerTrade <= 0 || signal.riskPerTrade > 0.25) {
    return false;
  }
  if (signal.direction === 'long' && signal.stopLoss >= signal.entry) {
    return false;
  }
  if (signal.direction === 'short' && signal.stopLoss <= signal.entry) {
    return false;
  }
  return true;
}

function processBarOptimized(params) {
  const {
    symbol,
    currentKline,
    signalTemplate,
    positions,
    balance,
    config,
    currentIdx,
  } = params;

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

  if (!signalTemplate) {
    return { action: 'none' };
  }

  const dynamicConfig = buildDynamicRiskConfig(config, balance, config.peakProfitPct || 0);
  const riskPerTrade = signalTemplate.hasBOS ? dynamicConfig.riskWithBOS : dynamicConfig.riskWithoutBOS;
  const signal = {
    ...signalTemplate,
    riskPerTrade,
    takeProfit: calcTakeProfit({
      direction: signalTemplate.direction,
      entry: signalTemplate.entry,
      priceRisk: signalTemplate.priceRisk,
    }, rrRatio),
  };

  if (!validateTemplateSignal(signal)) {
    return { action: 'none' };
  }

  return {
    action: 'entry',
    data: {
      symbol,
      signal,
      allocation: remainingAllocation,
      entryIdx: currentIdx,
      entryTime: signal.entryTime,
    },
  };
}

async function loadReplayArtifacts(strategies, days, options = {}, baseConfig = {}, startIndex = 100) {
  const klinesMap = {};
  const templateMap = {};
  let minLen = Infinity;

  for (const strategy of strategies) {
    const klines = await loadDataset(strategy, days, options);
    const templates = await getSignalTemplates(strategy, days, options, baseConfig, startIndex);
    klinesMap[strategy.symbol] = klines;
    templateMap[strategy.symbol] = templates;
    minLen = Math.min(minLen, klines.length, templates.length);
  }

  return {
    klinesMap,
    templateMap,
    minLen: Number.isFinite(minLen) ? minLen : 0,
  };
}

async function runReplayOptimized(options = {}) {
  const strategies = getDefaultStrategies(options);
  const days = options.days || 180;
  const baseConfig = options.baseConfig || simulationConfig;
  const rrRatio = options.rrRatio != null ? options.rrRatio : (baseConfig.rrRatio || 1.3);
  const leverage = options.leverage != null ? options.leverage : (baseConfig.leverage || 5);
  const takerFee = options.takerFee != null ? options.takerFee : (baseConfig.takerFee || 0.0005);
  const initialBalance = options.initialBalance != null ? options.initialBalance : (baseConfig.initialBalance || 100);
  const startIndex = options.startIndex != null ? options.startIndex : 100;

  const { klinesMap, templateMap, minLen } = await loadReplayArtifacts(strategies, days, options, baseConfig, startIndex);
  const config = buildReplayConfig(baseConfig, rrRatio, leverage, takerFee, initialBalance);
  const positions = {};
  const trades = [];
  const stats = createStats(strategies);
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
      const currentKline = klinesMap[symbol][index];
      const signalTemplate = templateMap[symbol][index];
      const result = processBarOptimized({
        symbol,
        currentKline,
        signalTemplate,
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
  loadReplayArtifacts,
  processBarOptimized,
  runReplayOptimized,
};