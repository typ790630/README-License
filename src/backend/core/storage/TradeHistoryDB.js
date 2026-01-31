// 交易历史数据库 - 使用简单的JSON文件存储（轻量级）
const fs = require('fs').promises;
const path = require('path');
const logger = require('../../../utils/logger').storage;

class TradeHistoryDB {
  constructor() {
    this.dataDir = path.join(__dirname, '../../../../data'); // 修正路径层级
    this.tradesFile = path.join(this.dataDir, 'trades.json');
    this.dailySummaryFile = path.join(this.dataDir, 'daily_summary.json');
    
    // 内存缓存
    this.trades = [];
    this.dailySummaries = [];
    
    // 批量写入缓冲
    this.saveQueue = false;
    this.saveTimer = null;
    this.SAVE_DELAY = 5000; // 5秒延迟写入
    
    // 确保数据目录存在并加载数据
    this.init();
  }

  static beijingDateString(timestamp) {
    const ts = Number(timestamp) || Date.now();
    const beijing = new Date(ts + 8 * 60 * 60 * 1000);
    return beijing.toISOString().slice(0, 10);
  }

  static beijingDayRangeMs(dateStr) {
    const s = String(dateStr || '').trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const startUtc = Date.UTC(y, mo - 1, d, 0, 0, 0, 0) - 8 * 60 * 60 * 1000;
    const endUtc = startUtc + 24 * 60 * 60 * 1000 - 1;
    return { startUtc, endUtc };
  }

  async init() {
    await this.ensureDataDir();
    await this.load();
  }

  async ensureDataDir() {
    try {
      await fs.mkdir(this.dataDir, { recursive: true });
    } catch (error) {
      logger.error('创建数据目录失败', { error: error.message });
    }
  }

  async load() {
    try {
      // 加载交易记录
      try {
        const tradesData = await fs.readFile(this.tradesFile, 'utf8');
        this.trades = JSON.parse(tradesData);
      } catch (err) {
        if (err.code !== 'ENOENT') logger.error('加载交易记录失败', { error: err.message });
        this.trades = [];
      }

      // 加载每日汇总
      try {
        const summaryData = await fs.readFile(this.dailySummaryFile, 'utf8');
        this.dailySummaries = JSON.parse(summaryData);
      } catch (err) {
        if (err.code !== 'ENOENT') logger.error('加载每日汇总失败', { error: err.message });
        this.dailySummaries = [];
      }

      logger.info('📊 交易历史已加载', { 
        trades: this.trades.length,
        summaries: this.dailySummaries.length 
      });
    } catch (error) {
      logger.error('初始化数据库失败', { error: error.message });
    }
  }

  async save() {
    try {
      await fs.writeFile(this.tradesFile, JSON.stringify(this.trades, null, 2), 'utf8');
      await fs.writeFile(this.dailySummaryFile, JSON.stringify(this.dailySummaries, null, 2), 'utf8');
      
      // 清除定时器引用
      this.saveTimer = null;
      // logger.debug('💾 交易数据已保存'); // 减少日志噪音
    } catch (error) {
      logger.error('保存交易数据失败', { error: error.message });
    }
  }

  // ========== 记录交易 ==========

  async recordTrade(trade) {
    const record = {
      id: this.generateId(),
      timestamp: trade.timestamp || Date.now(),
      symbol: trade.symbol,
      side: trade.side,
      type: trade.type || 'market',
      price: trade.price,
      quantity: trade.quantity,
      value: trade.value || trade.price * trade.quantity,
      fee: trade.fee || 0,
      pnl: trade.pnl || null,
      strategy: trade.strategy || 'unknown',
      orderId: trade.orderId || null
    };

    this.trades.push(record);

    // 只保留最近10000条
    if (this.trades.length > 10000) {
      this.trades.shift();
    }

    // ✅ 优化：延迟批量写入，避免频繁IO
    this.scheduleSave();

    logger.info('📝 记录交易', {
      symbol: record.symbol,
      side: record.side,
      price: record.price.toFixed(2),
      quantity: record.quantity.toFixed(6),
      strategy: record.strategy
    });

    return record;
  }
  
  // ✅ 新增：调度保存任务
  scheduleSave() {
    if (this.saveTimer) {
        clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => this.save(), this.SAVE_DELAY);
  }

  // ========== 查询交易 ==========

  queryTrades(filters = {}) {
    let results = [...this.trades];

    // 时间过滤
    if (filters.startDate) {
      results = results.filter(t => t.timestamp >= filters.startDate);
    }

    if (filters.endDate) {
      results = results.filter(t => t.timestamp <= filters.endDate);
    }

    // 币种过滤
    if (filters.symbol) {
      results = results.filter(t => t.symbol === filters.symbol);
    }

    // 策略过滤
    if (filters.strategy) {
      results = results.filter(t => t.strategy === filters.strategy);
    }

    // 方向过滤
    if (filters.side) {
      results = results.filter(t => t.side === filters.side);
    }

    // 限制数量
    if (filters.limit) {
      results = results.slice(-filters.limit);
    }

    return results;
  }

  // ========== 生成每日汇总 ==========

