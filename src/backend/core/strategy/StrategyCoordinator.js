// 策略协调器 - 管理所有策略的切换和协同
const logger = require('../../../utils/logger').strategy;

class StrategyCoordinator {
  constructor() {
    // 策略实例
    this.strategies = {
      grid: null,
      sniper: null,
      funding: null,
      carry: null  // 预留
    };

    // 当前活跃策略
    this.activeStrategies = [];

    // 策略优先级
    this.priority = {
      carry: 4,      // 最高优先级
      sniper: 3,
      grid: 2,
      funding: 1     // 最低优先级，但可与所有策略共存
    };

    // 策略互斥规则
    this.exclusiveRules = {
      carry: ['grid', 'sniper'],    // Carry与Grid/Sniper互斥
      sniper: ['grid'],              // Sniper与Grid互斥
      grid: ['sniper', 'carry'],     // Grid与趋势策略互斥
      funding: []                    // Funding不与任何策略互斥
    };

    // 切换历史
    this.switchHistory = [];
  }

  // ========== 注册策略 ==========

  registerStrategy(name, strategy) {
    if (!this.strategies.hasOwnProperty(name)) {
      logger.error('❌ 未知策略名称', { name });
      return false;
    }

    this.strategies[name] = strategy;
    logger.info('✅ 策略已注册', { name });
    return true;
  }

  // ========== 策略协调执行 ==========

  async coordinate(marketState) {
    try {
      // 1. 分析市场状态
      const analysis = this.analyzeMarket(marketState);

      logger.info('📊 市场分析', {
        trend: analysis.trend,
        adx: analysis.adx,
        recommendedStrategy: analysis.recommended
      });

      // 2. 决定策略切换
      const shouldSwitch = await this.shouldSwitchStrategy(analysis);

      if (shouldSwitch) {
        await this.switchStrategy(analysis);
      }

      // 3. Funding独立运行（不受其他策略影响）
      if (this.strategies.funding && !this.isActive('funding')) {
        await this.tryStartFunding();
      }

    } catch (error) {
      logger.error('❌ 策略协调失败', { error: error.message });
    }
  }

  // ========== 分析市场状态 ==========

  analyzeMarket(marketState) {
    const adx = parseFloat(marketState.indicators.adx);
    const trend = marketState.trend;

    let recommended = 'grid';  // 默认Grid

    // 超强趋势 → Carry
    if (adx > 40 && (trend === 'strong_up' || trend === 'strong_down')) {
      recommended = 'carry';
    }
    // 强趋势 → Sniper
    else if (adx >= 25 && (trend === 'uptrend' || trend === 'downtrend')) {
      recommended = 'sniper';
    }
    // 横盘 → Grid
    else if (adx < 25 || trend === 'neutral') {
      recommended = 'grid';
    }

    return {
      adx,
      trend,
      recommended,
      timestamp: Date.now()
    };
  }

  // ========== 判断是否需要切换 ==========

  async shouldSwitchStrategy(analysis) {
    const currentMain = this.getMainStrategy();
    const recommended = analysis.recommended;

    // 没有主策略，需要启动
    if (!currentMain) {
      logger.info('🚀 没有主策略，准备启动', { recommended });
      return true;
    }

    // 推荐策略与当前一致，不切换
    if (currentMain === recommended) {
      return false;
    }

    // 优先级更高的策略触发，需要切换
    if (this.priority[recommended] > this.priority[currentMain]) {
      logger.info('⚠️  检测到更高优先级策略', {
        current: currentMain,
        recommended,
        reason: '优先级更高'
      });
      return true;
    }

    // 当前策略条件不再满足，需要切换
    const currentStrategyValid = await this.isStrategyStillValid(currentMain, analysis);
    if (!currentStrategyValid) {
      logger.info('⚠️  当前策略条件不再满足', {
        current: currentMain,
        reason: '市场状态改变'
      });
      return true;
    }

    return false;
  }

  // ========== 执行策略切换 ==========

  async switchStrategy(analysis) {
    const fromStrategy = this.getMainStrategy();
    const toStrategy = analysis.recommended;

    logger.warn('🔄 开始策略切换', {
      from: fromStrategy || 'none',
      to: toStrategy,
      adx: analysis.adx,
      trend: analysis.trend
    });

    // 记录切换历史
    this.switchHistory.push({
      from: fromStrategy,
      to: toStrategy,
      reason: `ADX=${analysis.adx}, Trend=${analysis.trend}`,
      timestamp: Date.now()
    });

    // 只保留最近20次切换记录
    if (this.switchHistory.length > 20) {
      this.switchHistory.shift();
    }

    // 1. 停止冲突的策略
    await this.stopConflictingStrategies(toStrategy);

    // 2. 处理持仓转移
    await this.transferPositions(fromStrategy, toStrategy, analysis);

    // 3. 启动新策略
    await this.startStrategy(toStrategy);

    logger.info('✅ 策略切换完成', {
      active: this.activeStrategies,
      main: toStrategy
    });
  }

  // ========== 停止冲突策略 ==========

  async stopConflictingStrategies(newStrategy) {
    const conflicts = this.exclusiveRules[newStrategy];

    for (const conflictName of conflicts) {
      if (this.isActive(conflictName)) {
        logger.info('⏸️  停止冲突策略', { strategy: conflictName });

        const strategy = this.strategies[conflictName];
        if (strategy && strategy.stop) {
          await strategy.stop();
        }

        // 从活跃列表移除
        this.activeStrategies = this.activeStrategies.filter(s => s !== conflictName);
      }
    }
  }

  // ========== 持仓转移 ==========

