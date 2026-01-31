# 📦 AEGIS AWS 部署指南

## 🎯 部署前准备

### 1. 先清理币安持仓和挂单（重要！）

**问题：** 你现在有 3 个持仓和 43 个挂单

**解决方案：**

```bash
# Windows PowerShell
node clean-positions.js
```

这个脚本会：
- ✅ 取消所有 43 个挂单
- ✅ 平掉所有 3 个持仓
- ✅ 账户变为空仓状态

**流程：**
1. 运行脚本
2. 输入 `YES` 确认
3. 等待清理完成
4. 验证账户为空仓

---

### 2. AWS 服务器要求

**推荐配置：**
- CPU: 2核或以上
- 内存: 4GB 或以上
- 存储: 20GB 或以上
- 系统: Ubuntu 20.04/22.04

**必需端口：**
- SSH: 22（管理）
- API: 3001
- Dashboard: 80

---

## 🚀 快速部署（3种方法）

### 方法 1：使用部署脚本（推荐）

#### Windows (Git Bash / WSL)

```bash
# 给脚本执行权限
chmod +x deploy-to-aws.sh

# 使用默认SSH密钥
./deploy-to-aws.sh 你的服务器IP ubuntu

# 或指定SSH密钥
./deploy-to-aws.sh 你的服务器IP ubuntu ~/.ssh/aws-key.pem
```

**示例：**
```bash
./deploy-to-aws.sh 3.123.45.67 ubuntu
```

#### 脚本会自动：
1. ✅ 检查服务器连接
2. ✅ 停止并删除旧程序
3. ✅ 上传代码
4. ✅ 安装依赖（Node.js, PM2, npm packages）
5. ✅ 配置PM2
6. ✅ 启动系统

---

### 方法 2：手动部署（分步骤）

#### 第 1 步：连接服务器

```bash
# 方式1：使用密码
ssh ubuntu@你的服务器IP

# 方式2：使用密钥
ssh -i ~/.ssh/aws-key.pem ubuntu@你的服务器IP
```

#### 第 2 步：清理旧程序

```bash
# 停止所有PM2进程
pm2 stop all
pm2 delete all

# 停止所有Node.js进程
pkill -f "node"

# 备份旧代码（可选）
mv ~/aegis ~/aegis.backup.$(date +%Y%m%d)

# 创建新目录
mkdir -p ~/aegis
cd ~/aegis
```

#### 第 3 步：上传代码

**在Windows本地执行：**

```bash
# 压缩代码
tar -czf aegis.tar.gz src/ dashboard/ package.json *.js

# 上传到服务器
scp aegis.tar.gz ubuntu@你的服务器IP:~/aegis/

# 或使用密钥
scp -i ~/.ssh/aws-key.pem aegis.tar.gz ubuntu@你的服务器IP:~/aegis/
```

**在服务器上解压：**

```bash
cd ~/aegis
tar -xzf aegis.tar.gz
rm aegis.tar.gz
```

#### 第 4 步：安装环境

```bash
# 安装Node.js 18.x
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt-get install -y nodejs

# 验证版本
node --version  # 应该是 v18.x.x

# 安装PM2
sudo npm install -g pm2

# 验证PM2
pm2 --version
```

#### 第 5 步：安装依赖

```bash
cd ~/aegis
npm install --production
```

#### 第 6 步：配置 .env

**方式1：从本地上传**

```bash
# 在Windows执行
scp .env ubuntu@你的服务器IP:~/aegis/
```

**方式2：服务器上创建**

```bash
cd ~/aegis
nano .env
```

复制以下内容并修改：

```env
# Binance API
BINANCE_API_KEY=你的API_KEY
BINANCE_API_SECRET=你的API_SECRET
BINANCE_TESTNET=false

# Telegram
TELEGRAM_BOT_TOKEN=你的BOT_TOKEN
TELEGRAM_CHAT_ID=你的CHAT_ID

# OpenAI
OPENAI_API_KEY=你的OPENAI_KEY

# 端口
BACKEND_PORT=3001
DASHBOARD_PORT=80
```

保存：`Ctrl+O`, `Enter`, `Ctrl+X`

#### 第 7 步：启动系统

```bash
cd ~/aegis

# 使用PM2启动
pm2 start src/index.js --name aegis-quant

# 保存PM2配置
pm2 save

# 设置开机自启
pm2 startup
# 按提示执行显示的命令

# 查看状态
pm2 status
```

