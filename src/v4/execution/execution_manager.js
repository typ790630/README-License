const logger = require('../../utils/logger').system;

class ExecutionManager {
  constructor(binance, config) {
    this.binance = binance;
    this.config = config || require('../../../config/aegis.v4.json').execution;
  }

  /**
   * Execute an order with iceberg and slippage protection
   * @param {string} symbol 
   * @param {string} side - BUY | SELL
   * @param {number} quantity 
   * @param {Object} options - {icebergParts, maxSlippage, type}
   */
  async execute(symbol, side, quantity, options = {}) {
    const type = options.type || 'MARKET';
    const icebergParts = options.icebergParts || 1;
    const maxSlippage = options.maxSlippage || this.config.max_slippage_pct || 0.005;

    logger.info(`[EXECUTION] Executing ${side} ${quantity} ${symbol}`, { type, icebergParts });

    if (icebergParts <= 1) {
      return this._placeOrder(symbol, side, quantity, type, maxSlippage);
    }

    // Iceberg Execution
    const partQty = quantity / icebergParts;
    const results = [];

    for (let i = 0; i < icebergParts; i++) {
      try {
        const res = await this._placeOrder(symbol, side, partQty, type, maxSlippage);
        results.push(res);
        // Small delay between parts to reduce impact
        await new Promise(resolve => setTimeout(resolve, 500));
      } catch (error) {
        logger.error(`Iceberg part ${i+1} failed`, { error: error.message });
        if (results.length === 0) throw error; // Fail fast if first part fails
        break; // Stop if subsequent parts fail
      }
    }

    return results;
  }

  async _placeOrder(symbol, side, quantity, type, maxSlippage) {
    try {
      // Slippage Protection for Market Orders
      if (type === 'MARKET') {
        const ticker = await this.binance.getTicker(symbol);
        const currentPrice = side === 'BUY' ? ticker.ask : ticker.bid;
        
        // If it's a limit order disguised as market for protection
        const limitPrice = side === 'BUY' 
          ? currentPrice * (1 + maxSlippage) 
          : currentPrice * (1 - maxSlippage);

        logger.debug(`[EXECUTION] Slippage protection: current=${currentPrice}, limit=${limitPrice}`);
        
        // Use exchange adapter to place order
        return await this.binance.limitOrder(symbol, side, quantity, limitPrice, {
          timeInForce: 'IOC' // Immediate Or Cancel - acts like market but with price cap
        });
      }

      if (type === 'LIMIT') {
        // We need a price for limit orders
        const ticker = await this.binance.getTicker(symbol);
        const price = side === 'BUY' ? ticker.ask : ticker.bid;
        return await this.binance.limitOrder(symbol, side, quantity, price);
      }

      return await this.binance.marketOrder(symbol, side, quantity);
    } catch (error) {
      logger.error(`Order execution failed`, { symbol, side, quantity, error: error.message });
      throw error;
    }
  }
}

module.exports = ExecutionManager;
