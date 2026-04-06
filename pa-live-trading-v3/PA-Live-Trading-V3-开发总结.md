# PA Live Trading V3 开发总结

## 项目定位
`PA Live Trading V3` 是当前 `PA` 交易系统的运行项目，已经从早期的单币种脚本演进为一套围绕 `SQLite` 真源构建的交易与验证工具集，包含：
- 回测与策略对比
- Windows 模拟盘托管
- 简易 Web 控制台
- 市场数据同步、补数与一致性校验

## 关键里程碑
### 阶段 1：交易引擎与回测统一
- 抽离 `trading-engine.js` 与 `trading-functions.js`
- 回测、模拟盘、实盘共享同一套核心信号与风控逻辑
- 建立 `backtest-runner.js`、`simulation-replay.js` 等统一入口

### 阶段 2：历史 K 线真源切换
- 将历史 K 线读取从 JSON 缓存迁移到 `SQLite`
- 主链路统一为 `sqlite-only`
- `legacy-json` 仅保留给迁移与校验工具：
  - `import-legacy`
  - `verify-source`
  - `parity-check`

### 阶段 3：补数链路稳态化
- 引入 `direct + http://127.0.0.1:8800` 的竞速补数方案
- 解决成功兜底时另一条链路失败原因丢失的问题
- 明确忽略 `race` 模式下的继承代理，保持默认补数行为可控

### 阶段 4：Windows 模拟盘托管
- 在 `D:\codex\PA交易` 下增加 `start / stop / status / restart` 的 Windows 运维入口
- 支持 `console` 与 `hidden` 两种启动模式
- 引入独立 Web 控制台与 `healthz`
- 建立 `running-healthy`、`core-down-web-up` 等统一状态模型

### 阶段 5：UTF-8 治理与门禁
- 项目文本统一为 UTF-8 无 BOM
- 运行链路的中文日志、状态输出和 Web 标签恢复可读
- 加入编码门禁，拦截坏编码、历史乱码样本和错误文件名
- 历史核心日志采用“归档保留 + 新文件重建”的方式处理

## 当前状态
目前项目已经具备：
- `SQLite` 真源运行能力
- Windows 下稳定的模拟盘托管层
- 可查看核心日志与健康状态的 Web 控制台
- 编码门禁与基础 UTF-8 约束
- 对比与回测工具的统一口径

## 经验总结
1. 真源切换要先统一读取口径，再做业务扩展。
2. 补数链路要把“可用性”和“可诊断性”同时纳入设计。
3. Windows 托管层不要直接和交易核心耦死，状态模型要能降级。
4. 中文日志可以保留，但必须集中管理、统一编码环境。
5. 文本治理不能只靠提交前门禁，还要减少高风险路径上的自由文本写入。

## 后续方向
下一阶段更适合继续推进：
- 多币种、多周期市场数据支持
- 离线筛选器与候选快照
- `strategy_id` 维度的实盘策略身份模型
- `active_strategies` 驱动的实盘接入
- 数据完整性与缺口修复机制
