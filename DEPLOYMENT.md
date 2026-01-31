# 🚀 AEGIS 系統部署指南

## 部署環境要求

### 硬件要求
- **CPU**: 2 核心以上
- **內存**: 2GB 以上
- **存儲**: 10GB 以上
- **網路**: 穩定的互聯網連接（低延遲）

### 軟件要求
- **Node.js**: >= 18.0.0
- **npm**: >= 9.0.0
- **PostgreSQL**: >= 14 (可選)
- **Redis**: >= 6.0 (可選)
- **PM2**: >= 5.0 (生產環境必需)

---

## 本地開發環境部署

### 第一步：克隆/下載項目

```bash
# 如果使用 Git
git clone <repository-url>
cd 策略终极版

# 或直接進入項目目錄
cd c:\Users\wangping\Desktop\策略终极版
```

### 第二步：安裝依賴

```bash
npm install
```

如果安裝過程中遇到問題：
```bash
# 清除緩存後重試
npm cache clean --force
npm install
```

### 第三步：配置環境變量

1. 複製環境變量模板：
```bash
copy env.example .env
```

2. 編輯 `.env` 文件，填入你的配置：

```env
# === 重要配置 ===
BINANCE_API_KEY=你的API密鑰
BINANCE_API_SECRET=你的API密鑰
BINANCE_TESTNET=true    # 先用測試網！

# === OpenAI（如果啟用 Evolution）===
OPENAI_API_KEY=sk-你的OpenAI密鑰
EVOLUTION_ENABLED=true

# === 其他使用默認值即可 ===
```

### 第四步：測試 Binance 連接

```bash
npm run test:binance
```

**預期輸出**：
```
✅ 初始化成功
✅ 餘額查詢成功
✅ 持倉查詢成功
✅ 價格查詢成功
✅ 所有測試通過
```

如果失敗，檢查：
- API Key 是否正確
- API 權限是否開啟（讀取+交易）
- 測試網地址是否正確

### 第五步：啟動系統（開發模式）

```bash
# 方式 1：使用 npm 腳本
npm run dev

# 方式 2：直接運行
node src/backend/index.js
```

**預期輸出**：
```
🦅 AEGIS 量化系統正在啟動...
✅ 系統初始化完成
🛡️  Doctor Guardian 啟動
🚀 API Server 運行於端口 3001
✅ AEGIS 量化系統運行中
```

### 第六步：訪問 Dashboard

1. 打開瀏覽器
2. 訪問：`file:///c:/Users/wangping/Desktop/策略终极版/dashboard/index.html`
3. 或使用靜態服務器：
```bash
npx serve dashboard
# 然後訪問 http://localhost:3000
```

---

## 生產環境部署（Linux VPS）

### 準備工作

1. **購買 VPS**（推薦配置）
   - 2 核 CPU
   - 4GB 內存
   - 20GB SSD
   - Ubuntu 22.04 LTS

2. **更新系統**
```bash
sudo apt update && sudo apt upgrade -y
```

3. **安裝 Node.js**
```bash
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt install -y nodejs
node --version  # 確認版本 >= 18
```

4. **安裝 PM2**
```bash
sudo npm install -g pm2
```

### 部署步驟

#### 1. 上傳代碼到服務器

```bash
# 在本地打包
cd c:\Users\wangping\Desktop\策略终极版
tar -czf aegis-system.tar.gz src package.json ecosystem.config.js dashboard env.example README.md

# 上傳到服務器（使用 SCP）
scp aegis-system.tar.gz user@your-server-ip:/home/user/
```

#### 2. 在服務器上解壓並安裝

```bash
# SSH 登錄服務器
ssh user@your-server-ip

# 解壓
cd /home/user
tar -xzf aegis-system.tar.gz
cd aegis-system

# 安裝依賴
npm install --production

# 配置環境變量
cp env.example .env
nano .env  # 編輯配置
```

#### 3. 配置防火牆

```bash
# 開放 API 端口
sudo ufw allow 3001/tcp

# 開放 Dashboard 端口
sudo ufw allow 80/tcp

# 啟用防火牆
sudo ufw enable
sudo ufw status
```

#### 4. 使用 PM2 啟動

```bash
# 啟動所有服務
pm2 start ecosystem.config.js

# 查看狀態
pm2 status

# 查看日誌
pm2 logs AEGIS-Backend

# 設置開機自啟
pm2 startup
pm2 save
```

#### 5. 配置 Nginx（可選，用於反向代理）

```bash
# 安裝 Nginx
sudo apt install -y nginx

# 創建配置文件
sudo nano /etc/nginx/sites-available/aegis
```

添加以下配置：
```nginx
server {
    listen 80;
    server_name your-domain.com;

    # Dashboard
    location / {
        root /home/user/aegis-system/dashboard;
        index index.html;
        try_files $uri $uri/ /index.html;
    }

    # API 代理
    location /api {
        proxy_pass http://localhost:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```

```bash
# 啟用配置
sudo ln -s /etc/nginx/sites-available/aegis /etc/nginx/sites-enabled/
sudo nginx -t  # 測試配置
sudo systemctl restart nginx
```

---

## 監控與維護

### 查看系統狀態

```bash
# PM2 狀態
pm2 status

# 查看日誌
pm2 logs AEGIS-Backend --lines 100

# 查看資源使用
pm2 monit
```

