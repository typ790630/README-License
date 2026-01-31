# 🚀 如何啟動 AEGIS 系統並預覽

## ✅ 前置準備（5 分鐘）

### 1. 安裝 Node.js

**檢查是否已安裝**：
```bash
node --version
```

如果未安裝，下載安裝：
- Windows: https://nodejs.org/ （下載 LTS 版本）
- 安裝完成後重啟命令行

### 2. 配置密鑰

1. **複製配置模板**：
```bash
copy env.example .env
```

2. **編輯 `.env` 文件**（用記事本打開）：

**最簡單配置（僅運行系統）**：
```env
# Binance 測試網 API
BINANCE_API_KEY=從測試網獲取
BINANCE_API_SECRET=從測試網獲取
BINANCE_TESTNET=true

# 其他保持默認即可
AUTO_TRADING_ENABLED=false
EVOLUTION_ENABLED=false
EMAIL_ENABLED=false
```

**完整配置（包含郵件報告）**：
```env
# Binance API
BINANCE_API_KEY=你的API密鑰
BINANCE_API_SECRET=你的API密鑰
BINANCE_TESTNET=true

# 郵件配置
EMAIL_ENABLED=true
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_SECURE=false
EMAIL_USER=你的Gmail@gmail.com
EMAIL_PASSWORD=Gmail應用專用密碼
EMAIL_RECIPIENT=接收報告的郵箱

# OpenAI（可選）
OPENAI_API_KEY=sk-你的OpenAI密鑰
EVOLUTION_ENABLED=true
```

**獲取密鑰詳情請看：`CONFIG_GUIDE.md`**

---

## 🎯 啟動方式（3 選 1）

### 方式 1：一鍵啟動（推薦，最簡單）⭐

**雙擊運行**：
```
start.bat
```

腳本會自動：
- ✅ 檢查 Node.js
- ✅ 檢查配置文件
- ✅ 安裝依賴（如果需要）
- ✅ 啟動系統

---

### 方式 2：命令行啟動

1. **打開命令行**（在項目目錄下）

2. **安裝依賴**（首次運行）：
```bash
npm install
```

3. **啟動系統**：
```bash
npm run dev
```

---

### 方式 3：生產環境啟動（PM2）

```bash
# 安裝 PM2（如果未安裝）
npm install -g pm2

# 啟動所有服務
pm2 start ecosystem.config.js

# 查看狀態
pm2 status

# 查看日誌
pm2 logs AEGIS-Backend
```

---

## 📊 預覽 Dashboard

### 方式 1：直接打開（簡單）

系統啟動後，在瀏覽器中打開：
```
file:///c:/Users/wangping/Desktop/策略终极版/dashboard/index.html
```

或者在文件管理器中：
1. 進入 `dashboard` 文件夾
2. 雙擊 `index.html`

### 方式 2：使用靜態服務器（推薦）⭐

**打開新的命令行窗口**：
```bash
npx serve dashboard
```

然後在瀏覽器訪問：
```
http://localhost:3000
```

**優點**：
- ✅ 更接近真實環境
- ✅ 避免跨域問題
- ✅ 自動刷新

---

## ✅ 預期效果

### 1. 後端啟動成功

命令行輸出：
```
========================================
🦅 AEGIS 量化系統正在啟動...
========================================
步驟 1/7: 初始化 Binance 連接...
✅ Binance 連接成功
步驟 2/7: 初始化 Doctor Guardian...
🛡️  Doctor Guardian 啟動
步驟 3/7: 初始化 Matrix Strategy V3...
步驟 4/7: Evolution 未啟用，跳過
步驟 5/7: 初始化 API Server...
🚀 API Server 運行於端口 3001
步驟 6/7: 初始化報告系統...
步驟 7/7: 初始化郵件服務...
✅ 郵件服務初始化成功
========================================
✅ AEGIS 量化系統運行中
========================================
API: http://localhost:3001
Dashboard: http://localhost:80
========================================
  - 日報：每天 12:00
  - 周報：每週一 12:00
  - 月報：每月1號 12:00
  - 快照：每小時
========================================
```

### 2. Dashboard 預覽

打開 Dashboard 後你會看到：

**頁面 1：實盤總覽**
- 淨值顯示
- 今日盈虧
- ADX / RSI / Trend 指標
- Guardian 狀態（Care Level）

