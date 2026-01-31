const RegimeDetector = require('../v4/regime/regime_detector');
const assert = require('assert');

async function testRegimeDetector() {
  console.log('🧪 Testing RegimeDetector...');
  
  const config = {
    lookback: 20,
    indicators: {
      adx_threshold: 25,
      volume_zscore_threshold: 2.0
    }
  };
  
  const detector = new RegimeDetector(config);

  // 1. Test RANGE regime (Low ADX, Low Volume)
  const rangeKlines = Array(30).fill(0).map((_, i) => ({
    timestamp: Date.now() - (30 - i) * 3600000,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    volume: 1000
  }));

  const rangeResult = await detector.update(rangeKlines);
  console.log('Range State:', rangeResult.state);
  assert.strictEqual(rangeResult.state, 'RANGE');

  // 2. Test TREND_UP (High ADX, RSI > 60)
  // To simulate high ADX and RSI, we need a steady climb
  const trendUpKlines = Array(50).fill(0).map((_, i) => ({
    timestamp: Date.now() - (50 - i) * 3600000,
    open: 100 + i,
    high: 102 + i,
    low: 99 + i,
    close: 101 + i,
    volume: 1000
  }));

  const trendUpResult = await detector.update(trendUpKlines);
  console.log('Trend Up State:', trendUpResult.state);
  assert.strictEqual(trendUpResult.state, 'TREND_UP');

  // 3. Test BREAKOUT (Close above BB Upper)
  // Create a tight range then a sudden jump
  const breakoutKlines = Array(30).fill(0).map((_, i) => ({
    timestamp: Date.now() - (30 - i) * 3600000,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    volume: 1000
  }));
  breakoutKlines[29] = {
    ...breakoutKlines[29],
    open: 100,
    high: 120,
    low: 100,
    close: 115, // Way above BB
    volume: 1000
  };

  const breakoutResult = await detector.update(breakoutKlines);
  console.log('Breakout State:', breakoutResult.state);
  assert.strictEqual(breakoutResult.state, 'BREAKOUT');
  
  // 4. Test HIGH_VOL (Volume Spike)
  const highVolKlines = Array(30).fill(0).map((_, i) => ({
    timestamp: Date.now() - (30 - i) * 3600000,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    volume: 1000
  }));
  highVolKlines[29].volume = 100000; // 100x volume spike
  
  const highVolResult = await detector.update(highVolKlines);
  console.log('High Vol State:', highVolResult.state);
  assert.strictEqual(highVolResult.state, 'HIGH_VOL');

  console.log('✅ RegimeDetector tests passed!');
}

testRegimeDetector().catch(err => {
  console.error('❌ RegimeDetector tests failed:', err);
  process.exit(1);
});
