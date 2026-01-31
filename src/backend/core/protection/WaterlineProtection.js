const config = require('../../../config');
const logger = require('../../../utils/logger').risk;

class WaterlineProtection {
  constructor(binanceClient) {
    this.binance = binanceClient;
    this.isRunning = false;
    this.isBlocked = false;
    this.currentLevel = 'SAFE';
    this.lastCheck = null;

    const maxPositionSize = config.riskManagement?.maxPositionSize ?? 0.4;
    this.minAvailablePercent = Math.max(0.2, 1 - maxPositionSize);

    this.checkInterval = null;
  }

  async start() {
    if (this.isRunning) return;
    this.isRunning = true;
    await this.check();
    this.checkInterval = setInterval(async () => {
      await this.check();
    }, 60000);
  }

  stop() {
    this.isRunning = false;
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
      this.checkInterval = null;
    }
  }

  async check() {
    try {
      const balance = await this.binance.getBalance();
      const total = balance.total || 0;
      const free = balance.free || 0;
      const availablePercent = total > 0 ? free / total : 0;

      this.lastCheck = Date.now();

      if (availablePercent <= this.minAvailablePercent) {
        this.isBlocked = true;
        this.currentLevel = 'BLOCKED';
        logger.warn('⚠️  水位線過低，暫停開倉', {
          availablePercent: (availablePercent * 100).toFixed(2) + '%',
          threshold: (this.minAvailablePercent * 100).toFixed(2) + '%'
        });
      } else if (availablePercent <= this.minAvailablePercent + 0.1) {
        this.isBlocked = false;
        this.currentLevel = 'LOW';
      } else {
        this.isBlocked = false;
        this.currentLevel = 'SAFE';
      }
    } catch (error) {
      logger.error('水位線檢查失敗', { error: error.message });
    }
  }

  getStatus() {
    return {
      isBlocked: this.isBlocked,
      currentLevel: this.currentLevel,
      minAvailablePercent: this.minAvailablePercent,
      lastCheck: this.lastCheck
    };
  }
}

module.exports = WaterlineProtection;