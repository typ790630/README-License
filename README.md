# 🦅 AEGIS 實盤量化交易系統

**⚠️ 警告：這是真實資金運行的量化系統，非 Demo**

## 系統特性

- ✅ 真實對接 Binance 永續合約
- ✅ AI 驅動策略分析（OpenAI GPT-4）
- ✅ 自動進化升級系統
- ✅ 三層風控保護
- ✅ 四種盈利模式（趨勢狙擊、網格、資金費率、對沖）

## 快速開始

### 1. 安裝依賴

```bash
npm install
```

### 2. 配置環境變量

```bash
cp .env.example .env
# 編輯 .env 填入你的 API 密鑰
```

### 3. 初始化數據庫

```bash
npm run init:db
```

### 4. 測試 Binance 連接

```bash
npm run test:binance
```

### 5. 啟動系統（開發模式）

```bash
npm run dev
```

### 6. 生產部署（PM2）

```bash
pm2 start ecosystem.config.js
pm2 save
pm2 startup
```

## 系統架構

```
├── src/
│   ├── backend/              # 後端核心
│   │   ├── index.js         # 主入口
│   │   ├── core/            # 核心模塊
│   │   │   ├── strategy/    # 策略引擎
│   │   │   ├── risk/        # 風控系統
│   │   │   ├── ai/          # AI 進化
│   │   │   └── exchange/    # 交易所接口
│   ├── api/                 # REST API
│   ├── database/            # 數據庫
│   └── utils/               # 工具函數
├── dashboard/               # 前端 Dashboard
├── logs/                    # 日誌目錄
└── docs/                    # 文檔
```

## 系統頁面

1. **實盤總覽** - 賬戶淨值、今日盈亏、實時指標
2. **實盤曲線** - 淨值曲線、成交統計
3. **Evolution** - 自動進化面板、參數演化
4. **策略配置** - 策略模式、ADX 閾值、開關控制
5. **風控中心** - Care Level、倉位暴露、Panic Button
6. **系統日誌** - 實時日誌流（策略/鯨魚/風控/系統）

## 風控機制

- **Layer 1**: Pre-Trade 下單前檢查
- **Layer 2**: Runtime 實時監控
- **Layer 3**: Emergency 緊急熔斷

## 盈利來源

1. **趨勢狙擊** - 強趨勢行情快速進出
2. **網格現金流** - 震盪市場持續收益
3. **資金費率套利** - 對沖鎖倉被動收益
4. **波動率套利** - 極端行情保險收益

## 注意事項

⚠️ **投產前必須檢查：**
- [ ] 測試網運行 ≥ 2 週無故障
- [ ] 初期資金 ≤ 500 USDT
- [ ] API 權限禁用提現
- [ ] 每日虧損上限已設置
- [ ] 緊急停止按鈕可用
- [ ] 告警通知已配置

## 聯繫方式

有問題請聯繫技術團隊。

**Stay Safe. Trade Smart.**
