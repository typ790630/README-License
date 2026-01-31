const fs = require('fs');

function loadReplayFeed(filePath) {
  if (!filePath) return [];
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  if (!raw) return [];
  const data = JSON.parse(raw);
  if (!Array.isArray(data)) return [];
  return data.map(row => ({
    symbol: row.symbol || 'BTC/USDT',
    timestamp: Number(row.timestamp || row.time || Date.now()),
    price: Number(row.price || row.last || row.close || 0)
  })).filter(r => Number.isFinite(r.price) && Number.isFinite(r.timestamp));
}

class ReplayBinanceUSDM {
  constructor(feed = []) {
    this.feed = Array.isArray(feed) ? feed : [];
    this.index = 0;
    this.markets = {
      'BTC/USDT': { symbol: 'BTC/USDT', base: 'BTC', quote: 'USDT', active: true, type: 'swap', contract: true }
    };
  }

  async loadMarkets() {
    return this.markets;
  }

  async fetchMarkets() {
    return Object.values(this.markets);
  }

  nextTick(symbol = 'BTC/USDT') {
    if (this.feed.length === 0) {
      return { symbol, timestamp: Date.now(), price: 1 };
    }
    const tick = this.feed[this.index % this.feed.length];
    this.index += 1;
    return {
      symbol: tick.symbol || symbol,
      timestamp: tick.timestamp,
      price: tick.price
    };
  }

  async fetchTicker(symbol) {
    const tick = this.nextTick(symbol);
    return { symbol: tick.symbol, last: tick.price, timestamp: tick.timestamp };
  }

  async fetchTickers() {
    const tick = this.nextTick('BTC/USDT');
    return { [tick.symbol]: { symbol: tick.symbol, last: tick.price, quoteVolume: 1000000, percentage: 0 } };
  }

  async fetchTime() {
    return Date.now();
  }

  async fetchBalance() {
    return { USDT: { total: 10000, free: 9000, used: 1000 } };
  }

  async fetchPositions() {
    return [];
  }

  async fetchFundingRate(symbol) {
    return { symbol, fundingRate: 0.0001, fundingTimestamp: Date.now() + 3600000 };
  }

  async fetchOHLCV(symbol, timeframe = '1h', since = undefined, limit = 100) {
    const rows = [];
    for (let i = 0; i < limit; i += 1) {
      const tick = this.nextTick(symbol);
      const price = tick.price;
      rows.push([tick.timestamp, price, price * 1.01, price * 0.99, price, 1000]);
    }
    return rows;
  }

  async createOrder(symbol, type, side, amount, price, params = {}) {
    return {
      id: `replay_${Date.now()}`,
      symbol,
      type,
      side,
      amount,
      price: price || this.nextTick(symbol).price,
      status: 'closed',
      info: params
    };
  }

  async fetchOpenOrders() {
    return [];
  }

  async cancelAllOrders() {
    return [];
  }

  async fetchMyTrades() {
    return [];
  }

  async fetchIncomeHistory() {
    return [];
  }
}

module.exports = { ReplayBinanceUSDM, loadReplayFeed };
