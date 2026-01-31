// Matrix Strategy V3 - 核心策略引擎
// 包含：Sniper（狙擊）+ CashFlow Grid（現金流網格）
const config = require('../../../config');
const logger = require('../../../utils/logger').strategy;
const TechnicalIndicators = require('./indicators');
const CoinSelector = require('../coin/CoinSelector');
const registry = require('./StrategyPositionRegistry');
const { getTodayString } = require('../../../utils/timezone');
const fs = require('fs');
const path = require('path');
// const PositionManager = require('./PositionManager'); // 🔧 临时禁用持仓管理器

class MatrixStrategyV3 {
  constructor(binanceClient, doctorGuardian, options = {}) {
    this.binance = binanceClient;
    this.doctor = doctorGuardian;
    this.superFuse = options.superFuse || null;
    this.waterline = options.waterline || null;
    this.aiAnalyzer = options.aiAnalyzer || null;
    this.aiDetector = options.aiDetector || null;
    this.aiPreference = null;
    this.aiPreferenceAt = 0;
    this.aiParams = {};
    this.symbol = 'SOL/USDT'; // 🆕 默认币种改为SOL（排除BTC/ETH高价币，约185U）
    this.isRunning = false;
    this.reduceOnlyMode = false;
    this.executeInProgress = false;
    this.maintenanceInProgress = false;
    this.recentlyCancelledOrders = new Map();
    
    // 🔧 临时禁用持仓管理器（待部署）
    // this.positionManager = new PositionManager(binanceClient);
    
    // 多币种模式（由配置决定）
    this.multiCoinMode = Boolean(config.multiCoin?.enabled);
    this.coinSelector = this.multiCoinMode ? new CoinSelector(binanceClient, config, null, options.aiAnalyzer) : null;
    this.coinStates = this.multiCoinMode ? new Map() : null; // symbol -> state
    this.activeCoins = this.multiCoinMode ? [] : [this.symbol];
    this.lastReplenishAt = 0;
    
    // 策略狀態（单币种兼容）
    this.state = {
      currentMode: null, // 'sniper' or 'grid'
      lastSignalTime: 0,
      gridLevels: [],
      activeOrders: []
    };

    // 四輪驅動策略狀態
    this.strategyStatus = {
      sniper: {
        active: false,
        trades: 0,
        pnl: 0,
        lastActive: 0
      },
      grid: {
        active: false,
        levels: 0,
        pnl: 0,
        lastActive: 0
      },
      funding: {
        active: false,
        rate: 0,
        income: 0,
        lastActive: 0
      },
      volatility: {
        active: false,
        index: 0,
        pnl: 0,
        lastActive: 0
      }
    };

    // 性能統計
    this.stats = {
      totalTrades: 0,
      winTrades: 0,
      lossTrades: 0,
      totalProfit: 0,
      drawdown: 0
    };

    this.dataDir = path.join(__dirname, '../../../../data');
    this.sniperQuotaFile = path.join(this.dataDir, 'sniper_quota.json');
    this.retiringStateFile = path.join(this.dataDir, 'retiring_state.json');
    this.sniperDailyLimit = config.multiCoin?.sniperDailyLimit || 3;
    this.retiringExitDays = config.multiCoin?.retiringExitDays || 3;
    this.retiringStepIntervalMs = config.multiCoin?.retiringStepIntervalMs || 4 * 60 * 60 * 1000;
    this.sniperQuota = this.loadJson(this.sniperQuotaFile, { date: this.getDateKey(), count: 0 });
    this.retiringState = this.loadJson(this.retiringStateFile, {});
    this.saveJson(this.sniperQuotaFile, this.sniperQuota);
    this.saveJson(this.retiringStateFile, this.retiringState);
  }

  attachProtections(options = {}) {
    this.superFuse = options.superFuse || this.superFuse;
    this.waterline = options.waterline || this.waterline;
    this.aiAnalyzer = options.aiAnalyzer || this.aiAnalyzer;
    this.aiDetector = options.aiDetector || this.aiDetector;
  }

  getDateKey() {
    return getTodayString();
  }

  loadJson(filePath, fallback) {
    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      if (!fs.existsSync(filePath)) return fallback;
      const raw = fs.readFileSync(filePath, 'utf8');
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (error) {
      logger.error('读取状态文件失败', { filePath, error: error.message });
      return fallback;
    }
  }

