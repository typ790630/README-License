const logger = require('../../../utils/logger').strategy;

class FundingRateStrategy {
  constructor(binanceClient, doctorGuardian) {
    this.binance = binanceClient;
    this.doctor = doctorGuardian;
    this.isRunning = false;
    this.lastCheck = null;
  }

  async start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.lastCheck = Date.now();
    logger.info('✅ FundingRateStrategy 啟動');
  }

  async stop() {
    this.isRunning = false;
    logger.info('🛑 FundingRateStrategy 已停止');
  }

  getStatus() {
    return {
      isRunning: this.isRunning,
      lastCheck: this.lastCheck
    };
  }
}

module.exports = FundingRateStrategy;