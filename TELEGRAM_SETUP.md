# 📱 Telegram 通知设置指南

## 🎯 快速开始（5分钟搞定）

### 步骤 1：创建 Telegram Bot

1. **打开 Telegram**，搜索 `@BotFather`
2. **发送命令** `/newbot`
3. **输入机器人名称**（如：`AEGIS Alert Bot`）
4. **输入用户名**（如：`aegis_alert_bot`，必须以`_bot`结尾）
5. **保存 Bot Token**（类似：`1234567890:ABCdefGHIjklMNOpqrsTUVwxyz`）

### 步骤 2：获取你的 Chat ID

方法1：使用 @userinfobot
1. 搜索 `@userinfobot`
2. 点击 START
3. 它会显示你的 **Chat ID**（如：`123456789`）

方法2：使用 @getidsbot
1. 搜索 `@getidsbot`  
2. 点击 START
3. 它会显示你的 **Chat ID**

### 步骤 3：配置系统

编辑 `.env` 文件（在项目根目录），添加：

```bash
# Telegram 通知配置
TELEGRAM_BOT_TOKEN=你的Bot Token
TELEGRAM_CHAT_ID=你的Chat ID

# 例如：
# TELEGRAM_BOT_TOKEN=1234567890:ABCdefGHIjklMNOpqrsTUVwxyz
# TELEGRAM_CHAT_ID=123456789
```

**注意：**
- `TELEGRAM_BOT_TOKEN` - 从 BotFather 获取
- `TELEGRAM_CHAT_ID` - 你的用户ID（@XYG12345678）

### 步骤 4：启动系统

```bash
npm run dev
```

系统启动后，你会收到第一条 Telegram 消息：

```
🦅 AEGIS 量化系統已啟動

時間: 2026-01-18 ...
環境: 測試網
自動交易: ✅ 啟用

系統運行中...
```

---

## 📬 你会收到什么通知？

### 🛡️ 风控通知（重要！）

#### 1. Care Level 变化
```
🛡️ 風控等級變化

🟢 GREEN → 🔴 RED

📊 當前狀態：
• 回撤: 8.5%
• 總暴露: 5000 USDT
• 淨暴露: 4500 USDT

⚠️ 系統已進入緊急狀態！
```

#### 2. 回撤警告
```
⚠️ 回撤警告

當前回撤: 12.5%
警戒線: 10.0%

請檢查持倉並考慮降低風險！
```

#### 3. Panic Button 触发
```
🚨 PANIC BUTTON 已觸發！

觸發方式: 手動
時間: 2026-01-18 15:30:00

⏸️ 系統已停止所有交易
📊 正在平倉所有持倉...
```

### 💰 交易通知

#### 大额盈利
```
💰 大額盈利

幣種: BTC/USDT
盈利: +523.45 USDT
漲幅: +5.2%

🎉 恭喜！
```

#### 大额亏损
```
📉 大額虧損

幣種: ETH/USDT
虧損: -156.78 USDT
跌幅: -3.1%

⚠️ 請關注風險！
```

### 🔄 系统通知

#### 系统启动
```
🦅 AEGIS 量化系統已啟動

時間: 2026-01-18 10:00:00
環境: 測試網
自動交易: ✅ 啟用

系統運行中...
```

#### 系统进化
```
🔄 系統進化完成

世代: 第 5 代
原因: 勝率下降至 45%

參數已優化，系統性能預期提升！
```

#### 系统错误
```
❌ 系統錯誤

位置: BinanceClient
錯誤: Connection timeout

請檢查日誌並處理問題！
```

### 📊 每日报告（每天中午12点）

```
📊 AEGIS 每日報告
2026/01/18

💰 賬戶狀態
• 淨值: 10,235.67 USDT
• 今日盈虧: +523.45 USDT
• 未實現盈虧: +156.78 USDT

📈 交易統計
• 總交易: 156
• 勝率: 58.5%
• 今日交易: 12

🛡️ 風控狀態
• Care Level: GREEN
• 回撤: 3.2%
• 倉位: 45.6%

🔄 策略狀態
• 趨勢狙擊: 🟢
• 網格套利: 🟢
• 資金費套利: ⚪
• 波動率套利: 🟢
```

---

## ⚙️ 通知配置

### 默认配置

```javascript
// 风控通知（全部开启，重要！）
riskControl: {
  careLevel: true,        // Care Level 变化 ✅
  drawdown: true,         // 回撤警告 ✅
  exposure: true,         // 暴露过高 ✅
  panicButton: true       // Panic Button ✅
}

// 交易通知
trading: {
  largeProfit: true,      // 大额盈利 ✅
  largeLoss: true,        // 大额亏损 ✅
  position: false,        // 开平仓 ❌ (太频繁)
  threshold: 100          // 通知阈值 100 USDT
}

// 系统通知
system: {
  startup: true,          // 启动 ✅
  shutdown: true,         // 关闭 ✅
  error: true,            // 错误 ✅
  evolution: true,        // 进化 ✅
  maintenance: false      // 维护 ❌ (太频繁)
}
```

