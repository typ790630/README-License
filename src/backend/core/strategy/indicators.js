// 技術指標計算模塊
const { ADX, RSI, MACD, BollingerBands, ATR } = require('technicalindicators');
const logger = require('../../../utils/logger').strategy;

class TechnicalIndicators {
  // 計算 ADX（平均趨向指標）
  static calculateADX(klines, period = 14) {
    try {
      const high = klines.map(k => k.high);
      const low = klines.map(k => k.low);
      const close = klines.map(k => k.close);

      const adxResult = ADX.calculate({
        high,
        low,
        close,
        period
      });

      return adxResult.length > 0 ? adxResult[adxResult.length - 1].adx : 0;
    } catch (error) {
      logger.error('ADX 計算失敗', { error: error.message });
      return 0;
    }
  }

  // 計算 RSI（相對強弱指標）
  static calculateRSI(klines, period = 14) {
    try {
      const values = klines.map(k => k.close);
      const rsiResult = RSI.calculate({ values, period });
      return rsiResult.length > 0 ? rsiResult[rsiResult.length - 1] : 50;
    } catch (error) {
      logger.error('RSI 計算失敗', { error: error.message });
      return 50;
    }
  }

  // 計算 MACD
  static calculateMACD(klines) {
    try {
      const values = klines.map(k => k.close);
      const macdResult = MACD.calculate({
        values,
        fastPeriod: 12,
        slowPeriod: 26,
        signalPeriod: 9,
        SimpleMAOscillator: false,
        SimpleMASignal: false
      });

      if (macdResult.length === 0) {
        return { MACD: 0, signal: 0, histogram: 0 };
      }

      const last = macdResult[macdResult.length - 1];
      return {
        MACD: last.MACD,
        signal: last.signal,
        histogram: last.histogram
      };
    } catch (error) {
      logger.error('MACD 計算失敗', { error: error.message });
      return { MACD: 0, signal: 0, histogram: 0 };
    }
  }

  // 計算布林帶
  static calculateBollingerBands(klines, period = 20, stdDev = 2) {
    try {
      const values = klines.map(k => k.close);
      const bbResult = BollingerBands.calculate({
        period,
        values,
        stdDev
      });

      if (bbResult.length === 0) {
        const lastClose = values[values.length - 1];
        return { upper: lastClose, middle: lastClose, lower: lastClose };
      }

      const last = bbResult[bbResult.length - 1];
      return {
        upper: last.upper,
        middle: last.middle,
        lower: last.lower
      };
    } catch (error) {
      logger.error('布林帶計算失敗', { error: error.message });
      const lastClose = klines[klines.length - 1].close;
      return { upper: lastClose, middle: lastClose, lower: lastClose };
    }
  }

  // 計算 ATR（平均真實波幅）
  static calculateATR(klines, period = 14) {
    try {
      const high = klines.map(k => k.high);
      const low = klines.map(k => k.low);
      const close = klines.map(k => k.close);

      const atrResult = ATR.calculate({ high, low, close, period });
      return atrResult.length > 0 ? atrResult[atrResult.length - 1] : 0;
    } catch (error) {
      logger.error('ATR 計算失敗', { error: error.message });
      return 0;
    }
  }

  // 計算波動率（年化）
  static calculateVolatility(klines) {
    try {
      if (klines.length < 2) return 0;

      const returns = [];
      for (let i = 1; i < klines.length; i++) {
        const ret = (klines[i].close - klines[i - 1].close) / klines[i - 1].close;
        returns.push(ret);
      }

      // 計算標準差
      const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
      const variance = returns.reduce((sum, ret) => sum + Math.pow(ret - mean, 2), 0) / returns.length;
      const stdDev = Math.sqrt(variance);

      // 年化（假設 1 小時 K 線）
      const annualizedVol = stdDev * Math.sqrt(24 * 365);
      return annualizedVol;
    } catch (error) {
      logger.error('波動率計算失敗', { error: error.message });
      return 0;
    }
  }

  // 綜合市場狀態分析
  static analyzeMarketState(klines) {
    try {
      // ✅ 修復：檢查klines有效性
      if (!klines || !Array.isArray(klines) || klines.length < 30) {
        logger.warn('⚠️ K線數據不足', { 
          length: klines ? klines.length : 0 
        });
        return null;
      }

      const adx = this.calculateADX(klines);
      const rsi = this.calculateRSI(klines);
      const macd = this.calculateMACD(klines);
      const bb = this.calculateBollingerBands(klines);
      const atr = this.calculateATR(klines);
      const volatility = this.calculateVolatility(klines);

      const currentPrice = klines[klines.length - 1].close;

      // 判斷趨勢
      let trend = 'neutral';
      if (adx > 25) {
        if (macd.histogram > 0 && rsi > 50) {
          trend = 'strong_up';
        } else if (macd.histogram < 0 && rsi < 50) {
          trend = 'strong_down';
        }
      } else if (adx < 20) {
        trend = 'ranging';
      }

      // 判斷超買超賣
      let condition = 'normal';
      if (rsi > 70) condition = 'overbought';
      if (rsi < 30) condition = 'oversold';

      // 布林帶位置
      let bbPosition = 'middle';
      if (currentPrice > bb.upper) bbPosition = 'above_upper';
      if (currentPrice < bb.lower) bbPosition = 'below_lower';

      return {
        trend,
        condition,
        bbPosition,
        indicators: {
          adx: adx.toFixed(2),
          rsi: rsi.toFixed(2),
          macd: macd.histogram.toFixed(4),
          atr: atr.toFixed(2),
          volatility: (volatility * 100).toFixed(2) + '%'
        },
        timestamp: Date.now()
      };
    } catch (error) {
      logger.error('市場狀態分析失敗', { 
        error: error.message,
        stack: error.stack
      });
      // ✅ 返回null讓上層處理
      return null;
    }
  }
}

module.exports = TechnicalIndicators;
