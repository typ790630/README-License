// 资金池管理器 - 预留式资金分配
// 核心理念：预防优于治疗，从源头避免资金冲突

const logger = require('../../../utils/logger').system;
const fs = require('fs').promises;
const path = require('path');

class CapitalPoolManager {
  constructor(totalCapital = 2000) {
    this.totalCapital = totalCapital;
    this.dataDir = path.join(__dirname, '../../../../data'); // 统一数据目录
    this.stateFile = path.join(this.dataDir, 'capital_pool_state.json');
    
    // 🔧 v2.0.11 - 修復並發寫入風險：添加寫入鎖
    this.isWriting = false;
    this.writeQueue = [];
    
    // ========== 资金池配置（2000U 多币种方案）==========
    // 总资金: 2000 USDT
    // 1. 策略资金池 (1400 USDT, 70%)
    //    - Grid: 900 USDT (支持3-4个币种，每币种~225U保证金)
    //    - Sniper: 400 USDT (支持趋势捕捉)
    //    - Arbitrage: 100 USDT (资金费率套利)
    // 2. 应急储备 (600 USDT, 30%)
    
    // 1. 确定占用池（SOL双向持仓 - 已禁用）
    this.allocatedPool = {
      name: '双向持仓预留',
      total: 0,            // 归零
      long: 0,
      short: 0,
      used: 0,
      status: 'disabled'   // 状态设为 disabled
    };
    
    // 2. 预留机会池 (1800 USDT)
    this.opportunityPool = {
      name: '预留机会池',
      total: 1800,
      
      // 狙击专用池
      sniper: {
        total: 100, // 降至100 (辅助)
        used: 0,
        available: 100,
        history: []
      },
      
      // 套利专用池
      arbitrage: {
        total: 0, // 暂时归零 (全力支持网格)
        used: 0,
        available: 0,
        history: []
      },
      
      // 网格专用池 (主力)
      grid: {
        total: 1700, // 增加到 1700 (85%资金，确保3币种充足)
        used: 0,
        available: 1700,
        history: []
      }
    };
    
    // 3. 应急储备池 (2000 USDT)
    this.emergencyPool = {
      name: '应急储备',
      total: 200,   // 降至 200 (10%作为最后防线)
      used: 0,
      available: 200,
      minReserve: 100,     // 至少保留 100 USDT 绝对不动
      history: []
    };
    
    // 统计数据
    this.stats = {
      totalAllocated: 0,
      totalReserved: 1800,
      totalEmergency: 200,
      utilizationRate: 0,
      conflictCount: 0,
      borrowCount: 0,
      profitReinvested: 0
    };
    
    // 初始化时间
    this.initTime = Date.now();
    
    // ✅ 加载持久化状态
    this.loadState().then(() => {
        logger.info('💰 资金池管理器已初始化 (2000U 多币种方案)', {
          总资金: this.totalCapital,
          网格池: this.opportunityPool.grid.total,
          狙击池: this.opportunityPool.sniper.total,
          应急池: this.emergencyPool.total,
          说明: 'Grid: 900U, Sniper: 400U, Emergency: 600U',
          loaded: true
        });
    });
  }
  
  // ========== 持久化存储 ==========
  
  async loadState() {
    try {
        await fs.mkdir(this.dataDir, { recursive: true });
        const data = await fs.readFile(this.stateFile, 'utf8');
        const state = JSON.parse(data);
        
        // 恢复状态
        if (state.allocatedPool) this.allocatedPool = state.allocatedPool;
        if (state.opportunityPool) this.opportunityPool = state.opportunityPool;
        if (state.emergencyPool) this.emergencyPool = state.emergencyPool;
        if (state.stats) this.stats = state.stats;
        
        logger.info('✅ 资金池状态已恢复');
    } catch (err) {
        logger.info('无资金池存档，使用默认配置');
    }
  }
  
