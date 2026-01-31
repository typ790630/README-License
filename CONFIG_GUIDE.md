# 🔑 AEGIS 系統配置指南

## 📋 需要提供的密鑰和配置

### 1️⃣ 必需配置（系統運行必須）

#### A. Binance API 密鑰

**測試網（建議先用這個）**：
1. 訪問：https://testnet.binancefuture.com/
2. 使用 GitHub 或 Email 登錄
3. 點擊右上角頭像 → API Management
4. 生成 API Key 和 Secret

**實盤網**：
1. 訪問：https://www.binance.com/
2. 登錄後進入 API 管理
3. 創建 API Key
4. ⚠️ **重要**：禁用提現權限！只開啟讀取和交易權限

**填入 `.env`**：
```env
BINANCE_API_KEY=你的API密鑰
BINANCE_API_SECRET=你的API密鑰
BINANCE_TESTNET=true    # 測試網用 true，實盤用 false
```

---

### 2️⃣ 郵件配置（接收日報/周報/月報）

#### 推薦方案：使用 Gmail

**步驟 1：開啟 Gmail 的「應用專用密碼」**

1. 登錄 Gmail
2. 訪問：https://myaccount.google.com/security
3. 開啟「兩步驟驗證」（如果未開啟）
4. 在「兩步驟驗證」下方找到「應用程式密碼」
5. 選擇「郵件」和「其他（自訂名稱）」
6. 輸入「AEGIS」
7. 點擊生成，複製生成的 16 位密碼

**步驟 2：填入 `.env`**

```env
# 郵件配置
EMAIL_ENABLED=true
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_SECURE=false
EMAIL_USER=你的Gmail地址@gmail.com
EMAIL_PASSWORD=上面生成的16位密碼
EMAIL_RECIPIENT=接收報告的郵箱地址
```

#### 其他郵件服務商配置

**QQ 郵箱**：
```env
EMAIL_HOST=smtp.qq.com
EMAIL_PORT=587
EMAIL_SECURE=false
EMAIL_USER=你的QQ郵箱
EMAIL_PASSWORD=QQ郵箱授權碼（不是QQ密碼！）
```

**163 郵箱**：
```env
EMAIL_HOST=smtp.163.com
EMAIL_PORT=465
EMAIL_SECURE=true
EMAIL_USER=你的163郵箱
EMAIL_PASSWORD=163郵箱授權碼
```

**Outlook**：
```env
EMAIL_HOST=smtp-mail.outlook.com
EMAIL_PORT=587
EMAIL_SECURE=false
EMAIL_USER=你的Outlook郵箱
EMAIL_PASSWORD=Outlook密碼
```

---

### 3️⃣ OpenAI API（可選，用於 AI 進化）

**獲取步驟**：
1. 訪問：https://platform.openai.com/
2. 註冊/登錄
3. 進入 API Keys 頁面
4. 點擊「Create new secret key」
5. 複製生成的密鑰（sk-...）

**填入 `.env`**：
```env
OPENAI_API_KEY=sk-你的OpenAI密鑰
EVOLUTION_ENABLED=true
OPENAI_MONTHLY_BUDGET=100
OPENAI_MAX_REQUESTS_PER_HOUR=100
```

**成本估算**：
- GPT-4: 約 $0.03 / 1K tokens
- 每次進化約消耗 2000 tokens
- 月預算 $100 可支持約 1600 次調用

如果不使用 AI 進化，設置：
```env
EVOLUTION_ENABLED=false
```

---

## 📝 完整的 `.env` 配置示例

將以下內容複製到 `.env` 文件，然後填入你的實際值：

