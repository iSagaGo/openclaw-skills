# AI 知识库

## 学习记录

### 2026-05-07

**今天做了什么**:
- `PROJECTS.md` 精简：移除各项目独立 GitHub 列，改为顶部合集仓库链接（`openclaw-skills`）。
- `btc-harami-monitor.js` 移除 `1h` 时间周期，仅保留 `4h/1d` 扫描。

**发现的问题**:
- 无新增问题。

**学到的新知识**:
- 项目表保持轻量，GitHub 链接集中管理更易维护。

### 2026-05-05

**发现的问题**:
- 结构化开发日志仍缺失，复盘脚本只能输出 `No dev log for today` 并依赖 git diff 降级判断。
- `harami-state.json` 属于提醒状态文件刷新，应从开发成果中排除。

**改进的方案**:
- `PROJECTS.md` 将各项目 GitHub 链接收敛为顶部合集仓库链接，项目表更轻量。
- `btc-harami-monitor.js` 的扫描周期保持收敛为 `4h/1d`，减少 1h 噪音。

**学到的新知识**:
- 每日复盘应优先看源码/文档 diff；状态文件、缓存、日志和图片只能作为运行痕迹，不应写入开发总结。


### 2026-05-04

**发现的问题**:
- 每日复盘 cron 仍然执行 `/root/.openclaw/workspace/skills/dev-daily-review/scripts/generate_review.sh`，但该目录只有 `SKILL.md`，脚本仍在 `/root/.openclaw/workspace/dev-daily-review/scripts/generate_review.sh`；路径漂移今天再次复现
- 结构化开发输入依旧缺失：`memory/dev/dev-2026-05-04.md`、`issues.md`、`improvements.md`、`tech-debt.md` 均不存在，复盘脚本只能输出 `No dev log for today` 并依赖 git / 文件时间降级分析
- 当天出现两个较大的新 skill 目录：`skills/ardi-skill` 与 `skills/kya-skill`，但它们是未跟踪文件；如果只看 `git diff` 会漏掉这类新增开发内容
- `btc-harami/scripts/harami-state.json` 继续增长 1h/4h/1d 提醒状态，而源码已改为只扫描 `4h/1d`；状态文件中的 1h 记录更可能是历史提醒状态推进，不能反推策略重新启用 1h

**改进的方案**:
- 本次继续采用 fallback：预期 skill 路径失败后，改为执行 `/root/.openclaw/workspace/dev-daily-review/scripts/generate_review.sh`，并把复现追加到 `.learnings/ERRORS.md` 的既有路径漂移记录
- 复盘时同时检查 `git diff --stat`、关键文件 diff、未跟踪目录和 `find -newermt`，避免只看已跟踪文件而漏掉新增 skill
- 对新 skill 采用“读取 SKILL.md + README.md”的方式快速归纳：Ardi 是 Base 上 Agent Ordinals / Ardinal commit-reveal mint 技能；KYA 是 Know Your Agent 身份证明、EIP-712 签名和 AWP relayer 委托技能
- 将 `PROJECTS.md` 的合集仓库链接与 GitHub 列收敛视为项目索引维护，把 `harami-state.json` 归类为运行状态推进，把 no-AI cron 日志归类为运行记录，避免混成同一种开发成果

**学到的技能**:
- 自动复盘不能只依赖 `git diff`：新目录若未被 git 跟踪，只会出现在 `git status --short` / `find -newermt`，需要单独抽样读取才能识别真实内容
- Rust CLI 型 skill 的结构通常包含 `Cargo.toml`、`src/cmd/*`、`scripts/bootstrap.sh`、`scripts/smoke_test.sh`、`install.sh` 和 OpenClaw/Hermes metadata；评审时要同时看安全规则、安装路径、运行模型和是否允许循环
- Ardi 类链上 mint 技能应强制通过专用 CLI 走 commit → reveal → inscribe，不直接手写 RPC；KYA 类身份技能应保持单次事件驱动，避免 cron/循环，所有签名通过 `awp-wallet`
- 对运行状态文件的判断必须以源码策略为准：状态里出现 1h key 不代表当前扫描周期包含 1h，尤其在策略刚从 `1h/4h/1d` 收敛到 `4h/1d` 后

**下次注意**:
- 优先根治 `dev-daily-review` 路径漂移：复制/移动脚本到 `skills/dev-daily-review/scripts/`，或把 cron 命令统一改为真实目录，避免每天先失败再 fallback
- 如果新增/导入大型 skill（如 `ardi-skill`、`kya-skill`），应及时记录来源、是否需要纳入 git、是否通过 smoke test，以及是否包含链上/身份/签名安全边界
- 每天确有开发时继续补 `memory/dev/dev-YYYY-MM-DD.md`，否则知识库长期依赖文件考古，容易把导入、运行产物、真实开发混淆
- 对 KYA 这类明确“single-shot, event-driven; never loop”的技能，不要配置 cron；对 Ardi 这类链上执行技能，注意资金、stake、commit/reveal 时间窗和私钥不可见原则


### 2026-05-03

