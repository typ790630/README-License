// 持仓管理器
// 负责：持仓查询、策略冲突检测、资金计算

const logger = require('../../../utils/logger').strategy;

class PositionManager {
  constructor(binanceClient) {
    this.binance = binanceClient;
    this.positionCache = new Map(); // symbol -> position info
    this.lastUpdateTime = 0;
    this.cacheTimeout = 10000; // 10秒缓存
  }

  /**
   * 获取所有持仓（带缓存）
   */
  async getAllPositions(forceRefresh = false) {
    const now = Date.now();
    
    if (!forceRefresh && (now - this.lastUpdateTime) < this.cacheTimeout) {
      return Array.from(this.positionCache.values());
    }

    const positions = await this.binance.getPositions();
    
    // 更新缓存
    this.positionCache.clear();
    positions.forEach(pos => {
      this.positionCache.set(pos.symbol, pos);
    });
    
    this.lastUpdateTime = now;
    return positions;
  }

  /**
   * 获取单个币种的持仓
   */
  async getPosition(symbol) {
    const positions = await this.getAllPositions();
    return positions.find(p => p.symbol === symbol);
  }

  /**
   * 检查币种是否有持仓
   */
  async hasPosition(symbol) {
    const position = await this.getPosition(symbol);
    return position && Math.abs(position.contracts) > 0;
  }

  /**
   * 获取持仓方向
   */
  async getPositionSide(symbol) {
    const position = await this.getPosition(symbol);
    if (!position || Math.abs(position.contracts) === 0) {
      return null;
    }
    return position.side; // 'long' or 'short'
  }

  /**
   * 检查策略切换是否安全
   * @param {string} symbol - 币种
   * @param {string} currentStrategy - 当前策略 ('grid' or 'sniper')
   * @param {string} newStrategy - 新策略 ('grid' or 'sniper')
   * @param {string} newDirection - 新策略方向 ('long' or 'short')，仅Sniper需要
   * @returns {Object} { safe: boolean, reason: string, action: string }
   */
  async canSwitchStrategy(symbol, currentStrategy, newStrategy, newDirection = null) {
    const position = await this.getPosition(symbol);
    
    // 情况1：无持仓 - 可以自由切换
    if (!position || Math.abs(position.contracts) === 0) {
      return {
        safe: true,
        reason: '无持仓，可以切换',
        action: 'switch'
      };
    }

    const positionSide = position.side;

    // 情况2：Grid → Sniper
    if (currentStrategy === 'grid' && newStrategy === 'sniper') {
      // 检查方向是否对冲
      if (positionSide === 'long' && newDirection === 'short') {
        return {
          safe: false,
          reason: `Grid持有多头，Sniper信号做空，防止对冲`,
          action: 'wait_or_close',
          suggestion: '等待Grid持仓平仓，或先手动平仓'
        };
      }
      
      if (positionSide === 'short' && newDirection === 'long') {
        return {
          safe: false,
          reason: `Grid持有空头，Sniper信号做多，防止对冲`,
          action: 'wait_or_close',
          suggestion: '等待Grid持仓平仓，或先手动平仓'
        };
      }

      // 方向一致，可以切换（只撤单，保留持仓）
      return {
        safe: true,
        reason: `Grid持仓方向与Sniper信号一致（${positionSide}）`,
        action: 'switch_keep_position',
        suggestion: '撤销Grid订单，保留持仓，不加仓'
      };
    }

    // 情况3：Sniper → Grid
    if (currentStrategy === 'sniper' && newStrategy === 'grid') {
      return {
        safe: false,
        reason: `Sniper有持仓（${positionSide}），等待止盈/止损`,
        action: 'wait',
        suggestion: '等待Sniper持仓平仓后再部署Grid'
      };
    }

    // 情况4：Grid → Grid 或 Sniper → Sniper（保持策略）
    return {
      safe: true,
      reason: '策略未变化',
      action: 'maintain'
    };
  }

