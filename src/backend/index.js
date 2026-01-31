// AEGIS 量化系統 - 後端主入口
require('dotenv').config();
const config = require('../config');
const logger = require('../utils/logger').system;

// 核心模塊
const BinanceClient = require('./core/exchange/BinanceClient');
const BinanceSpotClient = require('./core/exchange/BinanceSpotClient');
const MatrixStrategyV3 = require('./core/strategy/MatrixStrategyV3');
const DoctorGuardian = require('./core/risk/DoctorGuardian');
const SelfEvolutionAgent = require('./core/ai/SelfEvolutionAgent');
const CoinPoolManager = require('./core/pool/CoinPoolManager');
const SystemMaintenance = require('./core/maintenance/SystemMaintenance');
const ExternalPositionManager = require('./core/position/ExternalPositionManager');
const TelegramNotifier = require('./core/notifications/TelegramNotifier');
const ApiServer = require('../api');
const ReportGenerator = require('./core/reports/ReportGenerator');
const EmailService = require('./core/reports/EmailService');
const ReportScheduler = require('./core/reports/ReportScheduler');

// 新增保护模块
const SuperFuseSystem = require('./core/protection/SuperFuseSystem');
const EmergencyStop = require('./core/protection/EmergencyStop');
const WaterlineProtection = require('./core/protection/WaterlineProtection');

// 新增AI模块
const AIMarketAnalyzer = require('./core/ai/AIMarketAnalyzer');
const AIAnomalyDetector = require('./core/ai/AIAnomalyDetector');
const AIDailyReporter = require('./core/ai/AIDailyReporter');

// 新增策略模块
const FundingRateStrategy = require('./core/strategy/FundingRateStrategy');
const StrategyCoordinator = require('./core/strategy/StrategyCoordinator');
const DualLegCarryEngine = require('./core/strategy/DualLegCarryEngine');

// 新增维护模块
const HealthCheckSystem = require('./core/health/HealthCheckSystem');
const MemoryCleaner = require('./core/maintenance/MemoryCleaner');

// 新增 V4 模組
const RegimeDetector = require('../v4/regime/regime_detector');
const RiskEngine = require('../v4/risk/risk_engine');
const StrategyOrchestrator = require('../v4/orchestrator/orchestrator');
const ExecutionManager = require('../v4/execution/execution_manager');
const SelfHealManager = require('../v4/healing/self_heal_manager');
const RegimeCoinSelector = require('../v4/regime/regime_coin_selector');
const EventStore = require('../v4/storage/event_store');
const EvolutionEngine2 = require('../v4/evolution/evolution_engine2');
const v4Config = require('../../config/aegis.v4.json');

// 新增数据模块
const TradeHistoryDB = require('./core/storage/TradeHistoryDB');
const OrderAttributionDB = require('./core/storage/OrderAttributionDB');
const BackupSystem = require('./core/backup/BackupSystem');
const PositionMonitor = require('./core/monitoring/PositionMonitor');
const ProfitIsolator = require('./core/capital/ProfitIsolator');
const schedule = require('node-schedule');

class AegisQuantSystem {
  constructor() {
    this.binance = null;
    this.spot = null;
    this.strategy = null;
    this.doctor = null;
    this.evolution = null;
    this.coinPool = null;
    this.maintenance = null;
    this.externalPosition = null;
    this.telegram = null;
    this.api = null;
    this.reportGenerator = null;
    this.emailService = null;
    this.reportScheduler = null;
    
    // 新增保护模块
    this.superFuse = null;
    this.emergencyStop = null;
    this.waterline = null;
    
    // 新增AI模块
    this.aiAnalyzer = null;
    this.aiDetector = null;
    this.aiReporter = null;
    
    // 新增策略模块
    this.fundingStrategy = null;
    this.coordinator = null;
    
    // 新增维护模块
    this.healthCheck = null;
    this.memoryCleaner = null;
    
    // 新增数据模块
    this.tradeDB = null;
    this.backup = null;
    this.positionMonitor = null;
    
    this.isRunning = false;
    this.dualLeg = null;

    // V4 實例
    this.v4 = {
      enabled: false,
      mode: 'shadow'
    };
  }

