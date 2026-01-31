
const assert = require('assert');
const path = require('path');

// Set environment for 50% APY Turbo Mode
process.env.AUTO_TRADING_ENABLED = 'true';
process.env.DUAL_LEG_ENABLED = 'true';
process.env.DUAL_LEG_ARMED = 'true';
process.env.DUAL_LEG_MIN_FUNDING_RATE = '0.00025';
process.env.DUAL_LEG_CARRY_PERCENT = '0.8';
process.env.DUAL_LEG_CAPITAL_PER_COIN = '1000';
process.env.MAX_POSITION_SIZE = '0.4';

const DualLegCarryEngine = require('../backend/core/strategy/DualLegCarryEngine');

// Mock Logger
const logger = {
  system: {
    info: (msg) => console.log(`[INFO] ${msg}`),
    error: (msg) => console.error(`[ERROR] ${msg}`),
    warn: (msg) => console.warn(`[WARN] ${msg}`)
  }
};

// Mock Clients
class MockFuturesClient {
  constructor() {
    this.price = 100;
    this.fundingRate = 0.0006; // 0.06% > 0.05% Trigger Turbo
    this.equity = 2000;
  }
  async getPrice() { return this.price; }
  async getFundingRate() { return { rate: this.fundingRate }; }
  async getEquity() { return { equity: this.equity }; }
  async getPositions() { return []; }
}

class MockSpotClient {
  async getAssetBalance() { return 0; }
}

async function testTurboMode() {
  console.log('🚀 Testing DualLeg Turbo Mode (50% APY Path)...');
  
  const futures = new MockFuturesClient();
  const spot = new MockSpotClient();
  const engine = new DualLegCarryEngine(futures, spot);
  
  // Set mock config directly for the test
  const config = require('../config');
  config.dualLeg.capitalPerCoin = 1000;
  config.dualLeg.carryPercent = 0.8;
  config.riskManagement.maxPositionSize = 0.4;
  config.riskManagement.maxTradeSize = 0.1;

  // Test 1: High Funding Rate multiplier
  console.log('Step 1: Checking Turbo Multiplier for High Funding (0.06%)...');
  const targetTurbo = await engine.getEffectiveTargetNotional('SOL/USDT', 100);
  
  console.log(`Turbo Target: ${targetTurbo}`);
  console.log(`Equity: ${futures.equity}, maxPositionSize: ${config.riskManagement.maxPositionSize}`);
  
  // multiplier = 1.5
  // baseNotional = 1000 * 0.8 * 1.5 = 1200
  // dynamicMaxPosition = 0.4 * 1.2 = 0.48
  // cap = 2000 * 0.48 = 960
  // target = min(1200, 960) = 960
  assert.strictEqual(targetTurbo, 960, 'Target should be exactly 960 USDT (capped by dynamicMaxPosition)');

  // Test 2: Normal Funding Rate
  console.log('Step 2: Checking Normal Multiplier (0.03%)...');
  futures.fundingRate = 0.0003;
  const targetRegular = await engine.getEffectiveTargetNotional('SOL/USDT', 100);
  // multiplier = 1.0
  // baseNotional = 1000 * 0.8 = 800
  // cap = 2000 * 0.4 = 800
  console.log(`Regular Target: ${targetRegular}`);
  assert.strictEqual(targetRegular, 800, 'Target should be exactly 800 USDT');

  console.log('✅ Turbo Mode logic validated!');
}

testTurboMode().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
