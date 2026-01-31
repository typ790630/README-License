// External Position Manager - 外仓管理模块
// 负责识别、接管和消化非机器人开的仓位
const config = require('../../../config');
const logger = require('../../../utils/logger').system;

class ExternalPositionManager {
  constructor(binanceClient, strategyEngine, doctorGuardian) {
    this.binance = binanceClient;
    this.strategy = strategyEngine;
    this.doctor = doctorGuardian;
    
    // 机器人管理的仓位记录
    this.managedPositions = new Map(); // symbol -> position info
    
    // 外仓接管历史
    this.takeoverHistory = [];
    
    // 消化策略配置
    this.digestConfig = {
      gridLevels: 5,              // 网格层数
      takeProfitPercent: 0.02,    // 止盈比例 2%
      stopLossPercent: 0.05,      // 止损比例 5%
      maxDailyDigest: 0.3,        // 每天最多消化30%的外仓
      checkInterval: 60000        // 检查间隔 1分钟
    };
    
    this.isRunning = false;
    this.digestInterval = null;
  }

  // ========== 启动外仓管理 ==========

  start() {
    if (this.isRunning) {
      return;
    }

    logger.info('🔄 启动外仓管理模块...');
    
    // 定期检查和消化外仓
    this.digestInterval = setInterval(async () => {
      await this.checkAndDigestPositions();
    }, this.digestConfig.checkInterval);
    
    this.isRunning = true;
    logger.info('✅ 外仓管理模块已启动');
  }

  stop() {
    if (this.digestInterval) {
      clearInterval(this.digestInterval);
      this.digestInterval = null;
    }
    this.isRunning = false;
    logger.info('外仓管理模块已停止');
  }

  // ========== 识别外仓 ==========

  async identifyExternalPositions() {
    try {
      // 获取所有当前仓位
      const allPositions = await this.binance.getPositions();
      
      // 分类：机器人仓位 vs 外仓
      const robotPositions = [];
      const externalPositions = [];
      
      for (const position of allPositions) {
        if (this.managedPositions.has(position.symbol)) {
          robotPositions.push(position);
        } else {
          // 非零仓位且不在管理列表中 = 外仓
          if (Math.abs(position.contracts || 0) > 0) {
            externalPositions.push(position);
          }
        }
      }
      
      return {
        robotPositions,
        externalPositions,
        total: allPositions.length
      };
      
    } catch (error) {
      logger.error('识别外仓失败', { error: error.message });
      return {
        robotPositions: [],
        externalPositions: [],
        total: 0
      };
    }
  }

  // ========== 接管外仓（核心功能）==========

  async takeoverExternalPositions(positions, options = {}) {
    try {
      const {
        autoDigest = true,      // 是否自动消化
        digestStrategy = 'grid' // 消化策略：grid/close/hedge
      } = options;

      // 1. 风控检查
      const riskCheck = await this.checkTakeoverRisk(positions);
      if (!riskCheck.allowed) {
        return {
          success: false,
          message: riskCheck.reason,
          details: riskCheck
        };
      }

      // 2. 记录接管
      const takeoverRecord = {
        timestamp: Date.now(),
        timeFormatted: new Date().toLocaleString('zh-CN'),
        positions: positions.map(p => ({
          symbol: p.symbol,
          side: p.side,
          contracts: p.contracts,
          entryPrice: p.entryPrice,
          notional: p.notional,
          unrealizedPnl: p.unrealizedPnl
        })),
        strategy: digestStrategy,
        autoDigest,
        status: 'active'
      };

      // 3. 将外仓添加到管理列表
      for (const position of positions) {
        this.managedPositions.set(position.symbol, {
          symbol: position.symbol,
          side: position.side,
          originalContracts: position.contracts,
          currentContracts: position.contracts,
          entryPrice: position.entryPrice,
          takeoverTime: Date.now(),
          digestStrategy,
          autoDigest,
          digestProgress: 0, // 0-100%
          status: 'digesting'
        });
      }

      // 4. 记录历史
      this.takeoverHistory.unshift(takeoverRecord);
      if (this.takeoverHistory.length > 50) {
        this.takeoverHistory = this.takeoverHistory.slice(0, 50);
      }

      logger.info(`✅ 成功接管 ${positions.length} 个外仓`, {
        symbols: positions.map(p => p.symbol).join(', ')
      });

      return {
        success: true,
        message: `成功接管 ${positions.length} 个外仓`,
        positions: positions.length,
        strategy: digestStrategy,
        takeoverRecord
      };

    } catch (error) {
      logger.error('接管外仓失败', { error: error.message });
      return {
        success: false,
        message: '接管失败: ' + error.message
      };
    }
  }

