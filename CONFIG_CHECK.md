# 📋 AEGIS 配置检查指南

## 🎯 需要配置的项目

### 1. 币安 API（必需）

```bash
BINANCE_API_KEY=你的API Key
BINANCE_API_SECRET=你的API Secret  
BINANCE_TESTNET=true
```

**获取方式：**
1. 登录 Binance → [API Management](https://www.binance.com/zh-CN/my/settings/api-management)
2. 点击"创建 API"
3. 完成安全验证
4. 保存 API Key 和 Secret

**权限设置：**
- ✅ 启用现货及杠杆交易
- ✅ 启用合约交易
- ✅ 启用读取
- ❌ 禁用提现

**测试方式：**
- 测试网：`BINANCE_TESTNET=true`（推荐先用测试网）
- 实盘：`BINANCE_TESTNET=false`（确认策略稳定后再用）

---

### 2. OpenAI API（必需）

```bash
OPENAI_API_KEY=sk-proj-xxxxxxxxxxxxxxxxxxxxxx
```

**获取方式：**
1. 访问 [OpenAI Platform](https://platform.openai.com/api-keys)
2. 登录账号
3. 点击"Create new secret key"
4. 保存 API Key（只显示一次）

**格式要求：**
- 必须以 `sk-` 开头
- 新版本以 `sk-proj-` 开头

**用途：**
- AI 市场分析
- 自动进化决策
- 智能参数优化

---

### 3. Telegram 通知（强烈推荐）

```bash
TELEGRAM_BOT_TOKEN=1234567890:ABCdefGHIjklMNOpqrsTUVwxyz
TELEGRAM_CHAT_ID=123456789
```

**步骤 1：创建 Bot**
1. 在 Telegram 搜索 `@BotFather`
2. 发送 `/newbot`
3. 输入 Bot 名称：`AEGIS Alert Bot`
4. 输入用户名：`aegis_alert_bot`（必须以 `_bot` 结尾）
5. 保存 Bot Token

**步骤 2：获取 Chat ID**
1. 搜索 `@userinfobot`
2. 点击 START
3. 它会显示你的 **Chat ID**（纯数字，如：`123456789`）

**重要提示：**
- ❌ `@XYG12345678` 是用户名（不能用）
- ✅ `123456789` 是 Chat ID（这个才对）

**接收的通知：**
- 风控警报（Care Level 变化、回撤警告）
- 大额盈亏（> 100 USDT）
- 系统状态（启动、关闭、错误）
- 进化完成通知

---

### 4. 邮件服务（推荐）

```bash
EMAIL_SERVICE=gmail
EMAIL_USER=your-email@gmail.com
EMAIL_PASSWORD=your-app-password
EMAIL_TO=recipient@example.com
```

**Gmail 配置：**

1. **开启两步验证**
   - 访问 [Google 账户](https://myaccount.google.com/)
   - 安全性 → 两步验证 → 开启

2. **创建应用专用密码**
   - 安全性 → 两步验证 → 应用专用密码
   - 选择"邮件"和设备
   - 生成密码（16位，无空格）
   - 将此密码填入 `EMAIL_PASSWORD`

**注意：**
- ❌ 不是 Gmail 登录密码
- ✅ 是"应用专用密码"

**QQ 邮箱配置：**

```bash
EMAIL_SERVICE=qq
EMAIL_USER=your-qq@qq.com
EMAIL_PASSWORD=授权码
EMAIL_TO=recipient@example.com
```

1. 登录 [QQ邮箱](https://mail.qq.com/)
2. 设置 → 账户 → POP3/SMTP服务 → 开启
3. 生成授权码
4. 将授权码填入 `EMAIL_PASSWORD`

**接收的邮件：**
- 每日报告（中午 12:00）
- 每周报告（周一）
- 每月报告（1号）
- 小时快照

---

## 🧪 配置测试方法

### 方法 1：运行测试脚本（推荐）

```bash
npm run test:config
```

这个脚本会自动测试：
- ✅ 币安 API 连接
- ✅ OpenAI API 调用
- ✅ Telegram 消息发送
- ✅ 邮件发送

### 方法 2：启动系统观察

```bash
npm run dev
```

**观察启动日志：**

```
✅ Binance 连接成功
✅ Telegram 通知已启用
✅ Telegram消息发送成功
✅ 郵件服務已啟用
```

**如果看到：**
```
⚠️ Telegram 通知未配置（需要 BOT_TOKEN 和 CHAT_ID）
```
说明 Telegram 配置不完整。

---

## ❌ 常见错误

### 错误 1：币安 API 无效

```
❌ Invalid API-key, IP, or permissions
```

**解决：**
1. 检查 API Key 和 Secret 是否正确
2. 确认 API 权限已启用"合约交易"
3. 检查 IP 白名单（如果设置了）

---

### 错误 2：OpenAI API 无效

```
❌ Invalid API key
```

**解决：**
1. 检查 API Key 格式（以 `sk-` 开头）
2. 确认 API Key 未过期
3. 检查账户余额是否充足

---

### 错误 3：Telegram 收不到消息

```
❌ Chat not found
```

**解决：**
1. 确认 Chat ID 是纯数字（不是用户名）
2. 先给 Bot 发送 `/start` 命令
3. 检查 Bot Token 是否正确

---

### 错误 4：Gmail 邮件发送失败

```
❌ Invalid login: 535 Authentication failed
```

**解决：**
1. 使用"应用专用密码"，不是登录密码
2. 确认已开启"两步验证"
3. 检查密码中是否有空格（应删除）

---

## ✅ 配置检查清单

在启动系统前，确认：

- [ ] `.env` 文件已创建
- [ ] 币安 API Key 已填写
- [ ] 币安 API Secret 已填写
- [ ] BINANCE_TESTNET 设为 `true`（测试）
- [ ] OpenAI API Key 已填写
- [ ] Telegram Bot Token 已填写
- [ ] Telegram Chat ID 已填写（纯数字）
- [ ] 已给 Telegram Bot 发送 `/start`
- [ ] 邮件用户名已填写
- [ ] 邮件密码已填写（应用专用密码）
- [ ] 收件人邮箱已填写

---

## 📱 快速测试

### 测试 Telegram

**方法 1：重启系统**
```bash
npm run dev
```
应该立即收到启动通知！

**方法 2：手动发送**

打开浏览器，访问：
```
https://api.telegram.org/bot你的TOKEN/sendMessage?chat_id=你的CHATID&text=测试消息
```

如果返回 `{"ok":true,...}`，说明配置正确！

---

### 测试邮件

启动系统后，系统会在每天中午 12:00 自动发送日报。

或手动触发（在 Dashboard 中）。

---

## 🔒 安全建议

1. **不要将 `.env` 文件提交到 Git**
   - `.env` 已在 `.gitignore` 中
   - 只提交 `CONFIG_TEMPLATE.txt`

2. **定期更换 API Key**
   - 建议每 3-6 个月更换一次

3. **使用强密码**
   - API Secret 使用 Binance 生成的
   - 不要自己设置弱密码

4. **限制 API 权限**
   - 不要启用"提现"权限
   - 只启用必需的交易权限

5. **测试网先试运行**
   - 用测试网验证策略
   - 确认无误后再切换实盘

---

## 📞 需要帮助？

如果配置遇到问题：

1. **查看日志**
   ```bash
   cat logs/combined.log
   ```

2. **查看终端输出**
   ```bash
   npm run dev
   ```

3. **运行测试脚本**
   ```bash
   npm run test:config
   ```

4. **检查文档**
   - `TELEGRAM_SETUP.md` - Telegram 详细设置
   - `CONFIG_TEMPLATE.txt` - 配置模板

---

**AEGIS 量化系统 v1.0**
*祝你交易顺利！📈*