**頁面 2：實盤曲線**
- 淨值變化曲線（需要運行一段時間後才有數據）

**頁面 3：Evolution**
- AI 進化狀態
- 參數演化歷史

**頁面 4：策略配置**
- 啟動/停止策略按鈕
- 策略運行狀態

**頁面 5：風控中心**
- Care Level 狀態
- 倉位暴露分析
- 🚨 Panic Button

**頁面 6：賬戶操作**
- 當前持倉列表
- 手動平倉按鈕

---

## 🧪 測試功能

### 1. 測試 Binance 連接

**打開新的命令行窗口**：
```bash
npm run test:binance
```

或雙擊：
```
test.bat
```

**預期輸出**：
```
✅ 初始化成功
✅ 餘額查詢成功
   總額: 10000.00 USDT
✅ 持倉查詢成功
✅ 價格查詢成功
✅ 所有測試通過
```

### 2. 測試 API 端點

在瀏覽器訪問：
```
http://localhost:3001/health
```

應返回：
```json
{"status":"ok","timestamp":1705557600000}
```

### 3. 測試郵件發送（如果配置了郵件）

通過 API 手動觸發日報：
```bash
curl -X POST http://localhost:3001/api/reports/daily
```

或在 Dashboard 中查看是否有報告生成選項。

---

## 📸 系統截圖預覽

系統運行後，你會看到類似這樣的界面：

```
┌─────────────────────────────────────────┐
│  🦅 AEGIS 實盤量化系統                    │
│  Strategy · AI · Risk · Evolution       │
├─────────────────────────────────────────┤
│ [實盤總覽] [實盤曲線] [Evolution]        │
│ [策略配置] [風控中心] [賬戶操作]          │
├─────────────────────────────────────────┤
│                                         │
│  賬戶狀態                                │
│  ┌──────┬──────┬──────┬──────┐         │
│  │ 淨值 │今日盈虧│未實現│持倉數│         │
│  │10000│ +50   │ +20  │  2   │         │
│  └──────┴──────┴──────┴──────┘         │
│                                         │
│  市場指標                                │
│  ADX: 28.5  RSI: 62.3  Trend: 上漲     │
│                                         │
│  Guardian 狀態                           │
│  Care Level: [GREEN]                   │
│                                         │
└─────────────────────────────────────────┘
```

---

## 🛑 停止系統

### 開發模式

在運行 `npm run dev` 的窗口按：
```
Ctrl + C
```

系統會優雅關閉。

### PM2 模式

```bash
pm2 stop all
# 或
pm2 stop AEGIS-Backend
```

---

## ❓ 常見問題

### Q: 雙擊 start.bat 沒反應？

A: 
1. 檢查是否安裝了 Node.js
2. 以管理員身份運行
3. 查看是否有錯誤提示

### Q: Dashboard 顯示連接錯誤？

A:
1. 確認後端已啟動（看到「✅ AEGIS 量化系統運行中」）
2. 訪問 http://localhost:3001/health 檢查 API
3. 檢查瀏覽器控制台錯誤（F12）

### Q: 無法連接 Binance？

A:
1. 檢查 API Key 是否正確
2. 確認使用測試網 API Key
3. 檢查網路連接
4. 運行 `npm run test:binance` 測試

### Q: 郵件無法發送？

A:
1. 檢查郵箱授權碼是否正確
2. 確認 SMTP 配置正確
3. 查看日誌：`logs/combined.log`
4. 暫時設置 `EMAIL_ENABLED=false` 跳過

---

## 📚 下一步

系統啟動成功後：

1. ✅ 熟悉 Dashboard 各個頁面
2. ✅ 查看實時數據（5 秒自動刷新）
3. ✅ 測試策略啟動/停止
4. ✅ 在測試網運行至少 1 週
5. ✅ 觀察日報郵件（每天中午12:00）
6. ✅ 閱讀 `ARCHITECTURE.md` 了解架構
7. ✅ 查看日誌了解運行狀態

---

## 🎉 完成！

現在你可以：

1. **雙擊 `start.bat` 啟動系統**
2. **打開瀏覽器訪問 Dashboard**
3. **開始體驗 AEGIS 量化系統**

**有問題？** 查看 `CONFIG_GUIDE.md` 或日誌文件。

**祝交易順利！** 🚀
