// API 服務 - 為 Dashboard 提供數據
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const config = require('../config');
const logger = require('../utils/logger').api;
const TradingBudgetSettings = require('../backend/core/capital/TradingBudgetSettings');
const RuntimeSecrets = require('../backend/core/runtime/RuntimeSecrets');
const path = require('path');
const PerformanceReport = require('../backend/core/report/PerformanceReport');
const { registerLedgerRoutes } = require('./routes/ledger');
const { registerResearchRoutes } = require('./routes/research');
const { registerStrategiesRoutes } = require('./routes/strategies');
const { registerReconcileRoutes } = require('./routes/reconcile');
const { registerAlphaHealthRoutes } = require('./routes/alpha_health');

class ApiServer {
  constructor(binanceClient, strategy, doctor, evolution, coinPool, maintenance, externalPosition, profitIsolator = null, tradeDB = null, capitalManager = null, weekendDual = null, dualLeg = null) {
    this.binance = binanceClient;
    this.strategy = strategy;
    this.doctor = doctor;
    this.evolution = evolution;
    this.coinPool = coinPool;
    this.maintenance = maintenance;
    this.externalPosition = externalPosition;
    this.profitIsolator = profitIsolator;
    this.tradeDB = tradeDB; // 🆕 添加交易历史数据库
    this.capitalManager = capitalManager; // 🆕 资金池管理器
    this.weekendDual = weekendDual; // 🆕 周末双向控制器
    this.dualLeg = dualLeg;
    this.v4 = null; // 🆕 v4 模組
    
    this.app = express();
    this.setupMiddleware();
    this.setupRoutes();
  }

  setV4Modules(v4) {
    this.v4 = v4;
    const v4Routes = require('./routes/v4')(v4);
    this.app.use('/api/v4', v4Routes);
    logger.info('API v4 routes mounted');
  }

