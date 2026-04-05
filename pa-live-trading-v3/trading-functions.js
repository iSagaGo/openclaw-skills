function mergeConsolidationZones(zones) {
  const merged = [];

  for (let zoneIndex = 0; zoneIndex < zones.length; zoneIndex += 1) {
    const zone = zones[zoneIndex];
    let existingIndex = -1;

    for (let mergedIndex = 0; mergedIndex < merged.length; mergedIndex += 1) {
      const existing = merged[mergedIndex];
      if (
        Math.abs(existing.mid - zone.mid) / existing.mid < 0.02 &&
        Math.abs(existing.index - zone.index) < 20
      ) {
        existingIndex = mergedIndex;
        break;
      }
    }

    if (existingIndex === -1) {
      merged.push(zone);
    } else if (zone.klinesCount > merged[existingIndex].klinesCount) {
      merged[existingIndex] = zone;
    }
  }

  return merged;
}

function findConsolidationZonesOptimized(klines, lookback = 40, minKlines = 5) {
  const zones = [];

  for (let endIndex = lookback; endIndex < klines.length; endIndex += 1) {
    const startIndex = endIndex - lookback;
    let windowHigh = -Infinity;
    let windowLow = Infinity;

    for (let index = startIndex; index < endIndex; index += 1) {
      const kline = klines[index];
      if (kline.high > windowHigh) {
        windowHigh = kline.high;
      }
      if (kline.low < windowLow) {
        windowLow = kline.low;
      }
    }

    const mid = (windowHigh + windowLow) / 2;

    for (let rangePercent = 0.01; rangePercent <= 0.05; rangePercent += 0.005) {
      const targetRange = mid * rangePercent;
      let klinesInRange = 0;
      let rangeHigh = 0;
      let rangeLow = Infinity;

      for (let index = startIndex; index < endIndex; index += 1) {
        const kline = klines[index];
        if (Math.abs(kline.close - mid) < targetRange || Math.abs(kline.open - mid) < targetRange) {
          klinesInRange += 1;
          if (kline.high > rangeHigh) {
            rangeHigh = kline.high;
          }
          if (kline.low < rangeLow) {
            rangeLow = kline.low;
          }
        }
      }

      if (klinesInRange >= minKlines) {
        const actualRange = (rangeHigh - rangeLow) / rangeLow;
        if (actualRange < 0.05) {
          zones.push({
            index: endIndex,
            high: rangeHigh,
            low: rangeLow,
            mid: (rangeHigh + rangeLow) / 2,
            range: actualRange,
            klinesCount: klinesInRange,
            strength: klinesInRange,
          });
          break;
        }
      }
    }
  }

  return mergeConsolidationZones(zones);
}

const findConsolidationZones = findConsolidationZonesOptimized;
const historicalZoneContextCache = new WeakMap();

function getHistoricalZoneContext(klines, zone, zoneIndex, config) {
  const signature = [
    klines.length,
    zoneIndex,
    config.historicalLookback,
    config.touchTolerance,
    zone.low,
    zone.high,
  ].join('|');

  const cached = historicalZoneContextCache.get(zone);
  if (cached && cached.signature === signature) {
    return cached.value;
  }

  const lookbackStart = Math.max(0, zoneIndex - config.historicalLookback);
  let touches = 0;
  let historicalLowMatches = 0;
  let historicalHighMatches = 0;

  for (let index = lookbackStart; index < zoneIndex; index += 1) {
    const kline = klines[index];

    if (Math.abs(kline.low - zone.low) / zone.low < config.touchTolerance) {
      historicalLowMatches += 1;
    }

    if (Math.abs(kline.high - zone.high) / zone.high < config.touchTolerance) {
      historicalHighMatches += 1;
    }

    if (kline.low <= zone.high && kline.high >= zone.low) {
      touches += 1;
    }
  }

  const value = {
    touches,
    isHistoricalLevel: historicalLowMatches >= 2 || historicalHighMatches >= 2,
  };

  historicalZoneContextCache.set(zone, { signature, value });
  return value;
}

function checkRapidMove(klines, zone, config) {
  const endIndex = Math.min(zone.index + 10, klines.length);

  for (let index = zone.index; index < endIndex; index += 1) {
    const kline = klines[index];
    const bodySize = Math.abs(kline.close - kline.open) / kline.open;
    if (bodySize >= config.rapidMoveThreshold) {
      return true;
    }
  }

  return false;
}

function checkHistoricalLevel(klines, zone, zoneIndex, config) {
  return getHistoricalZoneContext(klines, zone, zoneIndex, config).isHistoricalLevel;
}

