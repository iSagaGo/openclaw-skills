# PA Live Trading V3 - BTC 自动交易系统

基于 Price Action 的 BTC 1h 合约自动交易系统，支持模拟和实盘双模式。

## 特性

- ✅ **BTC 1h** 合约交易
- ✅ 增强密集区识别（动态强度评分 + 供需区/历史位置增强）
- ✅ BOS 动态仓位（有BOS时风险加倍）
- ✅ RR 1.3 止盈止损（回测最优盈亏比）
- ✅ Binance API 集成（开仓/平仓/止盈止损）
- ✅ 双模式支持（模拟/实盘）
- ✅ 状态持久化（崩溃恢复）
- ✅ K线缓存自愈（数据不足自动补齐）
- ✅ 每日自动回测报告
- ✅ 完整风控系统（熔断、回撤检测、单日亏损检测）

## 最新回测结果

**配置：** BTC 1h · RR 1.3 · 5x杠杆 · 180天 · 初始资金 $100

| 指标 | 值 |
|------|-----|
| 总交易次数 | 34 |
| 胜率 | 70.6%（24胜/10负） |
| 总收益率 | +427.4% |
| 最终资金 | $527.44 |
| 最大回撤 | 32.2% |
| 最大连续亏损 | 4次 |
| 手续费支出 | $41.02 |
| 收益/回撤比 | 13.27 |

**BOS 分析：**

| 类型 | 次数 | 胜率 |
|------|------|------|
| 有BOS | 5次 | 100.0% |
| 无BOS | 29次 | 65.5% |

## 安装

```bash
# 安装依赖
npm install

# 配置 Binance API（实盘模式）
# 编辑 config-real.js，或使用 vault/binance-api.json
```

## 配置

### 模拟模式（config-simulation.js）

```javascript
module.exports = {
  mode: 'simulation',
  name: 'PA Live Trading V3 - Simulation',
  
  strategies: [
    { symbol: 'BTCUSDT', interval: '1h', name: 'BTC 1h' }
  ],
  
  initialBalance: 100,
  leverage: 5,
  rrRatio: 1.3,           // 盈亏比
  takerFee: 0.0005,
  
  // 风险控制
  riskControl: {
    dailyMaxLossPct: 10,   // 单日最大亏损 10%
    maxDrawdownPct: 40,   // 总回撤熔断 40%
    maxSingleLossPct: 15,  // 单笔最大亏损 15%（跳空检测）
  },
  
  // 无需 Binance API
};
```

### 实盘模式（config-real.js）

```javascript
module.exports = {
  mode: 'real',
  name: 'PA Live Trading V3 - Real',
  
  strategies: [
    { symbol: 'BTCUSDT', interval: '1h', name: 'BTC 1h' }
  ],
  
  initialBalance: 50,
  leverage: 5,
  rrRatio: 1.3,
  takerFee: 0.0005,
  
  binance: {
    apiKey: 'YOUR_API_KEY',
    apiSecret: 'YOUR_API_SECRET',
    testnet: false
  },
  
  riskControl: { ... }
};
```

## 使用

### 启动模拟模式

```bash
./start-dual-sim.sh
```

### 启动实盘模式

```bash
./start-dual-real.sh
```

### 停止系统

```bash
pkill -f live-trading-core-dual
```

### 查看日志

```bash
# 实时日志
tail -f data-simulation/trading.log

# 查看状态
cat data-simulation/live-state.json | python3 -m json.tool

# 查看通知记录
cat data-simulation/notification.txt | tail -20
```

### 回测

```bash
# BTC 180天回测
node backtest-runner.js --btc-only --days 180

# 带详细统计
node backtest-runner.js --btc-only --days 180 --drawdown

# RR 盈亏比扫描
node rr-sweep-btc-inline.js
```

## 策略说明

### 入场条件

**做多（Long）：**
1. 趋势向上（最近3个高低点逐步抬高）
2. 价格触及支撑密集区（`zone.low ≤ 当前价 ≤ zone.high`）
3. 价格反弹（当前收盘价 > 前一根收盘价）
4. 止损距离在 1%~10% 之间
5. 无持仓

**做空（Short）：**
1. 趋势向下（最近3个高低点逐步降低）
2. 价格触及阻力密集区
3. 价格回落（当前收盘价 < 前一根收盘价）
4. 止损距离在 1%~10% 之间
5. 无持仓

### 密集区识别

密集区 = 过去40根K线中，价格在某个区间内晃悠 ≥5根，区间宽度 < 5%。

**增强条件：**
- 供需区：密集区后出现 ≥2% 的大K线（+5强度）
- 历史位置：曾在历史位置出现 ≥2次（+3强度）
- 多次触及：被触及 ≥3次

### 动态风险管理

| 盈利状态 | 无BOS风险 | 有BOS风险 |
|----------|-----------|-----------|
| 0%~10% | 5% | 10% |
| 10%~20% | 6% | 12% |
| 20%~30% | 7% | 14% |
| 30%~40% | 8% | 16% |
| 40%~50% | 9% | 18% |
| 50%+ | 10%（锁定） | 20% |

