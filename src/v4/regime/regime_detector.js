const TechnicalIndicators = require('../../backend/core/strategy/indicators');
const logger = require('../../utils/logger').system;

/**
 * @typedef {Object} MarketRegime
 * @property {string} state - TREND_UP | TREND_DOWN | RANGE | BREAKOUT | HIGH_VOL | LOW_LIQ | NEWS_RISK
 * @property {number} confidence - 0 to 1
 * @property {Object} features - Calculated market features
 */

class RegimeDetector {
  constructor(config) {
    this.config = config || require('../../../config/aegis.v4.json').regime;
    this.history = [];
    this.currentState = {
      state: 'RANGE',
      confidence: 0.5,
      features: {},
      timestamp: Date.now()
    };
  }

  /**
   * Update market regime based on new candle data
   * @param {Array} klines - Recent klines [{open, high, low, close, volume}]
   * @param {Object} extraData - {fundingRate, openInterest, etc}
   */
  async update(klines, extraData = {}) {
    if (!klines || klines.length < (this.config.lookback || 20)) {
      return this.currentState;
    }

    try {
      const features = this.extractFeatures(klines, extraData);
      const newState = this.classifyRegime(features);
      
      this.currentState = {
        ...newState,
        features,
        timestamp: Date.now()
      };

      return this.currentState;
    } catch (error) {
      logger.error('RegimeDetector update failed', { error: error.message });
      return this.currentState;
    }
  }

  extractFeatures(klines, extraData) {
    const adx = TechnicalIndicators.calculateADX(klines);
    const atr = TechnicalIndicators.calculateATR(klines);
    const rsi = TechnicalIndicators.calculateRSI(klines);
    const bb = TechnicalIndicators.calculateBollingerBands(klines);
    
    const lastClose = klines[klines.length - 1].close;
    const prevClose = klines[klines.length - 2].close;
    const priceChange = (lastClose - prevClose) / prevClose;
    
    // Volume Z-Score (Simple implementation)
    const volumes = klines.map(k => k.volume);
    const avgVol = volumes.reduce((a, b) => a + b, 0) / volumes.length;
    const stdVol = Math.sqrt(volumes.map(v => Math.pow(v - avgVol, 2)).reduce((a, b) => a + b, 0) / volumes.length);
    const volZScore = stdVol > 0 ? (volumes[volumes.length - 1] - avgVol) / stdVol : 0;

    return {
      adx,
      atr,
      rsi,
      bb,
      lastClose,
      priceChange,
      volZScore,
      fundingRate: extraData.fundingRate || 0,
      openInterestChange: extraData.openInterestChange || 0
    };
  }

  classifyRegime(f) {
    let state = 'RANGE';
    let confidence = 0.5;

    const adxThreshold = this.config.indicators?.adx_threshold || 25;
    const volThreshold = this.config.indicators?.volume_zscore_threshold || 2.0;

    // 1. Check for High Volatility / News Risk
    if (f.volZScore > volThreshold * 1.5) {
      state = 'HIGH_VOL';
      confidence = Math.min(0.9, f.volZScore / (volThreshold * 3));
    } 
    // 2. Check for Breakout
    else if (f.lastClose > f.bb.upper || f.lastClose < f.bb.lower) {
      state = 'BREAKOUT';
      confidence = 0.8;
    }
    // 3. Check for Trends
    else if (f.adx > adxThreshold) {
      if (f.rsi > 60) {
        state = 'TREND_UP';
        confidence = Math.min(1, (f.adx / 50) * (f.rsi / 100));
      } else if (f.rsi < 40) {
        state = 'TREND_DOWN';
        confidence = Math.min(1, (f.adx / 50) * ((100 - f.rsi) / 100));
      }
    }
    // 4. Check for Low Liquidity
    else if (f.volZScore < -1.5) {
      state = 'LOW_LIQ';
      confidence = 0.7;
    }
    // Default to RANGE
    else {
      state = 'RANGE';
      confidence = 0.6;
    }

    return { state, confidence };
  }

  getStatus() {
    return this.currentState;
  }
}

module.exports = RegimeDetector;
