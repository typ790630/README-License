#!/bin/bash

# AEGIS 系统 AWS 一键部署脚本
# 用法: ./deploy-to-aws.sh <服务器IP> <用户名>
# 例如: ./deploy-to-aws.sh 3.123.45.67 ubuntu

set -e  # 出错立即退出

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo ""
echo "╔════════════════════════════════════════════════════════════╗"
echo "║         AEGIS 系统 AWS 一键部署工具                      ║"
echo "╚════════════════════════════════════════════════════════════╝"
echo ""

# 检查参数
if [ "$#" -lt 2 ]; then
    echo -e "${RED}❌ 参数不足${NC}"
    echo ""
    echo "用法: $0 <服务器IP> <用户名> [SSH密钥路径]"
    echo ""
    echo "示例："
    echo "  $0 3.123.45.67 ubuntu"
    echo "  $0 3.123.45.67 ubuntu ~/.ssh/aws-key.pem"
    echo ""
    exit 1
fi

SERVER_IP=$1
SERVER_USER=$2
SSH_KEY=${3:-""}

if [ -n "$SSH_KEY" ]; then
    SSH_CMD="ssh -i $SSH_KEY $SERVER_USER@$SERVER_IP"
    SCP_CMD="scp -i $SSH_KEY"
else
    SSH_CMD="ssh $SERVER_USER@$SERVER_IP"
    SCP_CMD="scp"
fi

REMOTE_DIR="/home/$SERVER_USER/aegis"
PROJECT_NAME="aegis-quant-system"

echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${BLUE}  配置信息${NC}"
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""
echo "服务器IP: $SERVER_IP"
echo "用户名: $SERVER_USER"
echo "SSH密钥: ${SSH_KEY:-"默认密钥"}"
echo "远程目录: $REMOTE_DIR"
echo ""

# 确认
read -p "⚠️  确认要部署到此服务器吗？(输入 YES 继续): " CONFIRM
if [ "$CONFIRM" != "YES" ]; then
    echo -e "\n${RED}❌ 已取消部署${NC}\n"
    exit 0
fi

echo ""
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${BLUE}  第 1 步：检查服务器连接${NC}"
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""

if ! $SSH_CMD "echo '连接成功'" 2>/dev/null; then
    echo -e "${RED}❌ 无法连接到服务器${NC}"
    echo ""
    echo "请检查："
    echo "  1. 服务器IP是否正确"
    echo "  2. SSH密钥是否正确"
    echo "  3. 服务器是否在运行"
    echo "  4. 安全组是否允许SSH连接"
    echo ""
    exit 1
fi

echo -e "${GREEN}✅ 服务器连接成功${NC}\n"

echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${BLUE}  第 2 步：清理旧程序${NC}"
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""

echo "停止所有运行中的程序..."
$SSH_CMD << 'EOF'
# 停止所有PM2进程
if command -v pm2 &> /dev/null; then
    pm2 stop all 2>/dev/null || true
    pm2 delete all 2>/dev/null || true
fi

# 停止所有Node.js进程
pkill -f "node" 2>/dev/null || true

# 等待进程完全停止
sleep 2

echo "✅ 旧程序已停止"
EOF

echo ""
echo "清理旧文件..."
$SSH_CMD << EOF
# 备份旧版本（如果存在）
if [ -d "$REMOTE_DIR" ]; then
    BACKUP_DIR="$REMOTE_DIR.backup.$(date +%Y%m%d_%H%M%S)"
    echo "备份旧版本到: \$BACKUP_DIR"
    mv "$REMOTE_DIR" "\$BACKUP_DIR"
fi

# 创建新目录
mkdir -p "$REMOTE_DIR"

echo "✅ 旧文件已清理"
EOF

echo ""

echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${BLUE}  第 3 步：上传代码${NC}"
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""

# 创建临时打包目录
TEMP_DIR=$(mktemp -d)
echo "创建临时目录: $TEMP_DIR"

# 复制必要文件
echo "正在打包代码..."
cp -r src/ "$TEMP_DIR/"
cp -r dashboard/ "$TEMP_DIR/"
cp package.json "$TEMP_DIR/"
cp package-lock.json "$TEMP_DIR/" 2>/dev/null || true
cp ecosystem.config.js "$TEMP_DIR/" 2>/dev/null || true

# 复制工具脚本
cp test-telegram.js "$TEMP_DIR/" 2>/dev/null || true
cp backup-system.js "$TEMP_DIR/" 2>/dev/null || true
cp clean-positions.js "$TEMP_DIR/" 2>/dev/null || true

# 创建 .env 模板（不上传真实的.env）
cat > "$TEMP_DIR/.env.example" << 'ENVEOF'
# Binance API
BINANCE_API_KEY=your_api_key_here
BINANCE_API_SECRET=your_api_secret_here
BINANCE_TESTNET=false

# Telegram
TELEGRAM_BOT_TOKEN=your_bot_token_here
TELEGRAM_CHAT_ID=your_chat_id_here

# OpenAI
OPENAI_API_KEY=your_openai_key_here

# Email (可选)
EMAIL_USER=your_email@gmail.com
EMAIL_PASSWORD=your_email_password

# Ports
BACKEND_PORT=3001
DASHBOARD_PORT=80
ENVEOF

