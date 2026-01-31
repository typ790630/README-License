const RegimeCoinSelector = require('../v4/regime/regime_coin_selector');
const assert = require('assert');

// Mock Binance Client
const mockBinance = {
  exchange: {
    fetchTickers: async () => ({
      'BTC/USDT:USDT': { symbol: 'BTC/USDT:USDT', quoteVolume: 1000000, last: 50000 },
      'ETH/USDT:USDT': { symbol: 'ETH/USDT:USDT', quoteVolume: 800000, last: 3000 },
      'SOLUSDT': { symbol: 'SOLUSDT', quoteVolume: 500000, last: 100 },
      'BNB/USDT:USDT': { symbol: 'BNB/USDT:USDT', quoteVolume: 400000, last: 400 },
      'ADAUSDT': { symbol: 'ADAUSDT', quoteVolume: 100000, last: 1 }
    }),
    fetchOHLCV: async (symbol) => {
      // Return dummy OHLCV data that shows a trend
      const data = [];
      for (let i = 0; i < 50; i++) {
        data.push([
          Date.now() - (50 - i) * 3600000,
          100 + i, // open
          105 + i, // high
          95 + i,  // low
          101 + i, // close
          1000     // vol
        ]);
      }
      return data;
    }
  }
};

async function testCoinSelector() {
  console.log('🧪 Testing RegimeCoinSelector...');
  
  const config = {
    blacklist: ['BTCUSDT', 'ETH/USDT:USDT']
  };
  
  const selector = new RegimeCoinSelector(mockBinance, config);

  // 1. Test Selection for TREND_UP
  const selectedTrend = await selector.selectCoins('TREND_UP', 2);
  console.log('TREND_UP Selected:', selectedTrend);
  
  assert.strictEqual(selectedTrend.length, 2);
  // Verify blacklist works for both BTCUSDT (normalized) and ETH/USDT:USDT (raw)
  assert(!selectedTrend.find(s => s.symbol.includes('BTC')), 'BTC should be blacklisted');
  assert(!selectedTrend.find(s => s.symbol.includes('ETH')), 'ETH should be blacklisted');
  
  // 2. Test Normalization directly
  assert.strictEqual(selector.normalizeSymbol('BTC/USDT:USDT'), 'BTCUSDT');
  assert.strictEqual(selector.normalizeSymbol('sol-usdt'), 'SOLUSDT');

  // 3. Test Selection for RANGE
  const selectedRange = await selector.selectCoins('RANGE', 1);
  console.log('RANGE Selected:', selectedRange);
  assert.strictEqual(selectedRange.length, 1);

  console.log('✅ RegimeCoinSelector tests passed!');
}

testCoinSelector().catch(err => {
  console.error('❌ RegimeCoinSelector tests failed:', err);
  process.exit(1);
});