**发现的问题**:
- 每日复盘 cron 仍按 `/root/.openclaw/workspace/skills/dev-daily-review/scripts/generate_review.sh` 执行，但 skill 目录依然只有 `SKILL.md`；真实脚本仍在 `/root/.openclaw/workspace/dev-daily-review/scripts/generate_review.sh`，路径漂移连续复现
- 结构化开发输入继续缺失：`memory/dev/dev-2026-05-03.md`、`issues.md`、`improvements.md`、`tech-debt.md` 均不存在，复盘脚本只能输出 `No dev log for today` 并依赖降级分析
- 今天工作区可见变化主要是记忆/项目文档整理、no-AI cron 日志推进，以及 BTC 双孕线状态文件刷新；需要继续区分真实开发、文档维护和运行产物
- `btc-harami/scripts/harami-state.json` 新增多条 1h/4h/1d 已提醒状态，但源码已收敛为只扫描 `4h/1d`，状态文件中的 1h 记录更可能是历史运行痕迹，不应误判为重新启用 1h 监控

**改进的方案**:
- 本次继续采用 fallback 流程：预期 skill 路径失败后，定位并执行 `/root/.openclaw/workspace/dev-daily-review/scripts/generate_review.sh`，保证复盘任务不中断
- 将路径漂移再次追加到 `.learnings/ERRORS.md` 的既有错误记录中，而不是新增孤立记录，便于统计复现次数和推动根治
- 对当天变化按类别拆分：`PROJECTS.md` 属于项目文档维护，`logs/noai-cron/*` 属于定时任务运行日志，`harami-state.json` 属于提醒状态推进，避免混成“新增功能开发”
- 继续保留 OpenClaw AI cron 只处理需要总结/学习的任务，把确定性市场监控、安全巡检、资产报表等交给 no-AI cron 执行

**学到的技能**:
- 当 `find -newermt` 显示大量文件同一时间更新时，要结合 diff、目录语义和日志类型判断，很多只是记忆优化归档或运行日志刷新，不等同于当天新增代码
- 用 `git diff --stat` + 关键文件 diff 能快速收敛真实变化：今天主要是 `PROJECTS.md` 文档调整、BTC 监控周期源码仍为 `4h/1d`、以及提醒状态文件增加记录
- `.learnings/ERRORS.md` 对 recurring path-drift 很有用：同一问题应更新既有条目的 recurrence，而不是分散成多条重复错误
- 自动复盘需要把“脚本路径正确性、结构化输入完整性、开发/运行产物分类”作为固定三步，否则每天都会被同类噪音拖偏

**下次注意**:
- 优先根治 `dev-daily-review` 路径漂移：要么复制/移动脚本到 `skills/dev-daily-review/scripts/`，要么修改 cron 命令指向真实目录，别再每天先失败一次
- 若当天确有开发，及时补 `memory/dev/dev-YYYY-MM-DD.md`，至少记录改动、原因、影响范围和验证结果，避免复盘长期依赖工作区考古
- 对 no-AI cron 迁移后的任务要定期检查日志和告警出口，确保降 token 不牺牲失败可见性
- 复盘 BTC 双孕线时继续不要把 `harami-state.json` 的历史 1h 提醒记录当成新的扫描策略，真实策略以源码 diff 为准


### 2026-05-02

**发现的问题**:
- 定时任务仍按 `/root/.openclaw/workspace/skills/dev-daily-review/scripts/generate_review.sh` 执行，但 skill 目录依然只有 `SKILL.md`；真实脚本在 `/root/.openclaw/workspace/dev-daily-review/scripts/generate_review.sh`，路径漂移问题今天仍未根治
- `memory/dev/dev-2026-05-02.md`、`issues.md`、`improvements.md`、`tech-debt.md` 仍缺失，复盘脚本输出 `No dev log for today`，只能继续依赖降级分析
- 今天的工作既有系统运维/自动化调整，也有旧的源码 diff 和运行状态文件；如果不区分“真实开发/配置调整”和“运行产物”，复盘结论容易混杂
- 已把多个 AI cron 降级为系统 crontab + shell wrapper，但这种迁移需要特别关注日志、告警和失败可见性，避免省 token 后丢失异常信号

**改进的方案**:
- 对高频、规则固定的任务采用 no-AI cron：在 `/root/.openclaw/workspace/scripts/noai-cron/` 下用脚本承接市场监控、资金费率、安全巡检、流动性监控、资产日报/周报等任务，减少不必要的 agentTurn token 消耗
- 仅保留确实需要 AI 总结/学习能力的 OpenClaw cron，例如每日开发复盘和记忆优化，把“脚本可完成的事”和“需要模型判断的事”分层
- 每日复盘流程继续采用路径 fallback：预期 skill 路径失败后，自动定位并执行 `/root/.openclaw/workspace/dev-daily-review/scripts/generate_review.sh`，保证任务不中断
- 对 BTC 双孕线监控的源码变更继续明确记录：扫描周期已从 `1h/4h/1d` 收敛到 `4h/1d`，运行状态文件的 1h 记录属于历史提醒状态，不应再作为新增监控范围依据