function countTouches(klines, zone, zoneIndex, config) {
  return getHistoricalZoneContext(klines, zone, zoneIndex, config).touches;
}

function enhanceConsolidationZones(klines, zones, config) {
  const enhanced = [];

  for (const zone of zones) {
    let strength = zone.klinesCount;
    const features = [];

    if (checkRapidMove(klines, zone, config)) {
      strength += 5;
      features.push('rapid-move-zone');
    }

    if (checkHistoricalLevel(klines, zone, zone.index, config)) {
      strength += 3;
      features.push('historical-level');
    }

    const touches = countTouches(klines, zone, zone.index, config);
    strength += touches;
    if (touches >= 3) {
      features.push(`${touches} touches`);
    }

    enhanced.push({
      ...zone,
      strength,
      features,
      originalStrength: zone.klinesCount,
    });
  }

  return enhanced;
}

const enhanceConsolidationZonesOptimized = enhanceConsolidationZones;

function isLocalHighAt(klines, index) {
  return (
    index >= 3 &&
    index + 3 < klines.length &&
    klines[index].high > klines[index - 1].high &&
    klines[index].high > klines[index - 2].high &&
    klines[index].high > klines[index - 3].high &&
    klines[index].high > klines[index + 1].high &&
    klines[index].high > klines[index + 2].high &&
    klines[index].high > klines[index + 3].high
  );
}

function isLocalLowAt(klines, index) {
  return (
    index >= 3 &&
    index + 3 < klines.length &&
    klines[index].low < klines[index - 1].low &&
    klines[index].low < klines[index - 2].low &&
    klines[index].low < klines[index - 3].low &&
    klines[index].low < klines[index + 1].low &&
    klines[index].low < klines[index + 2].low &&
    klines[index].low < klines[index + 3].low
  );
}

function findPreviousHighAtIndex(klines, currentIndex, lookback = 20) {
  if (currentIndex + 1 < lookback) {
    return null;
  }

  const startIndex = currentIndex + 1 - lookback;
  let highestIndex = -1;
  let highestValue = -Infinity;

  for (let index = startIndex + 3; index <= currentIndex - 3; index += 1) {
    if (isLocalHighAt(klines, index) && klines[index].high > highestValue) {
      highestValue = klines[index].high;
      highestIndex = index;
    }
  }

  if (highestIndex === -1) {
    return null;
  }

  return {
    price: highestValue,
    index: highestIndex - startIndex,
  };
}

function findPreviousLowAtIndex(klines, currentIndex, lookback = 20) {
  if (currentIndex + 1 < lookback) {
    return null;
  }

  const startIndex = currentIndex + 1 - lookback;
  let lowestIndex = -1;
  let lowestValue = Infinity;

  for (let index = startIndex + 3; index <= currentIndex - 3; index += 1) {
    if (isLocalLowAt(klines, index) && klines[index].low < lowestValue) {
      lowestValue = klines[index].low;
      lowestIndex = index;
    }
  }

  if (lowestIndex === -1) {
    return null;
  }

  return {
    price: lowestValue,
    index: lowestIndex - startIndex,
  };
}

function findPreviousHigh(klines, lookback = 20) {
  return findPreviousHighAtIndex(klines, klines.length - 1, lookback);
}

function findPreviousLow(klines, lookback = 20) {
  return findPreviousLowAtIndex(klines, klines.length - 1, lookback);
}

function getTrendAdvancedAtIndex(klines, currentIndex, lookback = 40) {
  if (currentIndex + 1 < lookback) {
    return 'neutral';
  }

  const startIndex = currentIndex + 1 - lookback;
  const highs = [];
  const lows = [];

  for (let index = startIndex + 3; index <= currentIndex - 3; index += 1) {
    if (isLocalHighAt(klines, index)) {
      highs.push({ index: index - startIndex, value: klines[index].high });
    }
    if (isLocalLowAt(klines, index)) {
      lows.push({ index: index - startIndex, value: klines[index].low });
    }
  }

  if (highs.length < 3 || lows.length < 3) {
    return 'neutral';
  }

  const recentLows = lows.slice(-3);
  const recentHighs = highs.slice(-3);

  const lowsRising = recentLows[2].value > recentLows[1].value && recentLows[1].value > recentLows[0].value;
  const highsRising = recentHighs[2].value > recentHighs[1].value && recentHighs[1].value > recentHighs[0].value;
  if (lowsRising && highsRising) {
    return 'up';
  }

  const lowsFalling = recentLows[2].value < recentLows[1].value && recentLows[1].value < recentLows[0].value;
  const highsFalling = recentHighs[2].value < recentHighs[1].value && recentHighs[1].value < recentHighs[0].value;
  if (lowsFalling && highsFalling) {
    return 'down';
  }

  return 'neutral';
}

