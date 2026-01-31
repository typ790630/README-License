// 一键清理外部持仓和挂单脚本
// ⚠️ 警告：此脚本会平掉所有持仓并取消所有挂单！

require('dotenv').config();
const ccxt = require('ccxt');

console.log('\n╔════════════════════════════════════════════════════════════╗');
console.log('║          清理外部持仓和挂单工具                          ║');
console.log('╚════════════════════════════════════════════════════════════╝\n');

async function cleanAll() {
  console.log('⚠️  警告：此操作将：');
  console.log('  1. 取消所有挂单（43个）');
  console.log('  2. 平掉所有持仓（3个）');
  console.log('  3. 账户将变为空仓状态\n');
  
  console.log('初始化币安连接...\n');
  
  const exchange = new ccxt.binance({
    apiKey: process.env.BINANCE_API_KEY,
    secret: process.env.BINANCE_API_SECRET,
    enableRateLimit: true,
    options: { 
      defaultType: 'future',
      adjustForTimeDifference: true
    }
  });
  
  // 实盘模式
  if (process.env.BINANCE_TESTNET !== 'true') {
    console.log('🔴 实盘模式\n');
  } else {
    console.log('🟢 测试网模式\n');
    exchange.urls = {
      api: {
        public: 'https://testnet.binancefuture.com/fapi/v1',
        private: 'https://testnet.binancefuture.com/fapi/v1'
      }
    };
  }
  
  try {
    // ========================================
    // 第 1 步：检查当前状态
    // ========================================
    console.log('━'.repeat(60));
    console.log('  第 1 步：检查当前状态');
    console.log('━'.repeat(60) + '\n');
    
    const balance = await exchange.fetchBalance();
    const positions = await exchange.fetchPositions();
    const openOrders = await exchange.fetchOpenOrders();
    
    // 过滤出有持仓的
    const activePositions = positions.filter(p => 
      parseFloat(p.contracts || 0) !== 0
    );
    
    console.log(`账户余额: ${balance.USDT?.free || 0} USDT`);
    console.log(`当前持仓: ${activePositions.length} 个`);
    console.log(`挂单数量: ${openOrders.length} 个\n`);
    
    if (activePositions.length > 0) {
      console.log('持仓详情：');
      activePositions.forEach((p, i) => {
        const side = parseFloat(p.contracts) > 0 ? '做多' : '做空';
        console.log(`  ${i + 1}. ${p.symbol} ${side} ${Math.abs(p.contracts)} 张`);
      });
      console.log();
    }
    
    if (openOrders.length > 0) {
      console.log(`挂单详情：共 ${openOrders.length} 个`);
      // 按交易对分组统计
      const ordersBySymbol = {};
      openOrders.forEach(order => {
        if (!ordersBySymbol[order.symbol]) {
          ordersBySymbol[order.symbol] = 0;
        }
        ordersBySymbol[order.symbol]++;
      });
      
      Object.entries(ordersBySymbol).forEach(([symbol, count]) => {
        console.log(`  - ${symbol}: ${count} 个挂单`);
      });
      console.log();
    }
    
    if (activePositions.length === 0 && openOrders.length === 0) {
      console.log('✅ 账户已经是空仓状态，无需清理！\n');
      return;
    }
    
    // ========================================
    // 第 2 步：取消所有挂单
    // ========================================
    if (openOrders.length > 0) {
      console.log('━'.repeat(60));
      console.log('  第 2 步：取消所有挂单');
      console.log('━'.repeat(60) + '\n');
      
      let canceledCount = 0;
      let failedCount = 0;
      
      // 按交易对分组取消（更高效）
      const symbolsWithOrders = [...new Set(openOrders.map(o => o.symbol))];
      
      for (const symbol of symbolsWithOrders) {
        try {
          console.log(`取消 ${symbol} 的挂单...`);
          await exchange.cancelAllOrders(symbol);
          const count = ordersBySymbol[symbol];
          canceledCount += count;
          console.log(`✅ 已取消 ${count} 个挂单\n`);
          
          // 等待一下，避免API速率限制
          await sleep(500);
        } catch (error) {
          console.log(`❌ 取消失败: ${error.message}\n`);
          failedCount++;
        }
      }
      
      console.log(`取消挂单完成: ✅ ${canceledCount} 个, ❌ ${failedCount} 个\n`);
    }
    
    // ========================================
    // 第 3 步：平掉所有持仓
    // ========================================
    if (activePositions.length > 0) {
      console.log('━'.repeat(60));
      console.log('  第 3 步：平掉所有持仓');
      console.log('━'.repeat(60) + '\n');
      
      let closedCount = 0;
      let failedCount = 0;
      
      for (const position of activePositions) {
        try {
          const symbol = position.symbol;
          const contracts = parseFloat(position.contracts);
          const side = contracts > 0 ? 'sell' : 'buy'; // 反向平仓
          const amount = Math.abs(contracts);
          
          console.log(`平仓 ${symbol} (${amount} 张)...`);
          
          // 市价平仓
          const order = await exchange.createOrder(
            symbol,
            'market',
            side,
            amount,
            undefined,
            { reduceOnly: true } // 只平仓，不开新仓
          );
          
          console.log(`✅ 已平仓 ${symbol}\n`);
          closedCount++;
          
          // 等待一下
          await sleep(500);
        } catch (error) {
          console.log(`❌ 平仓失败: ${error.message}\n`);
          failedCount++;
        }
      }
      
      console.log(`平仓完成: ✅ ${closedCount} 个, ❌ ${failedCount} 个\n`);
    }
    
    // ========================================
    // 第 4 步：验证结果
    // ========================================
    console.log('━'.repeat(60));
    console.log('  第 4 步：验证清理结果');
    console.log('━'.repeat(60) + '\n');
    
    await sleep(2000); // 等待2秒让数据更新
    
    const finalBalance = await exchange.fetchBalance();
    const finalPositions = await exchange.fetchPositions();
    const finalOrders = await exchange.fetchOpenOrders();
    
    const finalActivePositions = finalPositions.filter(p => 
      parseFloat(p.contracts || 0) !== 0
    );
    
    console.log('最终状态：');
    console.log(`  账户余额: ${finalBalance.USDT?.free || 0} USDT`);
    console.log(`  持仓数量: ${finalActivePositions.length} 个`);
    console.log(`  挂单数量: ${finalOrders.length} 个\n`);
    
    if (finalActivePositions.length === 0 && finalOrders.length === 0) {
      console.log('🎉 清理成功！账户已经是空仓状态\n');
      console.log('现在可以启动AEGIS系统了：npm run dev\n');
    } else {
      console.log('⚠️  仍有持仓或挂单未清理，请手动检查\n');
      
      if (finalActivePositions.length > 0) {
        console.log('剩余持仓：');
        finalActivePositions.forEach((p, i) => {
          const side = parseFloat(p.contracts) > 0 ? '做多' : '做空';
          console.log(`  ${i + 1}. ${p.symbol} ${side} ${Math.abs(p.contracts)} 张`);
        });
        console.log();
      }
      
      if (finalOrders.length > 0) {
        console.log(`剩余挂单：${finalOrders.length} 个\n`);
      }
    }
    
  } catch (error) {
    console.error('\n❌ 清理过程出错：', error.message);
    console.error('\n请手动登录币安检查，或重新运行脚本\n');
    process.exit(1);
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// 交互式确认
async function confirm() {
  const readline = require('readline').createInterface({
    input: process.stdin,
    output: process.stdout
  });
  
  return new Promise((resolve) => {
    readline.question('⚠️  确认要清理所有持仓和挂单吗？(输入 YES 继续): ', (answer) => {
      readline.close();
      resolve(answer.trim().toUpperCase() === 'YES');
    });
  });
}

// 主函数
async function main() {
  const confirmed = await confirm();
  
  if (!confirmed) {
    console.log('\n❌ 已取消操作\n');
    process.exit(0);
  }
  
  console.log();
  await cleanAll();
}

main().catch(error => {
  console.error('执行出错:', error);
  process.exit(1);
});