**学到的技能**:
- OpenClaw AI cron 适合需要推理、总结、知识沉淀的任务；确定性监控/报表更适合迁移到系统 crontab + shell wrapper，以降低 token 成本并提升可控性
- 迁移 cron 时要同步保留 wrapper、日志目录和通知出口，例如 `scripts/noai-cron/*.sh` 与 `logs/noai-cron/*.log`，这样后续排障仍有证据链
- 每日复盘在结构化开发日志缺失时，可结合 `memory/YYYY-MM-DD.md`、真实脚本输出、`git status --short`、关键 diff 和当日文件时间戳进行降级判断
- 判断工作区变化时，需要把源码/配置/文档变更、状态文件刷新、日志输出、缓存/图表产物分开归类，避免把系统运行痕迹误判成开发成果

**下次注意**:
- 优先修复 `dev-daily-review` 的路径漂移：要么补齐 `skills/dev-daily-review/scripts/generate_review.sh`，要么把 cron 统一改到真实实现目录，避免每天先失败一次
- 今天这类 cron 迁移应补一条 `memory/dev/dev-YYYY-MM-DD.md`，记录“迁移了哪些任务、为什么迁移、如何回滚/排障”，让复盘不再完全依赖工作区考古
- no-AI cron 降 token 的同时，要持续检查失败告警是否仍能到达用户，不能只关注成本下降
- 对运行状态文件（如 `harami-state.json`）不要直接解读为当天功能开发；必须结合源码 diff 和配置变更判断


### 2026-04-30

**发现的问题**:
- 定时任务仍然调用 `/root/.openclaw/workspace/skills/dev-daily-review/scripts/generate_review.sh`，但该 skill 目录只有 `SKILL.md`；真实可执行脚本在 `/root/.openclaw/workspace/dev-daily-review/scripts/generate_review.sh`，路径漂移问题连续多日未修复
- 复盘脚本可通过真实路径运行，但结构化输入仍缺失：`memory/dev/dev-2026-04-30.md`、`issues.md`、`improvements.md`、`tech-debt.md` 都不存在，导致脚本输出只能停留在 `No dev log for today` 和粗粒度 git 状态
- 今日有 `btc-harami/scripts/btc-harami-monitor.js` 的源码级调整，但多数其他当日变更是 eDMT 运行状态、日志、双孕线通知状态和图片生成产物，复盘时需要继续区分开发变更与运行产物
- Polymarket weather trader 今日出现 Simmer API `401 Unauthorized`，说明外部 API 凭据失效或 cron 环境中的密钥注入方式不可靠

**改进的方案**:
- `dev-daily-review` 自动化应立即统一路径：要么把 `scripts/generate_review.sh` 放回 `skills/dev-daily-review/scripts/`，要么把 cron 固定改为 `/root/.openclaw/workspace/dev-daily-review/scripts/generate_review.sh`
- 给复盘脚本补一层输入完整性检查：当四类结构化输入缺失时，显式标记为“降级分析”，并输出哪些结论来自 git diff、哪些只是运行产物
- BTC 双孕线监控今日把扫描周期从 `['1h', '4h', '1d']` 调整为 `['4h', '1d']`，这是减少 1h 噪音和重复提醒的有效收敛；后续应在说明文档或配置中固化这个策略原因
- 对 Simmer API 401 应优先检查/轮换 `SIMMER_API_KEY`，并把密钥放到环境或安全配置中，避免内联在 cron 文本里且难以维护

**学到的技能**:
- 当指定 skill 路径执行失败时，可先 `find` 定位真实实现，再运行 fallback 脚本；同时要把失败记录到 `.learnings/ERRORS.md`，避免同类问题继续无声重复
- 用 `git diff -- btc-harami/scripts/btc-harami-monitor.js` 能快速确认今天的真实源码变化：双孕线监控移除了 1h 周期，只保留 4h/1d
- 结合 `find -newermt`、`git status --short`、关键状态文件抽样读取，可以把“源码调整”“运行状态推进”“图片/日志产物”分开归类，提升复盘可信度
- 外部交易/市场 API 自动化不仅要看代码逻辑，还要把凭据有效性、401/429 处理和密钥存放方式视为运行可靠性的一部分

**下次注意**:
- 明天复盘前优先修复 `dev-daily-review` 的 cron 路径，不要继续每天先失败一次再 fallback
- 若有开发动作，及时写入 `memory/dev/dev-YYYY-MM-DD.md`，至少记录“改了什么、为什么改、影响范围”，减少复盘对工作区考古的依赖
- 对 BTC 双孕线这类提醒型脚本，调整监控周期后要观察是否漏报关键形态，并把“过滤噪音 vs 覆盖率”的取舍记录清楚
- eDMT、图片生成、监控状态等运行产物不要直接当作开发成果；只有源码、脚本、配置或文档策略变化才计入开发复盘


### 2026-04-29

**发现的问题**:
- 定时任务仍引用 `skills/dev-daily-review/scripts/generate_review.sh`，但真实可执行脚本实际位于 `/root/.openclaw/workspace/dev-daily-review/scripts/generate_review.sh`，路径漂移问题今天依旧存在
- 任务说明要求读取 skill 内部的 `docs/AI-KNOWLEDGE-BASE.md`，但真实知识库在 `/root/.openclaw/workspace/docs/AI-KNOWLEDGE-BASE.md`，说明文档路径约定仍未统一
- 今天复盘脚本虽然能运行，但 `memory/dev/dev-2026-04-29.md`、`issues.md`、`improvements.md`、`tech-debt.md` 仍缺失，导致结果退化为 `No dev log for today` + 粗粒度工作区状态
- 从当日变更看，主要新增是 eDMT 运行状态、SQLite 数据库、日志、图表和监控输出，真实源码级开发证据不足；如果不区分“运行产物”和“开发成果”，复盘会继续失真

