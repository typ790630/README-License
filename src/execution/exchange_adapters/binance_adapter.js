const BinanceClient = require('../../backend/core/exchange/BinanceClient');

class BinanceAdapter {
  constructor({ binanceClient } = {}) {
    this.binance = binanceClient || BinanceClient.getInstance();
  }

  normalizeSymbol(symbol) {
    const s = String(symbol || '').trim().toUpperCase();
    if (!s) return s;
    if (s.includes('/')) return s;
    if (s.endsWith('USDT')) return `${s.slice(0, -4)}/USDT`;
    return s;
  }

  async init() {
    await this.binance.init();
    return true;
  }

  async getPrice(symbol) {
    return await this.binance.getPrice(symbol);
  }

  async placeMarketOrder({ symbol, side, usd, reduceOnly = false, strategyId = null, signalId = null } = {}) {
    await this.init();
    const marketSymbol = this.normalizeSymbol(symbol);
    const price = await this.getPrice(marketSymbol);
    const amountRaw = (Number(usd) || 0) / (Number(price) || 1);
    const amount = this.binance.amountToPrecision(marketSymbol, amountRaw);
    const params = { reduceOnly: Boolean(reduceOnly) };
    const order = await this.binance.marketOrder(marketSymbol, side, amount, { ...params, strategy: strategyId ? `SR:${strategyId}` : undefined, clientOrderId: signalId ? String(signalId).slice(0, 32) : undefined, skipMinNotionalCheck: true });
    return { orderId: order.id, order };
  }
}

module.exports = { BinanceAdapter };
