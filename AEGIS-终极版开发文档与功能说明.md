# AEGIS 量化交易系统《终极版》开发文档与功能说明

本文档面向“维护 / 二次开发 / 部署运维”场景，覆盖系统架构、模块职责、配置项、API、运行机制、风控与保护、数据与报表、排障手册与上线验收清单。

“终极版”的含义：不是承诺代码永远不变，而是把**长期运行必需的规则、红线、扩展点、排障与验收清单**一次性写全，让系统可以通过“配置驱动 + 插件式扩展”持续演进，而不是靠频繁改核心逻辑来续命。

> 重要安全提示（必须执行）
> - 请勿在仓库/群聊/工单中泄露任何 API Key、邮箱授权码、Telegram Token。
> - 只使用“最小权限”交易所 API（禁止提币权限）。
> - 仓库存在 `env.example`/历史备份等文件时，默认按“已泄露”处理：上线前统一轮换密钥。
> - 生产环境禁止把 Dashboard 直接暴露公网；必须加反代鉴权/白名单/安全组。

---

## 1. 项目概览

**核心目标**
- 面向 Binance USDT 永续（binanceusdm）的实盘量化系统：以网格为现金流底盘、以狙击捕捉极端波动机会，并配套多币种资金分配、风控、熔断、水位线保护、外部仓位接管、通知与报表。

**技术栈**
- Node.js 18+
- CCXT（binanceusdm）
- Express（含 CORS/helmet/compression）
- PM2（守护/进程管理）
- winston（日志）
- moment-timezone（统一北京时间工具）

**关键入口**
- 系统入口：`src/index.js` → `require('./backend/index')`
- 后端主进程：`src/backend/index.js`（AegisQuantSystem 初始化与 start 顺序）
- API 服务：`src/api/index.js`
- 配置中心：`src/config/index.js`（显式加载 `.env`）