  async initialize() {
    try {
      logger.info('========================================');
      logger.info('🦅 AEGIS 量化系統正在啟動...');
      logger.info('========================================');
      
      // 顯示配置
      logger.info('系統配置:', {
        env: config.env,
        testnet: config.binance.testnet,
        autoTrading: config.system.autoTradingEnabled,
        evolutionEnabled: config.evolution.enabled
      });

      // 1. 初始化 Binance 客戶端
      logger.info('步驟 1/5: 初始化 Binance 連接...');
      this.binance = BinanceClient.getInstance();
      await this.binance.init();
      if (config.dualLeg?.enabled) {
        this.spot = BinanceSpotClient.getInstance();
        await this.spot.init();
      }

      // 2. 初始化風控系統
      logger.info('步驟 2/5: 初始化 Doctor Guardian...');
      this.doctor = new DoctorGuardian(this.binance);
      
      // 3. 初始化策略引擎
      logger.info('步驟 3/5: 初始化 Matrix Strategy V3...');
      this.strategy = new MatrixStrategyV3(this.binance, this.doctor);
      if (config.dualLeg?.enabled && this.spot) {
        this.dualLeg = new DualLegCarryEngine(this.binance, this.spot, this.doctor);
      }

      // 4. 初始化 Evolution 系統
      if (config.evolution.enabled) {
        logger.info('步驟 4/5: 初始化 Self Evolution Agent...');
        this.evolution = new SelfEvolutionAgent(this.binance, this.strategy, null);
      } else {
        logger.info('步驟 4/5: Evolution 未啟用，跳過');
        this.evolution = {
          getStatus: () => ({ enabled: false }),
          getLogs: () => [],
          rollback: async () => false,
          getCurrentMetrics: async () => ({}),
          getDailyMetrics: () => [],
          isRunning: false,
          stop: async () => true
        };
      }

      // 5. 初始化智能币池
      logger.info('步驟 5/9: 初始化智能幣池...');
      this.coinPool = new CoinPoolManager(this.binance, this.evolution);
      await this.coinPool.initializeCoinPool();

      // 6. 初始化系统维护
      logger.info('步驟 6/10: 初始化系統維護...');
      this.maintenance = new SystemMaintenance(this.binance, this.strategy, this.doctor);

      // 7. 初始化外仓管理
      logger.info('步驟 7/11: 初始化外倉管理...');
      this.externalPosition = new ExternalPositionManager(this.binance, this.strategy, this.doctor);

      // 8. 初始化 Telegram 通知
      logger.info('步驟 8/11: 初始化 Telegram 通知...');
      this.telegram = new TelegramNotifier();
      if (this.maintenance) {
        this.maintenance.telegram = this.telegram;
      }

      this.profitIsolator = new ProfitIsolator(this.binance);

      // 9. 初始化 API 服務
      logger.info('步驟 9/11: 初始化 API Server...');
      this.api = new ApiServer(this.binance, this.strategy, this.doctor, this.evolution, this.coinPool, this.maintenance, this.externalPosition, this.profitIsolator, this.tradeDB, null, null, this.dualLeg);

      // 10. 初始化报告系统
      logger.info('步驟 10/11: 初始化報告系統...');
      this.reportGenerator = new ReportGenerator(this.binance, this.strategy, this.doctor);
      
      // 11. 初始化邮件和调度器
      logger.info('步驟 11/20: 初始化郵件服務...');
      this.emailService = new EmailService();
      this.reportScheduler = new ReportScheduler(this.reportGenerator, this.emailService);

      // 12. 初始化交易历史数据库
      logger.info('步驟 12/20: 初始化交易歷史數據庫...');
      this.tradeDB = new TradeHistoryDB();
      await this.tradeDB.load();
      this.orderAttributionDB = new OrderAttributionDB();
      await this.orderAttributionDB.load();
      if (this.binance && typeof this.binance.setAttributionDB === 'function') {
        this.binance.setAttributionDB(this.orderAttributionDB);
      }
      if (this.spot && typeof this.spot.setAttributionDB === 'function') {
        this.spot.setAttributionDB(this.orderAttributionDB);
      }
      if (this.api) {
        this.api.tradeDB = this.tradeDB;
      }
      if (this.dualLeg) {
        this.dualLeg.setTradeDB(this.tradeDB);
      }

      // 13. 初始化超级熔断系统
      logger.info('步驟 13/20: 初始化超級熔斷系統...');
      this.superFuse = new SuperFuseSystem(this.binance, this.strategy);
      // 🟢 修复：注入 Telegram 实例
      if (this.telegram) {
        this.superFuse.telegram = this.telegram;
      }

      // 14. 初始化紧急停止
      logger.info('步驟 14/20: 初始化緊急停止按鈕...');
      this.emergencyStop = new EmergencyStop(this.binance, this.strategy, this.superFuse);

      // 15. 初始化资金水位线
      logger.info('步驟 15/20: 初始化資金水位線保護...');
      this.waterline = new WaterlineProtection(this.binance);

      // 16. 初始化健康检查
      logger.info('步驟 16/20: 初始化健康檢查系統...');
      this.healthCheck = new HealthCheckSystem(this.binance, this.strategy);

      // 17. 初始化内存清理
      logger.info('步驟 17/20: 初始化內存清理系統...');
      this.memoryCleaner = new MemoryCleaner();

      // 18. 初始化备份系统
      logger.info('步驟 18/20: 初始化自動備份系統...');
      this.backup = new BackupSystem();

      // 19. 初始化仓位监控
      logger.info('步驟 19/20: 初始化倉位監控系統...');
      this.positionMonitor = new PositionMonitor(this.binance);

      // 20. 初始化AI模块
      logger.info('步驟 20/20: 初始化AI智能模塊...');
      this.aiAnalyzer = new AIMarketAnalyzer();
      this.aiDetector = new AIAnomalyDetector();
      this.aiReporter = new AIDailyReporter();

      // 注入AI/風控/保護依賴
      this.doctor.setAIDetector(this.aiDetector);
      this.strategy.attachProtections({
        superFuse: this.superFuse,
        waterline: this.waterline,
        aiAnalyzer: this.aiAnalyzer,
        aiDetector: this.aiDetector
      });

      logger.info('✅ 系統初始化完成（含所有新模塊）');
      // 20. 初始化 V4 系統 (增量改造)
      const v4Config = require('../../config/aegis.v4.json');
      
      // 優先使用環境變數覆蓋配置
      this.v4.enabled = process.env.AEGIS_V4_ENABLED === 'true' || v4Config.enabled;
      this.v4.mode = process.env.AEGIS_V4_MODE || v4Config.mode || 'shadow';

      if (this.v4.enabled) {
        logger.info('步驟 20/20: 初始化 AEGIS V4 終極無人值守系統...', { mode: this.v4.mode });
        this.v4.eventStore = new EventStore(v4Config.storage);
        this.v4.regime = new RegimeDetector(v4Config.regime);
        this.v4.risk = new RiskEngine(v4Config.risk);
        this.v4.orchestrator = new StrategyOrchestrator(v4Config.orchestrator);
        this.v4.execution = new ExecutionManager(this.binance, v4Config.execution);
        this.v4.selfHeal = new SelfHealManager(this.binance, v4Config.self_heal);
        this.v4.evolution = new EvolutionEngine2(this.strategy, v4Config.evolution);
        this.v4.coinSelector = new RegimeCoinSelector(this.binance, v4Config.regime);
        
        // 將 V4 注入 API
        if (this.api) {
          this.api.setV4Modules(this.v4);
        }
        
        await this.v4.eventStore.record('SYSTEM_STARTUP', { version: '4.0.0', mode: this.v4.mode });
      }

      this.isRunning = true;

    } catch (error) {
      logger.error('❌ 系統初始化失敗', { error: error.message });
      this.isRunning = false;
      throw error;
    }
  }

