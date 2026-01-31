# 🚀 排除BTC/ETH高价币 - 完整方案

## 📋 问题分析

### 之前的问题
```
币种：BTC/USDT (价格: ~95,000 USDT)
订单金额：110 USDT
订单数量：0.00118 BTC
实际金额：0.00118 × 88,000 = 103.84 USDT ❌

结果：触发 "Order's notional must be no smaller than 100" 错误
```

### 根本原因
**BTC单价太高**，即使用3倍杠杆，110 USDT只能买0.00118个BTC，计算时的精度损失导致实际金额略低于110 USDT。

---

## ✅ 解决方案

### 核心思路
**改用低价币种**，这样同样的金额可以买更多数量，不会触发精度问题。

---

## 🎯 已实施的修改

### 1. 添加币种黑名单 ✅

**文件：`src/config/index.js`**

```javascript
multiCoin: {
  // 🆕 币种黑名单（排除高单价币种）
  blacklist: ['BTC', 'ETH'],
  
  // 🆕 最高允许单价（USDT）
  maxPricePerCoin: 5000, // 单价超过5000的排除
  
  // 🆕 选币范围（前N个）
  topN: 40 // 从前40个币种中选择
}
```

### 2. 选币器黑名单检查 ✅

**文件：`src/backend/core/coin/CoinSelector.js`**

```javascript
// 🆕 黑名单检查
const blacklist = this.config.multiCoin?.blacklist || ['BTC', 'ETH'];
if (blacklist.some(bl => coin.symbol.includes(bl))) {
  return {
    suitable: false,
    reasons: [`币种在黑名单中: ${coin.baseAsset}`]
  };
}

// 🆕 价格上限检查
if (coin.price > 5000) {
  return {
    suitable: false,
    reasons: [`价格过高: ${coin.price.toFixed(2)} USDT`]
  };
}
```

### 3. 改用低价币种 ✅

**文件：`src/backend/core/strategy/MatrixStrategyV3.js`**

```javascript
// 默认币种从 BTC/USDT 改为 SOL/USDT
this.symbol = 'SOL/USDT'; // 价格约185 USDT
```

### 4. 订单金额计算修复 ✅

**文件：`src/backend/core/strategy/MatrixStrategyV3.js`**

```javascript
// 强制确保订单金额≥110 USDT
const finalOrderNotional = Math.max(finalMargin * leverage, minOrderNotionalUSDT);
let adjustedOrderSize = finalOrderNotional / currentPrice;

// 最终验证 + 2% 安全余量
if (adjustedOrderSize * currentPrice < minOrderNotionalUSDT) {
  adjustedOrderSize = (minOrderNotionalUSDT * 1.02) / currentPrice;
}
```

---

## 📊 效果对比

| 币种 | 价格 | 110 USDT 可买 | 精度问题 | 状态 |
|------|------|--------------|---------|------|
| BTC  | 95,000 | 0.00118 BTC | ❌ 极易触发 | 已排除 |
| ETH  | 3,400 | 0.032 ETH | ⚠️ 可能触发 | 已排除 |
| SOL  | 185 | 0.59 SOL | ✅ 无问题 | 默认使用 |
| BNB  | 620 | 0.18 BNB | ✅ 无问题 | 可选 |
| XRP  | 2.5 | 44 XRP | ✅ 无问题 | 可选 |

---

## 🚀 立即部署

### 方法1：使用PowerShell（推荐）

```powershell
.\DEPLOY-SOL.ps1
```

### 方法2：手动命令

```powershell
$key = "C:\Users\wangping\Desktop\服务器密钥\radrs-tokyo.pem"
$server = "ubuntu@57.180.58.2"

# 停止
ssh -i $key $server "pm2 stop aegis-quant"

# 上传
scp -i $key src\backend\core\strategy\MatrixStrategyV3.js ${server}:/home/ubuntu/aegis/src/backend/core/strategy/
scp -i $key src\backend\core\coin\CoinSelector.js ${server}:/home/ubuntu/aegis/src/backend/core/coin/
scp -i $key src\config\index.js ${server}:/home/ubuntu/aegis/src/config/

# 重启
ssh -i $key $server "pm2 delete aegis-quant && cd /home/ubuntu/aegis && pm2 start src/backend/index.js --name aegis-quant"

# 等待并查看日志
Start-Sleep -Seconds 40
ssh -i $key $server "pm2 logs aegis-quant --lines 100 --nostream"
```

---

## ✅ 预期成功日志

```
✅ 杠杆設置成功 { symbol: "SOL/USDT", leverage: 3 }

網格訂單配置 {
  symbol: "SOL/USDT",
  leverage: "3x",
  perOrderNotional: "110+ USDT",
  perOrderBTC: "0.59+ SOL",
  totalGrids: 22
}

✅ 網格訂單批次下單完成 {
  total: 22,
  placed: 22  ← 成功下单！
}

✅ 網格已部署 { activeOrders: 22 }
```

---

## ⚠️ 注意事项

1. **SOL波动较大**，适合网格策略
2. **资金使用率**：约38-40%（保守）
3. **杠杆**：3倍（平衡收益和风险）
4. **下一步**：如果SOL测试成功，可启用多币种模式，同时交易多个低价币

---

## 🔜 后续计划

### 阶段1：单币种测试（当前）
- ✅ 部署SOL
- ⏳ 测试网格下单
- ⏳ 观察1小时运行情况

### 阶段2：多币种模式
- 启用CoinSelector
- 同时交易3-5个低价币
- 资金分配：每个币200-400U

### 阶段3：完整系统
- 添加Sniper策略自动切换
- 集成PositionManager
- 前端展示多币种

---