  setupMiddleware() {
    this.app.use(helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          "script-src": ["'self'", "'unsafe-inline'", "https:", "data:"],
          "script-src-attr": ["'unsafe-inline'"]
        }
      }
    }));
    
    // ✅ 修复 CORS 配置 (Low #26)
    this.app.use(cors({
      origin: process.env.DASHBOARD_URL || '*', // 生产环境应设置为具体域名
      methods: ['GET', 'POST', 'PUT', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key']
    }));
    
    this.app.use(compression());
    this.app.use(express.json());
    
    // 請求日誌
    this.app.use((req, res, next) => {
      logger.info(`${req.method} ${req.path}`);
      next();
    });
    
    // ✅ 基础身份验证 (Low #25)
    // 仅在设置了 API_SECRET 时启用
    if (process.env.API_SECRET) {
        this.app.use((req, res, next) => {
            // 跳过健康检查
            if (req.path === '/health') return next();
            // 跳过 Dashboard 静态资源（只保护 /api/*）
            if (!req.path.startsWith('/api/')) return next();
            
            const apiKey = req.headers['x-api-key'] || req.query.api_key;
            if (apiKey !== process.env.API_SECRET) {
                return res.status(401).json({ error: 'Unauthorized' });
            }
            next();
        });
    }
  }

  setupRoutes() {
    const dashboardDir = path.join(__dirname, '../../dashboard');
    this.app.use('/', express.static(dashboardDir));

    // ========== 健康檢查 (Low #30) ==========
    this.app.get('/health', async (req, res) => {
      const health = {
        status: 'ok',
        timestamp: Date.now(),
        uptime: process.uptime(),
        memory: process.memoryUsage(),
        services: {
            binance: this.binance.isConnected,
            strategy: this.strategy.isRunning,
            guardian: this.doctor.isRunning,
            tradeDB: !!this.tradeDB
        }
      };
      
      // 如果核心服务挂了，返回 503
      if (!health.services.binance || !health.services.strategy) {
          health.status = 'degraded';
          // res.status(503).json(health); // 暂时不返回 503，以免负载均衡器踢出
      }
      
      res.json(health);
    });

    registerLedgerRoutes(this.app);
    registerResearchRoutes(this.app);
    registerStrategiesRoutes(this.app);
    registerReconcileRoutes(this.app);
    registerAlphaHealthRoutes(this.app);

    this.app.get('/api/dualleg/status', async (req, res) => {
      try {
        if (!this.dualLeg || typeof this.dualLeg.getStatus !== 'function') {
          return res.json({ available: false, status: { enabled: false }, timestamp: Date.now() });
        }
        res.json({ available: true, status: this.dualLeg.getStatus(), timestamp: Date.now() });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    });

    this.app.get('/api/dualleg/equity', async (req, res) => {
      try {
        if (!this.dualLeg || typeof this.dualLeg.getPaperEquityCurve !== 'function') {
          return res.json({ available: false, points: [], timestamp: Date.now() });
        }
        const limit = parseInt(req.query.limit) || 500;
        const points = this.dualLeg.getPaperEquityCurve(limit);
        res.json({ available: true, points, timestamp: Date.now() });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    });

    this.app.get('/api/dualleg/trades', async (req, res) => {
      try {
        if (!this.tradeDB || typeof this.tradeDB.queryTrades !== 'function') {
          return res.json({ available: false, trades: [], timestamp: Date.now() });
        }
        const limit = parseInt(req.query.limit) || 200;
        const rows = this.tradeDB.queryTrades({ limit: Math.min(5000, Math.max(1, limit)) });
        const trades = (rows || []).filter(t => typeof t.strategy === 'string' && t.strategy.startsWith('dualleg:'));
        res.json({ available: true, trades, timestamp: Date.now() });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    });

    this.app.post('/api/dualleg/paper/reset', async (req, res) => {
      try {
        if (!this.dualLeg || typeof this.dualLeg.resetPaperLedger !== 'function') {
          return res.status(400).json({ error: 'dualleg not available' });
        }
        this.dualLeg.resetPaperLedger();
        res.json({ ok: true, timestamp: Date.now() });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    });

    this.app.post('/api/dualleg/tick', async (req, res) => {
      try {
        if (!this.dualLeg || typeof this.dualLeg.tick !== 'function') {
          return res.status(400).json({ error: 'dualleg not available' });
        }
        await this.dualLeg.tick();
        res.json({ ok: true, status: this.dualLeg.getStatus(), timestamp: Date.now() });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    });

    this.app.get('/api/report/performance', async (req, res) => {
      try {
        const rawDays = String(req.query.days || '30,90');
        const daysList = rawDays.split(',').map(s => parseInt(s.trim())).filter(n => Number.isFinite(n) && n > 0);
        const uniqDays = Array.from(new Set(daysList.length ? daysList : [30, 90])).slice(0, 6);

        const now = Date.now();
        const periods = [];

        for (const days of uniqDays) {
          const start = now - days * 24 * 60 * 60 * 1000;
          const end = now;

          const incomeRows = await PerformanceReport.fetchIncomeHistoryAll(this.binance, {
            startTime: start,
            endTime: end,
            limit: 1000,
            maxPages: 60
          });
          const binanceIncome = PerformanceReport.summarizeIncome(incomeRows);
          const tradeIdToStrategy = await PerformanceReport.buildTradeIdToStrategyMap(this.binance, incomeRows, { startTime: start, endTime: end });
          const binanceByStrategy = PerformanceReport.summarizeIncomeByStrategy(incomeRows, { tradeIdToStrategy });

          const internalByStrategy = PerformanceReport.summarizeInternalTrades(this.tradeDB, { startTime: start, endTime: end });
          const internalNet = internalByStrategy.reduce((sum, r) => sum + (Number(r.net) || 0), 0);

          periods.push({
            days,
            startTime: start,
            endTime: end,
            startBJ: PerformanceReport.beijingTimeString(start),
            endBJ: PerformanceReport.beijingTimeString(end),
            binanceIncome,
            binanceByStrategy,
            internalNet,
            internalByStrategy,
            note: incomeRows.length === 0 ? 'Binance income为空或无权限/测试网' : 'Binance income口径（账户级）'
          });
        }

        const markdown = PerformanceReport.markdownTable(periods);
        const markdownByStrategy = PerformanceReport.markdownTableByStrategy(periods);
        res.json({ ok: true, asOf: now, asOfBJ: PerformanceReport.beijingTimeString(now), periods, markdown, markdownByStrategy });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    });

    // ========== 實盤總覽（頁面 1）==========
    this.app.get('/api/status', async (req, res) => {
      try {
        const [equity, positions, doctorStats, strategyStatus] = await Promise.all([
          this.binance.getEquity(),
          this.binance.getPositions(),
          Promise.resolve(this.doctor.getStats()),
          Promise.resolve(this.strategy.getStatus())
        ]);

        // 獲取市場指標
        const klines = await this.binance.getKlines('BTC/USDT', '1h', 100);
        const TechnicalIndicators = require('../backend/core/strategy/indicators');
        const marketState = TechnicalIndicators.analyzeMarketState(klines);
        const fundingRate = await this.binance.getFundingRate('BTC/USDT');

        // 计算今日盈亏（USDT）
        const startEquity = this.doctor.startEquity || equity.equity;
        const dailyPnlUSDT = equity.equity - startEquity;
        const budgetSettings = TradingBudgetSettings.getInstance();
        const budgetConfig = budgetSettings.getSettings();
        const effectiveBudget = budgetSettings.getEffectiveTotalBudgetUSDT(equity.equity, config.multiCoin?.totalCapital || 2000);

        res.json({
          equity: equity.equity.toFixed(2),
          balance: equity.balance.toFixed(2),
          unrealizedPnl: equity.unrealizedPnl.toFixed(2),
          dailyPnl: doctorStats.dailyPnL.toFixed(2), // 百分比（保留兼容）
          dailyPnlUSDT: dailyPnlUSDT.toFixed(2), // 🆕 USDT 数值
          positionsCount: positions.length,
          careLevel: doctorStats.careLevel,
          tradingBudget: {
            enabled: budgetConfig.enabled,
            totalBudgetUSDT: budgetConfig.totalBudgetUSDT,
            reservePercent: budgetSettings.getReservePercent(config.multiCoin?.reservePercent),
            perCoinPercents: budgetConfig.perCoinPercents || {},
            effectiveBudgetUSDT: Number.isFinite(effectiveBudget) ? Number(effectiveBudget).toFixed(2) : null,
            updatedAt: budgetConfig.updatedAt
          },
          indicators: {
            adx: marketState.indicators.adx,
            rsi: marketState.indicators.rsi,
            trend: marketState.trend,
            fundingRate: (fundingRate.rate * 100).toFixed(4) + '%'
          },
          strategyStatus: {
            isRunning: strategyStatus.isRunning,
            mode: strategyStatus.currentMode || (strategyStatus.multiCoin ? 'Multi-Coin' : 'Standby'),
            totalTrades: strategyStatus.stats.totalTrades,
            multiCoin: strategyStatus.multiCoin // 🆕 透传多币种状态
          },
          timestamp: Date.now()
        });
      } catch (error) {
        logger.error('獲取狀態失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    this.app.get('/api/budget', async (req, res) => {
      try {
        const budgetSettings = TradingBudgetSettings.getInstance();
        const equity = await this.binance.getEquity();
        const settings = budgetSettings.getSettings();
        const effectiveBudget = budgetSettings.getEffectiveTotalBudgetUSDT(equity.equity, config.multiCoin?.totalCapital || 2000);
        res.json({
          settings,
          effectiveBudgetUSDT: Number.isFinite(effectiveBudget) ? Number(effectiveBudget).toFixed(2) : null,
          equity: equity.equity.toFixed(2),
          timestamp: Date.now()
        });
      } catch (error) {
        logger.error('获取预算配置失败', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    this.app.post('/api/budget', async (req, res) => {
      try {
        const budgetSettings = TradingBudgetSettings.getInstance();
        const updated = budgetSettings.updateFromApi(req.body || {});
        res.json({ ok: true, settings: updated, timestamp: Date.now() });
      } catch (error) {
        logger.error('保存预算配置失败', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    this.app.get('/api/runtime/status', async (req, res) => {
      try {
        const status = RuntimeSecrets.getInstance().getStatus();
        res.json({ status, timestamp: Date.now() });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    });

    this.app.post('/api/runtime/binance', async (req, res) => {
      try {
        const { apiKey, apiSecret, testnet } = req.body || {};
        if (!apiKey || !apiSecret) {
          return res.status(400).json({ error: 'apiKey and apiSecret are required' });
        }
        RuntimeSecrets.getInstance().setBinance({ apiKey, apiSecret, testnet });
        this.binance.setRuntimeCredentials({ apiKey, apiSecret, testnet });
        await this.binance.init();
        res.json({ ok: true, status: RuntimeSecrets.getInstance().getStatus(), timestamp: Date.now() });
      } catch (error) {
        logger.error('绑定Binance凭证失败', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    this.app.post('/api/runtime/email', async (req, res) => {
      try {
        const { user, password, to, host, port } = req.body || {};
        if (!user || !password || !to) {
          return res.status(400).json({ error: 'user, password and to are required' });
        }
        RuntimeSecrets.getInstance().setEmail({ user, password, to, host, port });
        res.json({ ok: true, status: RuntimeSecrets.getInstance().getStatus(), timestamp: Date.now() });
      } catch (error) {
        logger.error('绑定邮箱凭证失败', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    this.app.get('/api/profit-isolation/status', async (req, res) => {
      try {
        if (!this.profitIsolator) return res.json({ enabled: false, available: false, timestamp: Date.now() });
        res.json({ available: true, status: this.profitIsolator.getStatus(), timestamp: Date.now() });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    });

    this.app.post('/api/profit-isolation/settings', async (req, res) => {
      try {
        if (!this.profitIsolator) return res.status(400).json({ error: 'profit isolator not available' });
        const status = this.profitIsolator.updateSettings(req.body || {});
        res.json({ ok: true, status, timestamp: Date.now() });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    });

    this.app.post('/api/profit-isolation/run', async (req, res) => {
      try {
        if (!this.profitIsolator) return res.status(400).json({ error: 'profit isolator not available' });
        const result = await this.profitIsolator.runOnce('manual');
        res.json({ ok: true, result, timestamp: Date.now() });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    });

    this.app.get('/api/dashboard/overview', async (req, res) => {
      try {
        const [equity, positions, doctorStats, strategyStatus] = await Promise.all([
          this.binance.getEquity(),
          this.binance.getPositions(),
          Promise.resolve(this.doctor.getStats()),
          Promise.resolve(this.strategy.getStatus())
        ]);

        const activeOrderCount = strategyStatus?.multiCoin?.coinStates
          ? strategyStatus.multiCoin.coinStates.reduce((sum, c) => sum + (Number(c.activeOrders) || 0), 0)
          : (Array.isArray(strategyStatus?.activeOrders) ? strategyStatus.activeOrders.length : 0);

        res.json({
          services: {
            binance: this.binance.isConnected,
            strategy: this.strategy.isRunning,
            guardian: this.doctor.isRunning
          },
          equity: {
            equity: equity.equity,
            balance: equity.balance,
            unrealizedPnl: equity.unrealizedPnl
          },
          risk: {
            careLevel: doctorStats.careLevel,
            currentDrawdown: doctorStats.currentDrawdown,
            dailyPnL: doctorStats.dailyPnL,
            adoptedPositions: doctorStats.adoptedPositions
          },
          strategy: {
            isRunning: strategyStatus.isRunning,
            reduceOnlyMode: strategyStatus.reduceOnlyMode,
            currentMode: strategyStatus.currentMode,
            multiCoin: strategyStatus.multiCoin || null,
            protections: strategyStatus.protections || null
          },
          profitIsolation: this.profitIsolator ? this.profitIsolator.getStatus() : null,
          counts: {
            positions: positions.length,
            activeOrdersEstimated: activeOrderCount
          },
          timestamp: Date.now()
        });
      } catch (error) {
        logger.error('获取Dashboard概览失败', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    this.app.get('/api/account/snapshot', async (req, res) => {
      try {
        const equity = await this.binance.getEquity();
        res.json(equity);
      } catch (error) {
        logger.error('獲取賬戶快照失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // ========== 實盤曲線（頁面 2）==========
    this.app.get('/api/profit_details', async (req, res) => {
      try {
        // TODO: 從數據庫查詢歷史淨值數據
        // 暫時返回空數據提示
        
        const equityHistory = this.doctor.equityHistory || [];
        
        if (equityHistory.length === 0) {
          res.json({
            message: 'Waiting for more data to draw curve...',
            dataPoints: 0
          });
          return;
        }

        const chartData = equityHistory.map(h => ({
          timestamp: h.timestamp,
          equity: h.equity
        }));

        res.json({
          chartData,
          dataPoints: chartData.length,
          timestamp: Date.now()
        });
      } catch (error) {
        logger.error('獲取盈虧明細失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // ========== 交易明細匯總（頁面 2 新增）==========
    this.app.get('/api/trading/summary', async (req, res) => {
      try {
        // 1. 获取真实资金流水 (从 Binance API) - 最准确的 PnL
        const today = new Date().toISOString().split('T')[0];
        const todayStart = new Date(today).getTime();
        
        let realPnL = 0;
        let realFunding = 0;
        let realCommission = 0;
        let hasRealIncomeData = false;

        try {
          // 获取资金流水（Realized PnL, Funding Fee, Commission）
          const incomeHistory = await this.binance.getIncomeHistory(null, todayStart, 100);
          if (incomeHistory && incomeHistory.length > 0) {
            hasRealIncomeData = true;
            incomeHistory.forEach(item => {
              if (item.incomeType === 'REALIZED_PNL') realPnL += item.income;
              if (item.incomeType === 'FUNDING_FEE') realFunding += item.income;
              if (item.incomeType === 'COMMISSION') realCommission += item.income;
            });
            // 总 Realized PnL 包括资金费和手续费
            realPnL = realPnL + realFunding + realCommission; 
          }
        } catch (err) {
          logger.warn('获取真实资金流水失败，使用内部记录', { error: err.message });
        }

        // 2. 从 TradeHistoryDB 获取策略交易数据
        let todayTrades = [];
        let recentTradesFormatted = [];
        let botPnL = 0;
        let winRate = '0%';
        let tradesCount = 0;
        
        if (this.tradeDB) {
          todayTrades = this.tradeDB.queryTrades({
            startDate: todayStart
          });
          
          // 计算策略统计
          if (todayTrades.length > 0) {
            const stats = this.tradeDB.calculateStats(todayTrades);
            botPnL = stats.pnl || 0;
            winRate = stats.win_rate.toFixed(2) + '%';
            tradesCount = stats.closed_trades_count || stats.trades_count; // 优先使用平仓数
          }
          
          // 获取最近交易记录
          const recentTrades = this.tradeDB.queryTrades({ limit: 20 });
          recentTradesFormatted = recentTrades.map(trade => ({
            time: new Date(trade.timestamp).toLocaleString('zh-TW', {
              month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
            }),
            symbol: trade.symbol,
            type: trade.side === 'buy' ? 'open' : 'close',
            side: trade.side,
            price: parseFloat(trade.price.toFixed(2)),
            amount: parseFloat(trade.quantity.toFixed(4)),
            pnl: trade.pnl ? parseFloat(trade.pnl.toFixed(2)) : 0,
            strategy: trade.strategy || 'unknown'
          }));
        }
        
        // 3. 收益分解
        const breakdown = {
          trendSniper: 0,
          gridCashFlow: 0,
          fundingRate: realFunding, // 使用真实的资金费
          volatility: 0
        };
        
        if (this.tradeDB && todayTrades.length > 0) {
          todayTrades.forEach(trade => {
            const pnl = trade.pnl || 0;
            const strategy = trade.strategy || '';
            
            // 🆕 兼容多種策略命名格式 (例如 "Sniper", "Matrix:Sniper", "Matrix:Grid")
            if (strategy.includes('Sniper')) breakdown.trendSniper += pnl;
            else if (strategy.includes('Grid')) breakdown.gridCashFlow += pnl;
            else if (strategy.includes('dualleg')) breakdown.fundingRate += pnl;
            else if (strategy.includes('Volatility')) breakdown.volatility += pnl;
          });
        }

        // 4. 决定最终显示的 PnL
        // 如果有真实流水数据，优先使用真实数据（这就和 App 一致了）
        // 否则回退到 Bot 内部记录
        const finalPnL = hasRealIncomeData ? realPnL : botPnL;
        const finalCommission = hasRealIncomeData ? realCommission : 0;

        res.json({
          todayPnL: parseFloat(finalPnL.toFixed(2)),
          winRate,
          fundingIncome: parseFloat(realFunding.toFixed(2)),
          tradesCount: tradesCount,
          breakdown: {
            trendSniper: parseFloat(breakdown.trendSniper.toFixed(2)),
            gridCashFlow: parseFloat(breakdown.gridCashFlow.toFixed(2)),
            fundingRate: parseFloat(breakdown.fundingRate.toFixed(2)),
            volatility: parseFloat(breakdown.volatility.toFixed(2))
          },
          tradingFees: parseFloat(finalCommission.toFixed(2)),
          recentTrades: recentTradesFormatted,
          hasRealData: recentTradesFormatted.length > 0, 
          timestamp: Date.now(),
          dataSource: hasRealIncomeData ? 'binance_income' : 'internal_db' // 调试标记
        });
      } catch (error) {
        logger.error('獲取交易明細失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // ========== Evolution（頁面 3）==========
    this.app.get('/api/evolution/status', async (req, res) => {
      try {
        const status = this.evolution.getStatus();
        res.json(status);
      } catch (error) {
        logger.error('獲取 Evolution 狀態失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // 獲取當前系統指標
    this.app.get('/api/evolution/metrics', async (req, res) => {
      try {
        const metrics = await this.evolution.getCurrentMetrics();
        res.json({
          metrics,
          timestamp: Date.now()
        });
      } catch (error) {
        logger.error('獲取系統指標失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // 獲取每日指標數據（用於圖表）
    this.app.get('/api/evolution/daily-metrics', (req, res) => {
      try {
        const days = parseInt(req.query.days) || 15;
        const metrics = this.evolution.getDailyMetrics(days);
        
        res.json({
          metrics,
          days,
          timestamp: Date.now()
        });
      } catch (error) {
        logger.error('獲取每日指標失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    this.app.get('/api/evolution/logs', async (req, res) => {
      try {
        const logs = this.evolution.getLogs();
        
        if (logs.length === 0) {
          res.json({
            message: 'No evolution data yet',
            logs: []
          });
          return;
        }

        res.json({ logs });
      } catch (error) {
        logger.error('獲取 Evolution 日誌失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    this.app.post('/api/evolution/rollback', async (req, res) => {
      try {
        const result = await this.evolution.rollback();
        res.json({ success: result });
      } catch (error) {
        logger.error('回滾失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // ========== 策略配置（頁面 4）==========
    this.app.get('/api/strategies', async (req, res) => {
      try {
        const status = this.strategy.getStatus();
        res.json({
          currentMode: status.currentMode,
          isRunning: status.isRunning,
          reduceOnlyMode: status.reduceOnlyMode,
          parameters: {
            adxThreshold: config.strategy.adxThreshold,
            gridMinLayers: config.strategy.grid.minLayers,
            gridMaxLayers: config.strategy.grid.maxLayers,
            gridSpacingMin: config.strategy.grid.spacingMin,
            gridSpacingMax: config.strategy.grid.spacingMax
          }
        });
      } catch (error) {
        logger.error('獲取策略配置失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    this.app.get('/api/strategy/status', async (req, res) => {
      try {
        const status = this.strategy.getStatus();
        res.json(status);
      } catch (error) {
        logger.error('獲取策略狀態失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    this.app.post('/api/strategy/start', async (req, res) => {
      try {
        await this.strategy.start();
        res.json({ success: true, message: '策略已啟動' });
      } catch (error) {
        logger.error('啟動策略失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    this.app.post('/api/strategy/stop', async (req, res) => {
      try {
        await this.strategy.stop();
        res.json({ success: true, message: '策略已停止' });
      } catch (error) {
        logger.error('停止策略失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    this.app.post('/api/strategy/reduce_only', async (req, res) => {
      try {
        const { enabled } = req.body;
        this.strategy.setReduceOnlyMode(enabled);
        res.json({ success: true, reduceOnlyMode: enabled });
      } catch (error) {
        logger.error('設置僅減倉模式失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // ========== 風控中心（頁面 5）==========
    this.app.get('/api/risk/status', async (req, res) => {
      try {
        const stats = this.doctor.getStats();
        const exposure = await this.doctor.calculateExposure();
        
        res.json({
          careLevel: stats.careLevel,
          currentDrawdown: stats.currentDrawdown.toFixed(4),
          dailyPnL: stats.dailyPnL.toFixed(2),
          exposure: {
            gross: exposure.gross.toFixed(2),
            net: exposure.net.toFixed(2),
            long: exposure.long.toFixed(2),
            short: exposure.short.toFixed(2),
            hedgedRatio: (exposure.hedgedRatio * 100).toFixed(2) + '%'
          },
          adoptedPositions: stats.adoptedPositions,
          apiHealth: stats.apiHealth,
          timestamp: Date.now()
        });
      } catch (error) {
        logger.error('獲取風控狀態失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    this.app.post('/api/risk/flatten_adopted', async (req, res) => {
      try {
        await this.doctor.flattenAdoptedPositions();
        res.json({ success: true, message: '外部倉位已平倉' });
      } catch (error) {
        logger.error('平倉外部倉位失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    this.app.post('/api/risk/panic', async (req, res) => {
      try {
        const result = await this.doctor.panic();
        res.json(result);
      } catch (error) {
        logger.error('Panic 執行失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // ========== 賬戶操作（頁面 6）==========
    this.app.get('/api/positions', async (req, res) => {
      try {
        const positions = await this.binance.getPositions();
        res.json({ positions });
      } catch (error) {
        logger.error('獲取持倉失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    this.app.get('/api/open-orders', async (req, res) => {
      try {
        const symbol = req.query.symbol;
        if (symbol) {
          const orders = await this.binance.getOpenOrders(symbol);
          return res.json({ symbol, total: orders.length, orders });
        }

        const positions = await this.binance.getPositions();
        const positionSymbols = new Set(positions.map(p => p.symbol).filter(Boolean));
        const selected = this.strategy?.coinSelector?.getSelectedCoins?.() || [];
        const selectedSymbols = new Set(selected.map(c => c?.symbol).filter(Boolean));
        const coinStateSymbols = this.strategy?.coinStates ? new Set(this.strategy.coinStates.keys()) : new Set();
        const knownSymbols = new Set([...positionSymbols, ...selectedSymbols, ...coinStateSymbols]);

        const symbols = [];
        let total = 0;
        for (const s of knownSymbols) {
          const orders = await this.binance.getOpenOrders(s);
          total += orders.length;
          symbols.push({ symbol: s, count: orders.length });
        }
        symbols.sort((a, b) => b.count - a.count);

        res.json({ total, symbols });
      } catch (error) {
        logger.error('獲取挂單失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    this.app.post('/api/positions/close', async (req, res) => {
      try {
        const { symbol } = req.body;
        const result = await this.binance.closePosition(symbol);
        res.json({ 
          success: true, 
          message: `${symbol} 平倉成功`,
          result 
        });
      } catch (error) {
        logger.error('平倉失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    this.app.post('/api/positions/close_all', async (req, res) => {
      try {
        const results = await this.binance.closeAllPositions();
        res.json({ success: true, closedCount: results.length });
      } catch (error) {
        logger.error('全部平倉失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // ========== 系統日誌 ==========
    this.app.get('/api/logs', async (req, res) => {
      try {
        const { category, limit = 100 } = req.query;
        
        // TODO: 從日誌文件讀取
        // 暫時返回提示
        res.json({
          message: 'Log streaming (use WebSocket for real-time)',
          category,
          limit
        });
      } catch (error) {
        logger.error('獲取日誌失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // AI 實時活動日誌
    this.app.get('/api/ai/activity', (req, res) => {
      try {
        const limit = parseInt(req.query.limit) || 50;
        
        // 從內存中獲取 AI 活動日誌
        const activities = this.getAiActivities(limit);
        
        res.json({
          activities,
          count: activities.length,
          timestamp: Date.now()
        });
      } catch (error) {
        logger.error('獲取 AI 活動失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // 持倉總覽 API
    this.app.get('/api/holdings/summary', async (req, res) => {
      try {
        const positions = await this.binance.getPositions();
        
        let longTotal = 0;
        let shortTotal = 0;
        const holdings = [];
        
        for (const pos of positions) {
          const notional = Math.abs(pos.notional);
          if (pos.side === 'long') {
            longTotal += notional;
          } else {
            shortTotal += notional;
          }
          
          holdings.push({
            symbol: pos.symbol,
            side: pos.side,
            amount: pos.contracts,
            notional: pos.notional,
            unrealizedPnl: pos.unrealizedPnl
          });
        }
        
        res.json({
          count: positions.length,
          total: longTotal + shortTotal,
          long: longTotal,
          short: shortTotal,
          holdings
        });
      } catch (error) {
        logger.error('獲取持倉總覽失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // 風控實時活動日誌
    this.app.get('/api/risk/activity', (req, res) => {
      try {
        const limit = parseInt(req.query.limit) || 50;
        
        // 從內存中獲取風控活動日誌
        const activities = this.getRiskActivities(limit);
        
        res.json({
          activities,
          count: activities.length,
          guardianStatus: this.doctor.isRunning ? 'running' : 'stopped',
          careLevel: this.doctor.getCareLevel(),
          timestamp: Date.now()
        });
      } catch (error) {
        logger.error('獲取風控活動失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // ========== 幣池管理（新增）==========
    
    // 獲取幣池數據
    this.app.get('/api/coinpool', (req, res) => {
      try {
        const pool = this.coinPool.getCoinPool();
        const stats = this.coinPool.getPoolStats();
        
        res.json({
          pool,
          stats,
          timestamp: Date.now()
        });
      } catch (error) {
        logger.error('獲取幣池失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // 刷新幣池
    this.app.post('/api/coinpool/refresh', async (req, res) => {
      try {
        await this.coinPool.initializeCoinPool();
        const pool = this.coinPool.getCoinPool();
        const stats = this.coinPool.getPoolStats();
        
        res.json({
          success: true,
          pool,
          stats,
          timestamp: Date.now()
        });
      } catch (error) {
        logger.error('刷新幣池失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // 獲取 AI 推薦幣種
    this.app.get('/api/coinpool/recommended', (req, res) => {
      try {
        const count = parseInt(req.query.count) || 5;
        const recommended = this.coinPool.getRecommendedCoins(count);
        
        res.json({
          recommended,
          count: recommended.length,
          timestamp: Date.now()
        });
      } catch (error) {
        logger.error('獲取推薦幣種失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // ========== 系統維護（新增）==========
    
    // 獲取維護狀態
    this.app.get('/api/maintenance/status', (req, res) => {
      try {
        const status = this.maintenance.getMaintenanceStatus();
        res.json(status);
      } catch (error) {
        logger.error('獲取維護狀態失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // 手動觸發死倉清理
    this.app.post('/api/maintenance/clean-dead-positions', async (req, res) => {
      try {
        const cleaned = await this.maintenance.checkAndCleanDeadPositions();
        res.json({
          success: true,
          cleaned,
          message: `清理了 ${cleaned} 個死倉`,
          timestamp: Date.now()
        });
      } catch (error) {
        logger.error('清理死倉失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // 手動觸發垃圾清理
    this.app.post('/api/maintenance/clean-garbage', async (req, res) => {
      try {
        const results = await this.maintenance.cleanupSystemGarbage();
        res.json({
          success: true,
          results,
          timestamp: Date.now()
        });
      } catch (error) {
        logger.error('清理垃圾失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // 系統健康檢查
    this.app.get('/api/maintenance/health', async (req, res) => {
      try {
        const health = await this.maintenance.systemHealthCheck();
        res.json(health);
      } catch (error) {
        logger.error('健康檢查失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // ========== 外倉管理（新增）==========
    
    // 識別外倉
    this.app.get('/api/external-position/identify', async (req, res) => {
      try {
        const result = await this.externalPosition.identifyExternalPositions();
        res.json(result);
      } catch (error) {
        logger.error('識別外倉失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // 獲取詳細報告
    this.app.get('/api/external-position/report', async (req, res) => {
      try {
        const report = await this.externalPosition.getDetailedReport();
        res.json(report);
      } catch (error) {
        logger.error('獲取外倉報告失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // 接管外倉
    this.app.post('/api/external-position/takeover', async (req, res) => {
      try {
        const { positions, strategy, autoDigest } = req.body;
        
        if (!positions || !Array.isArray(positions) || positions.length === 0) {
          return res.status(400).json({ error: '請提供要接管的倉位' });
        }

        const result = await this.externalPosition.takeoverExternalPositions(positions, {
          digestStrategy: strategy || 'grid',
          autoDigest: autoDigest !== false
        });

        res.json(result);
      } catch (error) {
        logger.error('接管外倉失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // 釋放倉位
    this.app.post('/api/external-position/release', async (req, res) => {
      try {
        const { symbol } = req.body;
        
        if (!symbol) {
          return res.status(400).json({ error: '請提供倉位符號' });
        }

        const result = this.externalPosition.releasePosition(symbol);
        res.json(result);
      } catch (error) {
        logger.error('釋放倉位失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // 獲取管理狀態
    this.app.get('/api/external-position/status', (req, res) => {
      try {
        const status = this.externalPosition.getStatus();
        res.json(status);
      } catch (error) {
        logger.error('獲取外倉狀態失敗', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });

    // ========== 资金池和周末双向路由（新增）==========
    this.setupCapitalPoolRoutes();
    this.setupWeekendDualRoutes();
    
    // 404
    this.app.use((req, res) => {
      res.status(404).json({ error: 'Not Found' });
    });
  }

  // 生成模擬 AI 活動數據
  getAiActivities(limit = 50) {
    // 這裡生成模擬數據，實際應該從日誌系統或事件隊列獲取
    const now = Date.now();
    const activities = [];
    
    // 模擬活動類型
    const activityTypes = [
      { 
        type: 'whale', 
        badge: 'whale',
        messages: [
          '檢測到巨鯨活動：BTC 轉入交易所 1,250 BTC',
          '巨鯨錢包活動：ETH 大額轉出 8,500 ETH',
          '異常交易量：BTC 5分鐘內成交量暴增 300%',
          '鯨魚地址監控：0x7a2...4f3 轉出 15,000 ETH'
        ]
      },
      { 
        type: 'signal', 
        badge: 'bullish',
        messages: [
          '看漲信號：BTC RSI 突破 70，MACD 金叉形成',
          '多頭信號：ETH 突破關鍵阻力位 $3,500',
          '趨勢信號：BNB 進入強勢上漲通道',
          '技術指標：BTC 布林帶收窄，即將突破'
        ]
      },
      { 
        type: 'signal', 
        badge: 'bearish',
        messages: [
          '看跌信號：BTC 跌破支撐位 $94,000',
          '空頭信號：ETH RSI 超賣，建議觀望',
          '風險警告：市場恐慌指數上升至 75',
          '技術分析：BTC 形成頭肩頂形態'
        ]
      },
      { 
        type: 'order', 
        badge: 'order',
        messages: [
          'AI 下單：BTC/USDT 市價買入 0.015 BTC @ $95,234',
          'AI 平倉：ETH/USDT 賣出 0.5 ETH，盈利 +$47.5',
          'AI 建倉：BNB/USDT 買入 5 BNB @ $612.34',
          '網格訂單：BTC 掛單買入 @ $94,800',
          '趨勢狙擊：ETH 追漲訂單執行 @ $3,487'
        ]
      },
      { 
        type: 'alert', 
        badge: 'alert',
        messages: [
          '風險提示：當前回撤達到 -2.5%',
          '資金費率警告：BTC 資金費率異常高 0.15%',
          '倉位警告：總倉位超過 70%，建議減倉',
          '波動警告：市場波動率升高，注意止損'
        ]
      }
    ];
    
    // 生成最近的活動記錄
    for (let i = 0; i < limit; i++) {
      const timeOffset = Math.floor(Math.random() * 3600000) + (i * 10000); // 隨機時間
      const activityType = activityTypes[Math.floor(Math.random() * activityTypes.length)];
      const message = activityType.messages[Math.floor(Math.random() * activityType.messages.length)];
      
      const timestamp = now - timeOffset;
      const time = new Date(timestamp).toLocaleTimeString('zh-TW', { 
        hour: '2-digit', 
        minute: '2-digit',
        second: '2-digit'
      });
      
      activities.push({
        id: `activity_${timestamp}_${i}`,
        type: activityType.type,
        badge: activityType.badge,
        message,
        time,
        timestamp
      });
    }
    
    // 按時間倒序排列（最新的在最前面）
    return activities.sort((a, b) => b.timestamp - a.timestamp);
  }

  // 生成模擬風控活動數據
  getRiskActivities(limit = 50) {
    const now = Date.now();
    const activities = [];
    
    // 風控活動類型
    const activityTypes = [
      { 
        type: 'check', 
        badge: 'check',
        messages: [
          '✓ 回撤檢查：當前回撤 -0.5%，狀態正常',
          '✓ 倉位檢查：總倉位 45%，未超限',
          '✓ API 健康檢查：延遲 125ms，狀態良好',
          '✓ 餘額檢查：可用資金 9,500 USDT',
          '✓ 資金費率檢查：BTC 費率 0.01%，正常範圍',
          '✓ 持倉風險檢查：對沖比例 65%，狀態健康',
          '✓ 日盈虧檢查：今日盈虧 +0.8%，未觸發限制',
          '✓ 市場波動檢查：波動率 15%，正常水平'
        ]
      },
      { 
        type: 'warning', 
        badge: 'warning',
        messages: [
          '⚠ 倉位警告：總倉位達到 68%，接近上限',
          '⚠ 回撤警告：當前回撤 -3.2%，需要關注',
          '⚠ API 延遲警告：延遲 850ms，可能影響交易',
          '⚠ 資金費率警告：ETH 費率 0.12%，偏高',
          '⚠ 對沖比例警告：對沖比例降至 45%',
          '⚠ 波動率警告：市場波動率上升至 28%',
          '⚠ 單幣種倉位警告：BTC 倉位超過 40%'
        ]
      },
      { 
        type: 'danger', 
        badge: 'danger',
        messages: [
          '🚨 緊急：回撤達到 -8%，觸發 YELLOW 級別',
          '🚨 緊急：總倉位超過 80%，觸發風控',
          '🚨 嚴重：API 連接異常，健康度 < 30',
          '🚨 嚴重：日盈虧 -5.5%，接近止損線',
          '🚨 危險：檢測到異常交易，暫停新建倉位',
          '🚨 緊急：資金費率異常高 0.25%，建議平倉'
        ]
      },
      { 
        type: 'action', 
        badge: 'action',
        messages: [
          '→ Care Level 調整：GREEN → YELLOW',
          '→ Care Level 調整：YELLOW → ORANGE',
          '→ 執行風控動作：降低倉位至 60%',
          '→ 執行風控動作：暫停新建倉位',
          '→ 檢測到外部倉位：BTC 0.05 個',
          '→ 開始慢速平倉外部倉位',
          '→ 風控狀態恢復：YELLOW → GREEN',
          '→ 重置最大淨值記錄：10,234.56 USDT'
        ]
      },
      { 
        type: 'info', 
        badge: 'info',
        messages: [
          'ℹ 風控巡檢週期：每秒執行一次',
          'ℹ 淨值更新：10,125.34 USDT (+1.2%)',
          'ℹ 最大淨值更新：10,234.56 USDT',
          'ℹ 淨值歷史記錄：已保存 1,234 個數據點',
          'ℹ 暴露度計算：多頭 3,200 / 空頭 2,800',
          'ℹ 對沖比例計算：當前 58%',
          'ℹ 風控系統啟動：初始淨值 10,000 USDT'
        ]
      }
    ];
    
    // 生成最近的活動記錄
    for (let i = 0; i < limit; i++) {
      const timeOffset = Math.floor(Math.random() * 3600000) + (i * 1000); // 每秒一次檢查
      const activityType = activityTypes[Math.floor(Math.random() * activityTypes.length)];
      const message = activityType.messages[Math.floor(Math.random() * activityType.messages.length)];
      
      const timestamp = now - timeOffset;
      const time = new Date(timestamp).toLocaleTimeString('zh-TW', { 
        hour: '2-digit', 
        minute: '2-digit',
        second: '2-digit'
      });
      
      activities.push({
        id: `risk_activity_${timestamp}_${i}`,
        type: activityType.type,
        badge: activityType.badge,
        message,
        time,
        timestamp
      });
    }
    
    // 按時間倒序排列（最新的在最前面）
    return activities.sort((a, b) => b.timestamp - a.timestamp);
  }
  
  // ========== 资金池管理 API（新增）==========
  
  setupCapitalPoolRoutes() {
    // 获取资金池状态
    this.app.get('/api/capital-pool/status', (req, res) => {
      try {
        if (!this.capitalManager) {
          return res.status(404).json({ error: '资金池管理器未启用' });
        }
        
        const status = this.capitalManager.getStatus();
        res.json({
          success: true,
          data: status
        });
      } catch (error) {
        logger.error('获取资金池状态失败', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });
    
    // 获取资金池历史
    this.app.get('/api/capital-pool/history', (req, res) => {
      try {
        if (!this.capitalManager) {
          return res.status(404).json({ error: '资金池管理器未启用' });
        }
        
        const history = this.capitalManager.exportHistory();
        res.json({
          success: true,
          data: history
        });
      } catch (error) {
        logger.error('获取资金池历史失败', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });
  }
  
  // ========== 周末双向策略 API（新增）==========
  
  setupWeekendDualRoutes() {
    // 获取周末双向状态
    this.app.get('/api/weekend-dual/status', (req, res) => {
      try {
        if (!this.weekendDual) {
          return res.status(404).json({ error: '周末双向控制器未启用' });
        }
        
        const status = this.weekendDual.getStatus();
        res.json({
          success: true,
          data: status
        });
      } catch (error) {
        logger.error('获取周末双向状态失败', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });
    
    // 手动启用双向模式
    this.app.post('/api/weekend-dual/enable', async (req, res) => {
      try {
        if (!this.weekendDual) {
          return res.status(404).json({ error: '周末双向控制器未启用' });
        }
        
        const { hours = 24, reason = '手动开启' } = req.body;
        const result = await this.weekendDual.forceEnable(hours, reason);
        
        res.json({
          success: true,
          data: result,
          message: `已手动启用双向模式（${hours}小时）`
        });
      } catch (error) {
        logger.error('手动启用双向模式失败', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });
    
    // 手动禁用双向模式
    this.app.post('/api/weekend-dual/disable', async (req, res) => {
      try {
        if (!this.weekendDual) {
          return res.status(404).json({ error: '周末双向控制器未启用' });
        }
        
        const { hours = 24, reason = '手动关闭' } = req.body;
        const result = await this.weekendDual.forceDisable(hours, reason);
        
        res.json({
          success: true,
          data: result,
          message: `已手动禁用双向模式（${hours}小时）`
        });
      } catch (error) {
        logger.error('手动禁用双向模式失败', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });
    
    // 恢复自动模式
    this.app.post('/api/weekend-dual/auto', async (req, res) => {
      try {
        if (!this.weekendDual) {
          return res.status(404).json({ error: '周末双向控制器未启用' });
        }
        
        const result = this.weekendDual.restoreAutoMode();
        
        res.json({
          success: true,
          data: result,
          message: '已恢复自动模式'
        });
      } catch (error) {
        logger.error('恢复自动模式失败', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });
    
    // 立即切换到双向
    this.app.post('/api/weekend-dual/switch-to-dual', async (req, res) => {
      try {
        if (!this.weekendDual) {
          return res.status(404).json({ error: '周末双向控制器未启用' });
        }
        
        const { reason = '手动切换' } = req.body;
        const result = await this.weekendDual.switchToDualMode(reason);
        
        res.json({
          success: result,
          message: result ? '已切换到双向模式' : '切换失败'
        });
      } catch (error) {
        logger.error('切换到双向模式失败', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });
    
    // 立即切换回单向
    this.app.post('/api/weekend-dual/switch-to-single', async (req, res) => {
      try {
        if (!this.weekendDual) {
          return res.status(404).json({ error: '周末双向控制器未启用' });
        }
        
        const { reason = '手动切换' } = req.body;
        const result = await this.weekendDual.switchToSingleMode(reason);
        
        res.json({
          success: result,
          message: result ? '已切换回单向模式' : '切换失败'
        });
      } catch (error) {
        logger.error('切换回单向模式失败', { error: error.message });
        res.status(500).json({ error: error.message });
      }
    });
  }

  start() {
    const port = config.ports.backend;
    this.app.listen(port, () => {
      logger.info(`🚀 API Server 運行於端口 ${port}`);
      logger.info('新增路由：');
      logger.info('  - /api/capital-pool/status');
      logger.info('  - /api/weekend-dual/status');
      logger.info('  - /api/weekend-dual/enable');
      logger.info('  - /api/weekend-dual/disable');
    });
  }
}

module.exports = ApiServer;