  async start() {
    try {
      if (!this.isRunning) {
        logger.error('系統未初始化');
        return;
      }

      logger.info('========================================');
      logger.info('🚀 啟動所有服務...');
      logger.info('========================================');

      // ========== 第一阶段：基础和保护 ==========
      
      // 1. 启动内存清理（最先启动）
      logger.info('[1/15] 啟動內存清理系統...');
      this.memoryCleaner.start();

      // 2. 启动备份系统
      logger.info('[2/15] 啟動自動備份系統...');
      this.backup.start();

      // 3. 啟動風控（必須先啟動）
      logger.info('[3/15] 啟動 Doctor Guardian...');
      await this.doctor.start();

      // 4. 启动超级熔断系统
      logger.info('[4/15] 啟動超級熔斷系統...');
      this.superFuse.start();

      // 5. 启动资金水位线保护
      logger.info('[5/15] 啟動資金水位線保護...');
      this.waterline.start();

      if (this.profitIsolator) {
        this.profitIsolator.start();
      }

      // 6. 启动健康检查
      logger.info('[6/15] 啟動健康檢查系統...');
      this.healthCheck.start();

      // 7. 启动仓位监控
      logger.info('[7/15] 啟動倉位監控系統...');
      this.positionMonitor.start();

      // ========== 第二阶段：核心服务 ==========

      // 8. 啟動系統維護
      logger.info('[8/15] 啟動系統維護模塊...');
      this.maintenance.start();

      // 9. 啟動外倉管理（暂时禁用以降低API调用）
      logger.info('[9/15] 外倉管理模塊已禁用（优化API频率）');

      // 10. 啟動 API 服務
      logger.info('[10/15] 啟動 API Server...');
      this.api.start();

      if (this.dualLeg) {
        logger.info('[10/15] 啟動 DualLeg Carry Engine...');
        this.dualLeg.start();
      }

      // ========== 第三阶段：策略和AI ==========

      // 11. 啟動策略（如果允許自動交易）
      if (config.system.autoTradingEnabled) {
        logger.info('[11/15] 啟動 Matrix Strategy V3...');
        await this.strategy.start();
      } else {
        logger.warn('[11/15] 自動交易未啟用，策略待機中');
      }

      // 12. 啟動 Evolution（暂时禁用，数据不足）
      logger.info('[12/15] Evolution 暫時禁用（等待30天數據）');

      // 13. 启动报告调度器
      logger.info('[13/15] 啟動報告調度器...');
      this.reportScheduler.start();

      schedule.scheduleJob('5 0 * * *', async () => {
        try {
          if (!this.tradeDB) return;
          const date = TradeHistoryDB.beijingDateString(Date.now() - 24 * 60 * 60 * 1000);
          await this.tradeDB.generateDailySummary(date);
        } catch (e) {
          logger.error('生成每日交易汇总失败', { error: e.message });
        }
      });

      // 14. 启动AI市场分析（每小时）
      logger.info('[14/15] 啟動AI市場分析...');
      this.startAIMarketAnalysis();

      // 15. 启动AI日报生成（每日）
      logger.info('[15/15] 啟動AI日報生成...');
      this.startAIDailyReport();

      // 16. 启动 V4 核心循环
      if (this.v4.enabled) {
        logger.info('[V4] 啟動 V4 終極自愈與決策循環...');
        this.v4.selfHeal.start();
        this.startV4MainLoop();
      }

      logger.info('========================================');
      logger.info('✅ AEGIS 量化系統運行中');
      logger.info('========================================');
      logger.info(`API: http://localhost:${config.ports.backend}`);
      logger.info(`Dashboard: http://localhost:${config.ports.backend}/`);
      logger.info('========================================');

      // 发送启动通知
      if (this.telegram) {
        await this.telegram.notifySystemStartup();
      }

      // 定期顯示系統狀態
      setInterval(async () => {
        await this.printStatus();
      }, 300000); // 每 5 分鐘

      // 立即顯示一次
      setTimeout(() => this.printStatus(), 5000);

    } catch (error) {
      logger.error('❌ 系統啟動失敗', { error: error.message });
      await this.shutdown();
    }
  }

