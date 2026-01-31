// Binance 連接測試腳本
require('dotenv').config();
const BinanceClient = require('../backend/core/exchange/BinanceClient');

async function testBinance() {
  console.log('========================================');
  console.log('🔍 Binance 連接測試');
  console.log('========================================\n');

  try {
    // 1. 初始化客戶端
    console.log('[1/6] 初始化 Binance 客戶端...');
    const binance = BinanceClient.getInstance();
    await binance.init();
    console.log('✅ 初始化成功\n');

    // 2. 測試餘額查詢
    console.log('[2/6] 查詢賬戶餘額...');
    const balance = await binance.getBalance();
    console.log('✅ 餘額查詢成功');
    console.log(`   總額: ${balance.total.toFixed(2)} USDT`);
    console.log(`   可用: ${balance.free.toFixed(2)} USDT`);
    console.log(`   凍結: ${balance.used.toFixed(2)} USDT\n`);

    // 3. 測試持倉查詢
    console.log('[3/6] 查詢當前持倉...');
    const positions = await binance.getPositions();
    console.log(`✅ 持倉查詢成功（${positions.length} 個持倉）`);
    if (positions.length > 0) {
      positions.forEach(p => {
        console.log(`   ${p.symbol}: ${p.side} ${p.contracts} 合約`);
        console.log(`   未實現盈虧: ${p.unrealizedPnl.toFixed(2)} USDT`);
      });
    } else {
      console.log('   當前無持倉');
    }
    console.log('');

    // 4. 測試價格查詢
    console.log('[4/6] 查詢 BTC/USDT 價格...');
    const price = await binance.getPrice('BTC/USDT');
    console.log(`✅ 價格: ${price.toFixed(2)} USDT\n`);

    // 5. 測試 K 線數據
    console.log('[5/6] 獲取 K 線數據（1小時，最近10根）...');
    const klines = await binance.getKlines('BTC/USDT', '1h', 10);
    console.log(`✅ 獲取 ${klines.length} 根 K 線`);
    if (klines.length > 0) {
      const latest = klines[klines.length - 1];
      console.log(`   最新 K 線:`);
      console.log(`   開: ${latest.open}, 高: ${latest.high}`);
      console.log(`   低: ${latest.low}, 收: ${latest.close}`);
    }
    console.log('');

    // 6. 測試資金費率
    console.log('[6/6] 查詢資金費率...');
    const fundingRate = await binance.getFundingRate('BTC/USDT');
    console.log(`✅ 資金費率: ${(fundingRate.rate * 100).toFixed(4)}%`);
    console.log(`   年化: ${(fundingRate.rate * 365 * 3 * 100).toFixed(2)}%\n`);

    // 測試完成
    console.log('========================================');
    console.log('✅ 所有測試通過');
    console.log('========================================');

    // 關閉連接
    await binance.close();
    process.exit(0);

  } catch (error) {
    console.error('❌ 測試失敗:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

// 運行測試
testBinance();
