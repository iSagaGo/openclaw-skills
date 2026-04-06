# PA Live Trading V3

`PA Live Trading V3` 是当前 `PA` 交易系统在 `SQLite` 真源之上的运行项目，覆盖以下能力：
- 回测、策略对比与参数扫描
- Windows 模拟盘启停托管与状态检查
- 简易 Web 控制台与 `healthz`
- SQLite 历史 K 线读取、补数与校验

## 当前数据源口径
- 唯一运行真源：`D:\codex\PA交易\market-data.sqlite`
- `legacy-json` 仅保留给迁移与校验工具：
  - `import-legacy`
  - `verify-source`
  - `parity-check`
- 主链路（回测、模拟盘、实盘预热、日常查询）统一为 `sqlite-only`

## 补数链路
当系统需要联网补齐 K 线时，默认采用 `race` 模式并发测试两条链路：
- `direct`
- `HTTP proxy http://127.0.0.1:8800`

规则如下：
- 两条链路同时发起请求，谁先成功就用谁
- 另一条链路如果是真实失败，会保留失败原因到日志
- 被竞速取消的请求不会误报为失败
- 如果两条都失败，会抛出聚合错误并同时写出两边原因

相关实现：
- `D:\codex\PA交易\openclaw-skills\pa-live-trading-v3\market-data\http-client.js`
- `D:\codex\PA交易\openclaw-skills\pa-live-trading-v3\market-data\index.js`

## Windows 模拟盘入口
当前机器上的默认运维入口在：
- `D:\codex\PA交易\start-paper.bat`
- `D:\codex\PA交易\stop-paper.bat`
- `D:\codex\PA交易\status-paper.bat`
- `D:\codex\PA交易\restart-paper.bat`

这 4 个命令对外都是单次操作，内部统一托管两个进程：
- 交易核心：`node live-trading-core-dual.js`
- Web 控制台：独立 HTTP 服务

### 启动模式
Windows 运维配置文件：
- `D:\codex\PA交易\openclaw-skills\pa-live-trading-v3\scripts\windows\paper-service.config.json`

关键配置：
- `launchMode`: `console | hidden`
- `webHost`: 默认 `127.0.0.1`
- `webPort`: 默认 `8011`
- `startupTimeoutSec`: 默认 `90`
- `heartbeatFreshSec`: 默认 `150`
- `logTailLines`: Web 日志尾部显示行数

默认使用 `hidden`；如果需要前台排障，再把 `launchMode` 临时切回 `console`。

## 简易 Web 控制台
默认地址：
- [http://127.0.0.1:8011](http://127.0.0.1:8011)

第一版提供：
- `GET /healthz`
- `GET /api/status`
- `GET /api/logs`
- `GET /`

用途：
- 查看模拟盘当前状态
- 查看最近心跳与状态文件
- 查看核心日志尾部
- 在核心异常时明确提示“策略核心异常”

### 健康状态语义
- `running-healthy`：交易核心与 Web 都正常，心跳新鲜
- `running-awaiting-first-heartbeat`：服务刚启动，正在等待第一个心跳
- `running-degraded-web-down`：交易核心仍在运行，但 Web 不可用
- `core-down-web-up`：整体不可用，Web 仅作为只读壳提示“策略核心异常”
- `not-running`：未运行

`/healthz` 返回规则：
- `200`：`running-healthy`、`running-awaiting-first-heartbeat`
- `503`：其余状态

## 日志与状态文件
模拟盘运行相关文件位于：
- `data-simulation\heartbeat.json`
- `data-simulation\live-state.json`
- `data-simulation\risk-state.json`
- `data-simulation\notification.txt`
- `data-simulation\live-trading.log`
- `data-simulation\trading.log`
- `data-simulation\paper-service.log`
- `data-simulation\paper-web.log`
- `data-simulation\paper.process.json`
- `data-simulation\paper-web.process.json`

说明：
- `live-trading.log`：面向人的中文核心日志
- `trading.log`：核心模块落盘日志
- `paper-service.log`：Windows 托管与预检日志
- `paper-web.log`：Web 控制台自身日志

## 常用命令
### 编码与门禁
```powershell
npm run check:encoding
npm run check:encoding:staged
npm run install:hooks
```

### Windows 模拟盘
```powershell
cmd /d /c D:\codex\PA交易\start-paper.bat
cmd /d /c D:\codex\PA交易\status-paper.bat
cmd /d /c D:\codex\PA交易\stop-paper.bat
cmd /d /c D:\codex\PA交易\restart-paper.bat
```

### 回测与对比
```powershell
node backtest-runner.js --btc-only --days 90 --rr 1.3
node simulation-replay.js --btc-only --days 90 --rr 1.3
node strategy-version-compare.js --compare-set baseline-current --mode simple --strict
node optimization-compare.js --mode simple
```

## 开发约束
- 项目文本文件统一为 UTF-8 无 BOM
- 提交前会运行编码门禁，拦截高置信乱码样本、坏编码与错误文件名
- 中文状态输出与中文核心日志允许保留，但要走统一文案源和统一编码路径
- `paper-service.log` / `paper-web.log` 允许使用英文，作为 hidden 模式排障层
- `.sh` 脚本保留为 Linux 兼容入口；当前 Windows 主入口以上面的 `.bat` 为准