  // ========== AI市场分析（每小时）==========

  startAIMarketAnalysis() {
    // 每小时调用一次
    setInterval(async () => {
      try {
        if (!this.aiAnalyzer || !config.openai.apiKey) {
          return;
        }
        // 收集市场数据
        const marketData = await this.collectMarketData();
        
        // AI分析
        const analysis = await this.aiAnalyzer.analyze(marketData);
        
        logger.info('🤖 AI市场分析', {
          state: analysis.state,
          confidence: analysis.confidence,
          strategy: analysis.strategy,
          reason: analysis.reason
        });

        // 如果置信度高，可以辅助策略决策
        if (analysis && analysis.confidence > 0.75 && this.strategy) {
          this.strategy.applyAIAnalysis(analysis);
        }

      } catch (error) {
        logger.error('AI市场分析失败', { error: error.message });
      }
    }, 3600000); // 1小时
  }

  // ========== AI日报生成（每日）==========

  startAIDailyReport() {
    // 每天中午12点生成日报 (新加坡时间 UTC+8)
    const schedule = () => {
      const now = new Date();
      const target = new Date();
      target.setHours(12, 0, 0, 0); // 中午12点
      
      if (now > target) {
        target.setDate(target.getDate() + 1);
      }
      
      const delay = target - now;
      
      setTimeout(async () => {
        await this.generateDailyReport();
        // 设置明天的定时
        schedule();
      }, delay);
    };
    
    schedule();
  }

