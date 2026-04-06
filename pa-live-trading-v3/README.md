# PA Live Trading V3

`PA Live Trading V3` 是当前 `PA` 交易系统在 `SQLite` 真源之上的运行项目，包含：

- 回测与策略验证
- Windows 下的模拟盘启停托管
- 模拟盘简易 Web 控制台
- sqlite-only 的历史 K 线读取与补数

## 当前数据源

- 唯一运行真源：`D:\codex\PA交易\market-data.sqlite`
- `legacy-json` 只保留给迁移、校验与对账工具：
  - `import-legacy`
  - `verify-source`
  - `parity-check`

### 补数链路

开始补数时，系统默认采用 `race` 模式并发尝试：

- 直连
- `HTTP` 代理 `http://127.0.0.1:8800`

谁先成功就使用谁继续补数；如果两条链路都失败，错误日志会同时写出两边失败原因。

## Windows 模拟盘入口

当前机器上的默认运维入口放在：

- `D:\codex\PA交易\start-paper.bat`
- `D:\codex\PA交易\stop-paper.bat`
- `D:\codex\PA交易\status-paper.bat`
- `D:\codex\PA交易\restart-paper.bat`

这 4 个命令对外是**单次操作**，内部会托管两个进程：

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
- `logTailLines`: Web 日志尾部展示行数

默认先使用 `console`，等运行稳定后，只需要修改 `launchMode` 就可以切换到 `hidden`。

## 简易 Web 控制台

默认地址：

- [http://127.0.0.1:8011](http://127.0.0.1:8011)

第一版提供：

- `GET /healthz`
- `GET /api/status`
- `GET /api/logs`
- `GET /`

Web 控制台当前只读，主要用于：

- 查看模拟盘状态
- 查看最近心跳
- 查看日志尾部
- 在核心异常时提示“策略核心异常”

### 健康状态语义

- `running-healthy`：交易核心与 Web 都正常，心跳新鲜
- `running-awaiting-first-heartbeat`：已启动，但还在等待首个心跳
- `running-degraded-web-down`：交易核心仍在运行，但 Web 控制台不可用
- `core-down-web-up`：整体不可用，Web 页面会提示“策略核心异常”
- `not-running`：未运行

`/healthz` 返回规则：

- `200`：`running-healthy`、`running-awaiting-first-heartbeat`
- `503`：其他状态

## 运行状态与日志

模拟盘运行文件位于：

- `data-simulation\heartbeat.json`
- `data-simulation\live-state.json`
- `data-simulation\risk-state.json`
- `data-simulation\notification.txt`
- `data-simulation\live-trading.log`
- `data-simulation\paper-service.log`
- `data-simulation\paper-web.log`
- `data-simulation\paper.process.json`
- `data-simulation\paper-web.process.json`

其中：

- `live-trading.log`：交易核心日志
- `paper-service.log`：启停托管、预检、状态判定日志
- `paper-web.log`：Web 控制台自身日志

## Linux 兼容入口

仓库中仍保留原有 `.sh` 脚本，例如：

- `start-dual-sim.sh`
- `stop-sim.sh`

它们现在只作为 Linux 兼容入口，不再是这台 Windows 机器的主入口。

## 开发约束

- 项目文本文件统一使用 **UTF-8 无 BOM**
- 提交前请运行：
  - `npm run check:encoding`
- 只检查 staged 文件时运行：
  - `npm run check:encoding:staged`
- 首次启用提交前门禁时运行：
  - `npm run install:hooks`

## 常用命令

```powershell
# Windows 模拟盘运维
cmd /d /c D:\codex\PA交易\start-paper.bat
cmd /d /c D:\codex\PA交易\status-paper.bat
cmd /d /c D:\codex\PA交易\stop-paper.bat
cmd /d /c D:\codex\PA交易\restart-paper.bat

# 仓库内测试
npm run test:paper-service
npm run check:encoding
```