  // 🔧 v2.0.11 - 原子寫入方法（修復並發寫入風險）
  async _atomicWrite(filePath, data) {
    const tmpFile = `${filePath}.tmp.${Date.now()}`;
    try {
      // 1. 先寫入臨時文件
      await fs.writeFile(tmpFile, data);
      
      // 2. 重命名（原子操作）
      await fs.rename(tmpFile, filePath);
      
      logger.debug('✅ 原子寫入成功', { file: path.basename(filePath) });
    } catch (error) {
      // 清理臨時文件
      try {
        await fs.unlink(tmpFile);
      } catch (unlinkError) {
        // 忽略清理錯誤
      }
      throw error;
    }
  }

  // 保存状态到文件（帶鎖保護）
  async saveState() {
    return new Promise((resolve, reject) => {
      // 🔧 v2.0.11 - 將寫入請求加入隊列
      this.writeQueue.push({ resolve, reject });
      this._processWriteQueue();
    });
  }

  async _processWriteQueue() {
    // 🔧 v2.0.11 - 如果正在寫入，直接返回
    if (this.isWriting) return;
    
    // 🔧 v2.0.11 - 如果隊列為空，直接返回
    if (this.writeQueue.length === 0) return;
    
    // 🔧 v2.0.11 - 標記為正在寫入
    this.isWriting = true;
    
    try {
      // 準備數據
      const state = {
        allocatedPool: this.allocatedPool,
        opportunityPool: this.opportunityPool,
        emergencyPool: this.emergencyPool,
        stats: this.stats,
        lastUpdated: Date.now()
      };
      
      // 🔧 v2.0.11 - 使用原子寫入
      await this._atomicWrite(this.stateFile, JSON.stringify(state, null, 2));
      
      // 🔧 v2.0.11 - 成功：清空隊列並resolve所有請求
      const queue = this.writeQueue.splice(0);
      queue.forEach(({ resolve }) => resolve());
      
    } catch (error) {
      logger.error('❌ 保存资金池状态失败', { error: error.message });
      
      // 🔧 v2.0.11 - 失敗：reject所有請求
      const queue = this.writeQueue.splice(0);
      queue.forEach(({ reject }) => reject(error));
      
    } finally {
      // 🔧 v2.0.11 - 釋放鎖
      this.isWriting = false;
      
      // 🔧 v2.0.11 - 如果還有待處理的請求，繼續處理
      if (this.writeQueue.length > 0) {
        setImmediate(() => this._processWriteQueue());
      }
    }
  }

  // ========== 启动SOL双向持仓 ==========
  
  activateDualMode() {
    if (this.allocatedPool.status === 'active') {
      logger.warn('SOL双向已在运行中');
      return false;
    }
    
    // 🔧 修复：从 opportunityPool 中扣除资金，防止超配
    const dualModeCapital = 400;
    
    // 检查是否有足够资金
    const gridAvailable = this.opportunityPool.grid.available;
    const sniperAvailable = this.opportunityPool.sniper.available;
    const totalAvailable = gridAvailable + sniperAvailable;
    
    if (totalAvailable < dualModeCapital) {
      logger.error('❌ 启动双向模式失败：资金不足', {
        需求: dualModeCapital,
        网格可用: gridAvailable,
        狙击可用: sniperAvailable,
        总可用: totalAvailable
      });
      return false;
    }
    
    // 从 Grid 池扣除资金（优先）
    let remaining = dualModeCapital;
    if (gridAvailable >= dualModeCapital) {
      this.opportunityPool.grid.available -= dualModeCapital;
      this.opportunityPool.grid.used += dualModeCapital;
    } else {
      // Grid 不足，从 Grid + Sniper 扣除
      this.opportunityPool.grid.available = 0;
      this.opportunityPool.grid.used += gridAvailable;
      remaining -= gridAvailable;
      
      this.opportunityPool.sniper.available -= remaining;
      this.opportunityPool.sniper.used += remaining;
    }
    
    this.allocatedPool.status = 'active';
    this.allocatedPool.used = dualModeCapital;
    this.stats.totalAllocated = dualModeCapital;
    this.updateUtilization();
    this.saveState(); // ✅ 持久化
    
    logger.info('✅ SOL双向持仓已启动', {
      占用: `${dualModeCapital} USDT`,
      多单: '200 USDT',
      空单: '200 USDT',
      占用率: `${(this.stats.utilizationRate * 100).toFixed(1)}%`
    });
    
    return true;
  }
  
  // ========== 停用SOL双向持仓 ==========
  
