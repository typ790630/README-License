# 我们的版本（AEGIS）系统架构文档

## 系統概覽

我们的版本（AEGIS）是一個真實資金運行的量化交易系統，具備以下特性：

- ✅ 真實對接 Binance 永續合約
- ✅ Matrix Strategy V3（雙模式：Sniper + Grid）
- ✅ AI 驅動的自動進化系統（OpenAI GPT-4）
- ✅ 三層風控保護（Doctor Guardian）
- ✅ 實時 Dashboard 監控

## 核心架構

```
┌─────────────────────────────────────────────────────────┐
│                    Frontend Dashboard                    │
│  (6 Pages: Overview / Curve / Evolution / Strategy /    │
│   Risk / Account)                                        │
└──────────────────┬──────────────────────────────────────┘
                   │ REST API
                   ↓
┌─────────────────────────────────────────────────────────┐
│                      API Layer                           │
│  (Express.js - Port 3001)                                │
└──────────────────┬──────────────────────────────────────┘
                   │
      ┌────────────┼────────────┬────────────┐
      ↓            ↓            ↓            ↓
┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐
│ Strategy │ │   Risk   │ │    AI    │ │ Exchange │
│  Engine  │ │ Guardian │ │Evolution │ │  Client  │
└──────────┘ └──────────┘ └──────────┘ └──────────┘
      │            │            │            │
      └────────────┴────────────┴────────────┘
                   │
                   ↓
         ┌─────────────────┐
         │  Binance API    │
         │  (USDT Futures) │
         └─────────────────┘
```

## 模塊說明

### 1. Exchange Layer（交易所層）

**文件**: `src/backend/core/exchange/BinanceClient.js`

**職責**:
- 連接 Binance API（測試網/實盤網）
- 賬戶查詢（餘額、持倉、權益）
- 下單執行（市價單、限價單）
- 行情訂閱（WebSocket 實時價格）
- K 線數據、資金費率查詢

**關鍵方法**:
- `getBalance()` - 獲取餘額
- `getPositions()` - 獲取持倉
- `marketOrder()` - 市價單
- `closePosition()` - 平倉
- `closeAllPositions()` - 全部平倉（緊急）

### 2. Strategy Layer（策略層）

**文件**: `src/backend/core/strategy/MatrixStrategyV3.js`

**雙模式策略**:

#### A. Sniper（狙擊模式）
- **觸發條件**: ADX ≥ 強趨勢閾值 + 鯨魚信號
- **行為**: 市價單快速進出
- **倉位**: 20-30% 資金
- **目標**: 單次 3-8% 收益

#### B. CashFlow Grid（網格模式）
- **觸發條件**: 震盪市（ADX < 20）
- **行為**: 動態網格，多空可同時存在
- **倉位**: 每層 5%
- **目標**: 持續現金流

**策略決策邏輯**:
```javascript
if (ADX >= threshold && WhaleSignal && CareLevel == GREEN) {
  execute Sniper Mode
} else {
  execute Grid Mode
}
```

**強制風控**:
- -16%: 單策略止損
- -20%: 全局熔斷

### 3. Risk Control Layer（風控層）

**文件**: `src/backend/core/risk/DoctorGuardian.js`

**三層風控架構**:

#### Layer 1: Pre-Trade（下單前檢查）
- 餘額充足性
- 最小下單額（≥ 6 USDT）
- 倉位限制（≤ 50% 總資金）
- API 速率限制

#### Layer 2: Runtime（實時監控）
每秒執行：
- 回撤計算（DD%）
- 倉位暴露分析
- API 健康度檢查
- 資金費率風險

#### Layer 3: Emergency（緊急熔斷）
- Panic Button - 立即全平
- 全局止損觸發
- 網路異常保護

**Care Level 狀態機**:
```
GREEN   → 正常運行（全速）
YELLOW  → 降低倉位（警告）
ORANGE  → 只減不加（危險）
RED     → 緊急凍結（熔斷）
```

### 4. AI Evolution Layer（AI 進化層）

**文件**: `src/backend/core/ai/SelfEvolutionAgent.js`

**自動進化流程**:

```
1. 收集實盤數據（≥ 7 天）
   ↓
2. AI 分析表現（OpenAI GPT-4）
   ↓
3. 生成候選參數
   ↓
4. Shadow 回測（Gate 1）
   ├─ 通過 → 繼續
   └─ 失敗 → 放棄
   ↓
5. 小倉位實盤測試（Gate 2）
   ├─ 通過（Sharpe > 1.5）→ 繼續
   └─ 失敗 → 放棄
   ↓
6. 逐步放大倉位
   10% → 20% → 50% → 100%
   ↓
7. 熱更新參數（不重啟）
   ↓
8. 保留回滾能力（緊急恢復）
```

