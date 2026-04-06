---
name: pa-live-trading-v3
description: PA（Price Action）交易系统工作区，涵盖 SQLite 真源、回测、模拟盘、Windows 启停托管与简易 Web 控制台。触发词：PA 交易、模拟盘、回测、backtest、SQLite K 线、paper service、live-trading-core-dual。
---

# PA Live Trading V3

## 项目定位
这是当前 `PA` 交易系统的主运行项目，核心能力包括：
- `SQLite` 真源历史 K 线读取与补数
- 回测、策略对比与参数扫描
- Windows 模拟盘托管（`start/stop/status/restart`）
- 简易 Web 控制台与 `healthz`

## 核心文件
| 文件 | 角色 |
| --- | --- |
| `trading-engine.js` | 统一交易引擎（实盘/回测共用） |
| `trading-functions.js` | 策略信号、密集区、BOS 等核心函数 |
| `live-trading-core-dual.js` | 模拟盘/实盘主入口 |
| `backtest-runner.js` | 回测入口 |
| `simulation-replay.js` | 模拟回放入口 |
| `market-data/` | SQLite 市场数据读写与补数 |
| `web-console/paper-console.js` | 模拟盘 Web 控制台 |
| `scripts/windows/` | Windows 托管脚本与状态逻辑 |

## 当前运行口径
- 历史数据真源：`D:\codex\PA交易\market-data.sqlite`
- 主链路：`sqlite-only`
- `legacy-json` 仅保留给迁移与校验工具
- 模拟盘默认 Web 控制台：`http://127.0.0.1:8011`

## 常用命令
### Windows 模拟盘
```powershell
cmd /d /c D:\codex\PA交易\start-paper.bat
cmd /d /c D:\codex\PA交易\status-paper.bat
cmd /d /c D:\codex\PA交易\stop-paper.bat
```

### 编码与测试
```powershell
npm run check:encoding
npm run test:paper-service
```

### 回测
```powershell
node backtest-runner.js --btc-only --days 90 --rr 1.3
node simulation-replay.js --btc-only --days 90 --rr 1.3
```

## 使用建议
- 涉及运行面文案、日志、状态输出时，优先检查：
  - `runtime-text.js`
  - `scripts/windows/paper-runtime-status.js`
  - `web-console/paper-console.js`
- 涉及历史 K 线与补数时，优先检查：
  - `market-data/http-client.js`
  - `market-data/sqlite-source.js`
  - `market-data/index.js`
- 若发现中文文案再次变坏，优先检查 UTF-8 写入路径与 `encoding-guard.js`，不要直接放过为“终端显示问题”。
