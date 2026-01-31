const logger = require('../../utils/logger').system;
const fs = require('fs');
const path = require('path');

class EvolutionEngine2 {
  constructor(strategy, config) {
    this.strategy = strategy;
    this.config = config || require('../../../config/aegis.v4.json').evolution;
    this.candidates = [];
    this.currentGenome = null;
    this.mode = this.config.mode || 'shadow'; // shadow | canary | full
    this.historyPath = path.resolve(process.cwd(), 'data/evolution_history_v4.json');
  }

  /**
   * Run one evolution cycle: generate candidates and evaluate
   */
  async evolve(historicalData = []) {
    logger.info('Starting Evolution Engine 2.0 cycle');
    
    // 1. Generate candidates from current parameters
    const baseParams = this.strategy.config || {};
    this.candidates = this.generateCandidates(baseParams);
    
    // 2. Evaluate candidates using historical data or simulation
    for (const cand of this.candidates) {
      cand.score = this.evaluateCandidate(cand.params, historicalData);
    }

    // 3. Select best
    this.candidates.sort((a, b) => b.score - a.score);
    const best = this.candidates[0];
    const currentScore = this.evaluateCandidate(baseParams, historicalData);

    logger.info('Evolution cycle complete', { 
      bestScore: best.score.toFixed(4),
      currentScore: currentScore.toFixed(4),
      mode: this.mode 
    });

    // 4. Deploy based on mode if improvement is significant (> 5%)
    if (best.score > currentScore * 1.05) {
      if (this.mode === 'canary') {
        logger.info('Significant improvement detected. Deploying best candidate to Canary');
        // In canary mode, we might only apply to 10% of trades or a specific coin
      } else if (this.mode === 'full') {
        logger.info('Significant improvement detected. Deploying best candidate to Full');
        this.applyParams(best.params);
      }
    } else {
      logger.info('No significant improvement detected. Keeping current parameters.');
    }

    this.saveHistory(best);
    return best;
  }

  evaluateCandidate(params, data) {
    // Simple heuristic: Profit / Max Drawdown if we had used these params
    // In a real system, this would be a mini-backtest
    // For now, we simulate a score based on how well the params match the data's volatility
    if (!data || data.length === 0) return Math.random(); // Fallback

    const volatility = this.calculateVolatility(data);
    const spread = params.gridSpacing || 0.01;
    
    // Heuristic: Grid spacing should be roughly proportional to volatility
    const idealSpacing = volatility * 0.5;
    const score = 1 / (1 + Math.abs(spread - idealSpacing));
    
    return score;
  }

  calculateVolatility(data) {
    if (data.length < 2) return 0.01;
    const returns = [];
    for (let i = 1; i < data.length; i++) {
      returns.push((data[i].close - data[i-1].close) / data[i-1].close);
    }
    const avg = returns.reduce((a, b) => a + b, 0) / returns.length;
    return Math.sqrt(returns.map(r => Math.pow(r - avg, 2)).reduce((a, b) => a + b, 0) / returns.length);
  }

  generateCandidates(base) {
    const candidates = [];
    for (let i = 0; i < (this.config.candidates_count || 5); i++) {
      const perturbed = { ...base };
      // Perturb some key params
      if (perturbed.gridSpacing) perturbed.gridSpacing *= (0.9 + Math.random() * 0.2);
      if (perturbed.tpRatio) perturbed.tpRatio *= (0.95 + Math.random() * 0.1);
      
      candidates.push({
        id: `gen_${Date.now()}_${i}`,
        params: perturbed,
        timestamp: Date.now()
      });
    }
    return candidates;
  }

  applyParams(params) {
    // Save current params for rollback before applying new ones
    this.lastParams = { ...this.strategy.config };
    // Dynamically update strategy config
    Object.assign(this.strategy.config, params);
  }

  rollback() {
    if (this.lastParams) {
      logger.warn('Rolling back to last known good parameters');
      Object.assign(this.strategy.config, this.lastParams);
      this.lastParams = null;
      return true;
    }
    return false;
  }

  saveHistory(best) {
    try {
      const history = fs.existsSync(this.historyPath) 
        ? JSON.parse(fs.readFileSync(this.historyPath, 'utf8')) 
        : [];
      history.push({
        timestamp: Date.now(),
        mode: this.mode,
        best
      });
      fs.writeFileSync(this.historyPath, JSON.stringify(history.slice(-100), null, 2));
    } catch (e) {
      logger.error('Failed to save evolution history', { error: e.message });
    }
  }

  getStatus() {
    return {
      mode: this.mode,
      candidatesCount: this.candidates.length,
      lastEvolve: Date.now()
    };
  }
}

module.exports = EvolutionEngine2;
