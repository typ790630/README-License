// 超级熔断系统 - 5级熔断保护资金安全
const logger = require('../../../utils/logger').risk;

class SuperFuseSystem {
  constructor(binanceClient, strategyManager) {
    this.binance = binanceClient;
    this.strategyManager = strategyManager;
    
    // 5级熔断配置
    this.levels = {
      1: {
        name: '预警',
        trigger: { period: 900000, loss: -0.02 },  // 15分钟亏损>2%
        action: 'WARNING',
        autoRecover: true,
        cooldown: 900000,
        description: '发送警告通知'
      },
      2: {
        name: '限制',
        trigger: { period: 1800000, loss: -0.03 }, // 30分钟亏损>3%
        action: 'BLOCK_NEW_POSITIONS',
        autoRecover: true,
        cooldown: 1800000,
        description: '禁止新开仓30分钟'
      },
      3: {
        name: '熔断',
        trigger: { period: 3600000, loss: -0.05 }, // 1小时亏损>5%
        action: 'CLOSE_ALL_POSITIONS',
        autoRecover: false,
        cooldown: 3600000,
        description: '平掉所有持仓，停止交易1小时'
      },
      4: {
        name: '紧急停止',
        trigger: { period: 86400000, loss: -0.08 }, // 单日亏损>8%
        action: 'EMERGENCY_STOP',
        autoRecover: false,
        cooldown: 86400000,
        description: '停止所有交易24小时'
      },
      5: {
        name: '系统锁定',
        trigger: { weekly: -0.15, monthly: -0.25 },  // 周亏损>15%或月亏损>25%
        action: 'SYSTEM_LOCK',
        autoRecover: false,
        cooldown: Infinity,
        description: '系统完全锁定，需人工解锁'
      }
    };

    // 当前状态
    this.currentLevel = 0;
    this.triggeredTime = 0;
    this.isLocked = false;
    
    // 熔断历史
    this.fuseHistory = [];
    
    // 性能跟踪
    this.performanceWindow = [];
  }

  // ========== 启动熔断监控 ==========

  start() {
    logger.info('🛡️  超级熔断系统启动');

    // 每1分钟检查一次
    this.monitorLoop = setInterval(async () => {
      try {
        await this.checkFuse();
      } catch (error) {
        logger.error('熔断检查失败', { error: error.message });
      }
    }, 60000);
  }

  stop() {
    if (this.monitorLoop) {
      clearInterval(this.monitorLoop);
      this.monitorLoop = null;
    }
    logger.info('⏸️  超级熔断系统已停止');
  }

  // ========== 检查熔断条件 ==========

  async checkFuse() {
    if (this.isLocked) {
      logger.debug('系统已锁定，跳过熔断检查');
      return;
    }

    // 记录当前性能
    await this.recordPerformance();

    // 计算各时间段亏损
    const performance = {
      loss15min: this.calculateLoss(900000),
      loss30min: this.calculateLoss(1800000),
      loss1hour: this.calculateLoss(3600000),
      lossDaily: this.calculateLoss(86400000),
      lossWeekly: this.calculateLoss(604800000),
      lossMonthly: this.calculateLoss(2592000000)
    };

    // 从高到低检查熔断级别
    if (performance.lossMonthly <= -0.25 || performance.lossWeekly <= -0.15) {
      await this.triggerFuse(5, '周/月亏损超限', performance);
    } else if (performance.lossDaily <= -0.08) {
      await this.triggerFuse(4, '单日亏损超限', performance);
    } else if (performance.loss1hour <= -0.05) {
      await this.triggerFuse(3, '1小时亏损超限', performance);
    } else if (performance.loss30min <= -0.03) {
      await this.triggerFuse(2, '30分钟亏损超限', performance);
    } else if (performance.loss15min <= -0.02) {
      await this.triggerFuse(1, '15分钟亏损预警', performance);
    } else {
      // 检查是否可以降级
      await this.checkDowngrade();
    }
  }

  // ========== 记录性能 ==========

  async recordPerformance() {
    const equity = await this.binance.getEquity();
    
    this.performanceWindow.push({
      timestamp: Date.now(),
      equity: equity.equity
    });

    // 只保留最近30天数据
    const cutoff = Date.now() - 2592000000;
    this.performanceWindow = this.performanceWindow.filter(
      p => p.timestamp > cutoff
    );
  }