**改进的方案**:
- 为 `dev-daily-review` 增加固定的路径自检与 fallback：优先按任务说明路径执行，失败后自动定位真实脚本与真实知识库路径继续处理
- 补齐 `memory/dev/dev-YYYY-MM-DD.md`、`issues.md`、`improvements.md`、`tech-debt.md` 四类输入源，让复盘优先依赖结构化开发记录，而不是长期依赖工作区考古
- 在复盘逻辑中显式区分“代码/文档开发”和“运行数据刷新/状态推进”，当天若只有后者，应直接输出“今日无开发记录”或标注为运行更新
- 对 eDMT 这类长流程项目继续保留 SQLite + watchdog + checkpoint 的状态沉淀方式，但要把运行日志与源码目录边界再拉清楚，提升自动总结的信噪比

**学到的技能**:
- 用 `find /root/.openclaw/workspace -maxdepth 4` 快速定位真实脚本和知识库文件，是修正 cron/文档路径漂移的高效办法
- 当复盘脚本输入为空时，可通过 `git status --short`、`find -newermt` 和关键文件抽样读取进行降级分析，并进一步判断哪些只是运行产物
- 通过抽样读取状态文件（如 `harami-state.json`）和当日新增的日志/数据库/图表，可以较可靠地区分“系统在跑”与“今天写了新代码”
- 复盘自动化里，“路径一致性 + 输入源完整性 + 开发/运行分类”本身就是核心工程能力，不是附属细节

**下次注意**:
- cron、skill 目录、真实脚本、知识库文件四者的路径约定必须统一，不然自动化会反复卡在同一个低级错误上
- 如果当天只有数据刷新、图表生成、状态推进，没有明确源码或文档开发，就不要硬凑开发成果
- 每天若确有开发，最好同步补一条 `memory/dev/dev-YYYY-MM-DD.md`，这样复盘与知识沉淀才不会长期退化
- 长流程项目要继续把运行输出、缓存和源码分层存放，避免后续自动分析被大量运行产物淹没

### 2026-04-28

**发现的问题**:
- 定时任务仍把复盘脚本写成 `skills/dev-daily-review/scripts/generate_review.sh`，但真实可执行路径实际在 `/root/.openclaw/workspace/dev-daily-review/scripts/generate_review.sh`，路径漂移问题今天依旧存在
- 复盘输入源仍然不完整：`memory/dev/dev-2026-04-28.md`、`issues.md`、`improvements.md`、`tech-debt.md` 均缺失，导致脚本只能给出空日志和粗粒度 git 状态
- eDMT 链路今天虽然持续推进，但“扫描 / 校验 / 候选池 / mint 执行”仍分散在多份脚本与状态文件中；若缺少统一记录，后续复盘和排障成本会继续升高
- 主账号线索文件里仅有脱敏私钥，虽然能确认地址归属，但不能直接接入真实签名流程，说明敏感资产接入链路仍存在最后一公里缺口

**改进的方案**:
- 继续把 eDMT 主流程收束到 SQLite + 自动循环体系：扫描结果、候选状态、校验结果和 mint 记录尽量以数据库或统一状态文件为准，减少脚本各自维护孤岛状态
- 针对复盘任务本身，应该把“预期路径 + 自动探测真实脚本路径”做成固定前置检查，避免 cron 每天先失败一次再补救
- 在校验链路上采用 `0.5 <= burn < 1.3` 的持续自动循环，并通过 watchdog / progress checkpoint 输出增量进度，已经证明比一次性手工跑批更稳
- 为真实 mint 接入预留明确入口：统一主钱包读取路径为 `/root/.openclaw/workspace/vault/evm-wallet-main.json`，后续只需补齐未脱敏凭据即可无缝接入

**学到的技能**:
- 可以把 eDMT 长流程拆成“SQLite 主状态 + 自动循环 worker + watchdog 状态观测 + 文本/JSON 导出视图”的分层结构，这样更适合长时间运行与中断恢复
- 在 archive 校验场景里，将失败检查单独记为 `error != NULL`，并与 `has_archive = NULL` 区分开，能避免把网络失败误判成未 mint
- 用 schema migration 自动补齐 SQLite 旧字段（如 `last_seen_at`、`error`、`status_code`）是低摩擦演进旧库的有效办法
- 当链上主钱包信息涉及敏感数据时，可以先用脱敏文件完成地址确认和流程联调，把真实签名入口延后到凭据齐备时再接入，能兼顾安全和开发推进

**下次注意**:
- `dev-daily-review` 不能再长期依赖缺失的 `memory/dev/*` 输入源；哪怕每天只记几行，也比让复盘长期退化成工作区考古强
- cron、skill 说明、真实脚本位置必须统一，不然这种低级路径错误会持续吞掉自动化收益
- eDMT 相关脚本已经很多，后续应继续压缩入口数量，优先保留稳定主链路，减少旁路脚本和重复状态文件
- 涉及真实钱包接入时，要明确区分“地址确认”“脱敏演练”“真实签名”三个阶段，避免误把测试输入当成可直接上链的正式凭据