  // ========== 风控检查 ==========

  async checkTakeoverRisk(positions) {
    try {
      // 1. 获取当前账户状态
      const equity = await this.binance.getEquity();
      const doctorStats = this.doctor.getStats();

      // 2. 计算接管后的总仓位
      let totalNotional = Math.abs(equity.totalPositionNotional || 0);
      for (const pos of positions) {
        totalNotional += Math.abs(pos.notional || 0);
      }

      // 3. 检查仓位限制（放宽到 98% 以允许接管重仓）
      const positionRatio = totalNotional / equity.equity;
      const MAX_RATIO = 0.98; // 临时调整为 98%
      
      if (positionRatio > MAX_RATIO) {
        return {
          allowed: false,
          reason: `接管后总仓位将达到 ${(positionRatio * 100).toFixed(1)}%，超过${MAX_RATIO * 100}%限制`,
          currentRatio: positionRatio,
          limit: MAX_RATIO
        };
      }

      // 4. 检查 Care Level
      if (doctorStats.careLevel === 'RED') {
        return {
          allowed: false,
          reason: 'Care Level 为 RED，禁止接管外仓',
          careLevel: 'RED'
        };
      }

      // 5. 检查回撤
      if (doctorStats.currentDrawdown > 0.15) { // 15%
        return {
          allowed: false,
          reason: `当前回撤 ${(doctorStats.currentDrawdown * 100).toFixed(2)}%，风险过高`,
          drawdown: doctorStats.currentDrawdown
        };
      }

      // 6. 通过检查
      return {
        allowed: true,
        reason: '风控检查通过',
        positionRatio,
        careLevel: doctorStats.careLevel,
        drawdown: doctorStats.currentDrawdown
      };

    } catch (error) {
      logger.error('风控检查失败', { error: error.message });
      return {
        allowed: false,
        reason: '风控检查失败: ' + error.message
      };
    }
  }

  // ========== 消化外仓 ==========

  async checkAndDigestPositions() {
    if (!this.isRunning) return;

    try {
      for (const [symbol, posInfo] of this.managedPositions.entries()) {
        if (posInfo.status !== 'digesting') continue;
        if (!posInfo.autoDigest) continue;

        // 根据策略消化
        switch (posInfo.digestStrategy) {
          case 'grid':
            await this.digestWithGrid(symbol, posInfo);
            break;
          case 'close':
            await this.digestWithClose(symbol, posInfo);
            break;
          case 'hedge':
            await this.digestWithHedge(symbol, posInfo);
            break;
        }
      }
    } catch (error) {
      logger.error('消化外仓失败', { error: error.message });
    }
  }

  // 网格消化策略
  async digestWithGrid(symbol, posInfo) {
    try {
      // 获取当前价格
      const currentPrice = await this.binance.getPrice(symbol);
      const entryPrice = posInfo.entryPrice;
      const priceChange = (currentPrice - entryPrice) / entryPrice;

      // 判断是否达到网格条件
      const gridStep = 0.02; // 2% 一档
      const gridLevel = Math.floor(Math.abs(priceChange) / gridStep);

      if (gridLevel > 0 && gridLevel <= this.digestConfig.gridLevels) {
        // 计算本次消化数量
        const digestAmount = posInfo.originalContracts / this.digestConfig.gridLevels;
        
        // 测试网模式：仅记录
        if (config.binance.testnet) {
          logger.info(`[测试网] 网格消化: ${symbol}, 档位: ${gridLevel}, 数量: ${digestAmount}`);
          
          // 更新消化进度
          posInfo.currentContracts -= digestAmount;
          posInfo.digestProgress = (1 - posInfo.currentContracts / posInfo.originalContracts) * 100;
          
          if (posInfo.currentContracts <= 0) {
            posInfo.status = 'completed';
            logger.info(`✅ ${symbol} 外仓已完全消化`);
          }
        } else {
          // 真实环境：执行平仓
          const closeSide = posInfo.side === 'long' ? 'sell' : 'buy';
          logger.info(`📉 [真实环境] 网格消化: ${symbol}, 数量: ${digestAmount}`);
          
          await this.binance.marketOrder(symbol, closeSide, digestAmount, { reduceOnly: true });
          
          // 更新消化进度
          posInfo.currentContracts -= digestAmount;
          posInfo.digestProgress = (1 - posInfo.currentContracts / posInfo.originalContracts) * 100;
          
          if (posInfo.currentContracts <= 0.0001) { // 考虑精度误差
            posInfo.status = 'completed';
            logger.info(`✅ ${symbol} 外仓已完全消化`);
          }
        }
      }

    } catch (error) {
      logger.error(`网格消化失败: ${symbol}`, { error: error.message });
    }
  }