### 重啟服務

```bash
# 重啟所有
pm2 restart all

# 重啟單個
pm2 restart AEGIS-Backend
```

### 停止服務

```bash
# 停止所有
pm2 stop all

# 停止單個
pm2 stop AEGIS-Backend
```

### 更新代碼

```bash
# 在本地修改代碼後
cd c:\Users\wangping\Desktop\策略终极版
tar -czf aegis-system-update.tar.gz src

# 上傳到服務器
scp aegis-system-update.tar.gz user@your-server-ip:/home/user/aegis-system/

# 在服務器上
cd /home/user/aegis-system
tar -xzf aegis-system-update.tar.gz
pm2 restart all
```

### 備份數據庫

```bash
# 如果使用 PostgreSQL
pg_dump aegis_quant > backup_$(date +%Y%m%d).sql

# 恢復
psql aegis_quant < backup_20260118.sql
```

---

## 安全加固

### 1. API 密鑰安全

```bash
# 確保 .env 權限正確
chmod 600 .env

# 確保 API 密鑰禁用提現權限
```

### 2. SSH 安全

```bash
# 禁用密碼登錄，只用密鑰
sudo nano /etc/ssh/sshd_config
# 設置：PasswordAuthentication no

# 重啟 SSH
sudo systemctl restart sshd
```

### 3. 自動更新

```bash
# 啟用自動安全更新
sudo apt install unattended-upgrades
sudo dpkg-reconfigure --priority=low unattended-upgrades
```

### 4. 監控告警

```bash
# 安裝 Fail2ban（防止暴力破解）
sudo apt install fail2ban
sudo systemctl enable fail2ban
```

---

## 常見問題排查

### Q1: 連接 Binance 失敗

**可能原因**：
- API Key 錯誤
- API 權限未開啟
- 網路問題
- IP 白名單限制

**解決方法**：
```bash
# 測試網路連通性
curl https://testnet.binancefuture.com/fapi/v1/ping

# 檢查 API Key
cat .env | grep BINANCE_API_KEY

# 重新生成 API Key（在幣安官網）
```

### Q2: PM2 進程崩潰

**查看錯誤日誌**：
```bash
pm2 logs AEGIS-Backend --err --lines 50
```

**常見錯誤**：
- 內存不足：升級 VPS
- 端口被佔用：`netstat -tulpn | grep 3001`
- 依賴缺失：`npm install`

### Q3: Dashboard 無法連接後端

**檢查**：
```bash
# 確認後端運行
curl http://localhost:3001/health

# 檢查防火牆
sudo ufw status

# 檢查 CORS 設置
```

### Q4: OpenAI API 超額

**檢查用量**：
```bash
# 查看日誌中的 API 調用次數
pm2 logs AEGIS-Backend | grep "OpenAI"
```

**解決**：
- 調整 `OPENAI_MAX_REQUESTS_PER_HOUR`
- 增加 `EVOLUTION_COOLDOWN_HOURS`
- 暫時禁用 Evolution

---

## 性能優化

### 1. 數據庫優化（如果使用 PostgreSQL）

```sql
-- 定期清理舊數據
DELETE FROM system_logs WHERE created_at < NOW() - INTERVAL '30 days';

-- 重建索引
REINDEX TABLE trades;
VACUUM ANALYZE;
```

### 2. Node.js 優化

```bash
# 增加內存限制
pm2 delete AEGIS-Backend
pm2 start ecosystem.config.js --node-args="--max-old-space-size=2048"
```

### 3. 日誌管理

```bash
# 限制日誌大小
pm2 install pm2-logrotate
pm2 set pm2-logrotate:max_size 10M
pm2 set pm2-logrotate:retain 7
```

---

## 監控指標

**關鍵指標**：
- ✅ PM2 進程狀態（all online）
- ✅ API 延遲（< 500ms）
- ✅ 內存使用（< 80%）
- ✅ CPU 使用（< 70%）
- ✅ 磁盤空間（> 20% 剩餘）

**檢查腳本**：
```bash
#!/bin/bash
# health-check.sh

# PM2 狀態
pm2 status | grep online

# API 健康
curl http://localhost:3001/health

# 磁盤空間
df -h | grep -E "/$"

# 內存
free -h
```

設置定時任務：
```bash
crontab -e
# 每 5 分鐘檢查一次
*/5 * * * * /home/user/aegis-system/health-check.sh
```

---

## 投產檢查清單

**上線前必須完成**：

- [ ] 測試網運行 ≥ 2 週無故障
- [ ] API Key 權限正確（禁用提現）
- [ ] 初始資金設置（≤ 500 USDT）
- [ ] 風控參數確認
- [ ] 告警通知配置
- [ ] 備份腳本設置
- [ ] 監控腳本運行
- [ ] 緊急停止測試通過
- [ ] 團隊值班排班確定
- [ ] 回滾預案準備

**切換到實盤**：
```bash
# 修改 .env
BINANCE_TESTNET=false
AUTO_TRADING_ENABLED=true

# 重啟服務
pm2 restart all

# 密切監控前 24 小時
pm2 logs AEGIS-Backend -f
```

---

**Stay Safe. Trade Smart.**

有問題請聯繫技術團隊或查閱日誌。