### 2026-04-27

**发现的问题**:
- 定时任务说明仍把复盘脚本写成 `skills/dev-daily-review/scripts/generate_review.sh`，但真实可执行文件实际位于 `/root/.openclaw/workspace/dev-daily-review/scripts/generate_review.sh`，路径漂移问题今天仍然存在
- `skills/dev-daily-review` 目录下依旧只有 `SKILL.md`，skill 说明与可执行实现分离，导致“按 skill 路径执行”会直接失败
- `memory/dev/dev-2026-04-27.md`、`issues.md`、`improvements.md`、`tech-debt.md` 仍未补齐，说明复盘脚本虽然存在，但结构化输入源仍然缺失
- 今天的开发以 eDMT 扫描链路重构为主，但当前工作区存在大量未跟踪文件与缓存产物，如果不区分源码、数据、缓存，自动复盘很容易失真
- 早期方案同时维护多份 JSON 状态（候选、进度、已检查结果），状态分散，后续查询、去重和增量续跑都比较脆弱

**改进的方案**:
- 将 eDMT 扫描流程从单 RPC / 纯 JSON 文件流，逐步升级为“多 RPC 并发扫描 + SQLite 落库 + 按需导出 JSON 视图”的架构，降低长流程中断和状态分裂风险
- 增加 `edmt-multi-rpc-scan.py`，支持多 RPC、权重分配、并行 worker、续跑起点持久化，把扫描吞吐和容错能力一起提升
- 增加 `edmt_json-to-sqlite.py` 作为迁移桥，把旧 JSON 状态一次性灌入 SQLite，避免历史数据因架构切换丢失
- 增加 `edmt-diff-filter.py` 与 `edmt-export-from-sqlite.py`，把“未检查候选差量探测”和“外部 JSON 导出”从主扫描逻辑中拆出，形成更清晰的分层
- 对复盘任务本身，应该增加路径自检与 fallback：先检查任务说明路径，再自动定位真实脚本位置，避免每天重复踩同一个路径坑

**学到的技能**:
- 用 SQLite 承接链上扫描状态很适合这类长时间、可恢复、需去重的任务；通过 `scan_state`、`completed_ranges`、`candidates`、`archive_checks` 四张表即可覆盖续跑、范围记录、候选存储和页面校验结果
- 多 RPC 并发扫描可以通过“范围切分 + 权重轮询分配 RPC + 线程池并行”实现，比单 RPC 顺序扫描更适合大区间历史块筛选
- 用差量过滤（`LEFT JOIN archive_checks` 查未检查候选）比反复全量重扫页面更高效，也更容易控制速率与失败重试
- 在架构迁移阶段保留 `JSON -> SQLite` 的导入桥，再提供 `SQLite -> JSON` 的导出脚本，是很实用的演进方式，兼顾兼容性与新架构稳定性
- 针对区块浏览页是否已归档的判断，可以通过抓取页面 `<title>` 并匹配归档标题模式快速分类，这是一种轻量但足够实用的页面判定方法

**下次注意**:
- 新建 skill 不能只保留 `SKILL.md`，要么把脚本真正放进 skill 目录，要么所有自动化任务统一指向真实实现目录，别再让文档路径和执行路径分家
- 长流程扫描任务优先避免把状态散落在多份 JSON 里；一旦出现“续跑、去重、增量检查、统计导出”需求，尽早落库会省很多后续维护成本
- 并发扫 RPC 时要继续关注错误率、单 RPC 质量和权重分配效果，否则高并发只会更快放大坏节点问题
- 每天若确有开发，最好同步补一条 `memory/dev/dev-YYYY-MM-DD.md`，这样复盘可以少依赖工作区考古，多依赖结构化输入


### 2026-04-26

**发现的问题**:
- 任务说明里的执行路径仍然写成 `skills/dev-daily-review/scripts/generate_review.sh`，但真实脚本位于 `/root/.openclaw/workspace/dev-daily-review/scripts/generate_review.sh`，说明 cron 路径与实际目录结构仍未统一
- `dev-daily-review` skill 目录下依然只有 `SKILL.md`，可执行脚本没有放进 skill 目录本体，导致“按 skill 路径执行”持续失败
- 今天脚本输出仍显示 `No dev log for today`，`issues.md` / `improvements.md` / `tech-debt.md` 也缺失，说明复盘输入源建设依然不完整
- 工作区今天有较多变化，但主要是 `data/liquidity-*.json`、图表 PNG、归档备份和状态文件刷新，属于运行产物与整理动作，不足以直接判定为新的功能开发