---

### 方法 3：Docker 部署（高级）

#### 创建 Dockerfile

```dockerfile
FROM node:18-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install --production

COPY . .

EXPOSE 3001 80

CMD ["node", "src/index.js"]
```

#### 创建 docker-compose.yml

```yaml
version: '3.8'

services:
  aegis:
    build: .
    container_name: aegis-quant
    restart: always
    ports:
      - "80:80"
      - "3001:3001"
    env_file:
      - .env
    volumes:
      - ./logs:/app/logs
```

#### 部署

```bash
# 上传所有文件到服务器
scp -r . ubuntu@你的服务器IP:~/aegis/

# 在服务器上
cd ~/aegis
docker-compose up -d

# 查看日志
docker-compose logs -f
```

---

## ⚙️ AWS 安全组配置

### 入站规则（必需）

| 类型 | 协议 | 端口 | 来源 | 说明 |
|------|------|------|------|------|
| SSH | TCP | 22 | 你的IP | 管理访问 |
| HTTP | TCP | 80 | 0.0.0.0/0 | Dashboard |
| 自定义TCP | TCP | 3001 | 0.0.0.0/0 | API服务 |

### 配置步骤

1. 登录 AWS 控制台
2. EC2 → 安全组
3. 选择你的实例的安全组
4. 入站规则 → 编辑
5. 添加上述规则
6. 保存

---

## ✅ 部署验证

### 1. 检查服务状态

```bash
# SSH连接服务器
ssh ubuntu@你的服务器IP

# 查看PM2状态
pm2 status

# 应该显示
┌─────┬──────────────┬─────────┬─────────┬──────────┐
│ id  │ name         │ status  │ restart │ uptime   │
├─────┼──────────────┼─────────┼─────────┼──────────┤
│ 0   │ aegis-quant  │ online  │ 0       │ 5m       │
└─────┴──────────────┴─────────┴─────────┴──────────┘
```

### 2. 检查日志

```bash
# 实时查看日志
pm2 logs aegis-quant

# 查看错误日志
pm2 logs aegis-quant --err

# 查看系统日志
tail -f ~/aegis/logs/combined.log
```

**期望看到：**
```
[SYSTEM] ✅ AEGIS 量化系統運行中
[EXCHANGE] 🔴 實盤模式 - 真實資金運行
[EXCHANGE] ✅ Binance 連接成功
[SYSTEM] ✅ Telegram 通知已启用
[API] 🚀 API Server 運行於端口 3001
```

### 3. 检查 Telegram

你应该立即收到消息：

```
🦅 AEGIS 量化系統已啟動

環境: 實盤 (AWS)
自動交易: ✅ 啟用

⚠️ 真實資金交易已開始！

淨值: 2090.17 USDT
Care Level: 🟢 GREEN
```

### 4. 访问 Dashboard

浏览器打开：
```
http://你的服务器IP
```

检查：
- ✅ 页面加载正常
- ✅ 显示余额 2090 USDT
- ✅ Care Level 显示 GREEN
- ✅ 实时数据更新

### 5. 测试 API

```bash
# 在本地测试
curl http://你的服务器IP:3001/health

# 应该返回
{"status":"ok","timestamp":"2026-01-18..."}
```

---

## 🔧 常用管理命令

### PM2 命令

```bash
# 查看状态
pm2 status

# 查看详细信息
pm2 show aegis-quant

# 实时日志
pm2 logs aegis-quant

# 停止系统
pm2 stop aegis-quant

# 重启系统
pm2 restart aegis-quant

# 删除进程
pm2 delete aegis-quant

# 资源监控
pm2 monit
```

### 系统命令

```bash
# 查看系统资源
top
htop

# 查看磁盘空间
df -h

# 查看内存使用
free -h

# 查看网络连接
netstat -tlnp | grep node
```

### 日志管理

```bash
# 查看最新日志
tail -f ~/aegis/logs/combined.log

# 查看错误日志
tail -f ~/aegis/logs/error.log

# 查看策略日志
tail -f ~/aegis/logs/strategy.log

# 清理旧日志（30天前）
find ~/aegis/logs -name "*.log" -mtime +30 -delete
```

---

## 🆘 常见问题

### 问题 1：端口被占用

