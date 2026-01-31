const logger = require('../../utils/logger').system;

/**
 * @typedef {Object} RiskPlan
 * @property {number} targetExposureUsd
 * @property {number} leverageCap
 * @property {number} riskBudgetUsd
 * @property {number} stopDistancePct
 */

class RiskEngine {
  constructor(config) {
    this.config = config || require('../../../config/aegis.v4.json').risk;
    this.stats = {
      dailyLoss: 0,
      currentDrawdown: 0,
      peakEquity: 0
    };
  }

  /**
   * Compute risk plan for the current market cycle
   * @param {Object} account - {equity, marginUsed}
   * @param {Object} regime - Output from RegimeDetector
   * @returns {RiskPlan}
   */
  compute(account, regime) {
    const { equity } = account;
    
    // Update internal stats
    if (equity > this.stats.peakEquity) {
      this.stats.peakEquity = equity;
    }
    this.stats.currentDrawdown = this.stats.peakEquity > 0 ? (this.stats.peakEquity - equity) / this.stats.peakEquity : 0;

    // Base risk budget from config
    let riskBudgetRatio = this.config.risk_budget_ratio || 0.01;
    let leverageCap = this.config.leverage_cap || 3;
    let stopDistancePct = 0.02; // Default 2%

    // Dynamic adjustment based on regime
    switch (regime.state) {
      case 'HIGH_VOL':
      case 'BREAKOUT':
        riskBudgetRatio *= 0.5; // Reduce risk in volatile/breakout markets
        leverageCap = Math.max(1, leverageCap * 0.5);
        stopDistancePct *= 1.5; // Wider stops
        break;
      case 'TREND_UP':
      case 'TREND_DOWN':
        riskBudgetRatio *= 1.2; // Increase risk in confirmed trends
        leverageCap *= 1.2;
        break;
      case 'LOW_LIQ':
        riskBudgetRatio *= 0.3; // Significantly reduce risk in low liquidity
        leverageCap = 1;
        break;
      case 'RANGE':
        // Keep default
        break;
    }

    // Adjust based on confidence
    riskBudgetRatio *= regime.confidence;

    // Adjust based on drawdown (Risk reduction)
    if (this.stats.currentDrawdown > (this.config.max_drawdown_limit || 0.15)) {
      riskBudgetRatio *= 0.1; // Aggressive risk reduction if limit hit
      leverageCap = 1;
    } else if (this.stats.currentDrawdown > (this.config.max_drawdown_limit || 0.15) / 2) {
      riskBudgetRatio *= 0.5;
    }

    // Daily loss protection
    const dailyLossRatio = this.stats.dailyLoss / (equity || 1);
    if (dailyLossRatio > (this.config.daily_loss_limit || 0.03)) {
      riskBudgetRatio = 0;
      leverageCap = 0;
      logger.warn('Daily loss limit reached, halting new positions', { dailyLossRatio });
    }

    const riskBudgetUsd = equity * riskBudgetRatio;
    const targetExposureUsd = riskBudgetUsd / stopDistancePct;

    return {
      riskBudgetUsd,
      targetExposureUsd: Math.min(targetExposureUsd, equity * leverageCap),
      leverageCap,
      stopDistancePct
    };
  }

  updateDailyLoss(pnl) {
    if (pnl < 0) {
      this.stats.dailyLoss += Math.abs(pnl);
    }
  }

  resetDailyStats() {
    this.stats.dailyLoss = 0;
  }

  getStatus() {
    return {
      ...this.stats,
      config: this.config
    };
  }
}

module.exports = RiskEngine;
