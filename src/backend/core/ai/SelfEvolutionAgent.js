const fs = require('fs');
const path = require('path');
const config = require('../../../config');
const logger = require('../../../utils/logger').evolution;
const ParameterEngine = require('./ParameterEngine');

class SelfEvolutionAgent {
  constructor(binanceClient, strategy, notifier = null) {
    this.binance = binanceClient;
    this.strategy = strategy;
    this.notifier = notifier;

    this.engine = new ParameterEngine();
    this.isRunning = false;
    this.logs = [];
    this.metricsHistory = [];
    this.lastParameters = null;
    this.lastAppliedAt = null;

    this.dataDir = path.resolve(__dirname, '../../data');
    this.paramFile = path.join(this.dataDir, 'ai_evolved_params.json');
    this.backupFile = path.join(this.dataDir, 'ai_evolved_params_backup.json');

    this.ensureDataDir();
    this.loadPersistedParameters().catch(error => {
      logger.warn('讀取AI參數失敗', { error: error.message });
    });
  }

  ensureDataDir() {
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
  }

  async start() {
    if (this.isRunning) return;
    this.isRunning = true;
    logger.info('✅ Self Evolution Agent 啟動');
  }

  async stop() {
    this.isRunning = false;
    logger.info('🛑 Self Evolution Agent 已停止');
  }

  async loadPersistedParameters() {
    if (!fs.existsSync(this.paramFile)) return;
    const raw = fs.readFileSync(this.paramFile, 'utf8');
    const data = JSON.parse(raw);
    if (data?.parameters) {
      this.lastParameters = data.parameters;
      this.lastAppliedAt = data.appliedAt || null;
      if (this.strategy && typeof this.strategy.updateParameters === 'function') {
        this.strategy.updateParameters(this.lastParameters);
        logger.info('✅ 已恢復 AI 參數', { appliedAt: this.lastAppliedAt });
      }
    }
  }

  async persistParameters(parameters, reason = 'evolution') {
    this.ensureDataDir();
    if (fs.existsSync(this.paramFile)) {
      fs.copyFileSync(this.paramFile, this.backupFile);
    }
    const payload = {
      parameters,
      reason,
      appliedAt: Date.now()
    };
    fs.writeFileSync(this.paramFile, JSON.stringify(payload, null, 2));
  }

  async applyParameters(parameters, reason = 'manual') {
    const validation = this.engine.validateParameters(parameters);
    if (!validation.valid) {
      logger.error('❌ AI 參數無效', { errors: validation.errors });
      return false;
    }

    this.lastParameters = parameters;
    this.lastAppliedAt = Date.now();

    if (this.strategy && typeof this.strategy.updateParameters === 'function') {
      this.strategy.updateParameters(parameters);
    }

    await this.persistParameters(parameters, reason);
    this.logs.push({
      timestamp: Date.now(),
      type: 'apply',
      reason,
      parameters
    });

    return true;
  }

  async rollback() {
    try {
      if (!fs.existsSync(this.backupFile)) return false;
      const raw = fs.readFileSync(this.backupFile, 'utf8');
      const data = JSON.parse(raw);
      if (!data?.parameters) return false;

      await this.applyParameters(data.parameters, 'rollback');
      return true;
    } catch (error) {
      logger.error('回滾失敗', { error: error.message });
      return false;
    }
  }

  getStatus() {
    return {
      enabled: config.evolution.enabled,
      isRunning: this.isRunning,
      lastAppliedAt: this.lastAppliedAt,
      lastParameters: this.lastParameters ? Object.keys(this.lastParameters) : []
    };
  }

  getLogs() {
    return this.logs.slice(-50);
  }

  async getCurrentMetrics() {
    const equity = await this.binance.getEquity();
    const strategyStatus = this.strategy?.getStatus?.() || {};
    const metrics = {
      equity: equity.equity,
      drawdown: strategyStatus.stats?.drawdown || 0,
      totalTrades: strategyStatus.stats?.totalTrades || 0,
      timestamp: Date.now()
    };
    this.metricsHistory.push(metrics);
    if (this.metricsHistory.length > 500) {
      this.metricsHistory.shift();
    }
    return metrics;
  }

  getDailyMetrics(days = 15) {
    const cutoff = Date.now() - days * 86400000;
    return this.metricsHistory.filter(m => m.timestamp >= cutoff);
  }
}

module.exports = SelfEvolutionAgent;