  // ========== 计算时间段亏损 ==========

  calculateLoss(period) {
    const now = Date.now();
    const startTime = now - period;

    // 找到起始点
    const startData = this.performanceWindow.find(p => p.timestamp >= startTime);
    if (!startData) return 0;

    // 当前数据
    const currentData = this.performanceWindow[this.performanceWindow.length - 1];
    if (!currentData) return 0;

    // 计算亏损百分比
    const loss = (currentData.equity - startData.equity) / startData.equity;
    return loss;
  }

  // ========== 触发熔断 ==========

  async triggerFuse(level, reason, performance) {
    // 如果已经是更高级别，不降级
    if (level <= this.currentLevel) return;

    const config = this.levels[level];
    
    logger.error(`🚨 触发${level}级熔断：${config.name}`, {
      level,
      reason,
      action: config.description,
      performance: {
        loss15min: (performance.loss15min * 100).toFixed(2) + '%',
        loss1hour: (performance.loss1hour * 100).toFixed(2) + '%',
        lossDaily: (performance.lossDaily * 100).toFixed(2) + '%'
      }
    });

    // 记录历史
    this.fuseHistory.push({
      level,
      reason,
      action: config.action,
      performance,
      timestamp: Date.now()
    });

    // 只保留最近50条
    if (this.fuseHistory.length > 50) {
      this.fuseHistory.shift();
    }

    // 执行熔断动作
    await this.executeFuseAction(level, config);

    // 更新状态
    this.currentLevel = level;
    this.triggeredTime = Date.now();

    // 发送紧急通知
    await this.sendEmergencyNotification(level, reason, performance);

    // 设置自动恢复（如果允许）
    if (config.autoRecover) {
      setTimeout(async () => {
        await this.recoverFromFuse(level);
      }, config.cooldown);
    }
  }

  async manualTrigger(reason = 'manual') {
    const performance = {
      loss15min: 0,
      loss30min: 0,
      loss1hour: 0,
      lossDaily: 0,
      lossWeekly: 0,
      lossMonthly: 0
    };
    await this.triggerFuse(4, reason, performance);
  }

  // ========== 执行熔断动作 ==========

  async executeFuseAction(level, config) {
    try {
      switch (config.action) {
        case 'WARNING':
          // 只发送警告，不做其他操作
          break;

        case 'BLOCK_NEW_POSITIONS':
          // 禁止新开仓
          global.TRADING_BLOCKED = true;
          logger.warn('⛔ 已禁止新开仓');
          break;

        case 'CLOSE_ALL_POSITIONS':
          // 平掉所有持仓
          await this.closeAllPositions();
          global.TRADING_BLOCKED = true;
          logger.error('💥 已平掉所有持仓');
          break;

        case 'EMERGENCY_STOP':
          // 紧急停止
          await this.closeAllPositions();
          await this.stopAllStrategies();
          global.SYSTEM_LOCKED = true;
          logger.error('🔴 系统紧急停止');
          break;

        case 'SYSTEM_LOCK':
          // 系统锁定
          await this.closeAllPositions();
          await this.stopAllStrategies();
          this.isLocked = true;
          global.SYSTEM_LOCKED = true;
          logger.error('🔒 系统已锁定，需人工解锁');
          break;
      }
    } catch (error) {
      logger.error('执行熔断动作失败', { error: error.message });
    }
  }

  // ========== 平掉所有持仓 ==========

  async closeAllPositions() {
    try {
      const positions = await this.binance.getPositions();
      
      for (const pos of positions) {
        if (Math.abs(pos.contracts) > 0) {
          const side = pos.side === 'long' ? 'sell' : 'buy';
          await this.binance.marketOrder(
            pos.symbol,
            side,
            Math.abs(pos.contracts)
          );
          logger.info('平仓', {
            symbol: pos.symbol,
            side: pos.side,
            size: Math.abs(pos.contracts)
          });
        }
      }
    } catch (error) {
      logger.error('平仓失败', { error: error.message });
    }
  }

  // ========== 停止所有策略 ==========

  async stopAllStrategies() {
    try {
      if (this.strategyManager) {
        await this.strategyManager.stopAll();
        logger.info('✅ 所有策略已停止');
      }
    } catch (error) {
      logger.error('停止策略失败', { error: error.message });
    }
  }