echo "✅ 代码已打包"
echo ""

# 压缩
echo "正在压缩..."
cd "$TEMP_DIR"
tar -czf aegis.tar.gz *
cd - > /dev/null

echo "✅ 压缩完成"
echo ""

# 上传
echo "正在上传到服务器..."
$SCP_CMD "$TEMP_DIR/aegis.tar.gz" "$SERVER_USER@$SERVER_IP:$REMOTE_DIR/"

echo "✅ 上传完成"
echo ""

# 清理临时文件
rm -rf "$TEMP_DIR"

echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${BLUE}  第 4 步：安装依赖${NC}"
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""

$SSH_CMD << EOF
AEGIS_BOOTSTRAP="${AEGIS_BOOTSTRAP:-false}"

cd "$REMOTE_DIR"

# 解压
echo "正在解压..."
tar -xzf aegis.tar.gz
rm aegis.tar.gz
echo "✅ 解压完成"
echo ""

# 检查Node.js
echo "检查Node.js..."
if ! command -v node &> /dev/null; then
    echo "❌ Node.js 未安装"
    echo ""
    if [ "\$AEGIS_BOOTSTRAP" != "true" ]; then
        echo "❌ AEGIS_BOOTSTRAP != true，拒绝安装/升级系统包"
        exit 1
    fi
    echo "正在安装Node.js 18.x..."
    curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
    sudo apt-get install -y nodejs
fi

NODE_VERSION=\$(node --version)
echo "✅ Node.js 版本: \$NODE_VERSION"
echo ""

# 检查PM2
echo "检查PM2..."
if ! command -v pm2 &> /dev/null; then
    if [ "\$AEGIS_BOOTSTRAP" != "true" ]; then
        echo "❌ AEGIS_BOOTSTRAP != true，拒绝安装/升级全局包"
        exit 1
    fi
    echo "正在安装PM2..."
    sudo npm install -g pm2
fi

PM2_VERSION=\$(pm2 --version)
echo "✅ PM2 版本: \$PM2_VERSION"
echo ""

# 安装依赖
echo "正在安装npm依赖..."
if [ -f "package-lock.json" ]; then
    npm ci --omit=dev --ignore-scripts
else
    npm install --omit=dev --ignore-scripts
fi

echo "✅ 依赖安装完成"
EOF

echo ""

echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${BLUE}  第 5 步：配置环境${NC}"
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""

echo -e "${YELLOW}⚠️  需要手动配置 .env 文件${NC}"
echo ""
echo "请在服务器上编辑 .env 文件："
echo "  $SSH_CMD"
echo "  cd $REMOTE_DIR"
echo "  cp .env.example .env"
echo "  nano .env"
echo ""
echo "或者从本地上传已配置好的 .env："
echo "  $SCP_CMD .env $SERVER_USER@$SERVER_IP:$REMOTE_DIR/"
echo ""

read -p "按回车键继续（配置完.env后）..."

echo ""

echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${BLUE}  第 6 步：启动系统${NC}"
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""

$SSH_CMD << EOF
cd "$REMOTE_DIR"

# 创建PM2配置
cat > ecosystem.config.js << 'EOFPM2'
module.exports = {
  apps: [{
    name: 'aegis-quant',
    script: 'src/index.js',
    instances: 1,
    autorestart: true,
    watch: false,
    max_memory_restart: '1G',
    env: {
      NODE_ENV: 'production'
    },
    error_file: './logs/pm2-error.log',
    out_file: './logs/pm2-out.log',
    log_date_format: 'YYYY-MM-DD HH:mm:ss Z'
  }]
};
EOFPM2

# 创建日志目录
mkdir -p logs

# 启动PM2
echo "正在启动系统..."
pm2 start ecosystem.config.js

# 保存PM2配置
pm2 save

# 设置开机自启
sudo env PATH=\$PATH:/usr/bin pm2 startup systemd -u $SERVER_USER --hp /home/$SERVER_USER

echo ""
echo "✅ 系统已启动"
echo ""

# 显示状态
pm2 status
EOF

echo ""

echo -e "${GREEN}╔════════════════════════════════════════════════════════════╗${NC}"
echo -e "${GREEN}║                  🎉 部署成功！                            ║${NC}"
echo -e "${GREEN}╚════════════════════════════════════════════════════════════╝${NC}"
echo ""

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  访问地址"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "API Server: http://$SERVER_IP:3001"
echo "Dashboard: http://$SERVER_IP"
echo ""

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  常用命令"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "连接服务器:"
echo "  $SSH_CMD"
echo ""
echo "查看系统状态:"
echo "  pm2 status"
echo ""
echo "查看日志:"
echo "  pm2 logs aegis-quant"
echo ""
echo "停止系统:"
echo "  pm2 stop aegis-quant"
echo ""
echo "重启系统:"
echo "  pm2 restart aegis-quant"
echo ""
echo "查看资源使用:"
echo "  pm2 monit"
echo ""

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  下一步"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "1. 检查Telegram是否收到启动消息"
echo "2. 访问Dashboard确认系统运行正常"
echo "3. 监控日志确认没有错误"
echo ""
echo "⚠️  记得配置AWS安全组："
echo "  - 端口80: Dashboard访问"
echo "  - 端口3001: API访问"
echo ""