  deactivateDualMode() {
    if (this.allocatedPool.status === 'idle' || this.allocatedPool.status === 'disabled') {
      logger.warn('SOL双向未在运行');
      return false;
    }
    
    // 🔧 修复：归还资金到 opportunityPool
    const dualModeCapital = this.allocatedPool.used;
    
    // 优先归还到 Grid 池（从哪借的归还到哪）
    this.opportunityPool.grid.available += dualModeCapital;
    this.opportunityPool.grid.used -= Math.min(this.opportunityPool.grid.used, dualModeCapital);
    
    this.allocatedPool.status = 'idle';
    this.allocatedPool.used = 0;
    this.stats.totalAllocated = 0;
    this.updateUtilization();
    this.saveState(); // ✅ 持久化
    
    logger.info('⏸️ SOL双向持仓已停止', {
      释放资金: `${dualModeCapital} USDT`,
      归还到: 'Grid Pool',
      Grid可用: this.opportunityPool.grid.available,
      占用率: `${(this.stats.utilizationRate * 100).toFixed(1)}%`
    });
    
    return true;
  }
  
  // ========== 从狙击池分配资金 ==========
  
  allocateFromSniper(amount, strategyId = 'unknown') {
    try {
      // 🛡️ 輸入驗證
      if (!amount || amount <= 0) {
        throw new Error('分配金額必須大於0');
      }
      
      const pool = this.opportunityPool.sniper;
      
      if (amount > pool.available) {
        logger.warn('狙击池资金不足', {
          需求: amount,
          可用: pool.available,
          尝试跨池借用: true
        });
        
        // 尝试从套利池借用（最多50%）
        return this.borrowFromOtherPool('sniper', amount, strategyId);
      }
      
      // 分配成功
      pool.used += amount;
      pool.available -= amount;
      pool.history.push({
        时间: new Date().toISOString(),
        策略ID: strategyId,
        金额: amount,
        类型: 'allocate',
        余额: pool.available
      });
      
      this.updateUtilization();
      this.saveState(); // ✅ 持久化
      
      logger.info('💰 从狙击池分配', {
        策略: strategyId,
        金额: amount,
        剩余: pool.available,
        占用率: `${(this.stats.utilizationRate * 100).toFixed(1)}%`
      });
      
      return {
        success: true,
        amount,
        from: 'sniper',
        remaining: pool.available
      };
    } catch (error) {
      logger.error('❌ 從狙擊池分配資金失敗', { 
        error: error.message, 
        amount, 
        strategyId 
      });
      return {
        success: false,
        amount: 0,
        error: error.message
      };
    }
  }
  
  // ========== 归还资金到狙击池 ==========
  
  releaseToSniper(amount, profit = 0, strategyId = 'unknown') {
    const pool = this.opportunityPool.sniper;
    
    pool.used -= amount;
    pool.available += amount + profit;  // 盈利归还，增强后续能力！
    
    if (profit > 0) {
      this.stats.profitReinvested += profit;
    }
    
    pool.history.push({
      时间: new Date().toISOString(),
      策略ID: strategyId,
      本金: amount,
      盈利: profit,
      类型: 'release',
      余额: pool.available
    });
    
    this.updateUtilization();
    this.saveState(); // ✅ 持久化
    
    logger.info('💰 归还到狙击池', {
      策略: strategyId,
      本金: amount,
      盈利: profit > 0 ? `+${profit}` : profit,
      剩余: pool.available,
      占用率: `${(this.stats.utilizationRate * 100).toFixed(1)}%`
    });
    
    return true;
  }
  
  // ========== 从套利池分配资金 ==========
  
  allocateFromArbitrage(amount, strategyId = 'unknown') {
    const pool = this.opportunityPool.arbitrage;
    
    if (amount > pool.available) {
      logger.warn('套利池资金不足', {
        需求: amount,
        可用: pool.available,
        尝试跨池借用: true
      });
      
      return this.borrowFromOtherPool('arbitrage', amount, strategyId);
    }
    
    pool.used += amount;
    pool.available -= amount;
    pool.history.push({
      时间: new Date().toISOString(),
      策略ID: strategyId,
      金额: amount,
      类型: 'allocate',
      余额: pool.available
    });
    
    this.updateUtilization();
    this.saveState(); // ✅ 持久化
    
    logger.info('💰 从套利池分配', {
      策略: strategyId,
      金额: amount,
      剩余: pool.available,
      占用率: `${(this.stats.utilizationRate * 100).toFixed(1)}%`
    });
    
    return {
      success: true,
      amount,
      from: 'arbitrage',
      remaining: pool.available
    };
  }
  