> 参考路径（你本地“策略终极版”仓库）
> - [backend/index.js](file:///c:/Users/wangping/Desktop/%E7%AD%96%E7%95%A5%E7%BB%88%E6%9E%81%E7%89%88/src/backend/index.js)
> - [config/index.js](file:///c:/Users/wangping/Desktop/%E7%AD%96%E7%95%A5%E7%BB%88%E6%9E%81%E7%89%88/src/config/index.js)

---

## 2. 终极版设计原则（必须遵守的不变量）

### 2.1 风险红线（不通过“加钱/补仓位”解决）
- **最大回撤/日内亏损/总仓位比例**必须是硬阈值：触发即降级或停止新增风险。
- **reduce-only 是默认安全态**：当网络抖动、风控升温、资金水位不足时，系统必须能自动进入 reduce-only。
- **panic 一键全平必须可用**：任何时候都能触发紧急停止与全平。
- **扩散控制**：多币策略必须有上限，禁止扩散到不可控币种数量。

### 2.2 可观测性优先（先能解释，再谈优化）
- 每一笔下单/撤单/补单/退役/熔断/水位线触发都要能在日志/API 里解释原因（指标、阈值、模式、动作）。
- 任何收益/回撤统计必须以“扣除手续费与资金费率后的净值”为基准。

### 2.3 配置驱动（把“改代码”变成“改参数”）
- 与策略稳定性强相关的行为必须参数化：网格层数/间距/单笔、杠杆上限、狙击配额/冷却、选币频率、替换阈值、风控阈值、水位线阈值等。
- 核心模块必须可插拔：通知通道、报表、AI 分析、币池、外部仓位管理等。

---

## 3. 目录结构（核心模块职责）

以下为“你文档中列出的核心路径”，并补充与仓库一致的模块：
- `src/backend/index.js`：系统组装与启动顺序（AegisQuantSystem）
- `src/backend/core/exchange/BinanceClient.js`：交易所封装（CCXT）、下单/撤单/查询、重试/限流
- `src/backend/core/strategy/MatrixStrategyV3.js`：核心策略引擎（Grid + Sniper + 多币种 3+1 + 退役）
- `src/backend/core/coin/CoinSelector.js`：选币、评分、资金分配（3+1 分配）
- `src/backend/core/risk/DoctorGuardian.js`：风控核心（care level、回撤/亏损阈值等）
- `src/backend/core/protection/*`：SuperFuse / Waterline / EmergencyStop 等保护模块
- `src/backend/core/maintenance/SystemMaintenance.js`：维护与巡检（含交易方针巡检、日报巡检通知）
- `src/backend/core/notifications/TelegramNotifier.js`：Telegram 通知
- `src/backend/core/position/ExternalPositionManager.js`：外部仓位识别/接管/释放
- `src/backend/core/reports/*`：日报/周报/月报（生成与调度）
- `src/api/index.js`：Dashboard API（health/status/positions/open-orders/risk/panic…）
- `dashboard/`：静态面板与本地 server 脚本

---

## 4. 运行时架构与数据流

### 4.1 启动流程（后端主进程）
`src/backend/index.js` 中 AegisQuantSystem 典型初始化顺序（以实际代码为准）：
1. 初始化 BinanceClient（连接测试、余额、市场信息）
2. 初始化 DoctorGuardian（风控）
3. 初始化 MatrixStrategyV3（策略引擎）
4. 初始化 CoinPool / Evolution / AI 等可选模块
5. 初始化 SystemMaintenance / ExternalPositionManager / TelegramNotifier / ApiServer
6. 初始化保护模块：SuperFuse / EmergencyStop / Waterline
7. start 阶段依次启动：内存清理、备份、风控、熔断、水位线、健康检查、仓位监控、维护、策略、API、定时状态打印等

### 4.2 核心数据对象（建议统一字段）
- **Position（持仓）**：来自交易所 `getPositions()`，含 `symbol/side/contracts/notional/unrealizedPnl/leverage/liquidationPrice` 等
- **Open Orders（挂单）**：来自交易所 `getOpenOrders(symbol)`（逐 symbol 查询）
- **Selected Coins（选中币）**：CoinSelector 维护本轮“活跃/退役”列表
- **CoinState（币种状态）**：策略内部 `coinStates`（每币 `currentMode/gridLevels/activeOrders/stats`）
- **Retiring State（退役状态）**：`data/retiring_state.json`（3天退役执行）
- **Audit Events（审计事件，建议）**：每次策略决策的结构化记录（原因、阈值、动作、结果）

---

## 5. 策略与交易逻辑（终极版口径：清晰边界 + 可配置）

### 5.1 Grid（网格）策略
定位：震荡/弱趋势市场的现金流底盘。
- 关键参数来自 `config.strategy.grid` 与风控的杠杆/单笔比例约束：
  - `GRID_MIN_LAYERS / GRID_MAX_LAYERS`
  - `GRID_SPACING_MIN / GRID_SPACING_MAX`
  - `GRID_ORDER_SIZE_PERCENT`
  - `GRID_LEVERAGE`（建议与 `riskManagement.maxLeverage` 联动）
- 订单维护：策略主循环 + 订单维护循环保持“交易所挂单 ↔ 本地状态”一致。
- 终极版不变量：
  - 网格单应尽量使用 Maker，且要求 `minProfitMultiplier` 覆盖手续费与预估滑点。
  - 当进入 reduce-only 或风控升温时，应停止新增网格，只允许撤单与减仓平衡。

### 5.2 Sniper（狙击）策略
定位：暴跌/暴涨信号的趋势狙击单（机会单，不是常态单）。
- 触发条件：ADX、价格急变信号、风控等级、波动率阈值等（以 MatrixStrategyV3 为准）。
- 保护条件（必须具备）：
  - 总仓位上限（maxPositionRatio / maxPositionSize）
  - reserve 槽位锁（避免占用网格的生存资金）
  - 每日次数限制（狙击配额文件）
  - 冷却期（避免连续追涨杀跌）
- 退出路径：
  - 达到止盈/止损阈值 → reduce-only 平仓或回归网格
  - 触发熔断/水位线 → 强制停止新增风险并减仓

### 5.3 多币种“3+1”模式（必须说明清楚）
系统目标：固定资金下长期维持 **3 个活跃币种**，另保留 **1 个退役/过渡槽位**，避免扩散到 5/6 个币种。

配置（以 `src/config/index.js` 为准）：
- `multiCoin.enabled=true`
- `multiCoin.targetCoins=3`
- `multiCoin.maxCoins=4`
- `multiCoin.capitalPerCoin=500`（示例值，按你的资金规模改）
- `multiCoin.reservePercent=0.25`（预留资金比例）
- `multiCoin.updateInterval`（选币更新周期）
- `multiCoin.orderMaintenanceInterval`（挂单维护周期）
- `multiCoin.maxReplacePerCycle=1`（每轮最多替换 1 个币，防抖）

终极版不变量：
- 退役币（`isRetiring=true`）只允许减仓退出，不允许保留网格挂单。
- 发现“外部/孤儿持仓”必须优先纳入退役队列（安全优先）。
- 当退役完成释放槽位后，系统才允许“补位”新活跃币。

### 5.4 退役（3天退出）机制
定位：换币或发现孤儿持仓时，强制在 3 天内分批减仓退出，避免长期占用资金与风险。
- 状态持久化：`data/retiring_state.json`
- 执行方式：定时 `step_reduce` + `reduceOnly` 市价单；同时清空该币种挂单
- 结束条件：仓位为 0 且挂单为 0；从 `selectedCoins/coinStates` 清理

---

## 6. 风控与保护模块（终极版：动作可解释、可回放）

### 6.1 DoctorGuardian（风控核心）
职责：
- 维护 care level：GREEN / YELLOW / ORANGE / RED
- 计算回撤与日内损益阈值
- 提供 panic（紧急停止/全平）能力

推荐的“终极版动作表”：
- GREEN：正常交易
- YELLOW：降低网格密度/降低狙击配额/缩短持仓时长
- ORANGE：进入 reduce-only，禁止新增仓位，只允许减仓与撤单
- RED：触发 panic，全平并锁定交易一段时间（需明确恢复条件）

### 6.2 SuperFuseSystem（超级熔断）
职责：
- 分级熔断（告警/降级/封锁交易等）
- 支持注入 Telegram，触发时通知

终极版要求：
- 每次熔断必须记录：触发指标、阈值、触发时间、动作、解除条件。

### 6.3 WaterlineProtection（资金水位线）
职责：
- 基于可用资金/仓位比例触发保护
- 触发后进入 reduce-only 模式，限制新增风险

终极版要求：
- 触发后需要有“恢复策略”：水位恢复到阈值以上、并通过冷却期后才允许恢复新增。

### 6.4 EmergencyStop（紧急停止）
职责：
- 提供一键停止/一键全平通道，供 API 或人工运维触发

---

## 7. 交易执行层（BinanceClient / CCXT）终极版注意事项

必须明确的执行规则（建议写入策略与交易封装的“硬检查”）：
- 下单类型：limit / market；是否仅 maker；reduceOnly 的使用边界
- 并发与限流：`BINANCE_HTTP_TIMEOUT / CONNECT_RETRIES / RETRY_DELAY` 与交易所返回码的分类处理
- 幂等与一致性：下单后必须用订单查询确认；撤单必须确认撤单结果；状态不一致必须进入“安全态（reduce-only）”
- 滑点与断流：市场单风险要受限；遇到网络抖动应优先撤单与停止新增

---

## 8. API（Dashboard 数据接口）

API 由 `src/api/index.js` 提供。若设置 `API_SECRET`，启用简单的 `X-API-Key` 校验（除 `/health` 外）。

常用接口（按你现有文档口径）：
- `GET /health`
- `GET /api/status`
- `GET /api/dashboard/overview`（🆕 前端一目了然概览：服务健康/风控/策略/挂单估计）
- `GET /api/budget`（🆕 获取“前端输入预算”配置与有效预算）
- `POST /api/budget`（🆕 设置“量化总金额(USDT)”与币种百分比分配）
- `GET /api/runtime/status`（🆕 运行时凭证状态：Binance/邮箱是否已绑定）
- `POST /api/runtime/binance`（🆕 前端填写 Binance Key/Secret 后运行时绑定）
- `POST /api/runtime/email`（🆕 前端填写邮箱与 16 位授权码后运行时绑定）
- `GET /api/profit-isolation/status`（🆕 利润隔离状态）
- `POST /api/profit-isolation/settings`（🆕 配置利润隔离：开关/比例/最小划转）
- `POST /api/profit-isolation/run`（🆕 手动触发一次利润隔离：合约→资金账户）
- `GET /api/strategy/status`
- `POST /api/strategy/start | stop | reduce_only`
- `GET /api/positions`
- `GET /api/open-orders`（可带 `symbol`）
- `POST /api/positions/close` / `close_all`
- `GET /api/risk/status`
- `POST /api/risk/panic`
- `GET /api/maintenance/*`
- `GET /api/coinpool/*`
- `GET /api/external-position/*`

生产建议：
- 反代（Nginx/Caddy）+ HTTPS + 基础鉴权 + IP 白名单
- 禁止直接暴露在公网

### 8.1 Dashboard 前端要求（🆕 一目了然）
- 增加“量化总金额（USDT）”输入：后端必须按该金额作为交易预算上限，不得超过；并按币种百分比分配。
- 前端必须提供“刷新”与“自动刷新开关”，自动刷新默认开启。
- 前端必须明确展示：策略是否运行、是否 reduce-only、风控等级、熔断/水位线状态、挂单/持仓数量、预算有效值与更新时间。

---

## 9. 配置与环境变量（以实际仓库 `src/config/index.js` 为准）

### 9.1 配置读取
- `src/config/index.js` 会显式加载项目根目录 `.env`（路径解析到 `../../.env`）。

### 9.1.1 运行时预算配置（🆕 前端输入控制）
- 运行时会持久化一个预算配置文件：`data/trading_budget.json`
- 作用：前端输入“量化总金额（USDT）”后，系统将以该金额作为可用于策略的资金上限，并按币种百分比分配到每个币种的交易预算（退役币为 0）。
- 特点：不需要重启即可生效（由 API 写入文件，策略下一轮分配读取）。

### 9.2 实盘必需变量
- `BINANCE_API_KEY`
- `BINANCE_API_SECRET`
- `BINANCE_TESTNET=false`

### 9.3 端口与开关
- `BACKEND_PORT`（默认 3001）
- `DASHBOARD_PORT`（默认 3001，本地模式与 API 同端口）
- `AUTO_TRADING_ENABLED=true|false`
- `LOG_LEVEL`、`LOG_DIR`
- `API_SECRET`（建议开启）

本地安全模式（开发/本地部署推荐）：
- `LOCAL_SAFE_MODE`（默认开启；设为 `false` 才关闭）
- `BINANCE_ALLOW_REAL=true`：允许使用实盘 URL（否则强制 testnet）
- `TRADING_ARMED=true`：允许自动交易（否则强制关闭自动交易）

### 9.4 风控关键阈值（示例默认值来自代码）
基础风控：
- `MAX_STRATEGY_DRAWDOWN`（默认 -0.16）
- `MAX_GLOBAL_DRAWDOWN`（默认 -0.20）
- `MAX_DAILY_LOSS`（默认 -0.05）
- `MAX_POSITION_RATIO`（默认 0.5）
- `MIN_ORDER_SIZE`（默认 6）

riskManagement（实盘保守配置，代码内默认以 2000U 为基准）：
- `MAX_POSITION_SIZE`（默认 0.40）
- `MAX_DRAWDOWN`（默认 0.15）
- `MAX_TRADE_SIZE`（默认 0.05）
- `MAX_LEVERAGE`（默认 5）
- `GRID_LEVERAGE`（默认 3）
- `STOP_LOSS_PERCENT`（默认 0.02）
- `TAKE_PROFIT_PERCENT`（默认 0.05）
- `DAILY_MAX_LOSS`（默认 0.05）
- `MAX_POSITIONS`（默认 3）

多币 3+1：
- `COIN_UPDATE_INTERVAL`（默认 7天）
- `ORDER_MAINTENANCE_INTERVAL`（默认 900000ms）
- `COIN_REPLACE_SCORE_GAP`（默认 8）
- `COIN_BLACKLIST`（默认 BTC,ETH,BNB）
- `MAX_PRICE_PER_COIN`（默认 500）
- `COIN_TOP_N`（默认 40）

网格参数：
- `GRID_ENABLED`
- `GRID_MIN_LAYERS / GRID_MAX_LAYERS`
- `GRID_SPACING_MIN / GRID_SPACING_MAX`
- `GRID_ORDER_SIZE_PERCENT`

Telegram：
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_CHAT_ID`
- `TELEGRAM_DISPLAY_NAME`（可选：Telegram 消息中的显示名，默认“波段杀手”）

OpenAI（可选）：
- `OPENAI_API_KEY`
- `OPENAI_MODEL`
- `OPENAI_MONTHLY_BUDGET`
- `OPENAI_MAX_REQUESTS_PER_HOUR`

邮件（可选）：
- `EMAIL_ENABLED`、`EMAIL_HOST`、`EMAIL_PORT`、`EMAIL_USER`、`EMAIL_PASSWORD`、`EMAIL_RECIPIENT`

---

## 10. 本地开发与测试（建议固定化为终极版流程）

安装：
```bash
npm install
```

开发启动：
```bash
npm run dev
```

建议长期保留的测试项（以仓库 scripts 为准）：
- 配置校验（必须在无密钥时也能跑通“dry-run”）
- 交易所连接测试（testnet/实盘开关）
- Telegram/Email 通道测试
- 策略 dry-run（不下单，只输出决策与拟下单）
- 风控触发回放（模拟回撤/水位线/熔断）

---

## 11. 生产部署（PM2）

使用 `ecosystem.config.js`：
- name：`aegis-quant`
- script：`./src/index.js`
- env：`NODE_ENV=production`、`AUTO_TRADING_ENABLED=true`
- logs：`logs/out.log`、`logs/error.log`

---

## 12. 运维观察与排查手册（Runbook）

### 12.1 判断“3+1 是否正常”的最小集合（3 个接口）
1. `GET /api/status` → `strategyStatus.multiCoin.totalCoins` ≤ 4
2. `GET /api/open-orders` → 只有活跃币有挂单；退役币挂单应为 0
3. `GET /api/positions` → 退役币 contracts 是否按计划下降

### 12.2 常见现象解释
- 挂单数短时不满：撤单/补单/网格重建中正常（通常 1~2 个循环恢复）
- 出现多个退役币：多为外部/历史遗留持仓被纳入退役队列（安全优先）
- 启动失败大量 timeout：通常 Binance 网络不稳定或限流/阻断；检查 DNS、出站规则、超时与重试配置

### 12.3 一键应急动作（必须熟练）
- reduce-only（停止新增风险）
- panic（全平 + 停止策略）
- 撤单（清理挂单，避免异常成交）

---

## 13. 二次开发指南（扩展点）

推荐扩展点（终极版要求：新增功能尽量不改核心逻辑）：
- 新策略：`src/backend/core/strategy/*`（与 StrategyCoordinator 集成）
- 新风控规则：`src/backend/core/risk/DoctorGuardian.js`
- 新巡检项：`src/backend/core/maintenance/SystemMaintenance.js`
- 新通知通道：新增 notifier 并注入 system（与 Telegram 并行）
- 新 Dashboard：扩展 `src/api/index.js` 接口并在 `dashboard/` 消费

---

## 14. 上线前验收清单（必须逐条打勾）

**安全**
- API Key 无提币权限；已轮换；未写入仓库
- Dashboard 不暴露公网（或已反代鉴权 + 白名单）

**连通性**
- Binance 连接测试通过（超时/重试配置生效）
- 获取余额/持仓/挂单无报错

**交易执行**
- dry-run 与实盘下单切换明确可控（AUTO_TRADING_ENABLED）
- reduceOnly 下单可用；撤单可用；订单查询可用

**风控**
- DoctorGuardian 级别切换可触发对应动作
- 水位线触发后进入 reduce-only
- panic 可全平并阻止继续下单

**运行稳定性**
- 日志无敏感泄露；关键动作有结构化日志
- 备份与恢复流程可用

---

## 15. 竞品/截图对照（把“UPlus截图现象”转化为自建需求）

你提供的截图展示了典型的“合约双向 + 大量挂单 + reduce-only 平仓单 + Maker 成交 + 资金费”形态。若你希望 AEGIS/自建系统达到同等级别能力，终极版应确保：
- 支持 Hedge Mode（同币对多空并存）与持仓分侧管理（可选，取决于策略）
- 支持高频挂单维护（挂单量大时仍能控并发与限流）
- 支持 reduce-only 作为默认安全态与应急态
- 把资金费率、手续费、滑点统一纳入净收益统计与风控阈值