- **BOS（Break of Structure）**：价格突破前高/前低，且幅度 ≥ 0.5%，收盘确认
- 有BOS时风险翻倍，上限 20%
- 盈利 ≥50% 时底线锁定为 10%

### 止盈止损

- **止损**：开仓时同步设置 STOP_MARKET
- **止盈**：开仓时同步设置 TAKE_PROFIT_MARKET
- 触发后由 Binance 自动执行，无需引擎干预

## 风控系统

| 检查项 | 触发条件 | 动作 |
|--------|---------|------|
| 单日亏损 | 当日亏损 ≥10% | 熔断，本轮不开仓 |
| 总回撤 | (峰值-当前)/峰值 ≥40% | 熔断 |
| 单笔异常亏损 | 单笔亏损 ≥15% | 告警（可能是跳空） |
| 连续API失败 | ≥5次连续失败 | 熔断 |
| 自检失败 | 同一操作连续失败3次 | 熔断+诊断 |

**熔断解除：**
- 自动冷却 60 分钟后恢复（自检熔断）
- 手动解除：创建 `data-{mode}/reset-circuit-breaker` 文件

## K线数据

K线数据存储在 `../../.kline-cache/`（workspace 根目录）：

- `BTCUSDT_1h_100d.json` — 100天数据（引擎日常使用）
- `BTCUSDT_1h_360d.json` — 360天数据（回测使用）

**缓存自愈机制：**
- `getKlinesFromCache` 在数据不足时自动触发增量更新或全量拉取
- 定时任务每6小时自动更新（北京时间 02:00/08:00/14:00/20:00）
- 每日回测前也会先检查并补齐缓存

## 文件结构

```
pa-live-trading-v3/
├── live-trading-core-dual.js   # 交易核心（实盘/模拟共用）
├── trading-engine.js            # 交易引擎（不含IO）
├── trading-functions.js         # 策略函数（密集区/BOS/信号）
├── backtest-runner.js          # 回测运行器
├── rr-sweep-btc-inline.js      # RR盈亏比扫描
├── trade-stats.js             # 交易统计
├── alert-system.js            # 告警系统
├── binance-api.js             # Binance API封装
├── config-simulation.js       # 模拟模式配置
├── config-real.js             # 实盘模式配置
├── SKILL.md                   # AgentSkill 描述
├── README.md                  # 本文件
└── data-simulation/           # 模拟模式数据
    ├── live-state.json         # 持仓状态
    ├── risk-state.json         # 风控状态
    ├── trading.log             # 交易日志
    └── notification.txt        # 通知记录
```

## 常见问题

### 1. 一直不开单

**原因：** K线缓存过期（超过24小时），`getKlinesFromCache` 返回空数组。

**解决：** 运行 `node ../../kline-cache.js fetch BTCUSDT 1h 100` 手动刷新缓存。

### 2. 订单失败："notional must be no smaller than..."

**原因：** 订单名义价值低于币安最低要求。

**解决：** 已配置 `MIN_NOTIONAL_MAP`，BTC最低 $105，低于此值会自动调整。

### 3. 止盈止损设置失败

**原因：** 可能是网络问题或API限流。

**解决：** 引擎有3次重试机制，失败后会熔断并告警。

### 4. 熔断后如何恢复？

**方式一：** 60分钟后自动冷却恢复（自检熔断）
**方式二：** `touch data-{mode}/reset-circuit-breaker` 手动解除

## 开发文档

- `SKILL.md` — AgentSkill 描述和调用方式
- `PA-Live-Trading-V3-开发总结.md` — 开发历程和架构设计
- `FIXES_P0.md` / `FIXES_P1.md` — 问题修复记录

## 版本历史

### v3.x (2026-04)
- ✅ RR 1.3（回测最优）
- ✅ K线缓存自愈机制
- ✅ 每日自动回测报告
- ✅ 动态风险模型（5%~20%）

### v3.0.0 (2026-02-25)
- ✅ 双币种模式（SOL + BTC）
- ✅ Binance API 集成
- ✅ 止盈止损功能

---

**风险提示：** 加密货币合约交易存在高风险，请谨慎操作。本系统仅供学习和研究使用，不构成投资建议。

## 数据源与补数

- 默认历史数据源：`../../market-data.sqlite`
- `legacy-json` 现在只用于迁移、验收与对账：`import-legacy`、`verify-source`、`parity-check`
- 开始补数时，系统会并发测试：
  - `直连`
  - `HTTP 代理 http://127.0.0.1:8800`
- 谁先成功就使用谁继续补数
- 如果两条链路都失败，错误日志会同时返回：
  - `direct: ...`
  - `proxy http://127.0.0.1:8800: ...`
- 可选环境变量：
  - `KLINE_PROXY_MODE=direct-first|proxy-first|race`
  - `KLINE_PROXY_URL=http://127.0.0.1:8800`

## 开发约束

- 项目文本文件统一使用 **UTF-8 无 BOM**。
- 提交前请运行 `npm run check:encoding`；只检查 staged 文件时使用 `npm run check:encoding:staged`。
- 首次在本仓库启用提交前门禁，请运行 `npm run install:hooks`。
- 如果需要保留会触发启发式规则的特殊样例，必须显式写入 `encoding-guard.allowlist.json`，不能依赖人工约定。