  // ========== V4 核心決策循環 ==========

  startV4MainLoop() {
    // V4 決策循環：每分鐘執行一次
    const intervalMs = this.v4?.regime?.config?.update_interval_ms || v4Config?.regime?.update_interval_ms || 60000;
    setInterval(async () => {
      try {
        if (!this.v4.enabled) return;

        // 1. 獲取行情特徵
        const primarySymbol = this.strategy?.symbol || 'SOL/USDT';
        const klines = await this.binance.getKlines(primarySymbol, '1h', 100);
        const funding = await this.binance.getFundingRate(primarySymbol);
        
        // 2. Regime Detection
        const regime = await this.v4.regime.update(klines, { fundingRate: funding });
        await this.v4.eventStore.record('REGIME_UPDATE', regime);

        // 3. Risk Engine
        const account = await this.binance.getEquity();
        const riskPlan = this.v4.risk.compute({ equity: account.equity }, regime);
        await this.v4.eventStore.record('RISK_PLAN', riskPlan);

        // 4. Strategy Orchestrator
        const decision = this.v4.orchestrator.decide(regime, riskPlan);
        await this.v4.eventStore.record('ORCHESTRATOR_DECISION', decision);

        // 5. Dynamic Coin Selection (Regime-aware)
        if (regime.confidence > 0.7) {
          const selectedCoins = await this.v4.coinSelector.selectCoins(regime.state, 3);
          if (selectedCoins.length > 0) {
            await this.v4.eventStore.record('COIN_ROTATION', { selected: selectedCoins });
            // Bridge to legacy coin selector if applicable
            if (this.strategy && this.strategy.coinSelector) {
              this.strategy.coinSelector.setSelectedCoins(selectedCoins);
            }
          }
        }

        // 6. 橋接現有策略 (Backward Compatible)
        if (this.v4.mode !== 'shadow') {
          await this.applyV4DecisionToLegacy(decision);
        }

      } catch (error) {
        logger.error('[V4] 核心循環異常', { error: error.message });
      }
    }, intervalMs);
  }

  async applyV4DecisionToLegacy(decision) {
    // 將 V4 決策應用到 V3 策略
    if (this.strategy && decision.activeStrategy === 'PAUSE') {
      if (this.strategy.isRunning) {
        await this.strategy.stop();
        logger.warn('[V4] 策略已由 Orchestrator 暫停');
      }
    } else if (this.strategy && !this.strategy.isRunning && decision.activeStrategy !== 'PAUSE') {
      await this.strategy.start();
      logger.info('[V4] 策略已由 Orchestrator 恢復');
    }

    // 更新槓桿與風險參數
    if (this.strategy && decision.params.leverage) {
      // MatrixStrategyV3 可能沒有 direct updateLeverage，我們透過 binance client 設置並通知策略
      await this.binance.setLeverage(this.strategy.symbol, decision.params.leverage);
      if (typeof this.strategy.updateParameters === 'function') {
        this.strategy.updateParameters({ leverage: decision.params.leverage });
      }
    }
  }