function getTrendAdvanced(klines, lookback = 40) {
  return getTrendAdvancedAtIndex(klines, klines.length - 1, lookback);
}

function detectBOS(klines, trend, config) {
  const currentKline = klines[klines.length - 1];

  if (trend === 'up') {
    const prevHigh = findPreviousHigh(klines, config.bosLookback);
    if (prevHigh && currentKline.high > prevHigh.price) {
      const breakAmount = (currentKline.high - prevHigh.price) / prevHigh.price;
      if (config.requireCloseConfirm && currentKline.close <= prevHigh.price) {
        return { broken: false };
      }
      if (breakAmount < config.minBreakAmount) {
        return { broken: false };
      }
      return { type: 'bullish', broken: true };
    }
  } else if (trend === 'down') {
    const prevLow = findPreviousLow(klines, config.bosLookback);
    if (prevLow && currentKline.low < prevLow.price) {
      const breakAmount = (prevLow.price - currentKline.low) / prevLow.price;
      if (config.requireCloseConfirm && currentKline.close >= prevLow.price) {
        return { broken: false };
      }
      if (breakAmount < config.minBreakAmount) {
        return { broken: false };
      }
      return { type: 'bearish', broken: true };
    }
  }

  return { broken: false };
}

function buildTrendBosContext(klines, config) {
  const length = klines.length;
  const trendAtIndex = new Array(length).fill('neutral');
  const prevHighAtIndex = new Array(length).fill(null);
  const prevLowAtIndex = new Array(length).fill(null);
  const bullishBosAtIndex = new Array(length).fill(false);
  const bearishBosAtIndex = new Array(length).fill(false);

  for (let index = 0; index < length; index += 1) {
    const trend = getTrendAdvancedAtIndex(klines, index);
    trendAtIndex[index] = trend;

    const prevHigh = findPreviousHighAtIndex(klines, index, config.bosLookback);
    const prevLow = findPreviousLowAtIndex(klines, index, config.bosLookback);
    prevHighAtIndex[index] = prevHigh;
    prevLowAtIndex[index] = prevLow;

    const currentKline = klines[index];

    if (trend === 'up' && prevHigh && currentKline.high > prevHigh.price) {
      const breakAmount = (currentKline.high - prevHigh.price) / prevHigh.price;
      if ((!config.requireCloseConfirm || currentKline.close > prevHigh.price) && breakAmount >= config.minBreakAmount) {
        bullishBosAtIndex[index] = true;
      }
    }

    if (trend === 'down' && prevLow && currentKline.low < prevLow.price) {
      const breakAmount = (prevLow.price - currentKline.low) / prevLow.price;
      if ((!config.requireCloseConfirm || currentKline.close < prevLow.price) && breakAmount >= config.minBreakAmount) {
        bearishBosAtIndex[index] = true;
      }
    }
  }

  return {
    trendAtIndex,
    prevHighAtIndex,
    prevLowAtIndex,
    bullishBosAtIndex,
    bearishBosAtIndex,
  };
}

function findSupportZone(klines, consolidationZones) {
  const currentPrice = klines[klines.length - 1].close;
  let bestZone = null;
  let bestScore = 0;

  for (const zone of consolidationZones) {
    if (currentPrice >= zone.low && currentPrice <= zone.high * 1.05) {
      const distance = Math.abs(currentPrice - zone.mid) / currentPrice;
      const score = 100 - distance * 1000 + zone.strength * 2;
      if (score > bestScore) {
        bestScore = score;
        bestZone = zone;
      }
    }
  }

  return bestZone;
}

function findResistanceZone(klines, consolidationZones) {
  const currentPrice = klines[klines.length - 1].close;
  let bestZone = null;
  let bestScore = 0;

  for (const zone of consolidationZones) {
    if (currentPrice <= zone.high && currentPrice >= zone.low * 0.95) {
      const distance = Math.abs(currentPrice - zone.mid) / currentPrice;
      const score = 100 - distance * 1000 + zone.strength * 2;
      if (score > bestScore) {
        bestScore = score;
        bestZone = zone;
      }
    }
  }

  return bestZone;
}

function getContextTrend(context, currentIndex) {
  if (!context || !context.trendAtIndex) {
    return null;
  }
  return context.trendAtIndex[currentIndex] || 'neutral';
}

