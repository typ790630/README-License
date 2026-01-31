
const assert = require('assert');
const path = require('path');

// Set environment variables BEFORE requiring anything that loads config
process.env.AUTO_TRADING_ENABLED = 'true';
process.env.TRADING_ARMED = 'true';
process.env.DUAL_LEG_ENABLED = 'true';
process.env.DUAL_LEG_ARMED = 'true';
process.env.MAX_TRADE_SIZE = '0.1';
process.env.MAX_POSITION_SIZE = '0.2';
process.env.STOP_LOSS_PERCENT = '0.05';
process.env.TAKE_PROFIT_PERCENT = '0.1';
process.env.MIN_ORDER_SIZE = '10';

// Mock dependencies
const config = {
  dualLeg: {
    enabled: true,
    simulateTrades: false,
    fixedSymbols: ['SOL/USDT'],
    capitalPerCoin: 1000,
    carryPercent: 1.0,
    minFundingRate: 0.0001,
    leverage: 1,
    notionalTolerance: 0.01,
    maxSpotBuyPerTickUSDT: 500,
    maxSpotSellPerTickUSDT: 500,
    maxFuturesAdjustPerTickUSDT: 500,
    rebalanceIntervalMs: 1000
  },
  riskManagement: {
    maxTradeSize: 0.1, // 10% of equity
    maxPositionSize: 0.2, // 20% of equity
    stopLossPercent: 0.05,
    takeProfitPercent: 0.1
  },
  risk: {
    minOrderSize: 10
  },
  system: {
    autoTradingEnabled: true
  }
};

// Mock Logger
const logger = {
  system: {
    info: () => {},
    error: () => {},
    warn: () => {}
  }
};

  // Replace require paths for the test
  process.env.NODE_ENV = 'test';
  global.testConfig = config;
  global.testLogger = logger.system;
  const DualLegCarryEngine = require('../backend/core/strategy/DualLegCarryEngine');

// Mock Clients
class MockFuturesClient {
  constructor() {
    this.price = 100;
    this.fundingRate = 0.0002;
    this.equity = 10000;
    this.positions = [];
    this.orders = [];
  }
  async getPrice() { return this.price; }
  async getFundingRate() { return { rate: this.fundingRate }; }
  async getEquity() { return { equity: this.equity }; }
  async getPositions() { return this.positions; }
  async setLeverage() { return true; }
  async marketOrder(symbol, side, amount, params) {
    const order = { id: 'f' + Date.now(), average: this.price, price: this.price, fee: { cost: 0.1 } };
    this.orders.push({ symbol, side, amount, params, order });
    // Simple position update for testing
    const existing = this.positions.find(p => p.symbol === symbol);
    const delta = (side === 'buy' ? 1 : -1) * amount;
    if (existing) {
      existing.contracts += delta;
      existing.notional = Math.abs(existing.contracts * this.price);
    } else {
      this.positions.push({
        symbol,
        contracts: delta,
        side: delta > 0 ? 'long' : 'short',
        notional: Math.abs(delta * this.price),
        unrealizedPnl: 0
      });
    }
    return order;
  }
}

class MockSpotClient {
  constructor() {
    this.balances = { SOL: 0 };
    this.price = 100;
    this.orders = [];
  }
  async getAssetBalance(asset) { return this.balances[asset] || 0; }
  async createMarketOrder(symbol, side, amount, params) {
    const order = { id: 's' + Date.now(), average: this.price, price: this.price, fee: { cost: 0.1 } };
    this.orders.push({ symbol, side, amount, params, order });
    const asset = symbol.split('/')[0];
    if (side === 'buy') this.balances[asset] = (this.balances[asset] || 0) + amount;
    else this.balances[asset] = (this.balances[asset] || 0) - amount;
    return order;
  }
  amountToPrecision(symbol, amount) { return amount.toFixed(6); }
}

class MockDoctor {
  constructor() { this.level = 'GREEN'; }
  getCareLevel() { return this.level; }
}

