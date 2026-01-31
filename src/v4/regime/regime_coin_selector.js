const logger = require('../../utils/logger').system;
const TechnicalIndicators = require('../../backend/core/strategy/indicators');

class RegimeCoinSelector {
  constructor(binanceClient, config) {
    this.binance = binanceClient;
    this.config = config || require('../../../config/aegis.v4.json').regime;
    this.blacklist = new Set((this.config.blacklist || ['BTCUSDT', 'ETHUSDT']).map(s => this.normalizeSymbol(s)));
  }

  normalizeSymbol(symbol) {
    // 移除 :USDT 後綴並移除非字母數字字符，統一為基礎符號如 BTCUSDT
    const base = String(symbol || '').split(':')[0];
    return base.toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  /**
   * Select best coins for the current regime
   * @param {string} regimeState - TREND_UP, RANGE, etc.
   * @param {number} count - Number of coins to select
   * @returns {Promise<Array>}
   */
  async selectCoins(regimeState, count = 3) {
    try {
      logger.info('Starting regime-aware coin selection', { regimeState });
      
      // 1. Get candidate pool (simplified version of CoinSelector logic)
      const tickers = await this.binance.exchange.fetchTickers();
      let candidates = Object.values(tickers)
        .filter(t => t.symbol.includes('USDT')) // ccxt might use / or :
        .filter(t => !this.blacklist.has(this.normalizeSymbol(t.symbol)))
        .sort((a, b) => (b.quoteVolume || 0) - (a.quoteVolume || 0))
        .slice(0, 40);

      // 2. Evaluate each candidate
      const scoredCandidates = [];
      for (const ticker of candidates) {
        const score = await this.evaluateCoinForRegime(ticker.symbol, regimeState);
        scoredCandidates.push({
          symbol: ticker.symbol,
          score,
          volume: ticker.quoteVolume
        });
      }

      // 3. Sort and pick top N
      scoredCandidates.sort((a, b) => b.score - a.score);
      const selected = scoredCandidates.slice(0, count);
      this.lastSelection = selected;

      logger.info('Regime-aware coin selection complete', {
        selected: selected.map(s => `${s.symbol}(${s.score.toFixed(2)})`)
      });

      return selected;
    } catch (error) {
      logger.error('RegimeCoinSelector failed', { error: error.message });
      return []; // Fallback to empty or current
    }
  }

  getStatus() {
    return {
      lastSelection: this.lastSelection,
      blacklist: Array.from(this.blacklist)
    };
  }

  async evaluateCoinForRegime(symbol, regimeState) {
    try {
      // Fetch recent candles for indicator calculation
      const ohlcv = await this.binance.exchange.fetchOHLCV(symbol, '1h', undefined, 50);
      if (ohlcv.length < 30) return 0;

      // Prepare klines for TechnicalIndicators
      const klines = ohlcv.map(c => ({
        timestamp: c[0],
        open: c[1],
        high: c[2],
        low: c[3],
        close: c[4],
        volume: c[5]
      }));

      const adx = TechnicalIndicators.calculateADX(klines);
      const atr = TechnicalIndicators.calculateATR(klines);
      const lastPrice = klines[klines.length - 1].close;
      const atrPercent = atr / lastPrice;
      const closes = klines.map(k => k.close);

      let score = 0;

      switch (regimeState) {
        case 'TREND_UP':
          // Favor high ADX and upward momentum
          score = (adx / 50) * 0.6 + (this.getMomentum(closes) * 0.4);
          break;
        case 'RANGE':
          // Favor low ADX and moderate volatility
          score = (1 - (adx / 50)) * 0.6 + (atrPercent * 100 * 0.4);
          break;
        case 'HIGH_VOL':
          // Favor highest volatility
          score = atrPercent * 100;
          break;
        case 'BREAKOUT':
          // Favor increasing ADX and recent price surge
          score = (adx / 50) * 0.5 + (this.getMomentum(closes, 5) * 0.5);
          break;
        default:
          score = 0.5;
      }

      return Math.max(0, Math.min(1, score));
    } catch (e) {
      return 0;
    }
  }

  getMomentum(closes, period = 14) {
    const current = closes[closes.length - 1];
    const past = closes[closes.length - 1 - period] || closes[0];
    return (current - past) / past;
  }
}

module.exports = RegimeCoinSelector;