### 自定义配置

如需修改，编辑：
```
src/backend/core/notifications/TelegramNotifier.js
```

---

## 🔧 故障排除

### 问题1：收不到消息

**检查：**
1. Bot Token 是否正确？
2. Chat ID 是否正确？
3. 是否先给 Bot 发送了 `/start`？

**解决：**
```bash
# 测试 Bot Token
curl https://api.telegram.org/bot你的TOKEN/getMe

# 测试发送消息
curl -X POST \
  https://api.telegram.org/bot你的TOKEN/sendMessage \
  -d chat_id=你的CHAT_ID \
  -d text="测试消息"
```

### 问题2：Bot Token 无效

**原因：** Bot 被删除或 Token 错误

**解决：** 重新创建 Bot（@BotFather → /newbot）

### 问题3：Chat ID 错误

**原因：** 用户名不是 Chat ID

**注意：**
- ❌ 错误：`@XYG12345678`（这是用户名）
- ✅ 正确：`123456789`（这是 Chat ID）

**获取方法：**
- 使用 @userinfobot 或 @getidsbot

### 问题4：消息发送失败

查看日志：
```bash
tail -f logs/combined.log | grep Telegram
```

---

## 🎯 进阶设置

### 1. 创建群组接收通知

1. 创建 Telegram 群组
2. 把 Bot 添加到群组
3. 获取群组 ID（使用 @getidsbot，群组ID通常是负数）
4. 更新 `.env` 的 `TELEGRAM_CHAT_ID`

### 2. 多人接收通知

方法1：添加到同一个群组

方法2：修改代码支持多个 Chat ID：
```javascript
// 在 TelegramNotifier.js 中
this.chatIds = [
  '123456789',  // 你的ID
  '987654321',  // 团队成员1
  '555555555'   // 团队成员2
];
```

### 3. 自定义通知格式

编辑 `TelegramNotifier.js`，修改消息模板：
```javascript
async notifyCareLevelChange(oldLevel, newLevel, stats) {
  const message = `
您的自定义格式...
  `.trim();
  
  await this.sendMessage(message);
}
```

---

## 📱 完整示例

### 配置文件（.env）

```bash
# ========== Telegram 通知 ==========
TELEGRAM_BOT_TOKEN=6789012345:ABCDEFghijklmnopQRSTUVwxyz123456789
TELEGRAM_CHAT_ID=123456789

# 或者用你的（替换为真实值）：
# TELEGRAM_BOT_TOKEN=你从 @BotFather 获取的 Token
# TELEGRAM_CHAT_ID=你从 @userinfobot 获取的 ID
```

### 验证配置

启动系统后，检查日志：
```bash
✅ Telegram 通知已启用
✅ Telegram消息发送成功
```

---

## 🚀 快速测试

### 方法1：重启系统
```bash
npm run dev
```
应该收到启动通知！

### 方法2：手动测试
在 Node.js REPL 中：
```javascript
const TelegramNotifier = require('./src/backend/core/notifications/TelegramNotifier');
const notifier = new TelegramNotifier();
await notifier.sendMessage('🎉 測試消息！');
```

---

## 💡 常见问题

### Q: 用户名和 Chat ID 有什么区别？
A: 
- 用户名（如 @XYG12345678）：显示名称，可能变化
- Chat ID（如 123456789）：唯一数字ID，不会变化
- **Bot 需要 Chat ID，不是用户名！**

### Q: 消息太频繁怎么办？
A: 修改配置，关闭不需要的通知：
```javascript
position: false,        // 关闭开平仓通知
maintenance: false      // 关闭维护通知
```

### Q: 如何只接收重要通知？
A: 只保留风控和大额交易通知：
```javascript
riskControl: { ... },   // 全部 true
trading: {
  largeProfit: true,
  largeLoss: true,
  position: false,
  threshold: 500        // 提高到 500 USDT
}
```

### Q: 可以发送图片吗？
A: 可以！修改代码使用 `sendPhoto` API

---

## 📞 需要帮助？

1. 检查日志：`logs/combined.log`
2. 测试 API：`https://api.telegram.org/bot{TOKEN}/getMe`
3. 确认配置：查看系统启动日志

---

**AEGIS 量化系统 · Telegram 通知 v1.0**
*随时随地掌握系统状态！*
