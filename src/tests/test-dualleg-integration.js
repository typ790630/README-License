
const assert = require('assert');
const path = require('path');
const fs = require('fs');

// Set environment variables
process.env.AUTO_TRADING_ENABLED = 'true';
process.env.TRADING_ARMED = 'true';
process.env.DUAL_LEG_ENABLED = 'true';
process.env.DUAL_LEG_ARMED = 'true';
process.env.DUAL_LEG_FIXED_SYMBOLS = 'SOL/USDT';

// Mock Config
const config = require('../config');
config.dualLeg.enabled = true;
config.dualLeg.fixedSymbols = ['SOL/USDT'];
config.dualLeg.capitalPerCoin = 1000;
config.dualLeg.carryPercent = 1.0;
config.dualLeg.minFundingRate = 0.0001;
config.risk.minOrderSize = 10;
config.system.autoTradingEnabled = true;

const TradeHistoryDB = require('../backend/core/storage/TradeHistoryDB');
const OrderAttributionDB = require('../backend/core/storage/OrderAttributionDB');
const DualLegCarryEngine = require('../backend/core/strategy/DualLegCarryEngine');

// Mock Clients
class MockFuturesClient {
  constructor() {
    this.price = 100;
    this.fundingRate = 0.0002;
    this.equity = 10000;
    this.positions = [];
    this.attributionDB = null;
  }
  setAttributionDB(db) { this.attributionDB = db; }
  async getPrice() { return this.price; }
  async getFundingRate() { return { rate: this.fundingRate }; }
  async getEquity() { return { equity: this.equity }; }
  async getPositions() { return this.positions; }
  async setLeverage() { return true; }
  buildClientOrderId(strategy, symbol) { return `f_${strategy}_${symbol}`; }
  async marketOrder(symbol, side, amount, params) {
    const id = 'f' + Date.now();
    const cid = params.clientOrderId || this.buildClientOrderId(params.strategy, symbol);
    if (params.strategy && this.attributionDB) {
        this.attributionDB.recordOrder({ orderId: id, clientOrderId: cid, strategy: params.strategy, symbol, side, venue: 'futures' });
    }
    return { id, average: this.price, price: this.price, fee: { cost: 0.1 } };
  }
}

class MockSpotClient {
  constructor() {
    this.balances = { SOL: 0 };
    this.price = 100;
    this.attributionDB = null;
  }
  setAttributionDB(db) { this.attributionDB = db; }
  async getAssetBalance(asset) { return this.balances[asset] || 0; }
  buildClientOrderId(strategy, symbol) { return `s_${strategy}_${symbol}`; }
  async createMarketOrder(symbol, side, amount, params) {
    const id = 's' + Date.now();
    const cid = params.clientOrderId || this.buildClientOrderId(params.strategy, symbol);
    if (params.strategy && this.attributionDB) {
        this.attributionDB.recordOrder({ orderId: id, clientOrderId: cid, strategy: params.strategy, symbol, side, venue: 'spot' });
    }
    return { id, average: this.price, price: this.price, fee: { cost: 0.1 } };
  }
  amountToPrecision(symbol, amount) { return amount.toFixed(6); }
}

async function runIntegrationTest() {
  console.log('🚀 Starting DualLeg System Integration Test...');

  const dataDir = path.join(__dirname, '../../data');
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

  const tradeDB = new TradeHistoryDB();
  await tradeDB.load();
  const attributionDB = new OrderAttributionDB();
  await attributionDB.load();

  const futures = new MockFuturesClient();
  const spot = new MockSpotClient();
  futures.setAttributionDB(attributionDB);
  spot.setAttributionDB(attributionDB);

  const engine = new DualLegCarryEngine(futures, spot);
  engine.setTradeDB(tradeDB);
  engine.running = true;

  console.log('Step 1: Executing handleSymbol...');
  const result = await engine.handleSymbol('SOL/USDT');
  assert.strictEqual(result.ok, true, 'Adjustment should succeed');

  console.log('Step 2: Verifying TradeHistoryDB...');
  // Need to wait for async recordTrade or force save
  assert.ok(tradeDB.trades.length >= 2, 'Should have recorded at least 2 trades (spot and futures)');
  const lastTrade = tradeDB.trades[tradeDB.trades.length - 1];
  assert.ok(lastTrade.strategy.startsWith('dualleg:carry'), 'Trade strategy should be dualleg');

  console.log('Step 3: Verifying OrderAttributionDB...');
  assert.ok(attributionDB.records.length >= 2, 'Should have recorded at least 2 order attributions');
  const lastAttr = attributionDB.records[attributionDB.records.length - 1];
  assert.ok(lastAttr.strategy.startsWith('dualleg:carry'), 'Order attribution strategy should be dualleg');

  console.log('Step 4: Persistence Check...');
  await tradeDB.save();
  await attributionDB.save();
  assert.ok(fs.existsSync(path.join(dataDir, 'trades.json')), 'trades.json should exist');
  assert.ok(fs.existsSync(path.join(dataDir, 'order_attribution.json')), 'order_attribution.json should exist');

  console.log('✅ Integration test passed!');
}

runIntegrationTest().catch(err => {
  console.error('❌ Integration test failed:', err);
  process.exit(1);
});