  // ========== 归还资金到套利池 ==========
  
  releaseToArbitrage(amount, profit = 0, strategyId = 'unknown') {
    const pool = this.opportunityPool.arbitrage;
    
    pool.used -= amount;
    pool.available += amount + profit;
    
    if (profit > 0) {
      this.stats.profitReinvested += profit;
    }
    
    pool.history.push({
      时间: new Date().toISOString(),
      策略ID: strategyId,
      本金: amount,
      盈利: profit,
      类型: 'release',
      余额: pool.available
    });
    
    this.updateUtilization();
    this.saveState(); // ✅ 持久化
    
    logger.info('💰 归还到套利池', {
      策略: strategyId,
      本金: amount,
      盈利: profit > 0 ? `+${profit}` : profit,
      剩余: pool.available,
      占用率: `${(this.stats.utilizationRate * 100).toFixed(1)}%`
    });
    
    return true;
  }
  
  // ========== 从网格池分配资金 ==========
  
  allocateFromGrid(amount, strategyId = 'unknown') {
    try {
      // 🛡️ 輸入驗證
      if (!amount || amount <= 0) {
        throw new Error('分配金額必須大於0');
      }
      
      if (typeof amount !== 'number' || isNaN(amount)) {
        throw new Error('分配金額必須是有效數字');
      }
      
      const pool = this.opportunityPool.grid;
      
      if (amount > pool.available) {
        logger.warn('网格池资金不足', {
          需求: amount,
          可用: pool.available,
          尝试跨池借用: true
        });
        
        return this.borrowFromOtherPool('grid', amount, strategyId);
      }
      
      pool.used += amount;
      pool.available -= amount;
      pool.history.push({
        时间: new Date().toISOString(),
        策略ID: strategyId,
        金额: amount,
        类型: 'allocate',
        余额: pool.available
      });
      
      this.updateUtilization();
      this.saveState(); // ✅ 持久化
      
      logger.info('💰 从网格池分配', {
        策略: strategyId,
        金额: amount,
        剩余: pool.available,
        占用率: `${(this.stats.utilizationRate * 100).toFixed(1)}%`
    });
    
      return {
        success: true,
        amount,
        from: 'grid',
        remaining: pool.available
      };
    } catch (error) {
      logger.error('❌ 從網格池分配資金失敗', { 
        error: error.message, 
        amount, 
        strategyId 
      });
      return {
        success: false,
        amount: 0,
        error: error.message
      };
    }
  }
  
  // ========== 归还资金到网格池 ==========
  
  releaseToGrid(amount, profit = 0, strategyId = 'unknown') {
    const pool = this.opportunityPool.grid;
    
    pool.used -= amount;
    pool.available += amount + profit;
    
    if (profit > 0) {
      this.stats.profitReinvested += profit;
    }
    
    pool.history.push({
      时间: new Date().toISOString(),
      策略ID: strategyId,
      本金: amount,
      盈利: profit,
      类型: 'release',
      余额: pool.available
    });
    
    this.updateUtilization();
    this.saveState(); // ✅ 持久化
    
    logger.info('💰 归还到网格池', {
      策略: strategyId,
      本金: amount,
      盈利: profit > 0 ? `+${profit}` : profit,
      剩余: pool.available,
      占用率: `${(this.stats.utilizationRate * 100).toFixed(1)}%`
    });
    
    return true;
  }
  
  // ========== 跨池借用机制 ==========
  