  /**
   * 检查是否可以开新仓
   * @param {string} symbol - 币种
   * @param {string} side - 方向 ('long' or 'short')
   * @param {string} strategy - 策略 ('grid' or 'sniper')
   * @returns {Object} { canOpen: boolean, reason: string }
   */
  async canOpenPosition(symbol, side, strategy) {
    const position = await this.getPosition(symbol);
    
    // 情况1：无持仓 - 可以开仓
    if (!position || Math.abs(position.contracts) === 0) {
      return {
        canOpen: true,
        reason: '无持仓，可以开仓'
      };
    }

    const positionSide = position.side;

    // 情况2：已有同方向持仓
    if (positionSide === side) {
      // Grid策略：可以加仓（网格特性）
      if (strategy === 'grid') {
        return {
          canOpen: true,
          reason: 'Grid策略允许同方向加仓'
        };
      }
      
      // Sniper策略：不加仓
      if (strategy === 'sniper') {
        return {
          canOpen: false,
          reason: 'Sniper已有持仓，不加仓'
        };
      }
    }

    // 情况3：已有反方向持仓 - 绝对禁止
    if (positionSide !== side) {
      return {
        canOpen: false,
        reason: `已有${positionSide}持仓，禁止开${side}仓，防止对冲`
      };
    }

    return {
      canOpen: true,
      reason: '检查通过'
    };
  }

  /**
   * 计算可用资金
   * @param {number} totalCapital - 总资金
   * @param {number} allocatedCapital - 分配给该币种的资金
   * @returns {Object} { available: number, used: number, usageRate: number }
   */
  async calculateAvailableCapital(symbol, totalCapital, allocatedCapital) {
    const position = await this.getPosition(symbol);
    
    if (!position || Math.abs(position.contracts) === 0) {
      return {
        available: allocatedCapital,
        used: 0,
        usageRate: 0,
        hasPosition: false
      };
    }

    // 计算持仓占用的资金
    const positionValue = Math.abs(position.notional || 0);
    const used = positionValue;
    const available = Math.max(0, allocatedCapital - used);
    const usageRate = (used / allocatedCapital * 100).toFixed(2);

    return {
      available,
      used,
      usageRate,
      hasPosition: true,
      positionSide: position.side,
      positionValue
    };
  }

  /**
   * 获取需要保留的币种（有持仓的币种）
   */
  async getCoinsWithPosition() {
    const positions = await this.getAllPositions(true); // 强制刷新
    return positions
      .filter(p => Math.abs(p.contracts) > 0)
      .map(p => p.symbol);
  }

  /**
   * 清除缓存
   */
  clearCache() {
    this.positionCache.clear();
    this.lastUpdateTime = 0;
  }

  /**
   * 获取持仓汇总信息
   */
  async getPositionSummary() {
    const positions = await this.getAllPositions();
    
    let totalValue = 0;
    let totalPnL = 0;
    const summary = {
      totalPositions: 0,
      longPositions: 0,
      shortPositions: 0,
      positions: []
    };

    positions.forEach(pos => {
      if (Math.abs(pos.contracts) > 0) {
        summary.totalPositions++;
        if (pos.side === 'long') summary.longPositions++;
        if (pos.side === 'short') summary.shortPositions++;
        
        totalValue += Math.abs(pos.notional || 0);
        totalPnL += pos.unrealizedPnl || 0;

        summary.positions.push({
          symbol: pos.symbol,
          side: pos.side,
          contracts: pos.contracts,
          entryPrice: pos.entryPrice,
          currentPrice: pos.markPrice,
          unrealizedPnl: pos.unrealizedPnl,
          percentage: pos.percentage
        });
      }
    });

    summary.totalValue = totalValue;
    summary.totalUnrealizedPnl = totalPnL;

    return summary;
  }
}

module.exports = PositionManager;
