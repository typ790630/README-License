const { BinanceAdapter } = require('./exchange_adapters/binance_adapter');

function normalizeSide(side) {
  const s = String(side || '').toUpperCase();
  if (s === 'LONG' || s === 'BUY') return 'buy';
  if (s === 'SHORT' || s === 'SELL') return 'sell';
  return s.toLowerCase();
}

class OrderRouter {
  constructor({ adapter } = {}) {
    this.adapter = adapter || new BinanceAdapter({});
  }

  async placeOrder({ symbol, side, usd, orderType, reduceOnly, strategyId, signalId } = {}) {
    const t = String(orderType || 'market').toLowerCase();
    if (t !== 'market') throw new Error('only market supported in minimal router');
    const placed = await this.adapter.placeMarketOrder({ symbol, side: normalizeSide(side), usd, reduceOnly, strategyId, signalId });
    return placed;
  }
}

module.exports = { OrderRouter };