  borrowFromOtherPool(requestingPool, amount, strategyId) {
    this.stats.borrowCount++;
    
    // 1. 尝试从其他机会池借用（最多50%）
    if (requestingPool === 'sniper') {
      const arb = this.opportunityPool.arbitrage;
      const canBorrow = Math.min(arb.available * 0.5, amount);
      
      if (canBorrow >= amount) {
        logger.info('🔄 跨池借用成功', {
          从: 'arbitrage',
          到: 'sniper',
          金额: amount,
          策略: strategyId
        });
        
        return this.allocateFromArbitrage(amount, `${strategyId}_borrowed`);
      }
    }
    
    if (requestingPool === 'arbitrage') {
      const snp = this.opportunityPool.sniper;
      const canBorrow = Math.min(snp.available * 0.5, amount);
      
      if (canBorrow >= amount) {
        logger.info('🔄 跨池借用成功', {
          从: 'sniper',
          到: 'arbitrage',
          金额: amount,
          策略: strategyId
        });
        
        return this.allocateFromSniper(amount, `${strategyId}_borrowed`);
      }
    }
    
    // 🆕 添加：Grid 网格策略借贷逻辑
    if (requestingPool === 'grid') {
      // 优先从 Sniper 池借用（因为网格需求大）
      const snp = this.opportunityPool.sniper;
      const canBorrowSniper = Math.min(snp.available * 0.5, amount);
      
      if (canBorrowSniper >= amount) {
        logger.info('🔄 跨池借用成功', {
          从: 'sniper',
          到: 'grid',
          金额: amount,
          策略: strategyId
        });
        
        return this.allocateFromSniper(amount, `${strategyId}_borrowed`);
      }
      
      // 次选从 Arbitrage 池借用
      const arb = this.opportunityPool.arbitrage;
      const canBorrowArb = Math.min(arb.available * 0.5, amount);
      
      if (canBorrowArb >= amount) {
        logger.info('🔄 跨池借用成功', {
          从: 'arbitrage',
          到: 'grid',
          金额: amount,
          策略: strategyId
        });
        
        return this.allocateFromArbitrage(amount, `${strategyId}_borrowed`);
      }
    }
    
    // 2. 尝试从应急池借用（最多30%）
    const emergency = this.emergencyPool;
    const canBorrowFromEmergency = Math.min(
      emergency.available - emergency.minReserve,
      emergency.total * 0.3
    );
    
    if (canBorrowFromEmergency >= amount) {
      return this.allocateFromEmergency(amount, strategyId, '预留池不足，启用应急');
    }
    
    // 3. 借用失败
    logger.error('❌ 资金不足，无法分配', {
      请求池: requestingPool,
      需求: amount,
      可借: canBorrowFromEmergency,
      策略: strategyId
    });
    
    // 🛡️ 尝试从 Sniper 池借用（因为网格需求大，且Sniper可能有闲置）
    if (requestingPool === 'grid') {
       const snp = this.opportunityPool.sniper;
       // 检查Sniper池是否有大量闲置（比如超过 50% 可用）
       if (snp.available > snp.total * 0.5 && snp.available >= amount) {
           logger.warn('🔄 触发深度借用：从 Sniper 借用闲置资金给 Grid', {
               Sniper可用: snp.available,
               需求: amount
           });
           return this.allocateFromSniper(amount, `${strategyId}_deep_borrow`);
       }
    }
    
    return {
      success: false,
      reason: 'insufficient_capital',
      amount: 0
    };
  }
  
  // ========== 从应急池分配（慎用）==========
  
  allocateFromEmergency(amount, strategyId, reason = '极端情况') {
    const pool = this.emergencyPool;
    
    // 检查是否会低于最低储备
    if (pool.available - amount < pool.minReserve) {
      logger.error('❌ 应急池不足，保护储备', {
        需求: amount,
        可用: pool.available,
        最低储备: pool.minReserve
      });
      
      return {
        success: false,
        reason: 'emergency_reserve_protection',
        amount: 0
      };
    }
    
    pool.used += amount;
    pool.available -= amount;
    pool.history.push({
      时间: new Date().toISOString(),
      策略ID: strategyId,
      金额: amount,
      原因: reason,
      类型: 'emergency_allocate',
      余额: pool.available
    });
    
    this.updateUtilization();
    this.saveState(); // ✅ 持久化
    
    logger.warn('⚠️ 启用应急储备', {
      策略: strategyId,
      金额: amount,
      原因: reason,
      剩余: pool.available,
      占用率: `${(this.stats.utilizationRate * 100).toFixed(1)}%`
    });
    
    return {
      success: true,
      amount,
      from: 'emergency',
      remaining: pool.available
    };
  }
  