**症状：**
```
Error: listen EADDRINUSE: address already in use :::3001
```

**解决：**
```bash
# 查找占用端口的进程
lsof -i :3001

# 杀死进程
kill -9 <PID>

# 或直接
pkill -f "node"

# 重启
pm2 restart aegis-quant
```

### 问题 2：内存不足

**症状：**
```
FATAL ERROR: Ineffective mark-compacts near heap limit
```

**解决：**
```bash
# 编辑PM2配置
nano ~/aegis/ecosystem.config.js

# 修改
max_memory_restart: '2G'  # 增加到2G

# 重启
pm2 reload ecosystem.config.js
```

### 问题 3：币安API连接失败

**症状：**
```
[EXCHANGE] 獲取餘額失敗 {"error":"fetch failed"}
```

**解决：**
1. 检查 `.env` 中的 API Key 和 Secret
2. 确认币安API权限（合约交易）
3. 检查服务器网络连接
4. 确认 `BINANCE_TESTNET=false`

### 问题 4：Dashboard 无法访问

**检查：**
```bash
# 1. 检查进程是否运行
pm2 status

# 2. 检查端口是否监听
netstat -tlnp | grep 80

# 3. 检查防火墙
sudo ufw status

# 4. 检查AWS安全组
```

### 问题 5：Telegram 没有消息

**检查：**
```bash
# 测试Telegram配置
cd ~/aegis
node test-telegram.js
```

---

## 🔄 更新系统

### 方式1：快速更新

```bash
# 在本地
./deploy-to-aws.sh 你的服务器IP ubuntu

# 会自动：
# 1. 备份旧版本
# 2. 上传新代码
# 3. 安装依赖
# 4. 重启系统
```

### 方式2：手动更新

```bash
# 1. 在服务器上
cd ~/aegis
pm2 stop aegis-quant

# 2. 备份当前版本
cd ~
cp -r aegis aegis.backup.$(date +%Y%m%d)

# 3. 在本地上传新代码
scp aegis.tar.gz ubuntu@你的服务器IP:~/

# 4. 在服务器上解压
cd ~/aegis
tar -xzf ~/aegis.tar.gz

# 5. 安装新依赖
npm install --production

# 6. 重启
pm2 restart aegis-quant
```

---

## 📊 性能优化

### 1. 启用日志轮转

```bash
# 安装logrotate配置
sudo nano /etc/logrotate.d/aegis
```

添加：
```
/home/ubuntu/aegis/logs/*.log {
    daily
    rotate 30
    compress
    delaycompress
    missingok
    notifempty
    create 0644 ubuntu ubuntu
}
```

### 2. 配置Nginx反向代理（可选）

```bash
# 安装Nginx
sudo apt-get install nginx

# 配置
sudo nano /etc/nginx/sites-available/aegis
```

添加：
```nginx
server {
    listen 80;
    server_name 你的域名或IP;

    location / {
        proxy_pass http://localhost:80;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }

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

启用：
```bash
sudo ln -s /etc/nginx/sites-available/aegis /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl restart nginx
```

---

## 🎯 生产环境检查清单

### 部署前

- [ ] 已清理币安持仓和挂单
- [ ] 已备份本地代码
- [ ] 已配置好 `.env` 文件
- [ ] AWS安全组已配置
- [ ] 服务器资源充足（4GB+ 内存）

### 部署后

- [ ] PM2 状态显示 online
- [ ] 日志没有错误
- [ ] Telegram 收到启动消息
- [ ] Dashboard 可以访问
- [ ] API 可以访问
- [ ] 余额显示正确（2090 USDT）
- [ ] Care Level 显示 GREEN

### 运行中

- [ ] 每天检查 PM2 状态
- [ ] 每天查看日志
- [ ] 关注 Telegram 通知
- [ ] 定期查看 Dashboard
- [ ] 定期备份日志和配置

---

## 📞 支持

**文档：**
- 实盘启动指南.md
- 快速操作指南.txt
- START_HERE.txt

**日志：**
- `~/aegis/logs/combined.log`
- `pm2 logs aegis-quant`

**命令：**
```bash
# 系统状态
pm2 status
pm2 monit

# 查看日志
pm2 logs aegis-quant
tail -f ~/aegis/logs/combined.log
```

---

**AEGIS AWS 部署指南 v1.0**

*稳定运行，7x24监控！* 🚀