  // 直接平仓策略
  async digestWithClose(symbol, posInfo) {
    try {
      // 获取当前盈亏
      const positions = await this.binance.getPositions();
      const currentPos = positions.find(p => p.symbol === symbol);
      
      if (!currentPos) {
        posInfo.status = 'completed';
        return;
      }

      const pnlPercent = currentPos.unrealizedPnl / Math.abs(currentPos.notional);

      // 止盈或止损
      if (pnlPercent > this.digestConfig.takeProfitPercent || 
          pnlPercent < -this.digestConfig.stopLossPercent) {
        
        if (config.binance.testnet) {
          logger.info(`[测试网] 平仓消化: ${symbol}, 盈亏: ${(pnlPercent * 100).toFixed(2)}%`);
          posInfo.status = 'completed';
        } else {
          // 真实环境：全额平仓
          logger.info(`📉 [真实环境] 触发平仓消化: ${symbol}, 盈亏: ${(pnlPercent * 100).toFixed(2)}%`);
          await this.binance.closePosition(symbol);
          posInfo.status = 'completed';
        }
      }

    } catch (error) {
      logger.error(`平仓消化失败: ${symbol}`, { error: error.message });
    }
  }

  // 对冲策略 (实现为: 锁定利润/减少亏损，即平仓一半)
  async digestWithHedge(symbol, posInfo) {
    try {
      logger.info(`对冲策略: ${symbol} (执行半仓风险释放)`);
      
      const positions = await this.binance.getPositions();
      const currentPos = positions.find(p => p.symbol === symbol);
      
      if (!currentPos || Math.abs(currentPos.contracts) === 0) {
        posInfo.status = 'completed';
        return;
      }
      
      // 平掉一半仓位
      const reduceAmount = Math.abs(currentPos.contracts) * 0.5;
      const closeSide = currentPos.side === 'long' ? 'sell' : 'buy';
      
      await this.binance.marketOrder(symbol, closeSide, reduceAmount, { reduceOnly: true });
      
      logger.info(`✅ ${symbol} 已执行半仓对冲释放`);
      posInfo.status = 'completed'; // 视为处理完成（后续交由主策略管理剩余仓位）
      
    } catch (error) {
      logger.error(`对冲消化失败: ${symbol}`, { error: error.message });
    }
  }

  // ========== 手动释放（取消接管）==========

  releasePosition(symbol) {
    if (this.managedPositions.has(symbol)) {
      this.managedPositions.delete(symbol);
      logger.info(`已释放外仓管理: ${symbol}`);
      return { success: true, message: `已释放 ${symbol}` };
    }
    return { success: false, message: '仓位不存在' };
  }

  // ========== 获取状态 ==========

  getStatus() {
    const managed = Array.from(this.managedPositions.values());
    
    return {
      isRunning: this.isRunning,
      totalManaged: managed.length,
      digesting: managed.filter(p => p.status === 'digesting').length,
      completed: managed.filter(p => p.status === 'completed').length,
      managedPositions: managed,
      recentTakeovers: this.takeoverHistory.slice(0, 10),
      config: this.digestConfig
    };
  }

  // 获取详细报告
  async getDetailedReport() {
    try {
      const identified = await this.identifyExternalPositions();
      const status = this.getStatus();

      return {
        ...identified,
        management: status,
        timestamp: Date.now()
      };
    } catch (error) {
      logger.error('获取外仓报告失败', { error: error.message });
      return null;
    }
  }
}

module.exports = ExternalPositionManager;
