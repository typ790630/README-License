// Doctor Guardian - 風控核心系統
// 每秒執行，保護系統不失控
const config = require('../../../config');
const logger = require('../../../utils/logger').risk;

class DoctorGuardian {
  constructor(binanceClient, aiDetector = null) {
    this.binance = binanceClient;
    this.aiDetector = aiDetector;

    this.isRunning = false;
    this.careLevel = 'GREEN';
    this.initialEquity = null;
    this.peakEquity = null; // 🆕 追蹤最高淨值用於計算 Drawdown
    this.dayStartEquity = null;
    this.lastEquity = null;
    this.lastCheckTime = 0;

    this.equityHistory = [];
    this.tradeDB = null; // 🆕 交易數據庫引用
    this.lastAIAnomaly = null;
    this.lastAIAnomalyTime = 0;

    this.stats = {
      careLevel: this.careLevel,
      currentDrawdown: 0,
      dailyLoss: 0,
      lastEquity: 0,
      initialEquity: 0
    };

    this.checkInterval = null;
  }

  setAIDetector(aiDetector) {
    this.aiDetector = aiDetector;
  }

  setTradeDB(tradeDB) {
    this.tradeDB = tradeDB;
  }

  async start() {
    if (this.isRunning) return;
    this.isRunning = true;

    logger.info('✅ Doctor Guardian 啟動');

    // 立即檢查一次
    await this.check();

    // 每 60 秒檢查一次
    this.checkInterval = setInterval(async () => {
      await this.check();
    }, 60000);
  }