function getContextBos(context, trend, currentIndex) {
  if (!context) {
    return null;
  }
  if (trend === 'up' && Array.isArray(context.bullishBosAtIndex)) {
    return Boolean(context.bullishBosAtIndex[currentIndex]);
  }
  if (trend === 'down' && Array.isArray(context.bearishBosAtIndex)) {
    return Boolean(context.bearishBosAtIndex[currentIndex]);
  }
  return null;
}

function generateSignalInternal(klines, interval, config, context = null, currentIndex = klines.length - 1) {
  if (klines.length < 100 || currentIndex < 1) {
    return null;
  }

  const currentKline = klines[klines.length - 1];
  const prevKline = klines[klines.length - 2];
  const currentPrice = currentKline.close;

  let consolidationZones = findConsolidationZones(klines);
  consolidationZones = enhanceConsolidationZones(klines, consolidationZones, config);

  const trend = getContextTrend(context, currentIndex) || getTrendAdvanced(klines);
  const supportZone = findSupportZone(klines, consolidationZones);
  const resistanceZone = findResistanceZone(klines, consolidationZones);

  if (trend === 'up' && supportZone) {
    const inZone = currentKline.low <= supportZone.high && currentKline.low >= supportZone.low;
    const bouncing = currentKline.close > prevKline.close;

    if (inZone && bouncing) {
      const slBuffer = config.slBuffer || 0.0015;
      const stopLoss = supportZone.low * (1 - slBuffer);
      const priceRisk = (currentPrice - stopLoss) / currentPrice;

      if (priceRisk > 0.01 && priceRisk < 0.10) {
        let hasBOS = false;
        let riskPerTrade = config.riskWithoutBOS;
        if (interval !== 'sol_1h') {
          const precomputedBos = getContextBos(context, 'up', currentIndex);
          if (precomputedBos == null) {
            const bos = detectBOS(klines, 'up', config);
            hasBOS = bos.broken;
          } else {
            hasBOS = precomputedBos;
          }
          riskPerTrade = hasBOS ? config.riskWithBOS : config.riskWithoutBOS;
        }

        const rrRatio = config.rrRatio || 1.6;
        return {
          direction: 'long',
          entry: currentPrice,
          stopLoss,
          priceRisk,
          riskPerTrade,
          takeProfit: currentPrice + (currentPrice * priceRisk * rrRatio),
          entryTime: currentKline.time || currentKline.openTime,
          hasBOS,
          interval,
          zoneStrength: supportZone.strength,
          zoneFeatures: supportZone.features,
        };
      }
    }
  }

  if (trend === 'down' && resistanceZone) {
    const inZone = currentKline.high >= resistanceZone.low && currentKline.high <= resistanceZone.high;
    const falling = currentKline.close < prevKline.close;

    if (inZone && falling) {
      const slBuffer = config.slBuffer || 0.0015;
      const stopLoss = resistanceZone.high * (1 + slBuffer);
      const priceRisk = (stopLoss - currentPrice) / currentPrice;

      if (priceRisk > 0.01 && priceRisk < 0.10) {
        let hasBOS = false;
        let riskPerTrade = config.riskWithoutBOS;
        if (interval !== 'sol_1h') {
          const precomputedBos = getContextBos(context, 'down', currentIndex);
          if (precomputedBos == null) {
            const bos = detectBOS(klines, 'down', config);
            hasBOS = bos.broken;
          } else {
            hasBOS = precomputedBos;
          }
          riskPerTrade = hasBOS ? config.riskWithBOS : config.riskWithoutBOS;
        }

        const rrRatio = config.rrRatio || 1.6;
        return {
          direction: 'short',
          entry: currentPrice,
          stopLoss,
          priceRisk,
          riskPerTrade,
          takeProfit: currentPrice - (currentPrice * priceRisk * rrRatio),
          entryTime: currentKline.time || currentKline.openTime,
          hasBOS,
          interval,
          zoneStrength: resistanceZone.strength,
          zoneFeatures: resistanceZone.features,
        };
      }
    }
  }

  return null;
}

function generateSignal(klines, interval, config) {
  return generateSignalInternal(klines, interval, config, null, klines.length - 1);
}

function generateSignalWithContext(klines, interval, config, context, currentIndex = klines.length - 1) {
  return generateSignalInternal(klines, interval, config, context, currentIndex);
}

module.exports = {
  buildTrendBosContext,
  checkHistoricalLevel,
  checkRapidMove,
  countTouches,
  detectBOS,
  enhanceConsolidationZones,
  enhanceConsolidationZonesOptimized,
  findConsolidationZones,
  findConsolidationZonesOptimized,
  findPreviousHigh,
  findPreviousLow,
  findResistanceZone,
  findSupportZone,
  generateSignal,
  generateSignalWithContext,
  getTrendAdvanced,
};
