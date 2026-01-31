const logger = require('../../../utils/logger').monitor;
const config = require('../../../config');

class PositionMonitor {
  constructor(binanceClient) {
    this.binance = binanceClient;
    this.isRunning = false;
    this.monitorInterval = null;
    this.lastPositions = new Map();
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    logger.info('🔍 仓位监控系统已启动');

    // 每 30 秒检查一次仓位
    this.monitorInterval = setInterval(async () => {
      await this.checkPositions();
    }, 30000);
  }

  stop() {
    this.isRunning = false;
    if (this.monitorInterval) {
      clearInterval(this.monitorInterval);
      this.monitorInterval = null;
    }
    logger.info('⏸️ 仓位监控系统已停止');
  }

  async checkPositions() {
    try {
      const positions = await this.binance.getPositions();
      const currentPositionMap = new Map();

      for (const pos of positions) {
        if (Math.abs(pos.contracts) > 0) {
          currentPositionMap.set(pos.symbol, pos);
          
          // 检查是否是新仓位或仓位变化
          const lastPos = this.lastPositions.get(pos.symbol);
          
          if (!lastPos) {
            logger.info(`🆕 新建仓位: ${pos.symbol} ${pos.side} ${pos.contracts}`);
          } else if (Math.abs(pos.contracts) !== Math.abs(lastPos.contracts)) {
            const change = Math.abs(pos.contracts) - Math.abs(lastPos.contracts);
            logger.info(`📝 仓位变化: ${pos.symbol} ${change > 0 ? '+' : ''}${change}`);
          }
        }
      }

      // 检查已平仓的仓位
      for (const [symbol, lastPos] of this.lastPositions) {
        if (!currentPositionMap.has(symbol)) {
          logger.info(`🚫 仓位已平: ${symbol}`);
        }
      }

      this.lastPositions = currentPositionMap;
    } catch (error) {
      logger.error('仓位监控检查失败', { error: error.message });
    }
  }
}

module.exports = PositionMonitor;