```env
# ====================================
# AEGIS 實盤量化系統 - 環境配置
# ====================================

# === Binance API（必需）===
BINANCE_API_KEY=你的Binance_API_Key
BINANCE_API_SECRET=你的Binance_API_Secret
BINANCE_TESTNET=true

# === 郵件配置（必需，用於接收報告）===
EMAIL_ENABLED=true
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_SECURE=false
EMAIL_USER=你的Gmail@gmail.com
EMAIL_PASSWORD=Gmail應用專用密碼
EMAIL_RECIPIENT=接收報告的郵箱

# === OpenAI API（可選）===
OPENAI_API_KEY=sk-你的OpenAI密鑰
OPENAI_MODEL=gpt-4-turbo-preview
OPENAI_MONTHLY_BUDGET=100
OPENAI_MAX_REQUESTS_PER_HOUR=100

# === 服務端口 ===
BACKEND_PORT=3001
DASHBOARD_PORT=80

# === 風控參數 ===
MAX_STRATEGY_DRAWDOWN=-0.16
MAX_GLOBAL_DRAWDOWN=-0.20
MAX_DAILY_LOSS=-0.05
MAX_POSITION_RATIO=0.5
MIN_ORDER_SIZE=6

# === 策略參數 ===
ADX_THRESHOLD=25
GRID_MIN_LAYERS=5
GRID_MAX_LAYERS=15
GRID_SPACING_MIN=0.003
GRID_SPACING_MAX=0.008

# === Evolution 自動進化 ===
EVOLUTION_ENABLED=true
EVOLUTION_COOLDOWN_HOURS=72
EVOLUTION_MIN_BACKTEST_DAYS=7
EVOLUTION_SHADOW_RATIO=0.1
EVOLUTION_MIN_SHARPE=1.5

# === 日誌配置 ===
LOG_LEVEL=info
LOG_DIR=./logs

# === 系統模式 ===
NODE_ENV=development
AUTO_TRADING_ENABLED=false
```

---

## ✅ 配置檢查清單

配置完成後，請確認：

- [ ] Binance API Key 已填入
- [ ] Binance API Secret 已填入
- [ ] BINANCE_TESTNET 設置為 true（先用測試網）
- [ ] EMAIL_ENABLED 設置為 true
- [ ] EMAIL_USER 已填入（發送郵件的郵箱）
- [ ] EMAIL_PASSWORD 已填入（郵箱授權碼）
- [ ] EMAIL_RECIPIENT 已填入（接收報告的郵箱）
- [ ] OpenAI API Key 已填入（如果啟用 Evolution）

---

## 🧪 測試配置

### 測試 Binance 連接

```bash
npm run test:binance
```

預期輸出：
```
✅ 初始化成功
✅ 餘額查詢成功
✅ 持倉查詢成功
✅ 所有測試通過
```

### 測試郵件發送

啟動系統後，在 Dashboard 或通過 API 手動觸發日報：

```bash
# 通過 API
curl -X POST http://localhost:3001/api/reports/daily

# 或者等待每天中午12:00自動發送
```

---

## ⚠️ 安全提示

1. **絕不要將 `.env` 文件提交到 Git**
   - 已在 `.gitignore` 中排除
   - 包含敏感信息

2. **Binance API 安全設置**
   - ✅ 開啟讀取權限
   - ✅ 開啟交易權限
   - ❌ 禁用提現權限（非常重要！）
   - 建議設置 IP 白名單

3. **定期更換密碼**
   - 建議每 3 個月更換一次 API Key
   - 郵箱授權碼也定期更新

4. **測試網先行**
   - 先在測試網運行至少 2 週
   - 熟悉系統後再考慮實盤

---

## 🆘 常見問題

### Q: Gmail 應用專用密碼在哪裡生成？

A: 
1. https://myaccount.google.com/security
2. 開啟兩步驟驗證
3. 在「兩步驟驗證」下方找到「應用程式密碼」

### Q: 郵件發送失敗怎麼辦？

A: 檢查：
1. 郵箱授權碼是否正確
2. SMTP 配置是否正確
3. 網路是否正常
4. 查看日誌：`logs/combined.log`

### Q: 測試網 API Key 在哪裡獲取？

A: https://testnet.binancefuture.com/
- GitHub 或 Email 登錄
- 右上角 API Management

### Q: 不想用 OpenAI 可以嗎？

A: 可以！設置 `EVOLUTION_ENABLED=false` 即可

---

## 📧 報告發送時間

系統會自動在以下時間發送報告：

- **日報**：每天 12:00
- **周報**：每週一 12:00
- **月報**：每月 1 號 12:00

可在 `src/backend/core/reports/ReportScheduler.js` 中修改時間。

---

**配置完成後，雙擊 `start.bat` 啟動系統！** 🚀