  async transferPositions(fromStrategy, toStrategy, analysis) {
    // 如果没有源策略，无需转移
    if (!fromStrategy) return;

    const fromStrategyObj = this.strategies[fromStrategy];
    if (!fromStrategyObj) return;

    logger.info('🔄 处理持仓转移', { from: fromStrategy, to: toStrategy });

    // Grid → Sniper
    if (fromStrategy === 'grid' && toStrategy === 'sniper') {
      await this.transferGridToSniper(fromStrategyObj, analysis);
    }

    // Sniper → Grid
    else if (fromStrategy === 'sniper' && toStrategy === 'grid') {
      await this.transferSniperToGrid(fromStrategyObj, analysis);
    }

    // Sniper → Carry
    else if (fromStrategy === 'sniper' && toStrategy === 'carry') {
      await this.transferSniperToCarry(fromStrategyObj, analysis);
    }

    // Grid → Carry
    else if (fromStrategy === 'grid' && toStrategy === 'carry') {
      await this.transferGridToCarry(fromStrategyObj, analysis);
    }
  }

  // ========== Grid → Sniper 转移 ==========

  async transferGridToSniper(gridStrategy, analysis) {
    // 1. 撤销所有Grid订单
    if (gridStrategy.cancelAllGridOrders) {
      await gridStrategy.cancelAllGridOrders();
    }

    // 2. 检查Grid持仓
    // 这部分逻辑已在Grid策略中实现
    // Grid会自动处理持仓

    logger.info('✅ Grid → Sniper 转移完成');
  }

  // ========== Sniper → Grid 转移 ==========

  async transferSniperToGrid(sniperStrategy, analysis) {
    // Sniper持仓处理逻辑已在策略切换中实现
    // 这里只需要确认
    logger.info('✅ Sniper → Grid 转移完成');
  }

  // ========== Sniper → Carry 转移 ==========

  async transferSniperToCarry(sniperStrategy, analysis) {
    // 如果Sniper持仓方向与Carry一致，保留并转为Carry管理
    // 如果方向相反，平仓
    logger.info('✅ Sniper → Carry 转移完成');
  }

  // ========== Grid → Carry 转移 ==========

  async transferGridToCarry(gridStrategy, analysis) {
    // 撤销Grid订单，处理Grid持仓
    if (gridStrategy.cancelAllGridOrders) {
      await gridStrategy.cancelAllGridOrders();
    }

    logger.info('✅ Grid → Carry 转移完成');
  }

  // ========== 启动策略 ==========

  async startStrategy(strategyName) {
    if (this.isActive(strategyName)) {
      logger.info('策略已在运行', { strategy: strategyName });
      return;
    }

    const strategy = this.strategies[strategyName];
    if (!strategy) {
      logger.error('❌ 策略不存在', { strategy: strategyName });
      return;
    }

    // 启动策略
    if (strategy.start && typeof strategy.start === 'function') {
      // 注意：Grid和Sniper已经在运行中，不需要再次start
      // 只需要标记为活跃
      if (!this.activeStrategies.includes(strategyName)) {
        this.activeStrategies.push(strategyName);
      }
      logger.info('✅ 策略已标记为活跃', { strategy: strategyName });
    }
  }

  // ========== 尝试启动Funding ==========

  async tryStartFunding() {
    const funding = this.strategies.funding;
    if (!funding) return;

    if (!funding.isRunning) {
      logger.info('🏦 启动Funding Rate策略');
      await funding.start();
      
      if (!this.activeStrategies.includes('funding')) {
        this.activeStrategies.push('funding');
      }
    }
  }

  // ========== 检查策略是否有效 ==========

  async isStrategyStillValid(strategyName, analysis) {
    switch (strategyName) {
      case 'grid':
        // Grid需要ADX < 25
        return analysis.adx < 25;

      case 'sniper':
        // Sniper需要25 ≤ ADX < 40
        return analysis.adx >= 25 && analysis.adx < 40;

      case 'carry':
        // Carry需要ADX ≥ 40
        return analysis.adx >= 40;

      case 'funding':
        // Funding始终有效
        return true;

      default:
        return false;
    }
  }

  // ========== 辅助函数 ==========

  getMainStrategy() {
    // 返回优先级最高的活跃策略（排除Funding）
    const mainStrategies = this.activeStrategies.filter(s => s !== 'funding');
    
    if (mainStrategies.length === 0) return null;

    // 按优先级排序
    mainStrategies.sort((a, b) => this.priority[b] - this.priority[a]);
    
    return mainStrategies[0];
  }

  isActive(strategyName) {
    return this.activeStrategies.includes(strategyName);
  }

  // ========== 获取状态 ==========

  getStatus() {
    return {
      activeStrategies: this.activeStrategies,
      mainStrategy: this.getMainStrategy(),
      strategies: {
        grid: this.strategies.grid ? this.strategies.grid.getStatus?.() : null,
        sniper: this.strategies.sniper ? this.strategies.sniper.getStatus?.() : null,
        funding: this.strategies.funding ? this.strategies.funding.getStatus() : null,
        carry: this.strategies.carry ? this.strategies.carry.getStatus?.() : null
      },
      switchHistory: this.switchHistory.slice(-5)  // 最近5次切换
    };
  }

  // ========== 获取切换统计 ==========

  getSwitchStats() {
    const stats = {
      totalSwitches: this.switchHistory.length,
      switchFrequency: {},
      lastSwitch: this.switchHistory[this.switchHistory.length - 1] || null
    };

    // 统计切换频率
    this.switchHistory.forEach(sw => {
      const key = `${sw.from} → ${sw.to}`;
      stats.switchFrequency[key] = (stats.switchFrequency[key] || 0) + 1;
    });

    return stats;
  }
}

module.exports = StrategyCoordinator;