async function runTests() {
  console.log('🚀 Starting DualLegCarryEngine Logic Validation...');

  const futures = new MockFuturesClient();
  const spot = new MockSpotClient();
  const doctor = new MockDoctor();
  const engine = new DualLegCarryEngine(futures, spot, doctor);
  engine.running = true; // Force running for tick tests
  
  // Set armed for real trades
  process.env.DUAL_LEG_ARMED = 'true';

  // Test 1: Target Notional Calculation with Risk Caps
  console.log('Test 1: Target Notional Calculation...');
  const target = await engine.getEffectiveTargetNotional('SOL/USDT', 100);
  // Base: 1000 * 1.0 = 1000
  // Caps: 10000 * 0.1 = 1000 (maxTradeSize), 10000 * 0.2 = 2000 (maxPositionSize)
  // Expected: 1000
  assert.strictEqual(target, 1000, 'Target notional should be 1000');
  
  // Test 2: Target Notional with reduced equity
  futures.equity = 1000;
  const target2 = await engine.getEffectiveTargetNotional('SOL/USDT', 100);
  // Base: 1000 * 1.0 = 1000
  // Caps: 1000 * 0.2 = 200 (maxPositionSize)
  assert.strictEqual(target2, 200, 'Target notional should be capped by maxPositionSize at 200');

  // Test 3: Funding Rate Gating
  console.log('Test 3: Funding Rate Gating...');
  futures.fundingRate = 0.00005; // Below 0.0001
  const result3 = await engine.handleSymbol('SOL/USDT');
  assert.strictEqual(result3.ok, false, 'Should fail if funding rate is too low');
  assert.strictEqual(result3.reason, 'funding_rate_too_low');

  // Test 4: Risk Gating (Doctor)
  console.log('Test 4: Risk Gating...');
  futures.fundingRate = 0.0002;
  doctor.level = 'RED';
  const result4 = await engine.tick();
  assert.strictEqual(result4.ok, false, 'Should be blocked by RED care level');
  assert.strictEqual(result4.reason, 'risk_blocked');

  // Test 5: Successful Carry Adjustment (Buy Spot, Sell Futures)
  console.log('Test 5: Carry Adjustment...');
  doctor.level = 'GREEN';
  futures.equity = 10000; // Target will be 1000
  futures.fundingRate = 0.0002; // Ensure funding is high enough
  // Fix for test environment: add required fields to config
  config.risk.minOrderSize = 1;
  config.dualLeg.minFundingRate = 0.0001;
  config.dualLeg.maxSpotBuyPerTickUSDT = 1000;
  config.dualLeg.maxSpotSellPerTickUSDT = 1000;
  config.dualLeg.maxFuturesAdjustPerTickUSDT = 1000;
  
  const result5 = await engine.handleSymbol('SOL/USDT');
  if (!result5.ok) console.log('Result 5 failed with reason:', result5.reason);
  assert.strictEqual(result5.ok, true, 'Should succeed in adjustment');
  assert.strictEqual(result5.spot.action, 'buy');
  assert.strictEqual(result5.futures.action, 'sell');
  assert.strictEqual(spot.balances.SOL, 10, 'Should have bought 10 SOL (target 1000 / price 100)');
  
  // Test 6: Risk Exit (Stop Loss)
  console.log('Test 6: Risk Exit (Stop Loss)...');
  // Current position: 10 SOL spot, -10 SOL futures (short)
  // Price is 100. If price goes to 110, short position loses 10%
  futures.price = 110;
  spot.price = 110;
  // Mock unrealized PnL: -10 contracts * (110 - 100) = -100
  // Notional: 10 * 110 = 1100
  // PnL%: -100 / 1100 = -0.09 (9% loss)
  futures.positions[0].unrealizedPnl = -100;
  
  const exitResult = await engine.checkRiskExit('SOL/USDT', 110);
  assert.strictEqual(exitResult.ok, true, 'Should trigger risk exit');
  assert.strictEqual(exitResult.action, 'stop_loss');
  assert.strictEqual(spot.balances.SOL, 0, 'Spot should be cleared');
  assert.strictEqual(futures.positions[0].contracts, 0, 'Futures should be cleared');

  console.log('✅ All logic tests passed!');
}

runTests().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