**改进的方案**:
- 统一 `dev-daily-review` 的真实落地位置：要么把脚本移入 `skills/dev-daily-review/scripts/`，要么修改 cron 固定指向 `/root/.openclaw/workspace/dev-daily-review/scripts/generate_review.sh`
- 给复盘流程增加“路径自检 + 自动回退定位”机制：先检查预期路径，不存在时自动扫描实际脚本位置再执行
- 补齐 `memory/dev/dev-YYYY-MM-DD.md`、`issues.md`、`improvements.md`、`tech-debt.md` 四类输入，让复盘从“猜工作区变化”变成“读取结构化开发记录”
- 将运行数据、图表、缓存、状态文件与真实源码/文档开发分开统计，避免把日常跑数误记为开发成果

**学到的技能**:
- 用 `find /root/.openclaw/workspace -maxdepth 4 \( -name 'AI-KNOWLEDGE-BASE.md' -o -path '*/dev-daily-review*' \)` 可以快速纠正 cron 和文档中的路径漂移问题
- 当复盘脚本能运行但输入为空时，可以结合 `git status --short`、`find -newermt` 和关键文件抽样读取做降级判断
- 通过抽样读取状态文件（如 `harami-state.json`）和数据产物（liquidity 图表/JSON）可以快速识别“这是运行更新，不是代码开发”
- Skill 说明文件与可执行实现分离时，自动化任务最容易在路径层面反复失败，路径一致性本身就是需要持续维护的工程资产

**下次注意**:
- 新增 cron 时不要只验证文档路径，要实际执行一次脚本并确认输入文件也存在
- 每天如果确实有开发动作，最好同步写一条 `memory/dev/dev-YYYY-MM-DD.md`，否则复盘会长期退化成工作区考古
- 对图表、缓存、归档、状态文件建立更明确的目录边界，提升自动复盘的信噪比
- 若当天只有运行数据刷新，应明确标注为“无开发记录”，不要硬凑开发成果

### 2026-04-25

**发现的问题**:
- cron 指定执行的 `skills/dev-daily-review/scripts/generate_review.sh` 依然不存在，当前 `skills/dev-daily-review` 目录下只有 `SKILL.md`，说明复盘技能仍未落地实现
- 今天工作区有更新，但主要集中在 `data/liquidity-storage.json`、`data/liquidity-monitor.json` 和流动性图表 PNG，属于数据刷新与运行产物，不是新的代码开发
- `git status` 中存在大量未跟踪文件和历史堆积内容，容易干扰“今天到底开发了什么”的判断，说明开发记录与运行产物尚未有效分层
- 仅靠 cron 里硬编码脚本路径执行复盘不稳健，一旦 skill 目录结构不完整，任务就会持续空转失败

**改进的方案**:
- 为 `dev-daily-review` skill 补齐最小可执行实现：至少新增 `scripts/generate_review.sh`，并在脚本中加入脚本缺失/输入不足时的降级分析逻辑
- 将每日复盘判断拆成两层：先区分“代码/文档开发”与“数据/图表更新”，避免把日常运行数据误判为开发成果
- 对工作区未跟踪文件进行分类管理，至少把缓存、图表、音频、临时打包文件和真实项目源码分开，提升复盘信噪比
- 复盘流程应优先输出“今日是否有真实开发”，若只有监控数据刷新，则明确标注为运行更新而非开发更新

**学到的技能**:
- 在脚本不存在的情况下，可以通过 `git status --short` + `find -newermt` + 关键文件抽样读取重建当日活动
- 读取结构化数据文件（如 `liquidity-monitor.json`、`liquidity-storage.json`）能快速判断当天是监控任务跑数，还是实际做了功能开发
- 复盘自动化里，先做“代码变更 vs 运行产物”分类，比直接汇总所有今日变更更准确
- 一个只有 `SKILL.md` 的 skill 本质上还只是说明卡片，不应被当作可执行能力依赖到 cron 里

**下次注意**:
- 新增或接入 cron 的 skill，必须先校验脚本实际存在且可执行
- 每日复盘要把“无开发，仅数据更新”单独作为合法结果，避免硬凑开发内容
- 尽量减少工作区根目录的临时文件堆积，否则会持续降低自动分析准确度
- 运行型项目最好把输出目录、缓存目录和源码目录严格分开，便于后续自动总结

### 2026-04-24

**发现的问题**:
- 定时任务要求执行的 `skills/dev-daily-review/scripts/generate_review.sh` 实际并不存在，当前 `dev-daily-review` skill 目录里只有 `SKILL.md`，说明复盘技能仍是“文档已建、实现缺失”的状态
- 复盘所需的知识库文件路径在任务说明里写成了 skill 内部的 `docs/AI-KNOWLEDGE-BASE.md`，但实际文件位于工作区根目录 `docs/AI-KNOWLEDGE-BASE.md`，路径约定不统一
- 当天没有可用 `git log` 提交输出，说明仅依赖 commit 历史不足以支撑每日复盘，需要结合未提交工作区变更与文档更新分析
- 工作区新增了大量文档、技能说明和监控脚本，但缺少统一的开发日志入口，容易让“项目整理/迁移”和“真实功能开发”混在一起

**改进的方案**:
- 为 `dev-daily-review` skill 补齐 `scripts/generate_review.sh` 与必要目录，避免 cron 长期调用空路径
- 统一复盘输入源路径：任务说明、skill 目录、知识库文件位置保持一致，避免一个写 skill 内 docs、一个放工作区根目录 docs
- 将每日复盘流程设计成多级降级：优先脚本产出，其次 `git log`，再其次 `git status + find -newermt + 关键文件抽样阅读`
- 从今天的文件变更看，适合把“项目文档整理”“技能目录补全”“监控脚本沉淀”视为独立开发活动分类，复盘时分别归档