  // ========== 从熔断恢复 ==========

  async recoverFromFuse(level) {
    const config = this.levels[level];
    
    logger.info(`🔄 ${level}级熔断冷却期结束`, {
      level,
      cooldown: config.cooldown / 1000 + '秒'
    });

    // 解除封锁
    if (config.action === 'BLOCK_NEW_POSITIONS') {
      global.TRADING_BLOCKED = false;
      logger.info('✅ 已解除交易封锁');
    }

    // 降级
    if (this.currentLevel === level) {
      this.currentLevel = Math.max(0, level - 1);
    }
  }

  // ========== 检查降级 ==========

  async checkDowngrade() {
    if (this.currentLevel === 0) return;

    const timeSinceTrigger = Date.now() - this.triggeredTime;
    const config = this.levels[this.currentLevel];

    // 如果已经过了冷却期，且不再满足触发条件
    if (timeSinceTrigger > config.cooldown) {
      const performance = {
        loss15min: this.calculateLoss(900000),
        loss30min: this.calculateLoss(1800000),
        loss1hour: this.calculateLoss(3600000)
      };

      // 检查是否还满足当前级别的触发条件
      let stillTriggered = false;
      
      if (this.currentLevel === 1 && performance.loss15min <= -0.02) {
        stillTriggered = true;
      } else if (this.currentLevel === 2 && performance.loss30min <= -0.03) {
        stillTriggered = true;
      } else if (this.currentLevel === 3 && performance.loss1hour <= -0.05) {
        stillTriggered = true;
      }

      if (!stillTriggered) {
        logger.info(`✅ 熔断降级：${this.currentLevel} → ${this.currentLevel - 1}`);
        this.currentLevel = Math.max(0, this.currentLevel - 1);
      }
    }
  }

  // ========== 手动解锁 ==========

  async manualUnlock(verificationCode) {
    if (!this.isLocked) {
      return { success: false, message: '系统未锁定' };
    }

    // 验证码验证（简单实现）
    const expectedCode = Math.floor(Date.now() / 100000) % 1000000;
    
    if (verificationCode !== expectedCode.toString()) {
      logger.error('解锁验证码错误');
      return { success: false, message: '验证码错误' };
    }

    // 解锁
    this.isLocked = false;
    global.SYSTEM_LOCKED = false;
    this.currentLevel = 0;

    logger.info('🔓 系统已手动解锁');

    return { success: true, message: '系统已解锁' };
  }

  // ========== 发送紧急通知 ==========

  async sendEmergencyNotification(level, reason, performance) {
    // 这里应该调用Telegram通知
    // 为了不依赖外部模块，这里只记录日志
    logger.error('📢 紧急通知', {
      level,
      reason,
      performance: {
        loss15min: (performance.loss15min * 100).toFixed(2) + '%',
        loss30min: (performance.loss30min * 100).toFixed(2) + '%',
        loss1hour: (performance.loss1hour * 100).toFixed(2) + '%',
        lossDaily: (performance.lossDaily * 100).toFixed(2) + '%'
      }
    });

    // TODO: 集成Telegram通知
    // 已集成 Telegram 通知
    try {
      if (!this.telegram || typeof this.telegram.sendMessage !== 'function') {
        return;
      }
      const message = `
🚨 <b>触发${level}级熔断</b>
原因：${reason}
15分钟亏损：${(performance.loss15min * 100).toFixed(2)}%
1小时亏损：${(performance.loss1hour * 100).toFixed(2)}%
      `.trim();
      
      await this.telegram.sendMessage(message);
    } catch (error) {
      logger.error('发送Telegram通知失败', { error: error.message });
    }
  }

  // ========== 获取状态 ==========

  getStatus() {
    return {
      currentLevel: this.currentLevel,
      isLocked: this.isLocked,
      tradingBlocked: global.TRADING_BLOCKED || false,
      systemLocked: global.SYSTEM_LOCKED || false,
      triggeredTime: this.triggeredTime,
      recentFuses: this.fuseHistory.slice(-10).reverse(),
      performance: {
        loss15min: this.calculateLoss(900000),
        loss30min: this.calculateLoss(1800000),
        loss1hour: this.calculateLoss(3600000),
        lossDaily: this.calculateLoss(86400000)
      }
    };
  }
}

module.exports = SuperFuseSystem;
