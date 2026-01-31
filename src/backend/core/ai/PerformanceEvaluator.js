// 性能評估器 - 計算策略表現指標
const logger = require('../../../utils/logger').evolution;

class PerformanceEvaluator {
  // 計算 Sharpe Ratio
  static calculateSharpe(returns, riskFreeRate = 0) {
    if (returns.length < 2) return 0;

    const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
    const variance = returns.reduce((sum, ret) => 
      sum + Math.pow(ret - mean, 2), 0) / returns.length;
    const stdDev = Math.sqrt(variance);

    if (stdDev === 0) return 0;

    const sharpe = (mean - riskFreeRate) / stdDev;
    
    // 年化（假設日收益率）
    return sharpe * Math.sqrt(252);
  }

  // 計算最大回撤
  static calculateMaxDrawdown(equityCurve) {
    let maxDrawdown = 0;
    let peak = equityCurve[0];

    for (const equity of equityCurve) {
      if (equity > peak) {
        peak = equity;
      }
      
      const drawdown = (equity - peak) / peak;
      if (drawdown < maxDrawdown) {
        maxDrawdown = drawdown;
      }
    }

    return maxDrawdown;
  }

  // 計算盈虧比
  static calculateProfitFactor(trades) {
    let totalProfit = 0;
    let totalLoss = 0;

    for (const trade of trades) {
      if (trade.pnl > 0) {
        totalProfit += trade.pnl;
      } else {
        totalLoss += Math.abs(trade.pnl);
      }
    }

    return totalLoss === 0 ? 0 : totalProfit / totalLoss;
  }

  // 計算勝率
  static calculateWinRate(trades) {
    if (trades.length === 0) return 0;

    const winTrades = trades.filter(t => t.pnl > 0).length;
    return (winTrades / trades.length) * 100;
  }

  // 計算期望收益
  static calculateExpectancy(trades) {
    if (trades.length === 0) return 0;

    const totalPnl = trades.reduce((sum, t) => sum + t.pnl, 0);
    return totalPnl / trades.length;
  }

  // 綜合評分
  static evaluateStrategy(trades, equityCurve) {
    const returns = [];
    for (let i = 1; i < equityCurve.length; i++) {
      const ret = (equityCurve[i] - equityCurve[i-1]) / equityCurve[i-1];
      returns.push(ret);
    }

    const metrics = {
      sharpeRatio: this.calculateSharpe(returns),
      maxDrawdown: this.calculateMaxDrawdown(equityCurve),
      profitFactor: this.calculateProfitFactor(trades),
      winRate: this.calculateWinRate(trades),
      expectancy: this.calculateExpectancy(trades),
      totalTrades: trades.length
    };

    // 計算綜合評分（0-100）
    let score = 0;
    
    if (metrics.sharpeRatio > 1.5) score += 30;
    else if (metrics.sharpeRatio > 1) score += 20;
    else if (metrics.sharpeRatio > 0.5) score += 10;

    if (metrics.maxDrawdown > -0.2) score += 20;
    else if (metrics.maxDrawdown > -0.3) score += 10;

    if (metrics.profitFactor > 1.5) score += 20;
    else if (metrics.profitFactor > 1.2) score += 10;

    if (metrics.winRate > 60) score += 15;
    else if (metrics.winRate > 50) score += 10;
    else if (metrics.winRate > 40) score += 5;

    if (metrics.expectancy > 0) score += 15;

    metrics.score = score;
    return metrics;
  }
}

module.exports = PerformanceEvaluator;