  // ========== 归还应急池 ==========
  
  releaseToEmergency(amount, profit = 0, strategyId = 'unknown') {
    const pool = this.emergencyPool;
    
    pool.used -= amount;
    pool.available += amount + profit;
    
    pool.history.push({
      时间: new Date().toISOString(),
      策略ID: strategyId,
      本金: amount,
      盈利: profit,
      类型: 'emergency_release',
      余额: pool.available
    });
    
    this.updateUtilization();
    this.saveState(); // ✅ 持久化
    
    logger.info('✅ 归还应急储备', {
      策略: strategyId,
      本金: amount,
      盈利: profit,
      剩余: pool.available
    });
    
    return true;
  }
  
  // ========== 更新资金占用率 ==========
  
  updateUtilization() {
    const allocated = this.allocatedPool.used;
    const sniperUsed = this.opportunityPool.sniper.used;
    const arbUsed = this.opportunityPool.arbitrage.used;
    const gridUsed = this.opportunityPool.grid.used;
    const emergencyUsed = this.emergencyPool.used;
    
    const totalUsed = allocated + sniperUsed + arbUsed + gridUsed + emergencyUsed;
    
    this.stats.utilizationRate = totalUsed / this.totalCapital;
    
    // 检查占用率警告
    if (this.stats.utilizationRate > 0.70) {
      logger.warn('⚠️ 资金占用率较高', {
        占用率: `${(this.stats.utilizationRate * 100).toFixed(1)}%`,
        总占用: totalUsed.toFixed(2),
        总资金: this.totalCapital
      });
    }
    
    return this.stats.utilizationRate;
  }
  
  // ========== 获取状态 ==========
  
  getStatus() {
    const sniper = this.opportunityPool.sniper;
    const arbitrage = this.opportunityPool.arbitrage;
    const grid = this.opportunityPool.grid;
    const emergency = this.emergencyPool;
    
    return {
      总资金: this.totalCapital,
      
      双向持仓: {
        状态: this.allocatedPool.status,
        占用: this.allocatedPool.used,
        多单: this.allocatedPool.long,
        空单: this.allocatedPool.short
      },
      
      预留机会池: {
        总额: this.opportunityPool.total,
        狙击池: {
          总额: sniper.total,
          已用: sniper.used,
          可用: sniper.available,
          使用率: `${((sniper.used / sniper.total) * 100).toFixed(1)}%`
        },
        套利池: {
          总额: arbitrage.total,
          已用: arbitrage.used,
          可用: arbitrage.available,
          使用率: `${((arbitrage.used / arbitrage.total) * 100).toFixed(1)}%`
        },
        网格池: {
          总额: grid.total,
          已用: grid.used,
          可用: grid.available,
          使用率: `${((grid.used / grid.total) * 100).toFixed(1)}%`
        }
      },
      
      应急储备: {
        总额: emergency.total,
        已用: emergency.used,
        可用: emergency.available,
        最低储备: emergency.minReserve,
        使用率: `${((emergency.used / emergency.total) * 100).toFixed(1)}%`
      },
      
      统计: {
        总占用率: `${(this.stats.utilizationRate * 100).toFixed(1)}%`,
        冲突次数: this.stats.conflictCount,
        借用次数: this.stats.borrowCount,
        盈利再投资: this.stats.profitReinvested.toFixed(2),
        运行时长: this.getUptime()
      }
    };
  }
  
  // ========== 获取运行时长 ==========
  
  getUptime() {
    const ms = Date.now() - this.initTime;
    const hours = Math.floor(ms / 3600000);
    const mins = Math.floor((ms % 3600000) / 60000);
    return `${hours}小时${mins}分钟`;
  }
  
  // ========== 导出历史记录 ==========
  
  exportHistory() {
    return {
      狙击池历史: this.opportunityPool.sniper.history,
      套利池历史: this.opportunityPool.arbitrage.history,
      网格池历史: this.opportunityPool.grid.history,
      应急池历史: this.emergencyPool.history
    };
  }
}

module.exports = CapitalPoolManager;
