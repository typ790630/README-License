# ⚡ AEGIS 系統 - 5 分鐘快速啟動

## 🎯 目標
5 分鐘內在本地啟動並運行 AEGIS 量化系統（測試網模式）

---

## ✅ 前置條件檢查

打開命令行，確認以下工具已安裝：

```bash
node --version   # 需要 >= 18.0.0
npm --version    # 需要 >= 9.0.0
```

如果未安裝 Node.js，請先安裝：
- Windows: https://nodejs.org/
- Mac/Linux: `curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -`

---

## 🚀 快速啟動（3 步驟）

### 步驟 1: 安裝依賴（約 2 分鐘）

```bash
cd c:\Users\wangping\Desktop\策略终极版
npm install
```

### 步驟 2: 配置 API 密鑰（約 1 分鐘）

1. 複製配置模板：
```bash
copy env.example .env
```

2. 編輯 `.env`，填入你的幣安 API 密鑰：
```env
BINANCE_API_KEY=你的測試網API密鑰
BINANCE_API_SECRET=你的測試網API密碼
BINANCE_TESTNET=true
```

**如何獲取測試網 API 密鑰**：
1. 訪問：https://testnet.binancefuture.com/
2. 使用 GitHub 或 Email 登錄
3. 點擊右上角 API Key 生成

### 步驟 3: 啟動系統（約 10 秒）

```bash
npm run dev
```

**預期輸出**：
```
🦅 AEGIS 量化系統正在啟動...
步驟 1/5: 初始化 Binance 連接...
✅ Binance 連接成功
步驟 2/5: 初始化 Doctor Guardian...
🛡️  Doctor Guardian 啟動
步驟 3/5: 初始化 Matrix Strategy V3...
步驟 4/5: Evolution 未啟用，跳過
步驟 5/5: 初始化 API Server...
✅ 系統初始化完成
========================================
✅ AEGIS 量化系統運行中
========================================
API: http://localhost:3001
Dashboard: http://localhost:80
========================================
```

---

## 📊 訪問 Dashboard

### 方式 1: 直接打開 HTML 文件

在瀏覽器中打開：
```
file:///c:/Users/wangping/Desktop/策略终极版/dashboard/index.html
```

### 方式 2: 使用靜態服務器（推薦）

另開一個命令行窗口：
```bash
npx serve dashboard
```

然後訪問：`http://localhost:3000`

---

## 🧪 測試 API 連接

打開新的命令行窗口，運行：

```bash
npm run test:binance
```

**預期結果**：
```
[1/6] 初始化 Binance 客戶端...
✅ 初始化成功

[2/6] 查詢賬戶餘額...
✅ 餘額查詢成功
   總額: 10000.00 USDT
   可用: 10000.00 USDT

[3/6] 查詢當前持倉...
✅ 持倉查詢成功（0 個持倉）

[4/6] 查詢 BTC/USDT 價格...
✅ 價格: 99850.50 USDT

[5/6] 獲取 K 線數據...
✅ 獲取 10 根 K 線

[6/6] 查詢資金費率...
✅ 資金費率: 0.0100%

========================================
✅ 所有測試通過
========================================
```

---

## ⚙️ 快速配置

### 啟用自動交易（謹慎！）

編輯 `.env`：
```env
AUTO_TRADING_ENABLED=true  # 改為 true
```

然後重啟系統：
```bash
# Ctrl+C 停止，然後重新運行
npm run dev
```

### 啟用 AI 進化

1. 獲取 OpenAI API Key：https://platform.openai.com/api-keys
2. 編輯 `.env`：
```env
OPENAI_API_KEY=sk-你的OpenAI密鑰
EVOLUTION_ENABLED=true
```

---

## 📋 Dashboard 頁面說明

系統運行後，Dashboard 有 6 個頁面：

| 頁面 | 說明 | 關鍵信息 |
|------|------|----------|
| 實盤總覽 | 賬戶狀態總覽 | 淨值、盈虧、Care Level |
| 實盤曲線 | 淨值變化曲線 | 需要運行一段時間後才有數據 |
| Evolution | AI 進化狀態 | 參數演化歷史 |
| 策略配置 | 策略開關控制 | 啟動/停止策略 |
| 風控中心 | 風控狀態 | 回撤、暴露、Panic Button |
| 賬戶操作 | 持倉管理 | 查看和平倉 |

---

## 🛑 停止系統

在運行 `npm run dev` 的窗口中按：
```
Ctrl + C
```

系統會自動執行優雅關閉流程。

---

## ❓ 常見問題

### Q: 安裝依賴時報錯

**解決**：
```bash
npm cache clean --force
npm install
```

### Q: 連接 Binance 失敗

**檢查**：
1. API Key 是否正確
2. 是否使用測試網 API Key
3. 網路是否正常

**重新測試**：
```bash
npm run test:binance
```

### Q: Dashboard 顯示連接錯誤

**檢查**：
1. 後端是否在運行（`npm run dev`）
2. 訪問 `http://localhost:3001/health` 是否返回 `{"status":"ok"}`
3. 瀏覽器控制台是否有錯誤

### Q: 無法訪問測試網

**備選方案**：
1. 使用 VPN 或代理
2. 或者直接跳過，先熟悉系統結構

---

## 📚 下一步

系統啟動成功後，建議：

1. ✅ 閱讀 `ARCHITECTURE.md` 了解系統架構
2. ✅ 閱讀 `START.md` 了解完整配置
3. ✅ 查看 `logs/` 目錄的日誌輸出
4. ✅ 在測試網運行至少 1 週
5. ✅ 觀察策略表現和風控狀態

---

## 🎓 學習資源

- **完整文檔**: `README.md`
- **架構設計**: `ARCHITECTURE.md`
- **部署指南**: `DEPLOYMENT.md`
- **測試腳本**: `src/tests/test-binance.js`

---

## ⚠️ 重要提醒

> 🔴 **這是真實交易系統**
> - 先在測試網運行
> - 測試網資金是虛擬的
> - 熟悉後再考慮實盤
> - 實盤初期只用小額資金（100-500 USDT）

---

**現在開始，5 分鐘快速體驗 AEGIS！** 🚀

```bash
npm install
copy env.example .env
# 編輯 .env 填入 API Key
npm run dev
```

**有問題？** 查看日誌：`logs/combined.log`