  async generateDailySummary(date) {
    const range = TradeHistoryDB.beijingDayRangeMs(date);
    if (!range) return null;
    const startOfDay = range.startUtc;
    const endOfDay = range.endUtc;

    const dayTrades = this.queryTrades({
      startDate: startOfDay,
      endDate: endOfDay
    });

    if (dayTrades.length === 0) {
      logger.debug(`${date} 无交易记录`);
      return null;
    }

    // 计算统计
    const stats = this.calculateStats(dayTrades);

    const summary = {
      date,
      ...stats,
      timezone: 'Asia/Shanghai',
      created_at: Date.now()
    };

    // 更新或添加汇总
    const existingIndex = this.dailySummaries.findIndex(s => s.date === date);
    if (existingIndex >= 0) {
      this.dailySummaries[existingIndex] = summary;
    } else {
      this.dailySummaries.push(summary);
    }

    // 只保留最近90天
    if (this.dailySummaries.length > 90) {
      this.dailySummaries.shift();
    }

    // 保存
    await this.save();

    logger.info('📊 生成每日汇总', {
      date,
      trades: stats.trades_count,
      pnl: stats.pnl.toFixed(2)
    });

    return summary;
  }

  // ========== 計算統計 ==========

  calculateStats(trades) {
    if (trades.length === 0) {
      return {
        trades_count: 0,
        win_rate: 0,
        pnl: 0,
        pnl_percent: 0
      };
    }

    // 只計算已平倉（有 PnL）的交易
    const closedTrades = trades.filter(t => t.pnl !== null && t.pnl !== undefined);
    
    const winTrades = closedTrades.filter(t => t.pnl > 0);
    const lossTrades = closedTrades.filter(t => t.pnl <= 0); // <= 0 包括虧損和保本
    
    const totalPnl = closedTrades.reduce((sum, t) => sum + (t.pnl || 0), 0);
    // 總交易價值（僅計算閉倉部分，避免重複）
    const totalValue = closedTrades.reduce((sum, t) => sum + t.value, 0);

    // 修正勝率計算公式：只基於已平倉交易
    const winRate = closedTrades.length > 0 
      ? (winTrades.length / closedTrades.length) * 100 
      : 0;

    return {
      trades_count: trades.length, // 總交易數（含開倉）
      closed_trades_count: closedTrades.length, // 已平倉數
      win_trades: winTrades.length,
      loss_trades: lossTrades.length,
      win_rate: parseFloat(winRate.toFixed(2)),
      pnl: parseFloat(totalPnl.toFixed(2)),
      pnl_percent: totalValue > 0 
        ? parseFloat(((totalPnl / totalValue) * 100).toFixed(2))
        : 0,
      total_value: parseFloat(totalValue.toFixed(2)),
      avg_pnl_per_trade: closedTrades.length > 0 
        ? parseFloat((totalPnl / closedTrades.length).toFixed(2)) 
        : 0
    };
  }

  // ========== 获取最近N天数据 ==========

  getRecentDays(days = 30) {
    const cutoff = Date.now() - (days * 86400000);
    
    return this.queryTrades({
      startDate: cutoff
    });
  }

  // ========== 获取策略统计 ==========

  getStrategyStats(strategy, days = 30) {
    const cutoff = Date.now() - (days * 86400000);
    
    const trades = this.queryTrades({
      startDate: cutoff,
      strategy: strategy
    });

    return this.calculateStats(trades);
  }

  // ========== 获取所有每日汇总 ==========

  getDailySummaries(days = 30) {
    return this.dailySummaries.slice(-days);
  }

  // ========== 生成ID ==========

  generateId() {
    return `trade_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  // ========== 导出数据 ==========

  async exportData(outputPath) {
    try {
      const data = {
        trades: this.trades,
        dailySummaries: this.dailySummaries,
        exportTime: Date.now()
      };

      await fs.writeFile(
        outputPath,
        JSON.stringify(data, null, 2),
        'utf8'
      );

      logger.info('✅ 数据已导出', { outputPath });
      return true;
    } catch (error) {
      logger.error('导出数据失败', { error: error.message });
      return false;
    }
  }

  // ========== 清理旧数据 ==========

  async cleanup(daysToKeep = 90) {
    const cutoff = Date.now() - (daysToKeep * 86400000);
    
    const before = this.trades.length;
    this.trades = this.trades.filter(t => t.timestamp > cutoff);
    const after = this.trades.length;

    if (before !== after) {
      await this.save();
      logger.info(`🧹 清理旧数据: ${before} → ${after}`);
    }
  }

  // ========== 获取统计摘要 ==========

  getSummary() {
    const recent30Days = this.getRecentDays(30);
    const stats30d = this.calculateStats(recent30Days);

    return {
      total_trades: this.trades.length,
      recent_30d: stats30d,
      daily_summaries: this.dailySummaries.length,
      oldest_trade: this.trades.length > 0 
        ? new Date(this.trades[0].timestamp).toLocaleDateString()
        : 'N/A',
      newest_trade: this.trades.length > 0
        ? new Date(this.trades[this.trades.length - 1].timestamp).toLocaleDateString()
        : 'N/A'
    };
  }
}

module.exports = TradeHistoryDB;
