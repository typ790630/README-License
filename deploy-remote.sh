#!/bin/bash
# AEGIS 服务器端部署脚本

set -e

AEGIS_BOOTSTRAP=${AEGIS_BOOTSTRAP:-false}

echo ""
echo "================================================================"
echo "  AEGIS 服务器端部署"
echo "================================================================"
echo ""

echo "================================================================"
echo "  第 1 步: 清理旧程序"
echo "================================================================"
echo ""

# 停止PM2进程
if command -v pm2 &> /dev/null; then
    pm2 stop all 2>/dev/null || true
    pm2 delete all 2>/dev/null || true
    echo "✅ PM2进程已停止"
fi

# 停止Node.js进程
pkill -f "node" 2>/dev/null || true
sleep 2
echo "✅ Node.js进程已停止"

# 备份旧版本
if [ -d "/home/ubuntu/aegis" ]; then
    BACKUP_DIR="/home/ubuntu/aegis.backup.$(date +%Y%m%d_%H%M%S)"
    mv /home/ubuntu/aegis "$BACKUP_DIR"
    echo "✅ 旧版本已备份到: $BACKUP_DIR"
    
    # 清理旧备份（只保留最近5个）
    echo "🧹 清理旧备份..."
    ls -dt /home/ubuntu/aegis.backup.* | tail -n +6 | xargs -r rm -rf
    echo "✅ 旧备份清理完成"
fi

echo ""
echo "================================================================"
echo "  第 2 步: 解压文件"
echo "================================================================"
echo ""

# 创建目录
mkdir -p /home/ubuntu/aegis
cd /home/ubuntu/aegis

# 解压
if [ -f "/tmp/aegis.tar.gz" ]; then
    tar -xzf /tmp/aegis.tar.gz
    rm /tmp/aegis.tar.gz
    echo "✅ tar.gz 文件解压完成"
elif [ -f "/tmp/aegis.zip" ]; then
    # 检查unzip
    if ! command -v unzip &> /dev/null; then
        if [ "$AEGIS_BOOTSTRAP" != "true" ]; then
            echo "❌ 未安装 unzip，且 AEGIS_BOOTSTRAP != true，拒绝安装/升级系统包"
            exit 1
        fi
        echo "正在安装unzip..."
        sudo apt-get update -qq
        sudo apt-get install -y unzip
    fi
    unzip -q /tmp/aegis.zip
    rm /tmp/aegis.zip
    echo "✅ zip 文件解压完成"
else
    echo "❌ 未找到部署包"
    exit 1
fi

echo ""
echo "================================================================"
echo "  第 3 步: 检查环境"
echo "================================================================"
echo ""

# 检查Node.js
if ! command -v node &> /dev/null; then
    if [ "$AEGIS_BOOTSTRAP" != "true" ]; then
        echo "❌ 未安装 Node.js，且 AEGIS_BOOTSTRAP != true，拒绝安装/升级系统包"
        exit 1
    fi
    echo "正在安装Node.js 18.x..."
    curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
    sudo apt-get install -y nodejs
fi

NODE_VERSION=$(node --version)
echo "✅ Node.js版本: $NODE_VERSION"

# 检查PM2
if ! command -v pm2 &> /dev/null; then
    if [ "$AEGIS_BOOTSTRAP" != "true" ]; then
        echo "❌ 未安装 PM2，且 AEGIS_BOOTSTRAP != true，拒绝安装/升级全局包"
        exit 1
    fi
    echo "正在安装PM2..."
    sudo npm install -g pm2
fi

PM2_VERSION=$(pm2 --version)
echo "✅ PM2版本: $PM2_VERSION"

echo ""
echo "================================================================"
echo "  第 4 步: 安装依赖"
echo "================================================================"
echo ""

cd /home/ubuntu/aegis
if [ -f "package-lock.json" ]; then
    npm ci --omit=dev --ignore-scripts
else
    npm install --omit=dev --ignore-scripts
fi

echo "✅ 依赖安装完成 ($(ls node_modules | wc -l) 个包)"

echo ""
echo "================================================================"
echo "  第 5 步: 配置PM2"
echo "================================================================"
echo ""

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

echo "✅ PM2配置文件已创建"

# 创建日志目录
mkdir -p logs
echo "✅ 日志目录已创建"

echo ""
echo "================================================================"
echo "  第 6 步: 启动系统"
echo "================================================================"
echo ""

# 启动PM2
pm2 start ecosystem.config.js

# 保存配置
pm2 save

echo ""
echo "✅ 系统已启动"
echo ""

# 显示状态
pm2 status

echo ""
echo "================================================================"
echo "  部署完成！"
echo "================================================================"
echo ""
echo "访问地址:"
echo "  Dashboard: http://57.180.58.2"
echo "  API: http://57.180.58.2:3001"
echo ""
echo "查看日志:"
echo "  pm2 logs aegis-quant"
echo ""
echo "常用命令:"
echo "  pm2 status              - 查看状态"
echo "  pm2 logs aegis-quant    - 查看日志"
echo "  pm2 stop aegis-quant    - 停止系统"
echo "  pm2 restart aegis-quant - 重启系统"
echo "  pm2 monit               - 资源监控"
echo ""
echo "⚠️  记得配置AWS安全组开放端口: 22, 80, 3001"
echo ""