**AI 約束**:
- ❌ 不直接控制倉位
- ❌ 不繞過風控
- ✅ 只優化參數
- ✅ 必須通過雙重驗證

**成本控制**:
- 每小時最大調用次數
- 月度預算上限
- API 超時降級

### 5. API Layer（API 層）

**文件**: `src/api/index.js`

**端點列表**:

| 端點 | 方法 | 說明 | 對應頁面 |
|------|------|------|----------|
| `/api/status` | GET | 系統總覽 | 頁面 1 |
| `/api/profit_details` | GET | 實盤曲線 | 頁面 2 |
| `/api/evolution/status` | GET | Evolution 狀態 | 頁面 3 |
| `/api/evolution/logs` | GET | 進化日誌 | 頁面 3 |
| `/api/strategies` | GET | 策略配置 | 頁面 4 |
| `/api/strategy/start` | POST | 啟動策略 | 頁面 4 |
| `/api/risk/status` | GET | 風控狀態 | 頁面 5 |
| `/api/risk/panic` | POST | Panic Button | 頁面 5 |
| `/api/positions` | GET | 當前持倉 | 頁面 6 |

### 6. Dashboard（前端）

**文件**: `dashboard/index.html`

**6 個頁面**:
1. **實盤總覽** - 淨值、盈虧、指標、Guardian 狀態
2. **實盤曲線** - 淨值曲線、成交統計
3. **Evolution** - 進化狀態、參數對比、日誌流
4. **策略配置** - 模式切換、參數調整、開關控制
5. **風控中心** - Care Level、暴露分析、Panic Button
6. **賬戶操作** - 持倉列表、手動平倉

## 數據流

### 實盤交易流程

```
Market Data (Binance WS)
  ↓
TechnicalIndicators.analyzeMarketState()
  ↓
MatrixStrategyV3.execute()
  ↓
DoctorGuardian.checkPermission()
  ├─ RED → 拒絕
  ├─ ORANGE → 僅減倉
  └─ GREEN/YELLOW → 允許
  ↓
BinanceClient.marketOrder()
  ↓
Order Executed（真實下單）
  ↓
Log to Database
```

### Evolution 流程

```
Performance Data (實盤)
  ↓
SelfEvolutionAgent.collectPerformanceData()
  ↓
OpenAI API (GPT-4 分析)
  ↓
新參數建議
  ↓
ShadowBacktest (Gate 1)
  ↓
SmallPositionLiveTest (Gate 2)
  ↓
Apply New Parameters (熱更新)
```

## 技術棧

| 層級 | 技術 |
|------|------|
| 後端 | Node.js + Express |
| 交易所 | ccxt (Binance USDM) |
| 技術指標 | technicalindicators |
| AI | OpenAI API (GPT-4) |
| 前端 | Vanilla JS + HTML/CSS |
| 進程管理 | PM2 |
| 日誌 | Winston |

## 配置文件

| 文件 | 說明 |
|------|------|
| `.env` | 環境變量（API 密鑰等） |
| `src/config/index.js` | 系統配置中心 |
| `ecosystem.config.js` | PM2 配置 |

## 安全機制

1. **API 密鑰保護**
   - 存儲在 `.env`（不提交到 Git）
   - 禁用提現權限

2. **多層止損**
   - 單策略 -16%
   - 全局 -20%
   - 每日 -5%

3. **倉位限制**
   - 最大 50% 總資金
   - 單筆 ≥ 6 USDT

4. **AI 成本控制**
   - 每小時調用上限
   - 月度預算上限

5. **緊急措施**
   - Panic Button 隨時可用
   - 回滾機制（參數恢復）

## 日誌系統

```
logs/
  ├── combined.log      # 所有日誌
  ├── error.log         # 錯誤日誌
  ├── STRATEGY.log      # 策略決策
  ├── RISK.log          # 風控觸發
  ├── EVOLUTION.log     # AI 進化
  └── EXCHANGE.log      # 交易所操作
```

## 性能指標

| 指標 | 目標 |
|------|------|
| Sharpe Ratio | > 1.5 |
| 最大回撤 | < -20% |
| 勝率 | > 55% |
| 盈虧比 | > 1.5 |
| API 延遲 | < 500ms |

## 擴展性

系統設計支持：
- ✅ 多交易所（通過 ccxt）
- ✅ 多幣種（修改 symbol）
- ✅ 更多策略模式（繼承 MatrixStrategyV3）
- ✅ 不同 AI 模型（替換 OpenAI API）
- ✅ 數據庫持久化（PostgreSQL / Redis）

---

**版本**: 1.0.0  
**最後更新**: 2026-01-18  
**狀態**: Production Ready（測試網驗證後）