  async generateDailyReport() {
    try {
      // 收集今日数据
      const dailySummary = await this.collectDailySummary();
      
      // AI生成报告
      const report = await this.aiReporter.generate(dailySummary);
      
      logger.info('📊 AI日报已生成');
      
      // 发送到Telegram
      if (this.telegram) {
        await this.telegram.sendMessage(report.summary);
      }

    } catch (error) {
      logger.error('生成AI日报失败', { error: error.message });
    }
  }

  // ========== 收集市场数据 ==========

  async collectMarketData() {
    const price = await this.binance.getPrice(this.strategy.symbol);
    const ticker = await this.binance.getTicker(this.strategy.symbol);
    const fundingRate = await this.binance.getFundingRate(this.strategy.symbol);
    
    // 获取技术指标（从策略获取）
    const strategyState = this.strategy.getState();
    
    return {
      adx: strategyState.lastMarketState?.indicators?.adx || 0,
      rsi: strategyState.lastMarketState?.indicators?.rsi || 50,
      volatility: strategyState.lastMarketState?.indicators?.volatility || 0,
      price,
      fundingRate: fundingRate.rate || 0,
      volume24h: parseFloat(ticker.quoteVolume) || 0,
      lastAIState: this.aiAnalyzer.lastResult?.state || 'unknown',
      lastAIConfidence: this.aiAnalyzer.lastResult?.confidence || 0
    };
  }

  // ========== 收集每日汇总 ==========

  async collectDailySummary() {
    const today = new Date().toISOString().split('T')[0];
    
    // 从交易历史数据库获取
    const todayTrades = this.tradeDB.queryTrades({
      startDate: new Date(today).getTime()
    });

    const stats = this.tradeDB.calculateStats(todayTrades);
    const equity = await this.binance.getEquity();

    return {
      date: today,
      pnl: stats.pnl,
      trades: stats.trades_count,
      winRate: stats.win_rate,
      activeStrategy: this.strategy.getStatus().currentMode || 'grid',
      switchCount: 0, // TODO: 从策略协调器获取
      topPerformer: 'grid',
      alerts: [],
      equity: equity.equity,
      gridTrades: todayTrades.filter(t => t.strategy === 'grid').length,
      sniperTrades: todayTrades.filter(t => t.strategy === 'sniper').length,
      fundingIncome: 0 // TODO: 从Funding策略获取
    };
  }

  async printStatus() {
    try {
      const equity = await this.binance.getEquity();
      const doctorStats = this.doctor.getStats();
      const strategyStatus = this.strategy.getStatus();
      const fuseStatus = this.superFuse ? this.superFuse.getStatus() : { currentLevel: 0 };
      const waterlineStatus = this.waterline ? this.waterline.getStatus() : { currentLevel: 'N/A' };
      const memoryStats = this.memoryCleaner.getMemoryStats();

      logger.info('========== 系統狀態 ==========');
      logger.info(`淨值: ${equity.equity.toFixed(2)} USDT`);
      logger.info(`未實現盈虧: ${equity.unrealizedPnl.toFixed(2)} USDT`);
      logger.info(`Care Level: ${doctorStats.careLevel}`);
      logger.info(`回撤: ${(doctorStats.currentDrawdown * 100).toFixed(2)}%`);
      logger.info(`熔斷級別: ${fuseStatus.currentLevel}/5`);
      logger.info(`水位線: ${waterlineStatus.currentLevel}`);
      logger.info(`策略運行: ${strategyStatus.isRunning ? '是' : '否'}`);
      logger.info(`當前模式: ${strategyStatus.currentMode || 'N/A'}`);
      logger.info(`總交易: ${strategyStatus.stats.totalTrades}`);
      logger.info(`內存使用: ${memoryStats.heapPercent}`);
      logger.info('=============================');
    } catch (error) {
      logger.error('獲取狀態失敗', { error: error.message });
    }
  }

