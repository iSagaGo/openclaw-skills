module.exports = {
  // 模式
  mode: 'simulation',
  name: 'PA Live Trading V3 - Simulation',

  // 交易配置（当前模拟盘基线）
  strategies: [
    { symbol: 'BTCUSDT', interval: '1h', name: 'BTC 1h' },
  ],
  initialBalance: 100,
  leverage: 5, // 5 倍杠杆
  rrRatio: 1.3, // 盈亏比（当前回测基线）

  // 策略配置
  riskWithBOS: 0.04, // 开启 BOS 时 4% 风险
  riskWithoutBOS: 0.02, // 关闭 BOS 时 2% 风险

  // 增强参数
  rapidMoveThreshold: 0.02,
  historicalLookback: 100,
  touchTolerance: 0.01,

  // BOS 参数
  bosLookback: 20,
  minBreakAmount: 0.001,
  requireCloseConfirm: true,

  // 风控参数
  riskControl: {
    dailyMaxLossPct: 15,
    maxDrawdownPct: 30,
    maxSingleLossPct: 8,
    apiFailThreshold: 3,
    balanceDeviationPct: 5,
    priceAnomalyPct: 10,
    circuitBreakerCooldownMin: 60,
  },

  // 止损 / 手续费
  slBuffer: 0.0015,
  takerFee: 0.0005,

  // 时间同步配置
  klineDelay: 15 * 1000, // K 线完成后延迟 15 秒
  checkInterval: 60 * 1000, // 轮询检查间隔 60 秒
  maxRetries: 3,

  // 通知与状态文件
  notificationFile: './notification-simulation.txt',
  stateFile: './state-simulation.json',

  // 模拟盘模式下不需要真实 Binance API
  binance: null,
};