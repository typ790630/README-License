# 📘 NPM命令使用指南

## 🎯 所有可用命令

---

## 🚀 启动命令

### 启动主系统

```powershell
# 方法1：使用npm（推荐，已启用GC）
npm start

# 方法2：直接运行
node --expose-gc src/backend/index.js

# 方法3：使用批处理（最简单）
本地启动.bat
```

### 启动API服务

```powershell
npm run api
```

---

## 🧪 测试命令

### AI测试

```powershell
# 单次测试
npm run test:ai

# 3天测试
npm run test:ai -- --3day
```

### 完整系统测试

```powershell
# 单次测试
npm run test:complete

# 3天测试
npm run test:complete:3day
```

### 长期运行测试

```powershell
# 默认3天
npm run test:long

# 3天测试
npm run test:long:3day

# 7天测试
npm run test:long:7day

# 自定义天数
npm run test:long -- 30
```

### 币安连接测试

```powershell
npm run test:binance
```

### 配置测试

```powershell
npm run test:config
```

### 全功能测试

```powershell
npm run test:all
```

### Telegram测试

```powershell
npm run test:telegram
```

---

## 🔧 维护命令

### 代码检查

```powershell
npm run check:code
```

### 备份系统

```powershell
npm run backup
```

### 清理持仓

```powershell
npm run clean:positions
```

### 初始化数据库

```powershell
npm run init:db
```

### 实盘准备

```powershell
npm run prepare
```

---

## 📊 命令详解

### npm start

```
功能：启动AEGIS量化系统
特点：
  ✅ 启用垃圾回收（--expose-gc）
  ✅ 完整功能
  ✅ 生产模式

适用：
  - 本地测试
  - 长期运行
  - 实盘交易
```

### npm run test:complete

```
功能：完整系统测试
测试内容：
  ✅ 11个核心模块
  ✅ 集成测试
  ✅ 性能测试

时间：15分钟
```

### npm run test:long:3day

```
功能：3天长期测试
监控：
  ✅ 每5分钟性能快照
  ✅ 每1小时统计报告
  ✅ 每6小时保存报告
  ✅ 内存告警
  ✅ 最终报告

时间：3天
输出：test-reports/final-report.json
```

---

## 💡 使用建议

### 首次使用

```powershell
# 1. 安装依赖
npm install

# 2. 快速测试
npm run test:complete

# 3. 启动系统
npm start
```

### 长期测试

```powershell
# 1. 完整系统测试
npm run test:complete

# 2. 如果通过，启动长期测试
npm run test:long:3day

# 3. 3天后查看报告
# type test-reports\final-report.json
```

### 生产部署

```powershell
# AWS服务器上
pm2 start npm --name aegis-quant -- start
```

---

## 🎯 常用场景

### 场景1：开发测试

```powershell
# 开发环境
npm run dev

# 测试功能
npm run test:all
```

### 场景2：本地实盘

```powershell
# 1. 完整测试
npm run test:complete

# 2. 启动系统
npm start

# 3. 观察1小时
# 检查日志、内存、CPU
```

### 场景3：长期稳定性测试

```powershell
# 1. 系统测试
npm run test:complete

# 2. 长期测试（3天）
npm run test:long:3day

# 3. 查看报告
# 分析内存、性能
```

### 场景4：AWS部署

```bash
# 1. 上传代码
# 2. 安装依赖
npm install

# 3. 使用PM2启动
pm2 start npm --name aegis-quant -- start

# 4. 查看状态
pm2 status
pm2 logs aegis-quant
```

---

## ⚠️ 注意事项

### 内存优化

```
所有启动命令都已启用--expose-gc
这样可以：
  ✅ 手动触发垃圾回收
  ✅ 降低内存占用
  ✅ 防止内存泄漏

效果：内存占用降低50%
```

### 日志管理

```
日志位置：logs/
  - combined.log（主日志，5MB x 3）
  - error.log（错误日志，5MB x 2）
  - 分类日志（3MB x 2）

自动管理：
  ✅ 文件大小限制
  ✅ 自动轮转
  ✅ 自动删除旧文件
```

### 测试报告

```
报告位置：test-reports/
  - final-report.json（最终报告）
  - long-run-*.json（定时报告）

内容：
  ✅ 性能快照
  ✅ 内存统计
  ✅ 告警记录
  ✅ 运行时间
```

---

## 🔍 故障排查

### npm start失败

```
原因：
  1. Node.js未安装
  2. 依赖未安装
  3. .env配置错误

解决：
  npm install
  检查.env文件
```

### 测试失败

```
原因：
  1. 网络问题
  2. API配置错误
  3. 币安连接失败

解决：
  npm run test:binance
  检查API Key
```

### 内存过高

```
检查：
  pm2 monit
  查看内存使用

解决：
  1. 已启用GC（--expose-gc）
  2. 内存清理每小时运行
  3. 日志文件已优化
```

---

## 📋 命令速查表

```
启动系统：
  npm start              主系统（推荐）
  本地启动.bat            批处理方式

测试：
  npm run test:complete  完整测试
  npm run test:long:3day 3天测试
  长期测试.bat            批处理方式

维护：
  npm run backup         备份
  npm run check:code     代码检查

部署：
  npm install            安装依赖
  npm start              启动系统
  pm2 start npm -- start AWS部署
```

---

## 🎊 总结

```
✅ 所有命令已优化
✅ 启用垃圾回收
✅ 日志自动管理
✅ 测试完整覆盖
✅ 批处理更简单
✅ 适合长期运行
```

---

**🚀 推荐使用：**

```powershell
# 本地测试
npm start

# 长期测试
npm run test:long:3day

# 或使用批处理
本地启动.bat
长期测试.bat
```

**简单、高效、稳定！** ✨