**学到的技能**:
- 用 `find . -maxdepth 3 -type f` 和 `find workspace -newermt` 可以快速判定一个 skill 是“完整实现”还是“只有说明文件”
- 在没有 commit 的情况下，依然可以通过 `git status --short`、当天变更文件列表和关键文档内容重建开发脉络
- 读取项目总结类文档（如 `SUMMARY.md`、`DEPLOY.md`、`PROJECTS.md`）能帮助快速提炼“今天做了什么”和“系统目前卡在哪”
- 自动化复盘不应把“脚本执行失败”视为终点，而应该自动切换到工作区考古模式继续完成总结

**下次注意**:
- 新建 skill 不能只放 `SKILL.md`，至少要同步补齐 scripts、docs 和最小可执行路径
- cron 里的路径、知识库文档路径、skill 实际结构要定期校验，避免重复出现硬编码失效
- 每天若有真实开发，最好保留一份简短开发日志或 commit，能显著提高复盘质量
- 要区分“运行产物/缓存更新”和“真实代码与文档开发”，避免复盘内容失真

### 2026-04-23

**发现的问题**:
- 定时任务给出的脚本路径 `skills/dev-daily-review/scripts/generate_review.sh` 与实际可执行路径不一致，真正脚本位于 `dev-daily-review/scripts/generate_review.sh`
- 今日缺少 `memory/dev/dev-2026-04-23.md` 开发日志，导致复盘主要依赖 git 状态和文件变更降级分析
- `issues.md`、`improvements.md`、`tech-debt.md` 均不存在，说明开发复盘输入源还不完整

**改进的方案**:
- 复盘任务在脚本路径失效时，先自动定位实际 skill 目录，再继续执行生成脚本
- 当日开发日志缺失时，fallback 到 `git status --short` 与当日文件变更分析，避免复盘任务直接失效
- 后续应统一 `dev-daily-review` 的目录约定，并补齐 issues / improvements / tech-debt 等输入文件

**学到的技能**:
- 用 `find` 快速校验 skill 实际目录和脚本位置，修正 cron 中的硬编码路径问题
- 复盘任务可通过“脚本输出 + git 状态 + 当日变更文件”组合做稳健降级
- 在自动化复盘场景里，路径校验和输入源完整性检查应作为第一步

**下次注意**:
- 给 cron 配置脚本路径时，要以实际工作区结构为准，不要只按预期目录命名
- 开发类自动化任务要保留降级路径，避免单点依赖某个日志文件或脚本
- 如果当天确有开发，最好同步写入 `memory/dev/dev-YYYY-MM-DD.md`，便于后续知识沉淀


### 2026-04-20

**发现的问题**:
- `skills/dev-daily-review` 目录下的 `scripts/generate_review.sh` 依然缺失，这个问题从 2026-04-17 就存在但未修复
- PROJECTS.md 表格中包含 GitHub 列和独立链接列，数据冗余

**改进的方案**:
- 简化 PROJECTS.md 表格：移除单独的 GitHub 列，改为在文档顶部添加合集仓库链接
- 更新 PROJECTS.md 维护时间为 2026-03-22

**学到的技能**:
- 项目文档精简技巧：删除冗余列，提取共性链接到文档顶部
- 复盘脚本缺失时应 fallback 到 git/git diff 分析

**下次注意**:
- 定时复盘任务依赖的脚本文件应该在 SKILL.md 中明确说明，并确保 scripts 目录存在
- 同一信息不要在多处重复出现（GitHub 链接既在列中又在单独列中）

---

### 2026-04-17

**发现的问题**:
- `skills/dev-daily-review` 目录下缺少 `scripts/generate_review.sh`，导致每日开发复盘任务无法按预期执行
- 今日未发现明确的代码提交或源码级开发变更，现有更新主要是运行产物和数据文件，说明“开发活动”和“运行数据更新”尚未区分
- 当前复盘流程对脚本缺失缺少降级处理，失败后无法自动切换到 git / 文件变更分析

**改进的方案**:
- 为 `dev-daily-review` skill 补齐 `scripts/generate_review.sh`，统一从 git log、工作区变更、关键文档中生成日报
- 在复盘流程中增加降级策略：脚本不存在时，自动改用 `git log`、`git status`、当日文件变更进行分析
- 将运行产物、缓存、图表数据与源码开发记录分离，避免把数据更新误判为开发成果

**学到的技能**:
- 可以通过 `git log --since/--until` + `git status --short` + `find -newermt` 组合快速还原当日开发活动
- 复盘类自动化任务需要同时校验“skill 描述”和“实际脚本文件”是否一致
- 在自动化流程中加入降级方案，比单点依赖脚本更稳健

**下次注意**:
- 新建 skill 时不要只写 `SKILL.md`，要同步补齐脚本与目录结构
- 定时任务上线前应做一次可执行性检查，避免 cron 到点才暴露缺失文件问题
- 区分源码修改与运行产物更新，复盘时优先基于代码和文档变更判断是否有开发内容