  async shutdown() {
    logger.info('========================================');
    logger.info('正在關閉系統...');
    logger.info('========================================');

    try {
      // 创建最终备份
      logger.info('[0/15] 創建最終備份...');
      if (this.backup) {
        await this.backup.createBackup('shutdown');
      }

      // 1. 停止策略
      if (this.strategy && this.strategy.isRunning) {
        logger.info('[1/15] 停止策略...');
        await this.strategy.stop();
      }
      
      if (this.dualLeg && this.dualLeg.isRunning) {
        logger.info('[1/15] 停止 DualLeg Carry Engine...');
        this.dualLeg.stop();
      }

      // 2. 停止 Evolution
      if (this.evolution && this.evolution.isRunning) {
        logger.info('[2/15] 停止 Evolution...');
        await this.evolution.stop();
      }

      // 3. 停止外倉管理
      if (this.externalPosition && this.externalPosition.isRunning) {
        logger.info('[3/15] 停止外倉管理...');
        this.externalPosition.stop();
      }

      // 4. 停止系統維護
      if (this.maintenance && this.maintenance.isRunning) {
        logger.info('[4/15] 停止系統維護...');
        this.maintenance.stop();
      }

      // 5. 停止报告调度器
      if (this.reportScheduler) {
        logger.info('[5/15] 停止報告調度器...');
        this.reportScheduler.stop();
      }

      // 6. 停止所有保护模块
      if (this.superFuse) {
        logger.info('[6/15] 停止熔斷系統...');
        this.superFuse.stop();
      }

      if (this.waterline) {
        logger.info('[7/15] 停止水位線保護...');
        this.waterline.stop();
      }

      if (this.positionMonitor) {
        logger.info('[8/15] 停止倉位監控...');
        this.positionMonitor.stop();
      }

      // 7. 停止健康检查
      if (this.healthCheck) {
        logger.info('[9/15] 停止健康檢查...');
        this.healthCheck.stop();
      }

      // 8. 停止内存清理
      if (this.memoryCleaner) {
        logger.info('[10/15] 停止內存清理...');
        this.memoryCleaner.stop();
      }

      // 9. 停止备份系统
      if (this.backup) {
        logger.info('[11/15] 停止備份系統...');
        this.backup.stop();
      }

      // 10. 保存交易历史
      if (this.tradeDB) {
        logger.info('[12/15] 保存交易歷史...');
        await this.tradeDB.save();
      }

      // 11. 停止風控
      if (this.doctor && this.doctor.isRunning) {
        logger.info('[13/15] 停止 Doctor Guardian...');
        await this.doctor.stop();
      }

      // 12. 最后清理内存
      logger.info('[14/15] 最終內存清理...');
      if (this.memoryCleaner) {
        await this.memoryCleaner.forceClean();
      }

      // 13. 關閉 Binance 連接
      if (this.binance) {
        logger.info('[15/15] 關閉 Binance 連接...');
        await this.binance.close();
      }

      if (this.spot) {
        await this.spot.close().catch(() => {});
      }

      logger.info('========================================');
      logger.info('✅ 系統已安全關閉');
      logger.info('========================================');
      
      // 发送关闭通知
      if (this.telegram) {
        await this.telegram.notifySystemShutdown('正常關閉');
      }
      
      process.exit(0);
    } catch (error) {
      logger.error('❌ 關閉系統時出錯', { error: error.message });
      process.exit(1);
    }
  }
}

// 創建系統實例
const system = new AegisQuantSystem();

// 優雅退出處理
process.on('SIGINT', async () => {
  logger.warn('收到 SIGINT 信號');
  await system.shutdown();
});

process.on('SIGTERM', async () => {
  logger.warn('收到 SIGTERM 信號');
  await system.shutdown();
});

process.on('uncaughtException', (error) => {
  logger.error('未捕獲的異常', { error: error.message, stack: error.stack });
  system.shutdown();
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('未處理的 Promise 拒絕', { reason });
  const name = reason && typeof reason === 'object' ? reason.name : '';
  const msg = reason && typeof reason === 'object' ? reason.message : String(reason || '');
  if (name === 'RequestTimeout' || /timed out/i.test(msg)) {
    return;
  }
  system.shutdown();
});

// 啟動系統
(async () => {
  const retryDelayMs = parseInt(process.env.SYSTEM_BOOT_RETRY_DELAY) || 60000;
  while (true) {
    try {
      await system.initialize();
      await system.start();
      break;
    } catch (error) {
      logger.error('系統啟動失敗，稍後重試', { error: error.message, retryDelayMs });
      await new Promise(resolve => setTimeout(resolve, retryDelayMs));
    }
  }
})();

module.exports = AegisQuantSystem;