  async stop() {
    this.isRunning = false;
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
      this.checkInterval = null;
    }
    logger.info('🛑 Doctor Guardian 已停止');
  }

  async check() {
    try {
      const equityData = await this.binance.getEquity();
      const equity = equityData.equity;
      const now = Date.now();

      if (!this.initialEquity) {
        this.initialEquity = equity;
        this.peakEquity = equity; // 🆕 初始化最高淨值
        this.dayStartEquity = equity;
        logger.info('📌 Doctor Guardian 設定初始淨值', {
          equity: equity.toFixed(2)
        });
      }

      this.lastEquity = equity;
      this.lastCheckTime = now;
      
      // 🆕 更新最高淨值
      if (equity > this.peakEquity) {
        this.peakEquity = equity;
      }

      this.recordEquity(equity);
      this.resetDayIfNeeded();

      const currentDrawdown = this.calculateDrawdown(equity);
      const dailyLoss = this.calculateDailyLoss(equity);

      this.updateCareLevel(currentDrawdown, dailyLoss);

      this.stats = {
        careLevel: this.careLevel,
        currentDrawdown,
        dailyLoss,
        dailyPnL: dailyLoss,
        lastEquity: equity,
        initialEquity: this.initialEquity
      };

      // 嚴重時觸發 AI 異常分析（限制頻率）
      if (this.aiDetector && this.careLevel === 'RED') {
        const oneHour = 3600000;
        if (now - this.lastAIAnomalyTime > oneHour && config.openai.apiKey) {
          this.lastAIAnomalyTime = now;
          this.lastAIAnomaly = await this.aiDetector.analyze({
            anomalyType: 'daily_loss',
            dailyLoss,
            recentLosses: this.getRecentLossCount(),
            winRate: this.getWinRate(),
            previousWinRate: this.getPreviousWinRate()
          });
        }
      }

    } catch (error) {
      logger.error('❌ Doctor Guardian 檢查失敗', { error: error.message });
    }
  }

  updateCareLevel(currentDrawdown, dailyLoss) {
    const maxGlobalDrawdown = config.risk.maxGlobalDrawdown;
    const maxDailyLoss = config.risk.maxDailyLoss;

    let newLevel = 'GREEN';

    if (currentDrawdown <= maxGlobalDrawdown || dailyLoss <= maxDailyLoss) {
      newLevel = 'RED';
    } else if (
      currentDrawdown <= maxGlobalDrawdown * 0.7 ||
      dailyLoss <= maxDailyLoss * 0.7
    ) {
      newLevel = 'ORANGE';
    } else if (
      currentDrawdown <= maxGlobalDrawdown * 0.4 ||
      dailyLoss <= maxDailyLoss * 0.4
    ) {
      newLevel = 'YELLOW';
    }

    if (newLevel !== this.careLevel) {
      logger.warn('⚠️  Care Level 變更', {
        from: this.careLevel,
        to: newLevel,
        currentDrawdown: (currentDrawdown * 100).toFixed(2) + '%',
        dailyLoss: (dailyLoss * 100).toFixed(2) + '%'
      });
      this.careLevel = newLevel;
    }
  }

  calculateDrawdown(equity) {
    if (!this.peakEquity || this.peakEquity === 0) return 0;
    // 🆕 真正的 Drawdown 應該相對於歷史最高點 (Peak)
    return (equity - this.peakEquity) / this.peakEquity;
  }

  calculateDailyLoss(equity) {
    if (!this.dayStartEquity || this.dayStartEquity === 0) return 0;
    return (equity - this.dayStartEquity) / this.dayStartEquity;
  }

  resetDayIfNeeded() {
    // 🆕 使用北京時間進行日切換檢查，確保與報表口徑一致
    const now = Date.now();
    const today = new Date(now + 8 * 60 * 60 * 1000).toISOString().split('T')[0];
    
    if (this.lastResetDate !== today) {
      this.lastResetDate = today;
      if (this.lastEquity) {
        this.dayStartEquity = this.lastEquity;
      }
    }
  }

  recordEquity(equity) {
    this.equityHistory.push({ equity, timestamp: Date.now() });

    // 只保留最近30天
    const thirtyDaysAgo = Date.now() - 30 * 86400000;
    this.equityHistory = this.equityHistory.filter(
      entry => entry.timestamp > thirtyDaysAgo
    );
  }

  async calculateExposure() {
    try {
      const positions = await this.binance.getPositions();
      const equityData = await this.binance.getEquity();
      const equity = equityData.equity || 1;

      let longNotional = 0;
      let shortNotional = 0;

      positions.forEach(pos => {
        const notional = Math.abs(pos.notional);
        if (pos.side === 'long') {
          longNotional += notional;
        } else {
          shortNotional += notional;
        }
      });

      const grossExposure = longNotional + shortNotional;
      const netExposure = longNotional - shortNotional;
      
      return {
        gross: grossExposure,
        net: netExposure,
        long: longNotional,
        short: shortNotional,
        hedgedRatio: grossExposure > 0 ? (1 - Math.abs(netExposure) / grossExposure) : 0,
        leverage: grossExposure / equity
      };
    } catch (error) {
      logger.error('計算暴露度失敗', { error: error.message });
      return {
        gross: 0,
        net: 0,
        long: 0,
        short: 0,
        hedgedRatio: 0,
        leverage: 0
      };
    }
  }

  getCareLevel() {
    return this.careLevel;
  }

  getStats() {
    return {
      ...this.stats,
      aiAnomaly: this.lastAIAnomaly
    };
  }

  getRecentLossCount() {
    if (!this.tradeDB) return 0;
    const recentTrades = this.tradeDB.queryTrades({ limit: 20 });
    return recentTrades.filter(t => t.pnl !== null && t.pnl < 0).length;
  }

  getWinRate() {
    if (!this.tradeDB) return 0;
    const stats = this.tradeDB.calculateStats(this.tradeDB.getRecentDays(1));
    return stats.win_rate;
  }

  getPreviousWinRate() {
    if (!this.tradeDB) return 0;
    // 獲取前天的數據作為對比
    const yesterday = this.tradeDB.getRecentDays(2);
    const dayBeforeYesterday = yesterday.filter(t => t.timestamp < Date.now() - 86400000);
    const stats = this.tradeDB.calculateStats(dayBeforeYesterday);
    return stats.win_rate;
  }
}

module.exports = DoctorGuardian;
