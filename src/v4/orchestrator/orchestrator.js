const logger = require('../../utils/logger').system;

/**
 * @typedef {Object} StrategyPlan
 * @property {string} activeStrategy - GRID | SNIPER | HEDGE | CASHFLOW | PAUSE
 * @property {Object} params - Strategy specific parameters
 * @property {number} timestamp
 */

class StrategyOrchestrator {
  constructor(config) {
    this.config = config || require('../../../config/aegis.v4.json').orchestrator;
    this.lastDecision = {
      activeStrategy: this.config.default_strategy || 'GRID',
      params: {},
      timestamp: 0
    };
    this.cooldownMs = this.config.cooldown_ms || 3600000;
  }

  /**
   * Decide which strategy to run
   * @param {Object} regime - Market regime
   * @param {Object} riskPlan - Risk plan from RiskEngine
   * @param {Object} performance - Recent strategy performance
   * @returns {StrategyPlan}
   */
  decide(regime, riskPlan, performance = {}) {
    const now = Date.now();
    let nextStrategy = this.lastDecision.activeStrategy;
    
    // 1. Critical Pause if risk budget is 0
    if (riskPlan.riskBudgetUsd <= 0) {
      nextStrategy = 'PAUSE';
    } else {
      // 2. Regime-based selection
      switch (regime.state) {
        case 'TREND_UP':
        case 'TREND_DOWN':
          nextStrategy = 'SNIPER'; // Trend following
          break;
        case 'RANGE':
          nextStrategy = 'GRID'; // Mean reversion
          break;
        case 'BREAKOUT':
          nextStrategy = 'SNIPER'; // Aggressive entry
          break;
        case 'HIGH_VOL':
          nextStrategy = 'PAUSE'; // Avoid volatility
          break;
        case 'LOW_LIQ':
          nextStrategy = 'PAUSE'; // Avoid slippage
          break;
        default:
          nextStrategy = this.config.default_strategy || 'GRID';
      }
    }

    // 3. Check cooldown if strategy change is requested
    if (nextStrategy !== this.lastDecision.activeStrategy && nextStrategy !== 'PAUSE') {
      if (now - this.lastDecision.timestamp < this.cooldownMs) {
        logger.debug('Strategy switch blocked by cooldown', { 
          from: this.lastDecision.activeStrategy, 
          to: nextStrategy,
          remaining: this.cooldownMs - (now - this.lastDecision.timestamp)
        });
        return this.lastDecision;
      }
    }

    // Performance-based override (Optional logic)
    if (performance.winRate < 0.3 && performance.trades > 5) {
      logger.warn('Low performance detected, considering strategy rotation');
      // Could rotate to a safer strategy or reduce leverage further
    }

    const decision = {
      activeStrategy: nextStrategy,
      params: this.generateStrategyParams(nextStrategy, riskPlan, regime),
      timestamp: now
    };

    if (decision.activeStrategy !== this.lastDecision.activeStrategy) {
      logger.info('StrategyOrchestrator decision changed', {
        from: this.lastDecision.activeStrategy,
        to: decision.activeStrategy,
        regime: regime.state
      });
      this.lastDecision = decision; // Only update if changed
    } else {
      // Update params but keep the original timestamp to allow cooldown to pass
      this.lastDecision.params = decision.params;
    }
    
    return this.lastDecision;
  }

  generateStrategyParams(strategy, riskPlan, regime) {
    // Strategy-specific parameter mapping
    const baseParams = {
      leverage: riskPlan.leverageCap,
      maxExposure: riskPlan.targetExposureUsd,
      stopDistance: riskPlan.stopDistancePct
    };

    if (strategy === 'GRID') {
      return {
        ...baseParams,
        gridCount: regime.confidence > 0.8 ? 20 : 10,
        spacing: riskPlan.stopDistancePct / 5
      };
    }

    if (strategy === 'SNIPER') {
      return {
        ...baseParams,
        sensitivity: regime.confidence,
        trendConfirmPeriod: 3
      };
    }

    return baseParams;
  }

  getStatus() {
    return this.lastDecision;
  }
}

module.exports = StrategyOrchestrator;
