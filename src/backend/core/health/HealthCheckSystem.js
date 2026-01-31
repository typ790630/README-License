const logger = require('../../../utils/logger').system;

class HealthCheckSystem {
  constructor(binanceClient, strategy) {
    this.binance = binanceClient;
    this.strategy = strategy;
    this.isRunning = false;
    this.lastStatus = {
      ok: true,
      lastCheck: null,
      message: '未檢查'
    };
    this.checkInterval = null;
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.runCheck();
    this.checkInterval = setInterval(() => this.runCheck(), 120000);
  }

  stop() {
    this.isRunning = false;
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
      this.checkInterval = null;
    }
  }

  async runCheck() {
    try {
      const symbol = this.strategy?.symbol || 'SOL/USDT';
      await this.binance.getPrice(symbol);
      this.lastStatus = {
        ok: true,
        lastCheck: Date.now(),
        message: 'OK'
      };
    } catch (error) {
      this.lastStatus = {
        ok: false,
        lastCheck: Date.now(),
        message: error.message
      };
      logger.warn('健康檢查失敗', { error: error.message });
    }
  }

  getStatus() {
    return this.lastStatus;
  }
}

module.exports = HealthCheckSystem;