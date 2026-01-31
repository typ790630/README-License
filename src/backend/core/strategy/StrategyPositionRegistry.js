const fs = require('fs');
const path = require('path');
const logger = require('../../../utils/logger').system;

/**
 * 策略持倉註冊器 (Strategy Position Registry)
 * 用於在混合模式下，跟蹤不同策略在同一幣種上的「虛擬持倉」
 * 防止不同策略在同一帳戶下互相干擾
 */
class StrategyPositionRegistry {
  constructor() {
    this.dataDir = path.join(__dirname, '../../../../data');
    this.filePath = path.join(this.dataDir, 'strategy_positions.json');
    this.positions = this.load();
  }

  load() {
    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      if (!fs.existsSync(this.filePath)) return {};
      const data = fs.readFileSync(this.filePath, 'utf8');
      return JSON.parse(data || '{}');
    } catch (error) {
      logger.error('讀取策略持倉數據失敗', { error: error.message });
      return {};
    }
  }

  save() {
    try {
      fs.writeFileSync(this.filePath, JSON.stringify(this.positions, null, 2));
    } catch (error) {
      logger.error('保存策略持倉數據失敗', { error: error.message });
    }
  }

  /**
   * 記錄策略的倉位變動
   * @param {string} strategy - 策略名稱 (e.g., 'dualleg', 'matrix')
   * @param {string} symbol - 幣種
   * @param {number} amountDelta - 數量變動 (正數為買入/平空，負數為賣出/平多)
   */
  recordTrade(strategy, symbol, amountDelta) {
    if (!this.positions[symbol]) this.positions[symbol] = {};
    if (!this.positions[symbol][strategy]) this.positions[symbol][strategy] = 0;
    
    this.positions[symbol][strategy] += amountDelta;
    
    // 如果倉位接近 0，則清除以節省空間
    if (Math.abs(this.positions[symbol][strategy]) < 1e-10) {
      delete this.positions[symbol][strategy];
    }
    
    if (Object.keys(this.positions[symbol]).length === 0) {
      delete this.positions[symbol];
    }
    
    this.save();
    logger.info(`[Registry] ${strategy} 倉位更新 (${symbol}): ${amountDelta > 0 ? '+' : ''}${amountDelta} -> 現存: ${this.getPosition(strategy, symbol)}`);
  }

  /**
   * 獲取特定策略在某個幣種上的虛擬持倉
   */
  getPosition(strategy, symbol) {
    return this.positions[symbol]?.[strategy] || 0;
  }

  /**
   * 獲取所有策略在某個幣種上的總虛擬持倉
   */
  getTotalVirtualPosition(symbol) {
    if (!this.positions[symbol]) return 0;
    return Object.values(this.positions[symbol]).reduce((sum, val) => sum + val, 0);
  }

  /**
   * 獲取除了指定策略外，其他策略在某個幣種上的總虛擬持倉
   */
  getOtherStrategiesPosition(excludeStrategy, symbol) {
    if (!this.positions[symbol]) return 0;
    return Object.entries(this.positions[symbol])
      .filter(([name]) => name !== excludeStrategy)
      .reduce((sum, [_, val]) => sum + val, 0);
  }

  /**
   * 重置（當發現實時持倉與虛擬持倉嚴重偏差時使用）
   */
  resetSymbol(symbol) {
    delete this.positions[symbol];
    this.save();
  }
}

// 單例模式
module.exports = new StrategyPositionRegistry();
