const logger = require('../../utils/logger').system;

class SelfHealManager {
  constructor(binanceClient, config) {
    this.binance = binanceClient;
    this.config = config || require('../../../config/aegis.v4.json').self_heal;
    this.stats = {
      reconnections: 0,
      lastMemoryCleanup: Date.now(),
      positionDiscrepancies: 0
    };
  }

  start() {
    // Start periodic checks
    const interval = this.config.interval_ms || 300000; // 5 minutes default
    this.timer = setInterval(async () => {
      await this.check();
    }, interval);
    logger.info('SelfHealManager started', { interval });
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  /**
   * Main health check entry point
   * @param {Object} legacyState - Current legacy strategy state
   * @returns {Promise<Object>} - Health report
   */
  async check(legacyState = {}) {
    const report = {
      api: await this.checkAPI(),
      memory: this.checkMemory(),
      positions: await this.checkPositions(legacyState),
      timestamp: Date.now()
    };

    if (!report.api.ok) {
      logger.error('API Health Check Failed', report.api);
      this.reconnect();
    }

    if (report.memory.usagePct > 0.9) {
      logger.warn('Memory usage high, triggering GC', report.memory);
      this.cleanupMemory();
    }

    return report;
  }

  async checkAPI() {
    try {
      if (!this.binance || !this.binance.exchange || typeof this.binance.exchange.fetchBalance !== 'function') {
        return { ok: true, skipped: true };
      }
      const start = Date.now();
      await this.binance.exchange.fetchBalance();
      return { ok: true, latency: Date.now() - start };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  checkMemory() {
    const used = process.memoryUsage().heapUsed / 1024 / 1024;
    const total = process.memoryUsage().heapTotal / 1024 / 1024;
    return {
      usedMb: used.toFixed(2),
      totalMb: total.toFixed(2),
      usagePct: used / total
    };
  }

  async checkPositions(legacyState) {
    try {
      if (!this.binance || typeof this.binance.getPositions !== 'function') {
        return { activeCount: 0, discrepancies: 0, skipped: true };
      }
      // Get real positions from exchange
      const positions = await this.binance.getPositions();
      const activePositions = positions.filter(p => Math.abs(p.contracts || 0) > 0);
      
      // Compare with legacy state if provided
      const localSymbols = new Set(Object.keys(legacyState.positions || {}));
      const remoteSymbols = new Set(activePositions.map(p => p.symbol));

      const missingLocally = [...remoteSymbols].filter(s => !localSymbols.has(s));
      const missingRemotely = [...localSymbols].filter(s => !remoteSymbols.has(s));

      if (missingLocally.length > 0 || missingRemotely.length > 0) {
        this.stats.positionDiscrepancies++;
        logger.warn('Position discrepancy detected', { missingLocally, missingRemotely });
        // Auto-heal: In shadow mode we just log, in full mode we might close or sync
      }

      return {
        activeCount: activePositions.length,
        discrepancies: missingLocally.length + missingRemotely.length
      };
    } catch (e) {
      return { error: e.message };
    }
  }

  reconnect() {
    this.stats.reconnections++;
    logger.info('Attempting API reconnection...');
    // Implementation depends on binance client wrapper
  }

  cleanupMemory() {
    if (global.gc) {
      global.gc();
      this.stats.lastMemoryCleanup = Date.now();
      logger.info('Manual garbage collection triggered');
    } else {
      logger.warn('GC not exposed. Run with --expose-gc');
    }
  }

  getStatus() {
    return {
      ...this.stats,
      currentMemory: this.checkMemory()
    };
  }
}

module.exports = SelfHealManager;