### 2026-03-21

**发现的问题**: 
- Git Publish Tool 存在安全性风险，需要多轮代码审核
- 开发日志记录不够完善
- 缺少自动化复盘机制

**改进的方案**:
- 添加 6 轮安全性修复和代码审核
- 为 git-publish.js 添加安全检查机制
- 支持自动发布到 GitHub 仓库、topics 和 release
- 实现自动同步到 openclaw-skills 合集

**学到的技能**:
- GitHub API 集成与自动化发布流程
- 多轮代码安全审核实践
- 开源项目合集整理与优化
- 项目文档规范化（添加英文名、中文名、功能概述、唤醒词）

**下次注意**:
- 开发过程中及时记录问题和解决方案
- 重视安全性审核流程
- 保持开发日志的完整性

### 2026-03-22

**发现的问题**: 
- assets.js 文件丢失（未提交到 git）
- Node.js canvas 依赖无法安装（node-gyp 编译失败）
- 持仓数据需要脱敏处理

**改进的方案**:
- 使用 Binance 公开 API 获取实时价格（无需 API key）
- 创建持仓配置文件 vault/assets-holdings.json 集中管理
- 采用 Python matplotlib 替代 Node.js canvas 生成图表
- 数量取整实现脱敏

**学到的技能**:
- Binance 公开 API 免密钥调用方式
- Python 图表生成（matplotlib）
- 敏感数据脱敏处理
- 资产报告自动化脚本开发

**下次注意**:
- 重要文件及时提交到 git 仓库
- 优先考虑无外部依赖的解决方案
- 开发成果及时归档保存

### 2026-03-29

**发现的问题**: 
- 双孕线回测胜率计算不准确
- 做空盈亏判断逻辑有误
- 未考虑交易手续费（双向0.1%）
- 缺少未结算状态的统计
- 通知可能重复发送（缺少唯一ID）
- 每次都从网络获取K线数据，效率低

**改进的方案**:
- 新增本地K线缓存系统 (cache/kline-cache.js)
  - 支持1h/4h/1d三个时间周期
  - 增量更新机制，避免重复请求
  - 每天6点自动运行增量更新
- 回测胜率计算修正：
  - 增加趋势验证条件（上涨/下跌背景）
  - 统一扣除双向手续费(0.1%)
  - 修正做空盈亏判断逻辑
  - 添加未结算状态统计
- 使用 `timeframe+timestamp` 作为唯一ID，避免重复通知
- 监控脚本优先读取本地缓存，网络作为备用

**学到的技能**:
- K线数据本地缓存架构设计（增量更新 vs 全量刷新）
- ccxt 库 fetchOHLCV 的 since 参数用法
- 加密货币交易手续费计算（双向扣费）
- 形态识别中的趋势背景验证
- 唯一ID设计避免重复通知

**下次注意**:
- 量化策略回测必须考虑手续费滑点
- 孕线形态需要足够的趋势背景支撑才有效
- 数据获取优先考虑本地缓存，减少API调用
- 使用增量更新时注意时间戳连续性校验

### 2026-03-24

**发现的问题**: 
- MiMo API 之前余额不足导致无法使用
- TTS 语音需要温柔一点的风格

**改进的方案**:
- 充值后 MiMo API 可用
- 创建 mimo-api skill：OpenAI 兼容接口，支持文本和 TTS
- 创建 mimo-tts skill：免费 TTS 语音合成，使用 Microsoft Edge TTS 作为备用

**学到的技能**:
- MiMo API 调用方式：需要 user + assistant 两条消息才能合成语音
- 返回格式：mp3
- 可用音色：mimo_default, default_en, default_zh
- Skill 目录结构和创建方法

**下次注意**:
- 用户偏好：语音要更温柔一点
- 平时互动可以更亲切

### 2026-04-05

**发现的问题**:
- K线数据每次都从网络获取，效率低且浪费API调用
- 回测胜率计算不准确（缺少趋势验证、手续费扣除不完整）
- 做空盈亏判断逻辑有误
- 通知可能重复发送（缺少唯一ID）

**改进的方案**:
- 新增本地K线缓存系统 (cache/kline-cache.js)
  - 支持1h/4h/1d三个时间周期
  - 增量更新机制，避免重复请求
  - 每天6点自动运行增量更新
- 回测胜率计算修正：
  - 增加趋势验证条件（上涨/下跌背景）
  - 统一扣除双向手续费(0.1%)
  - 修正做空盈亏判断逻辑
  - 添加未结算状态统计
- 使用 `timeframe+timestamp` 作为唯一ID，避免重复通知
- 监控脚本优先读取本地缓存，网络作为备用

**学到的技能**:
- K线数据本地缓存架构设计（增量更新 vs 全量刷新）
- ccxt 库 fetchOHLCV 的 since 参数用法
- 加密货币交易手续费计算（双向扣费）
- 形态识别中的趋势背景验证
- 唯一ID设计避免重复通知

**下次注意**:
- 量化策略回测必须考虑手续费滑点
- 孕线形态需要足够的趋势背景支撑才有效
- 数据获取优先考虑本地缓存，减少API调用
- 使用增量更新时注意时间戳连续性校验