  saveJson(filePath, data) {
    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      fs.writeFileSync(filePath, JSON.stringify(data));
      return true;
    } catch (error) {
      logger.error('写入状态文件失败', { filePath, error: error.message });
      return false;
    }
  }

  markRecentlyCancelled(symbol, orderId) {
    if (!symbol || !orderId) return;
    const key = `${symbol}:${orderId}`;
    this.recentlyCancelledOrders.set(key, Date.now());
  }

  wasRecentlyCancelled(symbol, orderId, ttlMs = 10 * 60 * 1000) {
    if (!symbol || !orderId) return false;
    const now = Date.now();
    const key = `${symbol}:${orderId}`;
    const ts = this.recentlyCancelledOrders.get(key);
    if (!ts) return false;
    if (now - ts > ttlMs) {
      this.recentlyCancelledOrders.delete(key);
      return false;
    }
    return true;
  }

  refreshSniperQuota() {
    const today = this.getDateKey();
    if (this.sniperQuota?.date !== today) {
      this.sniperQuota = { date: today, count: 0 };
      this.saveJson(this.sniperQuotaFile, this.sniperQuota);
    }
    return this.sniperQuota;
  }

  isSniperDailyLimitReached() {
    const quota = this.refreshSniperQuota();
    return (quota.count || 0) >= this.sniperDailyLimit;
  }

  recordSniperTrade() {
    const quota = this.refreshSniperQuota();
    quota.count = (quota.count || 0) + 1;
    this.sniperQuota = quota;
    this.saveJson(this.sniperQuotaFile, quota);
    return quota.count;
  }

  ensureRetiringState(symbol) {
    if (!symbol) return null;
    const now = Date.now();
    const current = this.retiringState?.[symbol];
    if (current?.startAt && current?.deadlineAt) {
      return current;
    }
    const deadlineAt = now + this.retiringExitDays * 24 * 60 * 60 * 1000;
    const nextActionAt = now;
    const state = { startAt: now, deadlineAt, nextActionAt };
    this.retiringState = this.retiringState || {};
    this.retiringState[symbol] = state;
    this.saveJson(this.retiringStateFile, this.retiringState);
    return state;
  }

  clearRetiringState(symbol) {
    if (!symbol || !this.retiringState?.[symbol]) return;
    delete this.retiringState[symbol];
    this.saveJson(this.retiringStateFile, this.retiringState);
  }

  applyAIAnalysis(analysis) {
    if (!analysis) return;
    this.aiPreference = analysis.strategy || null;
    this.aiPreferenceAt = Date.now();
    logger.info('🤖 AI建議已更新', {
      strategy: this.aiPreference,
      confidence: analysis.confidence,
      reason: analysis.reason
    });
  }

  updateParameters(params = {}) {
    this.aiParams = { ...this.aiParams, ...params };
  }

  getAdxThreshold() {
    return this.aiParams.adxThreshold || config.strategy.adxThreshold;
  }

  getAIPreference() {
    const oneHour = 3600000;
    if (!this.aiPreference || Date.now() - this.aiPreferenceAt > oneHour) {
      return null;
    }
    return this.aiPreference;
  }

  // ========== 主運行循環 ==========

  async start() {
    if (this.isRunning) {
      logger.warn('策略已在運行中');
      return;
    }

    this.isRunning = true;
    logger.info('🚀 Matrix Strategy V3 啟動', {
      mode: this.multiCoinMode ? '多币种模式' : '单币种模式',
      gridLeverage: (config.riskManagement?.gridLeverage || config.risk?.gridLeverage || 3) + 'x'
    });

    // 🔧 【关键修复1】启动时清理所有旧订单，防止重复
    try {
      logger.warn('🧹 清理所有旧订单...');
      const openOrders = await this.binance.getOpenOrders(this.symbol);
      if (openOrders.length > 0) {
        logger.warn(`发现 ${openOrders.length} 个旧订单，正在清理...`);
        await this.binance.cancelAllOrders(this.symbol);
        logger.info('✅ 所有旧订单已清理');
      } else {
        logger.info('✅ 无旧订单需要清理');
      }
      // 清空内存中的订单记录
      this.state.activeOrders = [];
    } catch (error) {
      logger.error('❌ 清理旧订单失败', { error: error.message });
      throw error; // 如果清理失败，不应该继续启动
    }

    // 🆕 設置杠杆（确保网格策略使用指定杠杆）
    try {
      const leverage = config.riskManagement?.gridLeverage || config.risk?.gridLeverage || 3;
      await this.binance.setLeverage(this.symbol, leverage);
      logger.info('✅ 杠杆设置完成', { symbol: this.symbol, leverage: leverage + 'x' });
    } catch (error) {
      logger.warn('⚠️  杠杆设置失败，使用默认杠杆', { error: error.message });
    }

    // 🆕 多币种模式：初始化选币
    if (this.multiCoinMode) {
      logger.info('初始化多币种选币系统...');
      await this.coinSelector.selectCoins();
      const allocations = await this.coinSelector.allocateCapitalByBalance();
      this.activeCoins = this.coinSelector.getSelectedCoins().map(c => c.symbol);
      if (allocations.length === 0) {
        logger.warn('⚠️  資金不足，暫停多幣種交易');
        this.multiCoinMode = false;
        this.activeCoins = [this.symbol];
        return;
      }
      this.activeCoins.forEach(symbol => {
        if (!this.coinStates.has(symbol)) {
          this.coinStates.set(symbol, {
            currentMode: null,
            lastSignalTime: 0,
            gridLevels: [],
            activeOrders: []
          });
        }
      });
      logger.info('初始选币完成', {
        count: allocations.length,
        coins: allocations.map(a => `${a.symbol}(${a.percentage})`)
      });

      // 每7天更新选币
      this.coinUpdateLoop = setInterval(async () => {
        try {
          if (this.executeInProgress || this.maintenanceInProgress) {
            logger.info('定时更新选币跳过', { reason: 'busy' });
            return;
          }
          logger.info('定时更新选币...');
          const reserveStatus = await this.getReserveSlotStatus();
          if (reserveStatus.locked) {
            logger.info('选币暂停', { reason: reserveStatus.reason });
            return;
          }
          await this.coinSelector.forceUpdate();

          // 更新 activeCoins 列表
          // 注意：实际的执行列表是在 executeMultiCoin 中动态合并的（包含持仓币种）
          // 这里更新是为了保持状态同步
          this.activeCoins = this.coinSelector.getSelectedCoins().map(c => c.symbol);
          
          // 确保新选中的币种有状态记录
          this.activeCoins.forEach(symbol => {
            if (!this.coinStates.has(symbol)) {
              this.coinStates.set(symbol, {
                currentMode: null,
                lastSignalTime: 0,
                gridLevels: [],
                activeOrders: []
              });
            }
          });

          logger.info('选币更新完成', {
            activeCoins: this.activeCoins
          });

          await this.reconcileOrdersAndState();
        } catch (error) {
          logger.error('选币更新失败', { error: error.message });
        }
      }, config.multiCoin?.updateInterval || 604800000); // 7天

    }

    const maintenanceInterval = config.multiCoin?.orderMaintenanceInterval || 300000;
    this.orderMaintenanceLoop = setInterval(async () => {
      try {
        await this.runOrderMaintenanceCycle();
      } catch (error) {
        logger.error('订单维护失败', { error: error.message });
      }
    }, maintenanceInterval);

    // 主循環（每分鐘執行一次）
    this.mainLoop = setInterval(async () => {
      try {
        await this.execute();
      } catch (error) {
        logger.error('策略執行錯誤', { error: error.message });
      }
    }, 60000); // 60秒

    // 立即執行一次
    await this.reconcileOrdersAndState();
    await this.execute();
  }

  async stop() {
    this.isRunning = false;
    if (this.mainLoop) {
      clearInterval(this.mainLoop);
    }
    if (this.coinUpdateLoop) {
      clearInterval(this.coinUpdateLoop);
    }
    if (this.orderMaintenanceLoop) {
      clearInterval(this.orderMaintenanceLoop);
    }
    const deadline = Date.now() + 30000;
    while ((this.executeInProgress || this.maintenanceInProgress) && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    logger.info('⏸️  Matrix Strategy V3 已停止');
  }

  // ========== 策略執行核心 ==========

  async execute() {
    if (this.executeInProgress) {
      return;
    }
    if (this.maintenanceInProgress) {
      return;
    }
    this.executeInProgress = true;
    try {
      // 🆕 多币种模式：循环执行所有选中的币种
      if (this.multiCoinMode) {
        await this.executeMultiCoin();
        return;
      }

      // 单币种模式（原有逻辑）
      await this.executeSingleCoin(this.symbol);
    } catch (error) {
      logger.error('策略執行錯誤', { error: error.message, stack: error.stack });
    } finally {
      this.executeInProgress = false;
    }
  }

  // 🆕 多币种执行
  async executeMultiCoin() {
    try {
      // 1. 全局风控检查
      const careLevel = await this.doctor.getCareLevel();
      if (careLevel === 'RED') {
        logger.warn('⛔ Care Level 為 RED，策略凍結');
        return;
      }

      // 2. 检查总持仓数量
      const allPositions = await this.binance.getPositions();
      const maxPositions = config.multiCoin?.maxCoins || config.riskManagement?.maxTotalPositions || 3; // 多币种模式限制
      
      // 🛡️ 修复：不要在这里直接 return，否则会阻止现有持仓的管理
      // 逻辑移到 executeSingleCoin 中判断是否允许“新开仓”
      if (allPositions.length >= maxPositions) {
        logger.info('⚠️  總倉位已達上限，僅允許管理現有持倉', {
          current: allPositions.length,
          max: maxPositions
        });
      }

      // 3. 获取选中的币种
      let selectedCoins = this.coinSelector.getSelectedCoins() || [];
      const positionSymbolsSet = new Set(allPositions.map(p => p.symbol).filter(Boolean));
      const maxCoins = config.multiCoin?.maxCoins || 4;
      const extraSlots = Math.max(0, maxCoins - positionSymbolsSet.size);

      const retiringPosSymbols = new Set(
        Object.keys(this.retiringState || {}).filter(s => positionSymbolsSet.has(s))
      );
      const activePosSymbols = Array.from(positionSymbolsSet).filter(s => !retiringPosSymbols.has(s));

      const selectedNoPosActive = selectedCoins.filter(c => c?.symbol && !c.isRetiring && !positionSymbolsSet.has(c.symbol));
      const keptNoPos = selectedNoPosActive.slice(0, extraSlots);
      const dropped = selectedNoPosActive.slice(extraSlots);
      for (const coin of dropped) {
        try {
          await this.binance.cancelAllOrders(coin.symbol);
        } catch (error) {
          logger.error('收缩活跃币种撤单失败', { symbol: coin.symbol, error: error.message });
        }
        const coinState = this.getCoinState(coin.symbol);
        coinState.activeOrders = [];
        this.updateCoinState(coin.symbol, coinState);
        this.coinStates?.delete(coin.symbol);
      }

      const keptPos = activePosSymbols.map(symbol => {
        const existing = selectedCoins.find(c => c?.symbol === symbol) || { symbol };
        return { ...existing, symbol, isRetiring: false, isOrphan: false };
      });
      const retiringAdd = Array.from(retiringPosSymbols).map(symbol => ({ symbol, isRetiring: true, isOrphan: true, score: 0, price: 0 }));
      this.coinSelector.setSelectedCoins([...keptPos, ...keptNoPos, ...retiringAdd]);
      selectedCoins = this.coinSelector.getSelectedCoins() || [];
      if (dropped.length > 0 || retiringAdd.length > 0) {
        logger.warn('活跃币种已收缩以满足3+1方针', { positionCoins: positionSymbolsSet.size, extraSlots, kept: [...keptPos, ...keptNoPos].map(c => c.symbol), retiring: retiringAdd.map(c => c.symbol) });
      }

      if (typeof this.coinSelector.ensureMinActiveCoins === 'function') {
        await this.coinSelector.ensureMinActiveCoins();
        selectedCoins = this.coinSelector.getSelectedCoins() || [];
      }
      
      // 🛡️ 【关键修复】确保包含所有已有持仓的币种（防止孤儿持仓）
      const existingSymbols = allPositions.map(p => p.symbol);
      const combinedSymbols = new Set([...selectedCoins.map(c => c.symbol), ...existingSymbols]);
      
      // 重新构建要执行的币种列表（优先使用 selectedCoins 的分配信息，没有则默认）
      const finalCoins = Array.from(combinedSymbols).map(symbol => {
        const selected = selectedCoins.find(c => c.symbol === symbol);
        return {
          symbol: symbol,
          // 如果不在选中列表中，给予默认权重或最小分配
          allocation: selected ? null : 0 // null 会触发后续重新计算
        };
      });

      // 4. 为每个币种独立执行策略
      // ✅ 获取所有需要分配资金的币种（选中的 + 孤儿）
      const activeSymbols = finalCoins.map(c => c.symbol);
      const allocations = await this.coinSelector.allocateCapitalByBalance(activeSymbols);

      const reserveStatus = await this.getReserveSlotStatus(allPositions);

      if (!reserveStatus.locked) {
        const targetCoins = config.multiCoin?.targetCoins || 3;
        const selectedObjects = this.coinSelector.getSelectedCoins() || [];
        const activeSelected = selectedObjects.filter(c => c && c.symbol && !c.isRetiring);
        const now = Date.now();
        const cooldownMs = 30 * 60 * 1000;
        if (activeSelected.length < targetCoins && now - (this.lastReplenishAt || 0) > cooldownMs) {
          this.lastReplenishAt = now;
          await this.coinSelector.forceUpdate();
          this.activeCoins = (this.coinSelector.getSelectedCoins() || []).filter(c => c && c.symbol && !c.isRetiring).map(c => c.symbol);
          this.activeCoins.forEach(symbol => {
            if (!this.coinStates.has(symbol)) {
              this.coinStates.set(symbol, {
                currentMode: null,
                lastSignalTime: 0,
                gridLevels: [],
                activeOrders: []
              });
            }
          });
          await this.reconcileOrdersAndState();
        }
      }

      logger.info('執行多币种策略', {
        totalCoins: finalCoins.length,
        selected: selectedCoins.length,
        orphans: existingSymbols.filter(s => !selectedCoins.find(c => c.symbol === s)),
        currentPositions: allPositions.length,
        maxPositions,
        reserveLocked: reserveStatus.locked
      });

      for (const coin of finalCoins) {
        try {
          // 获取分配给该币种的资金和状态
          const allocationData = allocations.find(a => a.symbol === coin.symbol);
          const allocation = allocationData?.allocation || 0;
          const isRetiring = allocationData?.isRetiring || false;
          
          // ⚠️ 如果分配资金为0且不是退役状态（异常），跳过
          // 如果是退役状态 (isRetiring=true)，必须执行以管理平仓/减仓
          if (allocation < 10 && !isRetiring) {
             logger.warn('⚠️ 资金分配过低且非退役币种，跳过执行', { symbol: coin.symbol, allocation });
             continue;
          }

          await this.executeSingleCoin(coin.symbol, allocation, isRetiring, reserveStatus);
          
          // API限流：币种之间延迟
          await new Promise(resolve => setTimeout(resolve, 500));
        } catch (error) {
          logger.error('币种策略执行失败', {
            symbol: coin.symbol,
            error: error.message
          });
        }
      }

      await this.finalizeRetiringCoins(allPositions);
    } catch (error) {
      logger.error('多币种执行失败', { error: error.message });
    }
  }

  // 🆕 单币种执行（重构后的方法）
  async executeSingleCoin(symbol, allocatedCapital = null, isRetiring = false, reserveStatus = null) {
    try {
      // 1. 檢查風控狀態
      const careLevel = await this.doctor.getCareLevel();
      if (careLevel === 'RED') {
        return; // 已在上层检查，这里是双保险
      }

      // 🆕 处理退役/减仓模式
      if (isRetiring) {
        logger.info('🔄 币种处于退役/过渡状态', { symbol, allocatedCapital });
        await this.applyRetiringExitPlan(symbol);
        await this.checkStopLoss();
        return;
      }

      // 1.1 檢查超級熔斷
      // 🟢 修复：使用 tradingBlocked 标志，而不是 currentLevel > 0 (Level 1 只是警告)
      const fuseStatus = this.superFuse?.getStatus();
      if (fuseStatus && fuseStatus.tradingBlocked) {
        logger.warn('⛔ 超級熔斷已觸發 (交易封锁)，停止交易', { symbol, level: fuseStatus.currentLevel });
        return;
      }

      // 1.2 檢查資金水位線
      if (this.waterline?.getStatus()?.isBlocked) {
        logger.warn('⚠️  水位線保護觸發，暫停開倉', { symbol });
        this.reduceOnlyMode = true;
        await this.reducePositionsOnly();
        return;
      }

      if (careLevel === 'ORANGE' || this.reduceOnlyMode) {
        logger.warn('⚠️  僅減倉模式', { symbol });
        await this.reducePositionsOnly();
        return;
      }

      // ✅ 获取或初始化该币种的状态
      let coinState = this.getCoinState(symbol);

      // ✅ 检查该币种是否已有持仓（防止对冲）
      const allPositions = await this.binance.getPositions();
      const coinPosition = allPositions.find(p => p.symbol === symbol);
      
      if (coinPosition) {
        // 🛡️ 【关键修复】接管孤儿持仓
        // 如果有持仓但没有活跃挂单，强制进入 Grid 模式进行管理
        if (coinState.activeOrders.length === 0) {
          logger.info('🔍 发现无挂单的持仓，尝试接管...', {
            symbol,
            size: coinPosition.contracts,
            pnl: coinPosition.unrealizedPnl
          });
          
          // 强制设置为 Grid 模式，继续向下执行
          coinState.currentMode = 'grid';
          // 不要 return，让其执行下方的 Grid 逻辑
        } else {
          // 如果已有挂单，继续向下执行以进行监控和维护
          logger.debug('币种已有持仓且有挂单，继续执行策略检查', {
            symbol,
            side: coinPosition.side,
            orders: coinState.activeOrders.length
          });
        }
      }

      // ✅ 检查总持仓数量限制
      // 🛡️ 修复：只有在“新开仓”时才检查数量限制。如果已有持仓（coinPosition存在），允许继续执行以管理持仓。
      const maxPositions = this.multiCoinMode ? (config.multiCoin?.maxCoins || 3) : 2;
      if (!coinPosition && allPositions.length >= maxPositions) {
        logger.debug('仓位已满，跳过新开仓', {
          current: allPositions.length,
          max: maxPositions
        });
        return; // 已达上限且无持仓，跳过
      }

      // 2. 獲取市場數據
      const klines = await this.binance.getKlines(symbol, '1h', 100);
      
      // ✅ 增强防御：确保 K 线数据有效
      if (!klines || klines.length < 50) {
        logger.warn('⚠️ K线数据不足，跳过本次分析', { 
          symbol, 
          count: klines ? klines.length : 0 
        });
        return;
      }

      const marketState = TechnicalIndicators.analyzeMarketState(klines);
      
      // ✅ 增强防御：确保指标计算成功
      if (!marketState || !marketState.indicators) {
        logger.warn('⚠️ 指标分析失败，跳过', { symbol });
        return;
      }

      const fundingRate = await this.binance.getFundingRate(symbol);

      logger.info('市場狀態', {
        symbol,
        trend: marketState.trend,
        adx: marketState.indicators.adx,
        rsi: marketState.indicators.rsi,
        fundingRate: (fundingRate.rate * 100).toFixed(4) + '%'
      });

      // 3. 決策：選擇策略（Sniper 和 Grid 互斥）
      const adx = parseFloat(marketState.indicators.adx);
      const adxThreshold = this.getAdxThreshold();
      const aiPreference = this.getAIPreference();
      const priceSignal = this.detectSharpPriceMove(klines, marketState);
      
      // 保存上一個模式
      const previousMode = coinState.currentMode;

      // 🛡️ 安全检查：
      // 1. 如果持仓已达4个（物理上限），强制禁止Sniper
      // 2. 🟢 修复：如果是退役币 (isRetiring)，强制禁止Sniper
      // 3. 🆕 双重检查：API持仓数 OR 逻辑持仓数（活跃+退役）
      // 防止 API 漏报导致 Sniper 偷跑
      const maxAllowedPositions = config.multiCoin?.maxCoins || 4;
      
      // 逻辑持仓数估计：当前活跃币种 + 潜在的退役币（Active列表外但有持仓）
      // 这是一个估算，主要依靠 allPositions，但如果 CoinSelector 报告了更多“选中”的币，也要警惕
      const activeCoinCount = this.activeCoins ? this.activeCoins.length : 1;
      
      const positionLimitReached = 
        allPositions.length >= maxAllowedPositions || 
        (this.multiCoinMode && activeCoinCount >= maxAllowedPositions); // 虽然 active 通常是3，但作为双保险

      const effectiveReserveStatus = reserveStatus || await this.getReserveSlotStatus(allPositions);
      const sniperGloballyBlocked = effectiveReserveStatus.locked;

      if (positionLimitReached && !coinPosition) {
          // 如果显示已满，且当前币没有持仓，严禁开新仓 (Sniper)
          // (Grid 在上方 executeSingleCoin 入口处已有检查，这里主要防 Sniper)
      }
      
      // Sniper 策略判斷（優先級最高）
      const aiPrefersSniper = aiPreference === 'sniper' && adx >= adxThreshold * 0.8 && priceSignal;
      const aiPrefersGrid = aiPreference === 'grid' && adx <= adxThreshold * 1.2;

      // 🟢 修复：增加 !isRetiring 条件
      const sniperQuotaBlocked = this.isSniperDailyLimitReached();
      if (!positionLimitReached && !sniperGloballyBlocked && !sniperQuotaBlocked && ((adx >= adxThreshold && priceSignal && careLevel === 'GREEN' && aiPreference !== 'grid') || aiPrefersSniper)) {
        // 🔧 临时移除安全检查（待部署 PositionManager）
        // const sniperDirection = priceSignal.includes('DROP') ? 'long' : 'short';
        // const switchCheck = await this.positionManager.canSwitchStrategy(...);
        
        logger.info('检测到Sniper信号，准备切换策略', {
          symbol,
          previousMode,
          priceSignal,
          aiPreference
        });

        // ✅ 如果從 Grid 切換到 Sniper，撤銷該币种的網格訂單
        if (previousMode === 'grid') {
          logger.warn('⚠️  檢測到強趨勢，從 Grid 切換到 Sniper', { symbol });
          await this.cancelAllGridOrders(symbol);
        }

        // 🆕 更新币种状态
        coinState.currentMode = 'sniper';
        this.updateCoinState(symbol, coinState);
        
        // 更新全局状态（兼容性）
        if (!this.multiCoinMode || symbol === this.symbol) {
          this.state.currentMode = 'sniper';
        }
        
        this.strategyStatus.sniper.active = true;
        this.strategyStatus.grid.active = false;
        this.strategyStatus.sniper.lastActive = Date.now();
        
        const sniperCapital = this.getReserveCapital();
        await this.runSniperEngine(marketState, priceSignal, symbol, sniperCapital);
      }
      // Grid 策略（基礎策略，橫盤市場運行）
      else {
        // 🔧 临时移除安全检查（待部署 PositionManager）
        logger.info('执行Grid策略', { symbol, previousMode, aiPreference });

        // ✅ 如果從 Sniper 切換回 Grid，記錄日誌
        if (previousMode === 'sniper' && this.strategyStatus.sniper.active) {
          logger.info('📊 趨勢減弱，從 Sniper 切換回 Grid 模式', { symbol });
        }

        // 🆕 更新币种状态
        coinState.currentMode = 'grid';
        this.updateCoinState(symbol, coinState);
        
        // 更新全局状态（兼容性）
        if (!this.multiCoinMode || symbol === this.symbol) {
          this.state.currentMode = 'grid';
        }
        
        this.strategyStatus.grid.active = true;
        this.strategyStatus.sniper.active = false;
        this.strategyStatus.grid.lastActive = Date.now();
        
        await this.runCashFlowGrid(marketState, fundingRate, symbol, allocatedCapital);
      }
      
      // Funding Rate 套利策略
      if (Math.abs(fundingRate.rate) > 0.0005) { // 費率 > 0.05%
        this.strategyStatus.funding.active = true;
        this.strategyStatus.funding.rate = fundingRate.rate;
        this.strategyStatus.funding.lastActive = Date.now();
      }
      
      // Volatility 套利策略（檢查波動率）
      const volatility = this.calculateVolatility(klines);
      if (volatility > 25) { // 波動率 > 25%
        this.strategyStatus.volatility.active = true;
        this.strategyStatus.volatility.index = volatility;
        this.strategyStatus.volatility.lastActive = Date.now();
      }

      // 4. 檢查止損
      await this.checkStopLoss();

      // 5. ✅ 檢查止盈（新增）
      await this.checkTakeProfit(symbol);

    } catch (error) {
      logger.error('策略執行失敗', { error: error.message });
    }
  }

  getReserveCapital() {
    return config.multiCoin?.reserveCapital || config.multiCoin?.minCapitalPerCoin || 500;
  }

  async getReserveSlotStatus(allPositions = null) {
    try {
      const targetCoins = config.multiCoin?.targetCoins || 3;
      const positions = Array.isArray(allPositions) ? allPositions : await this.binance.getPositions();
      const positionCount = positions.length;
      if (positionCount > targetCoins) {
        return { locked: true, reason: 'positions_exceed_target' };
      }

      const retiringSymbols = new Set(
        (this.coinSelector.getSelectedCoins() || [])
          .filter(c => c && c.isRetiring && c.symbol)
          .map(c => c.symbol)
      );
      if (retiringSymbols.size === 0) {
        return { locked: false, reason: 'no_retiring' };
      }

      for (const symbol of retiringSymbols) {
        this.ensureRetiringState(symbol);
        const pos = positions.find(p => p.symbol === symbol);
        if (pos && Math.abs(Number(pos.contracts) || 0) > 0) {
          return { locked: true, reason: 'retiring_position' };
        }
        const openOrders = await this.binance.getOpenOrders(symbol);
        if (openOrders.length > 0) {
          return { locked: true, reason: 'retiring_orders' };
        }
      }

      return { locked: false, reason: 'retiring_cleared' };
    } catch (error) {
      logger.error('获取Reserve状态失败', { error: error.message });
      return { locked: true, reason: 'error' };
    }
  }

  async finalizeRetiringCoins(allPositions = null) {
    try {
      if (!this.multiCoinMode) return;

      const positions = Array.isArray(allPositions) ? allPositions : await this.binance.getPositions();
      const selected = this.coinSelector.getSelectedCoins() || [];
      const retiring = selected.filter(c => c && c.isRetiring && c.symbol);
      if (retiring.length === 0) return;

      const remaining = [];
      for (const coin of selected) {
        if (!coin?.symbol || !coin.isRetiring) {
          remaining.push(coin);
          continue;
        }
        const pos = positions.find(p => p.symbol === coin.symbol);
        const openOrders = await this.binance.getOpenOrders(coin.symbol);
        const hasPos = pos && Math.abs(Number(pos.contracts) || 0) > 0;
        const hasOrders = openOrders.length > 0;
        if (hasPos || hasOrders) {
          remaining.push(coin);
        } else {
          this.coinStates?.delete(coin.symbol);
          this.clearRetiringState(coin.symbol);
        }
      }

      if (remaining.length !== selected.length) {
        this.coinSelector.setSelectedCoins(remaining);
      }
    } catch (error) {
      logger.error('退役币清理失败', { error: error.message });
    }
  }

  // ========== Sniper 狙擊模式 ==========

  async runSniperEngine(marketState, priceSignal, symbol = null, allocatedCapital = null) {
    // 🆕 支持多币种：使用传入的symbol或默认symbol
    const targetSymbol = symbol || this.symbol;
    const coinState = this.multiCoinMode ? this.getCoinState(targetSymbol) : this.state;
    
    try {
      logger.info('🎯 執行 Sniper 模式', { symbol: targetSymbol });

      if (this.isSniperDailyLimitReached()) {
        logger.warn('⚠️  狙击已达每日上限，跳过', {
          limit: this.sniperDailyLimit,
          used: this.sniperQuota?.count || 0
        });
        return;
      }

      // 防止頻繁信號
      const now = Date.now();
      if (now - (coinState.lastSignalTime || 0) < 300000) { // 5分鐘冷卻
        logger.info('冷卻期中，跳過信號');
        return;
      }

      // ✅ 新增：檢查 Matrix 虛擬倉位（避免重複開倉）
      const matrixContracts = registry.getPosition('matrix', targetSymbol);
      if (Math.abs(matrixContracts) > 0) {
        logger.warn('⚠️  Matrix 已有持倉，跳過 Sniper 信號', {
          symbol: targetSymbol,
          contracts: matrixContracts
        });
        return;
      }

      // ✅ 判斷方向（根據價格信號）
      let side = null;
      if (priceSignal === 'SHARP_DROP' || priceSignal === 'EXTREME_DROP') {
        side = 'buy';   // 暴跌做多
      } else if (priceSignal === 'SHARP_RISE') {
        side = 'sell';  // 暴漲做空
      }

      if (!side) {
        logger.info('無有效 Sniper 信號');
        return;
      }

      coinState.currentMode = 'sniper';
      this.updateCoinState(targetSymbol, coinState);
      if (!this.multiCoinMode || targetSymbol === this.symbol) {
        this.state.currentMode = 'sniper';
      }

      // 計算倉位大小
      const orderSize = await this.calculateOrderSize('sniper', targetSymbol, allocatedCapital);
      const currentPrice = await this.binance.getPrice(targetSymbol); // ✅ 使用 targetSymbol

      // 檢查最小下單額
      if (orderSize * currentPrice < config.risk.minOrderSize) {
        logger.warn('訂單金額不足最小值', {
          orderValue: orderSize * currentPrice,
          minRequired: config.risk.minOrderSize
        });
        return;
      }

      // 執行市價單
      const equity = await this.binance.getEquity();
      logger.info('🔥 Sniper 信號觸發，準備下單', {
        side,
        size: orderSize,
        price: currentPrice,
        orderValue: (orderSize * currentPrice).toFixed(2) + ' USDT',
        signal: priceSignal,  // ✅ 改為 priceSignal
        accountEquity: equity.equity.toFixed(2) + ' USDT',
        trend: marketState.trend,
        adx: marketState.indicators.adx,
        rsi: marketState.indicators.rsi
      });

      if (this.isSniperDailyLimitReached()) {
        logger.warn('⚠️  狙击已达每日上限（下单前复核），跳过', {
          limit: this.sniperDailyLimit,
          used: this.sniperQuota?.count || 0
        });
        return;
      }

      const order = await this.binance.marketOrder(targetSymbol, side, orderSize, { strategy: 'Matrix:Sniper' });
      
      // 🆕 更新持倉註冊器
      const amountSigned = side === 'buy' ? orderSize : -orderSize;
      registry.recordTrade('matrix', targetSymbol, amountSigned);

      const used = this.recordSniperTrade();
      
      const filledPrice = Number(order?.average || order?.price || currentPrice) || currentPrice;
      coinState.lastSignalTime = now;
      coinState.sniperEntryPrice = filledPrice;
      this.updateCoinState(targetSymbol, coinState);

      if (!this.multiCoinMode || targetSymbol === this.symbol) {
        this.state.lastSignalTime = now;
      }
      this.stats.totalTrades++;
      this.strategyStatus.sniper.trades++;

      logger.info('✅ Sniper 下單成功', { 
        orderId: order.id,
        symbol: targetSymbol,
        side,
        size: orderSize,
        filledPrice,
        dailyUsed: used,
        dailyLimit: this.sniperDailyLimit
      });

    } catch (error) {
      logger.error('❌ Sniper 執行失敗', { error: error.message });
    }
  }

  // ========== CashFlow Grid 網格模式 ==========

  async runCashFlowGrid(marketState, fundingRate, symbol = null, allocatedCapital = null) {
    // 🆕 支持多币种：使用传入的symbol或默认symbol
    const targetSymbol = symbol || this.symbol;
    const coinState = this.multiCoinMode ? this.getCoinState(targetSymbol) : this.state;
    
    try {
      // 🔧 【关键修复5】如果Grid已经激活且有订单，跳过重复创建
      if (coinState.currentMode === 'grid' && coinState.activeOrders.length > 0) {
        logger.debug('✅ Grid已激活，跳过重复创建', {
          symbol: targetSymbol,
          activeOrders: coinState.activeOrders.length
        });
        // 只监控现有订单
        await this.monitorGridOrders(targetSymbol);
        return;
      }

      logger.info('📊 執行 Grid 模式', { symbol: targetSymbol });

      const currentPrice = await this.binance.getPrice(targetSymbol);
      const atr = parseFloat(marketState.indicators.atr);
      const equity = await this.binance.getEquity();

      // 手續費（Binance USDT永續：Maker 0.02%, Taker 0.04%）
      const makerFee = 0.0002;
      const takerFee = 0.0004;

      // 計算網格層數（根據波動率動態調整）
      const volatility = parseFloat(marketState.indicators.volatility.replace('%', '')) / 100;
      // 🛡️ 限制 volatility 影响系数，避免负数（高波动率时使用最小层数）
      const volFactor = Math.max(0, 1 - volatility);
      const dynamicLayers = Math.floor(
        config.strategy.grid.minLayers + 
        (config.strategy.grid.maxLayers - config.strategy.grid.minLayers) * volFactor
      );
      
      // 🆕 使用杠杆优化资金使用
      const leverage = config.riskManagement?.gridLeverage || config.risk?.gridLeverage || 3; // 默认3倍杠杆
      const minBTCAmount = 0.001; // Binance最小精度
      const minOrderNotionalUSDT = 110; // Binance要求≥100 USDT，加10安全余量
      
      // ✅ 确定可用资金基数（优先使用分配资金，否则使用总权益的40%作为兜底）
      // 🟢 修复：如果 allocatedCapital 明确为 0（退役币），则严格为 0，不使用兜底
      let availableCapital;
      if (allocatedCapital !== null && allocatedCapital !== undefined) {
        availableCapital = allocatedCapital;
      } else {
        // 仅在单币种模式或未分配时兜底
        availableCapital = equity.equity * 0.4;
      }
      
      // 如果可用资金太少（例如退役币为0），直接跳过开仓计算
      if (availableCapital < minOrderNotionalUSDT) {
         logger.info('⚠️ 可用资金不足以开启新网格 (可能是退役币)', { 
           symbol: targetSymbol, 
           available: availableCapital,
           minRequired: minOrderNotionalUSDT
         });
         // 仍然执行监控，以防有残留订单
         await this.monitorGridOrders(targetSymbol);
         return;
      }

      // 杠杆下的保证金需求：订单金额 = 保证金 × 杠杆
      const minMarginPerLayer = minOrderNotionalUSDT / leverage; // 每层实际占用保证金
      const maxAffordableLayers = Math.floor(
        availableCapital / (minMarginPerLayer * 2) // 资金，每层2个订单（买+卖）
      );
      
      logger.debug('杠杆资金计算', {
        leverage: leverage + 'x',
        allocated: availableCapital.toFixed(2) + ' USDT',
        minOrderNotional: minOrderNotionalUSDT + ' USDT',
        minMarginPerOrder: minMarginPerLayer.toFixed(2) + ' USDT',
        maxLayers: maxAffordableLayers
      });
      
      const layers = Math.min(dynamicLayers, maxAffordableLayers);
      
      logger.info('網格層數計算', {
        dynamicLayers,
        maxAffordableLayers,
        finalLayers: layers,
        reason: layers === maxAffordableLayers ? '資金限制' : '波動率調整'
      });

      // 計算網格間距（根據 ATR）
      let gridSpacing = Math.max(
        config.strategy.grid.spacingMin,
        Math.min(config.strategy.grid.spacingMax, atr / currentPrice)
      );

      // ✅ 確保網格間距 > 2倍手續費（確保有利潤）
      const minProfitableSpacing = (makerFee + takerFee) * 2.5; // 2.5倍安全邊際
      if (gridSpacing < minProfitableSpacing) {
        gridSpacing = minProfitableSpacing;
        logger.warn('⚠️  網格間距過小，已調整為最小可盈利間距', {
          original: (gridSpacing * 100).toFixed(3) + '%',
          adjusted: (minProfitableSpacing * 100).toFixed(3) + '%'
        });
      }

      logger.info('網格參數', {
        layers,
        spacing: (gridSpacing * 100).toFixed(2) + '%',
        fundingRate: (fundingRate.rate * 100).toFixed(4) + '%',
        minProfitPerGrid: ((gridSpacing - makerFee - takerFee) * 100).toFixed(3) + '%'
      });

      // Skew 調整（根據 Funding Rate）
      // 🔧 v2.0.17 - 修复Skew过大导致价格越界Bug
      // 原值 0.2 (20%) 改为 0.002 (0.2%)
      let skew = 0;
      if (Math.abs(fundingRate.rate) > 0.0005) {
        skew = fundingRate.rate > 0 ? -0.002 : 0.002; // 正費率偏空，負費率偏多
      }

      // ✅ 使用杠杆计算订单大小
      // 核心逻辑：保证金 × 杠杆 = 订单金额（notional）
      // 如果有分配资金，每层使用分配资金的一定比例
      // 假设我们要支持 maxAffordableLayers 层，那么每层分到的资金是 availableCapital / maxAffordableLayers / 2
      // 但为了保证最小订单，我们取较大值
      
      const safeLayers = Math.max(layers, 3); // 至少假设3层来计算资金分布，避免过度集中
      const marginPerOrder = Math.max(
         minMarginPerLayer, // 最小要求
         availableCapital / (safeLayers * 2.5) // 动态分配，留有余地
      );
      
      // 订单金额（notional）= 保证金 × 杠杆
      const orderNotional = marginPerOrder * leverage;
      
      // ✅ Binance要求：订单金额（notional）≥ 100 USDT
      // 确保杠杆后的订单金额满足要求（使用上面已定义的 minOrderNotionalUSDT）
      const minMarginRequired = minOrderNotionalUSDT / leverage; // 反推所需保证金
      
      // 最终保证金：取较大值
      const finalMargin = Math.max(
        marginPerOrder,
        minMarginRequired,
        config.risk.minOrderSize || 2 // 降低最小保证金限制
      );
      
      // ✅ 最终订单金额（notional）- 确保≥15 USDT
      const finalOrderNotional = Math.max(finalMargin * leverage, minOrderNotionalUSDT);
      
      // ✅ 订单数量 = 订单金额 / 当前价格（自动适配不同币种）
      let adjustedOrderSize = finalOrderNotional / currentPrice;
      
      // ✅ 最终验证：确保金额≥15 USDT（防御性编程）
      let finalOrderNotionalAdjusted = adjustedOrderSize * currentPrice;
      if (finalOrderNotionalAdjusted < minOrderNotionalUSDT) {
        logger.warn('⚠️  订单金额略小于要求，强制调整', {
          calculated: finalOrderNotionalAdjusted.toFixed(2),
          required: minOrderNotionalUSDT
        });
        // 强制调整到最小要求 + 2% 安全余量
        adjustedOrderSize = (minOrderNotionalUSDT * 1.02) / currentPrice;
        finalOrderNotionalAdjusted = adjustedOrderSize * currentPrice;
      }

      logger.info('網格訂單配置', {
        leverage: leverage + 'x',
        perOrderNotional: finalOrderNotionalAdjusted.toFixed(2) + ' USDT',
        perOrderMargin: (finalOrderNotionalAdjusted / leverage).toFixed(2) + ' USDT',
        perOrderBTC: adjustedOrderSize.toFixed(4) + ' BTC',
        totalGrids: layers * 2,
        totalMarginUsed: (finalOrderNotionalAdjusted / leverage * layers * 2).toFixed(2) + ' USDT',
        totalNotional: (finalOrderNotionalAdjusted * layers * 2).toFixed(2) + ' USDT',
        capitalUtilization: ((finalOrderNotionalAdjusted / leverage * layers * 2 / equity.equity) * 100).toFixed(1) + '%'
      });

      // 生成網格價格
      const gridLevels = [];
      
      logger.info('🔧 [DEBUG] 開始生成網格價格', {
        symbol: targetSymbol,
        currentPrice: currentPrice.toFixed(6),
        gridSpacing: (gridSpacing * 100).toFixed(3) + '%',
        skew: skew.toFixed(3),
        layers,
        adjustedOrderSize: adjustedOrderSize.toFixed(6)
      });
      
      for (let i = -layers; i <= layers; i++) {
        if (i === 0) continue;
        const rawPrice = currentPrice * (1 + i * gridSpacing + skew);
        
        // 🔧 v2.0.16 - 緊急修復ASTER：使用精度方法格式化價格和數量
        // 🛡️ 修复：确保精度方法存在，否则使用兜底方案
        const formattedPrice = this.binance.priceToPrecision ? 
          this.binance.priceToPrecision(targetSymbol, rawPrice) : 
          parseFloat(rawPrice.toFixed(4));
        const formattedSize = this.binance.amountToPrecision ? 
          this.binance.amountToPrecision(targetSymbol, adjustedOrderSize) : 
          parseFloat(adjustedOrderSize.toFixed(3));
        
        logger.debug('🔧 [DEBUG] 網格價格計算', {
          symbol: targetSymbol,
          layer: i,
          rawPrice: rawPrice.toFixed(6),
          formattedPrice: formattedPrice.toFixed(6),
          rawSize: adjustedOrderSize.toFixed(6),
          formattedSize: formattedSize.toFixed(6)
        });
        
        gridLevels.push({
          price: formattedPrice,    // ✅ 使用格式化後的價格
          side: i > 0 ? 'sell' : 'buy',
          size: formattedSize,      // ✅ 使用格式化後的數量
          filled: false,
          orderId: null
        });
      }

      this.state.gridLevels = gridLevels;

      // ✅ 實際下網格單
      await this.placeGridOrders(targetSymbol, gridLevels, currentPrice);

      // ✅ 監控現有訂單，處理成交
      await this.monitorGridOrders(targetSymbol);

      logger.info('✅ 網格已部署', {
        totalLevels: gridLevels.length,
        buyLevels: gridLevels.filter(g => g.side === 'buy').length,
        sellLevels: gridLevels.filter(g => g.side === 'sell').length,
        activeOrders: coinState.activeOrders.length
      });

      // 更新策略狀態
      this.strategyStatus.grid.active = true;
      this.strategyStatus.grid.levels = gridLevels.length;
      this.strategyStatus.grid.lastActive = Date.now();

    } catch (error) {
      logger.error('❌ Grid 執行失敗', { error: error.message });
    }
  }

  // ========== 下網格訂單 ==========

  async placeGridOrders(symbol, gridLevels, currentPrice) {
    // 🆕 获取对应币种状态
    const coinState = this.multiCoinMode ? this.getCoinState(symbol) : this.state;

    try {
      // 1. 獲取現有掛單
      const existingOrders = await this.binance.getOpenOrders(symbol);
      const existingPrices = existingOrders.map(o => parseFloat(o.price));
      let orderCount = existingOrders.length;

      // 🔧 【关键修复2】最大订单数保护
      const maxTotalOrders = 50; // 绝对不超过50个订单
      if (existingOrders.length >= maxTotalOrders) {
        logger.error('⛔ 订单数量已达上限，停止下单', {
          current: existingOrders.length,
          max: maxTotalOrders
        });
        return;
      }

      // 🔧 【关键修复3】如果已有足够的网格订单，不再重复下单
      if (existingOrders.length >= gridLevels.length * 0.8) {
        await this.syncOrdersFromExchange(symbol, existingOrders);
        logger.info('✅ 已有足够的网格订单，跳过重复下单', {
          existing: existingOrders.length,
          target: gridLevels.length
        });
        return;
      }

      // 2. 檢查每個網格層級，如果沒有訂單則下單
      for (const level of gridLevels) {
        if (orderCount >= maxTotalOrders) {
          logger.warn('⚠️  达到最大订单数，停止继续下单');
          break;
        }

        // 檢查是否已有相近價格的訂單（±0.1%）
        const hasExistingOrder = existingPrices.some(p => 
          Math.abs(p - level.price) / level.price < 0.001
        );

        if (hasExistingOrder) {
          logger.debug('跳過已存在的網格訂單', { price: level.price.toFixed(2) });
          continue;
        }

        // ✅ 下限價單
        try {
          const order = await this.binance.limitOrder(
            symbol,
            level.side,
            level.size,
            level.price,
            { strategy: 'Matrix:Grid' }
          );

          level.orderId = order.id;
          coinState.activeOrders.push({
            id: order.id,
            price: level.price,
            side: level.side,
            size: level.size,
            type: 'grid',
            timestamp: Date.now()
          });
          existingPrices.push(level.price);
          orderCount++;

          logger.info('✅ 網格訂單已下', {
            side: level.side,
            price: level.price.toFixed(2),
            size: level.size.toFixed(6),
            orderId: order.id
          });

          // ✅ 避免API限流：每次下單後延遲200ms
          await new Promise(resolve => setTimeout(resolve, 200));

        } catch (error) {
          logger.error('❌ 下網格單失敗', {
            side: level.side,
            price: level.price.toFixed(2),
            error: error.message
          });
        }
      }

      logger.info('✅ 網格訂單批次下單完成', {
        total: gridLevels.length,
        placed: coinState.activeOrders.filter(o => o.type === 'grid').length
      });

    } catch (error) {
      logger.error('❌ 下網格訂單失敗', { error: error.message });
    }
  }

  // ========== 監控網格訂單 ==========

  async monitorGridOrders(symbol) {
    // 🆕 获取对应币种状态
    const coinState = this.multiCoinMode ? this.getCoinState(symbol) : this.state;
    
    try {
      const gridOrders = coinState.activeOrders.filter(o => o.type === 'grid');
      if (gridOrders.length === 0) return;

      // 獲取現有掛單狀態
      const openOrders = await this.binance.getOpenOrders(symbol);
      const openOrderIds = openOrders.map(o => o.id);

      // 檢查哪些訂單已成交
      for (const order of gridOrders) {
        if (!openOrderIds.includes(order.id)) {
          if (this.wasRecentlyCancelled(symbol, order.id)) {
            coinState.activeOrders = coinState.activeOrders.filter(o => o.id !== order.id);
            logger.info('🧹 网格挂单已撤销（非成交）', { symbol, orderId: order.id });
            continue;
          }
          // 訂單已成交！
          logger.info('🎯 網格訂單成交', {
            side: order.side,
            price: order.price.toFixed(2),
            size: order.size.toFixed(6),
            orderId: order.id
          });

          // ✅ 重新在相反方向的價格掛單
          await this.replaceGridOrder(symbol, order);

          // 從活躍訂單中移除
          coinState.activeOrders = coinState.activeOrders.filter(o => o.id !== order.id);
          
          // 更新統計
          this.strategyStatus.grid.pnl += order.size * order.price * 0.001; // 估算盈利
        }
      }

    } catch (error) {
      logger.error('❌ 監控網格訂單失敗', { error: error.message });
    }
  }

  // ========== 重新掛網格單（成交後） ==========

  async replaceGridOrder(symbol, filledOrder) {
    // 🆕 获取对应币种状态
    const coinState = this.multiCoinMode ? this.getCoinState(symbol) : this.state;

    try {
      const targetSymbol = symbol;
      const currentPrice = await this.binance.getPrice(targetSymbol);
      
      // 在相反方向掛單（買單成交後掛賣單，反之亦然）
      const newSide = filledOrder.side === 'buy' ? 'sell' : 'buy';
      
      // 計算新價格（使用原始網格間距）
      const gridSpacing = Math.abs(filledOrder.price - currentPrice) / currentPrice;
      const rawPrice = filledOrder.side === 'buy' 
        ? filledOrder.price * (1 + gridSpacing) // 買入後，在更高價賣出
        : filledOrder.price * (1 - gridSpacing); // 賣出後，在更低價買入

      // 🔧 v2.0.16 - 緊急修復ASTER：使用精度方法格式化價格和數量
      const newPrice = this.binance.priceToPrecision(targetSymbol, rawPrice);
      const newSize = this.binance.amountToPrecision(targetSymbol, filledOrder.size);

      // 下新訂單
      const newOrder = await this.binance.limitOrder(
        targetSymbol,
        newSide,
        newSize,
        newPrice,
        { strategy: 'Matrix:Grid' }
      );

      // 添加到活躍訂單
      coinState.activeOrders.push({
        id: newOrder.id,
        price: newPrice,
        side: newSide,
        size: filledOrder.size,
        type: 'grid',
        timestamp: Date.now(),
        parentOrder: filledOrder.id
      });

      logger.info('✅ 網格訂單已重新掛單', {
        originalSide: filledOrder.side,
        originalPrice: filledOrder.price.toFixed(2),
        newSide,
        newPrice: newPrice.toFixed(2),
        orderId: newOrder.id
      });

    } catch (error) {
      logger.error('❌ 重新掛網格單失敗', { error: error.message });
    }
  }

  // ========== 撤銷所有網格訂單（切換策略時） ==========

  async cancelAllGridOrders(symbol = null) {
    // 🆕 支持多币种：撤销指定币种的网格订单
    const targetSymbol = symbol || this.symbol;
    const coinState = this.multiCoinMode ? this.getCoinState(targetSymbol) : this.state;
    
    try {
      const gridOrders = coinState.activeOrders.filter(o => o.type === 'grid');
      
      if (gridOrders.length === 0) {
        logger.info('無需撤銷，沒有活躍的網格訂單', { symbol: targetSymbol });
        return;
      }

      logger.warn('⚠️  撤銷所有網格訂單（策略切換）', {
        count: gridOrders.length
      });

      let cancelledCount = 0;
      for (const order of gridOrders) {
        try {
          await this.binance.cancelOrder(order.id, targetSymbol);
          this.markRecentlyCancelled(targetSymbol, order.id);
          cancelledCount++;
          
          // 避免API限流
          await new Promise(resolve => setTimeout(resolve, 100));
        } catch (error) {
          logger.error('❌ 撤銷訂單失敗', {
            orderId: order.id,
            error: error.message
          });
        }
      }

      // 清空網格訂單
      coinState.activeOrders = coinState.activeOrders.filter(o => o.type !== 'grid');

      logger.info('✅ 網格訂單已全部撤銷', {
        cancelled: cancelledCount,
        total: gridOrders.length
      });

    } catch (error) {
      logger.error('❌ 撤銷網格訂單失敗', { error: error.message });
    }
  }

  async syncOrdersFromExchange(symbol, openOrders = null) {
    const targetSymbol = symbol || this.symbol;
    const coinState = this.multiCoinMode ? this.getCoinState(targetSymbol) : this.state;

    const orders = Array.isArray(openOrders) ? openOrders : await this.binance.getOpenOrders(targetSymbol);
    const mode = coinState.currentMode;

    const existingById = new Map((coinState.activeOrders || []).map(o => [o.id, o]));
    const merged = orders.map(o => {
      const prev = existingById.get(o.id);
      const inferredType = prev?.type || (mode === 'grid' ? 'grid' : 'exchange');
      return {
        id: o.id,
        price: Number(o.price) || 0,
        side: o.side,
        size: Number(o.amount) || 0,
        type: inferredType,
        timestamp: prev?.timestamp || o.timestamp || Date.now()
      };
    });

    coinState.activeOrders = merged;
    return merged.length;
  }

  async runOrderMaintenanceCycle() {
    if (this.maintenanceInProgress || this.executeInProgress) {
      return { cleaned: 0, synced: 0, cleanedInvalid: 0, reeval: 0 };
    }
    this.maintenanceInProgress = true;
    try {
      const positions = await this.binance.getPositions();
      let reconcile = { cleaned: 0, synced: 0 };
      if (this.multiCoinMode) {
        reconcile = await this.reconcileOrdersAndState(positions);
      }

      const positionSymbols = new Set(positions.map(p => p.symbol).filter(Boolean));
      const selected = this.multiCoinMode ? (this.coinSelector.getSelectedCoins() || []) : [];
      const selectedSymbols = new Set(selected.map(c => c?.symbol).filter(Boolean));
      const retiringSymbols = new Set(selected.filter(c => c?.isRetiring && c?.symbol).map(c => c.symbol));

      const knownSymbols = this.multiCoinMode
        ? new Set([...selectedSymbols, ...positionSymbols, ...(this.coinStates ? Array.from(this.coinStates.keys()) : [])])
        : new Set([this.symbol]);

      let cleanedInvalid = 0;
      let reeval = 0;

      for (const symbol of knownSymbols) {
        if (!symbol || retiringSymbols.has(symbol)) {
          continue;
        }

        let openOrders = [];
        try {
          openOrders = await this.binance.getOpenOrders(symbol);
        } catch (error) {
          openOrders = [];
        }

        await this.syncOrdersFromExchange(symbol, openOrders);

        const coinState = this.multiCoinMode ? this.getCoinState(symbol) : this.state;

        const gridOrders = (coinState.activeOrders || []).filter(o => o.type === 'grid');
        if (gridOrders.length > 0 && coinState.currentMode !== 'grid') {
          for (const order of gridOrders) {
            try {
              await this.binance.cancelOrder(order.id, symbol);
              this.markRecentlyCancelled(symbol, order.id);
              cleanedInvalid++;
              await new Promise(resolve => setTimeout(resolve, 100));
            } catch (error) {
              logger.error('清理无效网格挂单失败', { symbol, orderId: order.id, error: error.message });
            }
          }
          coinState.activeOrders = (coinState.activeOrders || []).filter(o => o.type !== 'grid');
          this.updateCoinState(symbol, coinState);
        }

        await new Promise(resolve => setTimeout(resolve, 200));
      }

      logger.info('订单维护循环完成', {
        cleaned: reconcile.cleaned ?? 0,
        synced: reconcile.synced ?? 0,
        cleanedInvalid,
        reeval
      });
      return {
        cleaned: reconcile.cleaned ?? 0,
        synced: reconcile.synced ?? 0,
        cleanedInvalid,
        reeval
      };
    } catch (error) {
      logger.error('订单维护循环失败', { error: error.message });
      return { cleaned: 0, synced: 0, cleanedInvalid: 0, reeval: 0, error: error.message };
    } finally {
      this.maintenanceInProgress = false;
    }
  }

  async reconcileOrdersAndState(positionsOverride = null) {
    if (!this.multiCoinMode) {
      return { cleaned: 0, synced: 0 };
    }

    const selectedCoinObjects = this.coinSelector.getSelectedCoins() || [];
    const selectedSymbols = new Set(selectedCoinObjects.map(c => c.symbol).filter(Boolean));
    const retiringSymbols = new Set(selectedCoinObjects.filter(c => c && c.isRetiring && c.symbol).map(c => c.symbol));
    const positions = Array.isArray(positionsOverride) ? positionsOverride : await this.binance.getPositions();
    const positionSymbols = new Set(positions.map(p => p.symbol));

    const openOrdersBySymbol = new Map();
    const knownSymbols = new Set([
      ...selectedSymbols,
      ...positionSymbols,
      ...(this.coinStates ? Array.from(this.coinStates.keys()) : [])
    ]);

    for (const symbol of knownSymbols) {
      try {
        const orders = await this.binance.getOpenOrders(symbol);
        openOrdersBySymbol.set(symbol, orders || []);
      } catch (error) {
        openOrdersBySymbol.set(symbol, []);
      }
      await new Promise(resolve => setTimeout(resolve, 80));
    }

    let cleaned = 0;
    for (const symbol of knownSymbols) {
      if (!selectedSymbols.has(symbol) && !positionSymbols.has(symbol)) {
        try {
          const result = await this.binance.cancelAllOrders(symbol);
          cleaned += result?.count || 0;
          logger.warn('已清理孤儿挂单', { symbol, count: result?.count || 0 });
        } catch (error) {
          logger.error('清理孤儿挂单失败', { symbol, error: error.message });
        }
      }
    }

    for (const symbol of positionSymbols) {
      if (!selectedSymbols.has(symbol)) {
        retiringSymbols.add(symbol);
      }
    }

    for (const symbol of retiringSymbols) {
      try {
        const result = await this.binance.cancelAllOrders(symbol);
        cleaned += result?.count || 0;
        const coinState = this.getCoinState(symbol);
        coinState.activeOrders = [];
        this.updateCoinState(symbol, coinState);
        logger.warn('退役币已撤销全部挂单', { symbol, count: result?.count || 0 });
      } catch (error) {
        logger.error('退役币撤单失败', { symbol, error: error.message });
      }
    }

    const symbolsToSync = new Set([...selectedSymbols, ...positionSymbols]);
    let synced = 0;
    for (const symbol of symbolsToSync) {
      if (retiringSymbols.has(symbol)) {
        continue;
      }
      const orders = openOrdersBySymbol.get(symbol) || [];
      await this.syncOrdersFromExchange(symbol, orders);
      synced++;
    }

    logger.info('订单维护完成', { cleaned, synced });
    return { cleaned, synced };
  }

  // ========== 價格急劇變動檢測（替代鯨魚信號）==========

  /**
   * ✅ 檢測急劇價格變動（替代鯨魚信號）
   * 檢測：
   * 1. 短期暴跌/暴漲（1-4小時）
   * 2. 成交量放大
   * 3. RSI 超買/超賣
   * 
   * @returns {string|null} 'SHARP_DROP' | 'SHARP_RISE' | 'EXTREME_DROP' | null
   */
  detectSharpPriceMove(klines, marketState) {
    try {
      if (!klines || klines.length < 13) return null;

      // 計算不同時間段的價格變化
      const currentPrice = parseFloat(klines[klines.length - 1].close);
      const price1hAgo = parseFloat(klines[klines.length - 2].close);   // 1小時前
      const price4hAgo = parseFloat(klines[klines.length - 5].close);   // 4小時前
      const price12hAgo = parseFloat(klines[klines.length - 13].close); // 12小時前

      // 計算變化率
      const change1h = (currentPrice - price1hAgo) / price1hAgo;
      const change4h = (currentPrice - price4hAgo) / price4hAgo;
      const change12h = (currentPrice - price12hAgo) / price12hAgo;

      // 計算平均成交量
      const recentVolumes = klines.slice(-5).map(k => parseFloat(k.volume || k.quoteVolume || 0));
      const historicalVolumes = klines.slice(-20, -5).map(k => parseFloat(k.volume || k.quoteVolume || 0));
      const avgRecentVolume = recentVolumes.reduce((a, b) => a + b, 0) / recentVolumes.length;
      const avgHistoricalVolume = historicalVolumes.reduce((a, b) => a + b, 0) / historicalVolumes.length;
      const volumeRatio = avgHistoricalVolume > 0 ? avgRecentVolume / avgHistoricalVolume : 1;

      // 獲取 RSI
      const rsi = parseFloat(marketState.indicators.rsi);

      // ✅ ATR 波動率過濾（避免極端波動）
      const atr = parseFloat(marketState.indicators.atr);
      const atrPercent = atr / currentPrice;
      if (atrPercent > 0.05) { // ATR > 5%，波動過大
        logger.warn('⚠️  市場波動過大，跳過信號', {
          atr: atr.toFixed(2),
          atrPercent: (atrPercent * 100).toFixed(2) + '%'
        });
        return null;
      }

      // ✅ 絕對成交量門檻（避免低流動性時段）
      const minAbsoluteVolume = 500000; // 最小50萬 USDT 成交量
      if (avgRecentVolume < minAbsoluteVolume) {
        logger.debug('成交量過低，跳過信號', {
          volume: avgRecentVolume.toFixed(0),
          required: minAbsoluteVolume
        });
        return null;
      }

      // ========== 暴跌信號（做多機會）==========
      if (
        (change1h < -0.02 || change4h < -0.04) &&  // 1小時跌2% 或 4小時跌4%
        volumeRatio > 1.5 &&                        // 成交量放大1.5倍
        rsi < 35                                    // RSI 超賣
      ) {
        logger.info('🎯 檢測到暴跌信號（做多機會）', {
          change1h: (change1h * 100).toFixed(2) + '%',
          change4h: (change4h * 100).toFixed(2) + '%',
          change12h: (change12h * 100).toFixed(2) + '%',
          volumeRatio: volumeRatio.toFixed(2) + 'x',
          rsi: rsi.toFixed(1),
          currentPrice: currentPrice.toFixed(2)
        });
        return 'SHARP_DROP';  // 暴跌，準備做多
      }

      // ========== 暴漲信號（做空機會）==========
      if (
        (change1h > 0.02 || change4h > 0.04) &&    // 1小時漲2% 或 4小時漲4%
        volumeRatio > 1.5 &&                        // 成交量放大1.5倍
        rsi > 65                                    // RSI 超買
      ) {
        logger.info('🎯 檢測到暴漲信號（做空機會）', {
          change1h: (change1h * 100).toFixed(2) + '%',
          change4h: (change4h * 100).toFixed(2) + '%',
          change12h: (change12h * 100).toFixed(2) + '%',
          volumeRatio: volumeRatio.toFixed(2) + 'x',
          rsi: rsi.toFixed(1),
          currentPrice: currentPrice.toFixed(2)
        });
        return 'SHARP_RISE';  // 暴漲，準備做空
      }

      // ========== 極端暴跌（12小時跌8%以上）==========
      if (change12h < -0.08 && rsi < 30) {
        logger.warn('🔥 檢測到極端暴跌（強做多機會）', {
          change12h: (change12h * 100).toFixed(2) + '%',
          rsi: rsi.toFixed(1),
          currentPrice: currentPrice.toFixed(2)
        });
        return 'EXTREME_DROP';  // 極端暴跌
      }

      // 沒有明顯信號
      return null;

    } catch (error) {
      logger.error('價格變動檢測失敗', { error: error.message });
      return null;
    }
  }

  // ========== 倉位計算 ==========

  async calculateOrderSize(mode, symbol, allocatedCapital = null) {
    try {
      const equity = await this.binance.getEquity();
      const careLevel = await this.doctor.getCareLevel();

      // ✅ 优先使用分配资金，否则使用总权益
      const baseCapital = allocatedCapital && allocatedCapital > 0 
        ? allocatedCapital 
        : equity.equity;

      let sizeRatio = 0.1; // 默認 10%

      if (mode === 'sniper') {
        if (careLevel === 'GREEN') {
          // 如果有明确分配资金，可以用更激进的比例（例如50%的分配资金）
          // 如果是总权益，则保持20%
          sizeRatio = allocatedCapital ? 0.8 : 0.2; 
        } else if (careLevel === 'YELLOW') {
          sizeRatio = allocatedCapital ? 0.4 : 0.1;
        }
      } else if (mode === 'grid') {
        sizeRatio = 0.05; // Grid 每層 5% (此方法可能不被Grid直接使用，但保留逻辑)
      }

      let orderValue = baseCapital * sizeRatio;
      if (allocatedCapital === null || allocatedCapital === undefined) {
        const maxTradeSize = Number(config.riskManagement?.maxTradeSize || 0);
        const eq = Number(equity?.equity || 0);
        if (Number.isFinite(maxTradeSize) && maxTradeSize > 0 && Number.isFinite(eq) && eq > 0) {
          const cap = eq * maxTradeSize;
          if (Number.isFinite(cap) && cap > 0) {
            orderValue = Math.min(orderValue, cap);
          }
        }
      }
      const targetSymbol = symbol || this.symbol;
      const currentPrice = await this.binance.getPrice(targetSymbol);
      const orderSize = orderValue / currentPrice;

      return orderSize;
    } catch (error) {
      logger.error('倉位計算失敗', { error: error.message });
      return 0;
    }
  }

  // ========== 動態止盈檢查（新增）==========

  async checkTakeProfit(symbol = null) {
    try {
      const targetSymbol = symbol || this.symbol;
      const coinState = this.multiCoinMode ? this.getCoinState(targetSymbol) : this.state;
      
      // 🆕 獲取屬於 Matrix 的虛擬倉位
      const matrixContracts = registry.getPosition('matrix', targetSymbol);
      if (Math.abs(matrixContracts) <= 0) return;

      const positions = await this.binance.getPositions(targetSymbol);
      if (positions.length === 0) return;

      for (const position of positions) {
        let profitPercent = position.percentage / 100;
        if (Number(coinState.sniperEntryPrice) > 0) {
          const currentPrice = await this.binance.getPrice(targetSymbol);
          const entry = Number(coinState.sniperEntryPrice);
          const dir = matrixContracts > 0 ? 1 : -1;
          profitPercent = ((currentPrice - entry) / entry) * dir;
        }
        const isSniper = coinState.currentMode === 'sniper' || Number(coinState.sniperEntryPrice) > 0;

        // 動態止盈策略：
        // Sniper 模式：追求更高收益 (Level 1: 8%)
        // Grid 模式：追求快速周轉 (Level 1: 5%)
        const tpLevel1 = isSniper ? 0.08 : 0.05;
        const tpLevel2 = isSniper ? 0.04 : 0.03;

        if (profitPercent >= tpLevel1) {
          logger.info(`🎯 觸發止盈 Level 1 (${(tpLevel1 * 100).toFixed(0)}%)，平掉 Matrix 虛擬倉位`, {
            symbol: position.symbol,
            mode: coinState.currentMode,
            profit: (profitPercent * 100).toFixed(2) + '%',
            contracts: matrixContracts
          });
          
          const closeSide = matrixContracts > 0 ? 'sell' : 'buy';
          await this.binance.marketOrder(position.symbol, closeSide, Math.abs(matrixContracts), { strategy: 'Matrix:TP:L1' });
          
          // 🆕 更新持倉註冊器
          registry.recordTrade('matrix', targetSymbol, -matrixContracts);
          coinState.sniperEntryPrice = null;
          this.updateCoinState(targetSymbol, coinState);
          
          this.stats.winTrades++;
          continue;
        }

        if (profitPercent >= tpLevel2) {
          logger.info(`🎯 觸發止盈 Level 2 (${(tpLevel2 * 100).toFixed(0)}%)，平掉 50% Matrix 虛擬倉位`, {
            symbol: position.symbol,
            mode: coinState.currentMode,
            profit: (profitPercent * 100).toFixed(2) + '%',
            contracts: matrixContracts * 0.5
          });
          
          const reduceSize = Math.abs(matrixContracts) * 0.5;
          const closeSide = matrixContracts > 0 ? 'sell' : 'buy';
          
          await this.binance.marketOrder(position.symbol, closeSide, reduceSize, { strategy: 'Matrix:TP:L2' });
          
          // 🆕 更新持倉註冊器
          registry.recordTrade('matrix', targetSymbol, matrixContracts > 0 ? -reduceSize : reduceSize);
          
          continue;
        }

        // Level 3: 盈利 >= 2% → 移動止損到成本價（保護利潤）
        if (profitPercent >= 0.02) {
          logger.info('📈 盈利 2%，移動止損到成本價', {
            symbol: position.symbol,
            profit: (profitPercent * 100).toFixed(2) + '%'
          });
          // TODO: 實現移動止損（如果需要）
        }
      }

    } catch (error) {
      logger.error('止盈檢查失敗', { error: error.message });
    }
  }

  // ========== 止損檢查 ==========

  async checkStopLoss() {
    try {
      const positions = await this.binance.getPositions();
      if (positions.length === 0) return;

      for (const position of positions) {
        const targetSymbol = position.symbol;
        const coinState = this.multiCoinMode ? this.getCoinState(targetSymbol) : this.state;
        
        // 🆕 獲取屬於 Matrix 的虛擬倉位
        const matrixContracts = registry.getPosition('matrix', targetSymbol);
        if (Math.abs(matrixContracts) <= 0) continue;

        let lossPercent = position.percentage / 100;
        if (Number(coinState.sniperEntryPrice) > 0) {
          const currentPrice = await this.binance.getPrice(targetSymbol);
          const entry = Number(coinState.sniperEntryPrice);
          const dir = matrixContracts > 0 ? 1 : -1;
          const profitPercent = ((currentPrice - entry) / entry) * dir;
          lossPercent = profitPercent;
        }

        // 單策略止損 -16%
        if (lossPercent <= config.risk.maxStrategyDrawdown) {
          logger.error('🚨 觸發單策略止損，平掉 Matrix 虛擬倉位', {
            symbol: targetSymbol,
            loss: (lossPercent * 100).toFixed(2) + '%',
            contracts: matrixContracts
          });
          
          const closeSide = matrixContracts > 0 ? 'sell' : 'buy';
          await this.binance.marketOrder(targetSymbol, closeSide, Math.abs(matrixContracts), { strategy: 'Matrix:SL' });
          
          // 🆕 更新持倉註冊器
          registry.recordTrade('matrix', targetSymbol, -matrixContracts);
          if (coinState.currentMode === 'sniper') {
            coinState.sniperEntryPrice = null;
            this.updateCoinState(targetSymbol, coinState);
          }
          
          this.stats.lossTrades++;
        }
      }

      // 全局止損 -20%
      const equity = await this.binance.getEquity();
      const globalDD = await this.doctor.calculateDrawdown(equity.equity);
      
      if (globalDD <= config.risk.maxGlobalDrawdown) {
        logger.error('🔥 觸發全局熔斷', {
          drawdown: (globalDD * 100).toFixed(2) + '%'
        });
        await this.binance.closeAllPositions();
        this.isRunning = false;
      }

    } catch (error) {
      logger.error('止損檢查失敗', { error: error.message });
    }
  }

  // ========== 僅減倉模式 ==========

  async reducePositionsOnly(targetSymbol = null) {
    try {
      // 如果指定了 symbol，只处理该 symbol
      const positions = await this.binance.getPositions(targetSymbol);
      
      for (const position of positions) {
        // 如果指定了 symbol 且不匹配，跳过（虽然 API 应该已经过滤了，但双重保险）
        if (targetSymbol && position.symbol !== targetSymbol) continue;

        if (position.unrealizedPnl > 0) {
          // 如果有盈利，平倉 50%
          const reduceSize = Math.abs(position.contracts) * 0.5;
          const closeSide = position.side === 'long' ? 'sell' : 'buy';
          
          logger.info('減倉 50%', {
            symbol: position.symbol,
            side: closeSide,
            size: reduceSize
          });
          
          await this.binance.marketOrder(position.symbol, closeSide, reduceSize, { strategy: 'Matrix:Reduce' });
        }
      }
    } catch (error) {
      logger.error('減倉失敗', { error: error.message });
    }
  }

  async applyRetiringExitPlan(symbol) {
    const targetSymbol = symbol || this.symbol;
    try {
      const now = Date.now();
      const state = this.ensureRetiringState(targetSymbol);
      if (!state) return;

      if (state.lastCancelAt && now - state.lastCancelAt < 30 * 60 * 1000) {
      } else {
        try {
          await this.binance.cancelAllOrders(targetSymbol);
          state.lastCancelAt = now;
        } catch (error) {
          logger.error('退役币撤销挂单失败', { symbol: targetSymbol, error: error.message });
        }
      }

      const coinState = this.getCoinState(targetSymbol);
      coinState.activeOrders = [];
      this.updateCoinState(targetSymbol, coinState);

      if (state.nextActionAt && now < state.nextActionAt) {
        return;
      }

      const positions = await this.binance.getPositions(targetSymbol);
      if (!positions || positions.length === 0) {
        state.nextActionAt = now + this.retiringStepIntervalMs;
        state.lastActionAt = now;
        state.lastAction = 'no_position';
        this.retiringState[targetSymbol] = state;
        const saved = this.saveJson(this.retiringStateFile, this.retiringState);
        logger.info('退役计划更新', { symbol: targetSymbol, nextActionAt: state.nextActionAt, saved, lastAction: state.lastAction });
        return;
      }

      const position = positions[0];
      const contracts = Math.abs(Number(position.contracts) || 0);
      if (contracts <= 0) {
        state.nextActionAt = now + this.retiringStepIntervalMs;
        state.lastActionAt = now;
        state.lastAction = 'zero_contracts';
        this.retiringState[targetSymbol] = state;
        const saved = this.saveJson(this.retiringStateFile, this.retiringState);
        logger.info('退役计划更新', { symbol: targetSymbol, nextActionAt: state.nextActionAt, saved, lastAction: state.lastAction });
        return;
      }

      const deadlineAt = state.deadlineAt || (state.startAt + this.retiringExitDays * 24 * 60 * 60 * 1000);
      const remainingMs = deadlineAt - now;
      const currentPrice = await this.binance.getPrice(targetSymbol);

      if (remainingMs <= 0) {
        await this.binance.closePosition(targetSymbol);
        state.nextActionAt = now + this.retiringStepIntervalMs;
        state.lastActionAt = now;
        state.lastAction = 'deadline_force_close';
        this.retiringState[targetSymbol] = state;
        const saved = this.saveJson(this.retiringStateFile, this.retiringState);
        logger.warn('退役计划更新', { symbol: targetSymbol, nextActionAt: state.nextActionAt, saved, lastAction: state.lastAction });
        return;
      }

      const remainingSteps = Math.max(1, Math.ceil(remainingMs / this.retiringStepIntervalMs));
      let closeContracts = contracts / remainingSteps;

      const notional = Math.abs(Number(position.notional) || 0);
      const pnl = Number(position.unrealizedPnl || position.unrealizedProfit || 0);
      const lossRatio = notional > 0 ? Math.max(0, -pnl / notional) : 0;
      const accel = lossRatio >= 0.15 ? 2 : lossRatio >= 0.08 ? 1.5 : 1;
      closeContracts = closeContracts * accel;

      const minContracts = currentPrice > 0 ? (config.risk.minOrderSize / currentPrice) : 0;
      closeContracts = Math.min(contracts, Math.max(closeContracts, minContracts));

      const isLastStep = remainingMs <= this.retiringStepIntervalMs;
      if (isLastStep) {
        closeContracts = contracts;
      }

      const side = position.side === 'long' ? 'sell' : 'buy';
      const formatted = this.binance.amountToPrecision(targetSymbol, closeContracts);
      const amount = Number(formatted) || closeContracts;

      logger.warn('退役退出执行', {
        symbol: targetSymbol,
        side,
        contracts: contracts,
        close: amount,
        lossRatio: (lossRatio * 100).toFixed(2) + '%',
        remainingSteps,
        deadlineAt
      });

      await this.binance.marketOrder(targetSymbol, side, amount, { strategy: 'Matrix:Retire', reduceOnly: true, skipMinNotionalCheck: true });

      state.nextActionAt = now + this.retiringStepIntervalMs;
      state.lastActionAt = now;
      state.lastAction = 'step_reduce';
      state.lastSide = side;
      state.lastContractsBefore = contracts;
      state.lastReducedContracts = amount;
      state.lastLossRatio = Number(lossRatio) || 0;
      state.lastRemainingSteps = remainingSteps;
      this.retiringState[targetSymbol] = state;
      const saved = this.saveJson(this.retiringStateFile, this.retiringState);
      logger.warn('退役计划更新', { symbol: targetSymbol, nextActionAt: state.nextActionAt, saved, lastAction: state.lastAction });
    } catch (error) {
      logger.error('退役退出失败', { symbol: targetSymbol, error: error.message });
    }
  }

  // ========== 計算波動率 ==========

  calculateVolatility(klines) {
    try {
      if (!klines || klines.length < 20) return 0;
      
      // 計算最近 20 根 K 線的波動率
      const returns = [];
      for (let i = 1; i < Math.min(20, klines.length); i++) {
        const return_value = (klines[i].close - klines[i-1].close) / klines[i-1].close;
        returns.push(return_value);
      }
      
      // 計算標準差
      const mean = returns.reduce((sum, r) => sum + r, 0) / returns.length;
      const variance = returns.reduce((sum, r) => sum + Math.pow(r - mean, 2), 0) / returns.length;
      const stdDev = Math.sqrt(variance);
      
      // 年化波動率（假設每天 24 個小時 K 線）
      const annualizedVol = stdDev * Math.sqrt(24 * 365) * 100;
      
      return annualizedVol;
    } catch (error) {
      logger.error('計算波動率失敗', { error: error.message });
      return 0;
    }
  }

  // ========== 多币种状态管理 ==========

  /**
   * 获取或初始化币种状态
   * 🔧 临时简化：多币种功能禁用时，直接返回 this.state
   */
  getCoinState(symbol) {
    // 🔧 单币种模式：直接返回全局状态
    if (!this.multiCoinMode) {
      return this.state;
    }
    
    if (!this.coinStates) {
      return this.state;
    }

    if (!this.coinStates.has(symbol)) {
      this.coinStates.set(symbol, {
        currentMode: null,
        lastSignalTime: 0,
        gridLevels: [],
        activeOrders: []
      });
    }
    return this.coinStates.get(symbol);
  }

  /**
   * 更新币种状态
   * 🔧 临时简化：多币种功能禁用时，更新 this.state
   */
  updateCoinState(symbol, updates) {
    // 🔧 单币种模式：直接更新全局状态
    if (!this.multiCoinMode) {
      Object.assign(this.state, updates, { lastUpdateTime: Date.now() });
      return;
    }
    
    // 多币种模式逻辑（暂时不会执行）
    const state = this.getCoinState(symbol);
    Object.assign(state, updates, { lastUpdateTime: Date.now() });
    if (this.coinStates) {
      this.coinStates.set(symbol, state);
    }
  }

  // ========== 狀態獲取 ==========

  getStatus() {
    const status = {
      isRunning: this.isRunning,
      currentMode: this.state.currentMode,
      reduceOnlyMode: this.reduceOnlyMode,
      stats: this.stats,
      strategies: this.strategyStatus,
      protections: {
        superFuse: this.superFuse?.getStatus ? this.superFuse.getStatus() : null,
        waterline: this.waterline?.getStatus ? this.waterline.getStatus() : null
      },
      ai: {
        preference: this.aiPreference,
        preferenceAt: this.aiPreferenceAt,
        parameters: this.aiParams
      },
      timestamp: Date.now()
    };

    // 🆕 多币种模式：添加币种状态
    if (this.multiCoinMode) {
      status.multiCoin = {
        enabled: true,
        totalCoins: this.coinStates.size,
        selectedCoins: typeof this.coinSelector?.getSelectedCoins === 'function'
          ? (this.coinSelector.getSelectedCoins() || []).map(c => ({
            symbol: c.symbol,
            score: c.score,
            isRetiring: !!c.isRetiring,
            isOrphan: !!c.isOrphan
          }))
          : [],
        coinStates: Array.from(this.coinStates.entries()).map(([symbol, state]) => ({
          symbol,
          mode: state.currentMode,
          activeOrders: state.activeOrders.length
        }))
      };
    }

    return status;
  }

  getState(symbol = null) {
    const targetSymbol = symbol || this.symbol;
    const coinState = this.multiCoinMode ? this.getCoinState(targetSymbol) : this.state;
    return {
      symbol: targetSymbol,
      currentMode: coinState.currentMode,
      lastMarketState: coinState.lastMarketState || null,
      lastUpdateTime: coinState.lastUpdateTime || null,
      ai: {
        preference: this.aiPreference,
        preferenceAt: this.aiPreferenceAt,
        parameters: this.aiParams
      }
    };
  }

  setReduceOnlyMode(enabled) {
    this.reduceOnlyMode = enabled;
    logger.info(`僅減倉模式：${enabled ? '開啟' : '關閉'}`);
  }
}

module.exports = MatrixStrategyV3;
