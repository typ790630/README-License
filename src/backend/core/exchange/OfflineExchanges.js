const buildMarket = (symbol) => {
  const [base, quote] = symbol.split('/');
  return {
    id: symbol.replace('/', ''),
    symbol,
    base,
    quote,
    active: true,
    type: 'swap',
    contract: true
  };
};

class OfflineBinanceUSDM {
  constructor() {
    this.markets = {
      'BTC/USDT': buildMarket('BTC/USDT'),
      'ETH/USDT': buildMarket('ETH/USDT'),
      'SOL/USDT': buildMarket('SOL/USDT')
    };
    this.price = {
      'BTC/USDT': 50000,
      'ETH/USDT': 3000,
      'SOL/USDT': 120
    };
  }

  async loadMarkets() {
    return this.markets;
  }

  async fetchMarkets() {
    return Object.values(this.markets);
  }

  async fetchTickers() {
    const out = {};
    Object.keys(this.price).forEach((symbol) => {
      out[symbol] = { symbol, last: this.price[symbol], quoteVolume: 1000000, percentage: 0.5 };
    });
    return out;
  }

  async fetchTicker(symbol) {
    return { symbol, last: this.price[symbol] || 1, timestamp: Date.now() };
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
    const basePrice = this.price[symbol] || 1;
    const now = Date.now();
    const rows = [];
    const interval = 60 * 60 * 1000;
    for (let i = limit - 1; i >= 0; i -= 1) {
      const ts = now - i * interval;
      const open = basePrice;
      const close = basePrice;
      rows.push([ts, open, open * 1.01, open * 0.99, close, 1000]);
    }
    return rows;
  }

  async createOrder(symbol, type, side, amount, price, params = {}) {
    return {
      id: `offline_${Date.now()}`,
      symbol,
      type,
      side,
      amount,
      price: price || this.price[symbol] || 1,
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

module.exports = { OfflineBinanceUSDM };
