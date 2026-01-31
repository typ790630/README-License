const logger = require('../../../utils/logger').risk;

class EmergencyStop {
  constructor(binanceClient, strategy, superFuse = null) {
    this.binance = binanceClient;
    this.strategy = strategy;
    this.superFuse = superFuse;
    this.isTriggered = false;
    this.lastReason = null;
    this.lastTriggerTime = null;
  }

  trigger(reason = 'manual') {
    if (this.isTriggered) return;

    this.isTriggered = true;
    this.lastReason = reason;
    this.lastTriggerTime = Date.now();

    logger.error('🛑 緊急停止觸發', { reason });

    if (this.superFuse && typeof this.superFuse.manualTrigger === 'function') {
      this.superFuse.manualTrigger(`EmergencyStop: ${reason}`);
    }

    if (this.strategy && typeof this.strategy.stop === 'function') {
      this.strategy.stop();
    }
  }

  reset() {
    this.isTriggered = false;
    this.lastReason = null;
    this.lastTriggerTime = null;
    logger.warn('⚠️ 緊急停止已重置');
  }

  getStatus() {
    return {
      isTriggered: this.isTriggered,
      lastReason: this.lastReason,
      lastTriggerTime: this.lastTriggerTime
    };
  }
}

module.exports = EmergencyStop;