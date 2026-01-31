# 🦅 AEGIS 系統快速啟動指南

## 第一步：安裝依賴

```bash
npm install
```

## 第二步：配置環境變量

1. 複製環境變量模板：
```bash
copy env.example .env
```

2. 編輯 `.env` 文件，填入你的配置：
   - `BINANCE_API_KEY` - 你的幣安 API Key
   - `BINANCE_API_SECRET` - 你的幣安 API Secret
   - `BINANCE_TESTNET=true` - 測試網模式（建議先用測試網）
   - `OPENAI_API_KEY` - 你的 OpenAI API Key（如果啟用 Evolution）

## 第三步：測試 Binance 連接

```bash
npm run test:binance
```

如果看到 ✅ 所有測試通過，說明連接成功。

## 第四步：啟動系統

### 開發模式（推薦先用這個）

```bash
npm run dev
```

或者直接運行後端：

```bash
node src/backend/index.js
```

### 生產模式（PM2）

```bash
pm2 start ecosystem.config.js
pm2 logs
pm2 status
```

## 第五步：訪問 Dashboard

1. 啟動系統後，後端 API 運行在：`http://localhost:3001`
2. 打開 Dashboard：
   - 在瀏覽器打開 `dashboard/index.html`
   - 或者使用任何靜態服務器（如 `npx serve dashboard`）

## 重要提醒 ⚠️

### 投產前檢查清單

- [ ] **先在測試網運行至少 2 週**
  - 測試網 API: https://testnet.binancefuture.com
  - 測試網資金不是真錢
  
- [ ] **確認 API 權限設置**
  - ✅ 讀取權限
  - ✅ 交易權限
  - ❌ 提現權限（必須禁用！）

- [ ] **設置初始資金**
  - 建議：100-500 USDT
  - 絕不使用全部資金

- [ ] **確認風控參數**
  - 單策略止損：-16%
  - 全局熔斷：-20%
  - 每日最大虧損：-5%

- [ ] **設置告警通知**
  - TODO: 集成 Telegram / Email 告警

### 系統配置文件

```
.env                    # 環境變量（包含 API 密鑰）
src/config/index.js     # 系統配置
ecosystem.config.js     # PM2 配置
```

### 日誌位置

```
logs/
  ├── combined.log      # 所有日誌
  ├── error.log         # 錯誤日誌
  ├── STRATEGY.log      # 策略日誌
  ├── RISK.log          # 風控日誌
  ├── EVOLUTION.log     # AI 進化日誌
  └── EXCHANGE.log      # 交易所操作日誌
```

## 常見問題

### Q: 如何停止系統？

開發模式：`Ctrl + C`
PM2 模式：`pm2 stop all`

### Q: 如何查看系統狀態？

```bash
pm2 status
pm2 logs AEGIS-Backend
```

### Q: 如何測試 OpenAI 連接？

確保 `.env` 中設置了 `OPENAI_API_KEY`，系統啟動時會自動檢測。

### Q: Dashboard 無法連接後端？

1. 確認後端已啟動：`http://localhost:3001/health` 應返回 200
2. 檢查瀏覽器控制台是否有 CORS 錯誤
3. 確認 Dashboard 中的 API_BASE 地址正確

## 下一步

1. ✅ 系統已啟動
2. ✅ Dashboard 可訪問
3. ⏳ 在測試網運行 2 週
4. ⏳ 觀察策略表現
5. ⏳ 調整參數
6. ⏳ 小資金實盤測試
7. ⏳ 逐步放大資金

---

**保持安全。理性交易。**

有問題隨時查看日誌或聯繫技術團隊。
