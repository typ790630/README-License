# 🛡️ 策略安全优化更新说明

## 📅 更新时间
2026-01-18

## 🎯 更新目标
为实盘交易添加多层安全保护，防止策略冲突和过度交易。

---

## ✅ 新增的 3 层保护

### 1️⃣ 仓位方向检查（避免对冲）
**位置**：`MatrixStrategyV3.js` - `runSniperEngine()` 方法

**功能**：
- 在 Sniper 策略执行前，检查是否已有持仓
- 如果已有持仓（无论多空），跳过新信号
- 避免"已有多单又开空单"的对冲风险

**日志示例**：
```
⚠️  已有持倉，跳過 Sniper 信號 {
  existingSide: 'long',
  contracts: 0.05,
  unrealizedPnl: 15.23
}
```

---

### 2️⃣ 总仓位数量限制（最多 2 个）
**位置**：`MatrixStrategyV3.js` - `execute()` 方法

**功能**：
- 每次策略循环时，检查总仓位数
- 如果已有 2 个或以上持仓，暂停开新仓
- 等待现有仓位平仓后再继续

**日志示例**：
```
⚠️  倉位數量已達上限，等待平倉 {
  currentPositions: 2,
  maxAllowed: 2,
  positions: [...]
}
```

**配置**：
- 当前限制：2 个仓位
- 可在代码中修改：`allPositions.length >= 2`

---

### 3️⃣ 增强交易日志
**位置**：`MatrixStrategyV3.js` - `runSniperEngine()` 方法

**功能**：
- 下单前记录完整信息（账户余额、订单金额、市场状态）
- 下单后记录成交详情（订单ID、成交价格）
- 方便事后审计和分析

**日志示例**：
```
🔥 Sniper 信號觸發，準備下單 {
  side: 'buy',
  size: 0.05,
  price: 95000,
  orderValue: '4750.00 USDT',
  signal: 'INFLOW',
  accountEquity: '2000.00 USDT',
  trend: 'strong_up',
  adx: 35.6
}

✅ Sniper 下單成功 {
  orderId: '123456789',
  symbol: 'BTC/USDT',
  side: 'buy',
  size: 0.05,
  filledPrice: 95005.5
}
```

---

## 🔄 与现有逻辑的协同

### ✅ 保留的原有保护
1. **Care Level 风控**：RED 时冻结，ORANGE 时仅减仓
2. **5分钟冷却期**：避免频繁交易
3. **Sniper 与 Grid 互斥**：同时只运行一个主策略
4. **止损机制**：单策略 -16%，全局 -20%

### ✅ 新增保护的触发时机
```
每次策略循环 (60秒)
    ↓
风控检查 (Care Level)
    ↓
【新】总仓位数量检查 ← 第 2 层保护
    ↓
市场分析 & 策略选择
    ↓
Sniper 策略触发
    ↓
【新】仓位方向检查 ← 第 1 层保护
    ↓
【新】增强日志记录 ← 第 3 层保护
    ↓
执行订单
```

---

## 📊 预期效果

### 场景 1：正常交易
```
无持仓 → Sniper 信号 → ✅ 开仓成功 (BTC 多单)
持有 BTC 多单 → Sniper 信号 → ⚠️  跳过（已有持仓）
BTC 多单平仓 → Sniper 信号 → ✅ 开仓成功 (BTC 空单)
```

### 场景 2：仓位限制
```
持有 2 个仓位 (BTC 多单 + ETH 空单)
    ↓
Sniper 信号触发
    ↓
⚠️  总仓位已达上限，跳过
    ↓
等待任意 1 个仓位平仓
    ↓
✅ 可以开新仓
```

### 场景 3：避免对冲
```
持有 BTC 多单 (0.05 BTC, +15 USDT)
    ↓
Sniper 检测到空单信号
    ↓
⚠️  已有持仓，跳过信号
    ↓
避免了"多单未平仓就开空单"的对冲风险
```

---

## 🚀 部署更新

### 方法 1：完整重新部署（推荐）
```bash
# 在本地 PowerShell 运行
.\部署命令-逐条复制执行.txt
```

### 方法 2：快速更新单个文件
```bash
# 1. 打包单个文件
tar -czf strategy-update.tar.gz src/backend/core/strategy/MatrixStrategyV3.js

# 2. 上传到服务器
scp -i "C:\Users\wangping\Desktop\服务器密钥\radrs-tokyo.pem" strategy-update.tar.gz ubuntu@57.180.58.2:~/

# 3. SSH 连接服务器
ssh -i "C:\Users\wangping\Desktop\服务器密钥\radrs-tokyo.pem" ubuntu@57.180.58.2

# 4. 在服务器上执行
cd ~/aegis
tar -xzf ~/strategy-update.tar.gz
pm2 restart aegis-quant
pm2 logs aegis-quant --lines 50
```

---

## 📋 验证清单

更新后，请确认以下功能：

- [ ] 系统正常启动（`pm2 status` 显示 `online`）
- [ ] 日志显示"策略運行: 是"
- [ ] Dashboard 显示正常数据
- [ ] Telegram 通知正常接收
- [ ] 观察前 3 笔交易：
  - [ ] 只有一个方向的仓位
  - [ ] 总仓位数不超过 2 个
  - [ ] 日志包含详细信息

---

## 🔧 如需调整

### 修改最大仓位数量
编辑 `src/backend/core/strategy/MatrixStrategyV3.js` 第 111 行：
```javascript
if (allPositions.length >= 2) {  // 改为 3 或其他数字
```

### 禁用仓位方向检查（不推荐）
注释掉第 189-202 行的代码块

---

## 📞 技术支持

如有问题，请检查：
1. PM2 日志：`pm2 logs aegis-quant`
2. 系统监控：Dashboard → System 页面
3. Telegram 通知：查看实时警报

---

**更新完成！祝交易顺利！** 🎉
