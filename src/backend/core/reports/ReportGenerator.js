// 报告生成器 - 日报/周报/月报
const moment = require('moment');
const logger = require('../../../utils/logger').system;

class ReportGenerator {
  constructor(binanceClient, strategy, doctor) {
    this.binance = binanceClient;
    this.strategy = strategy;
    this.doctor = doctor;
  }

  // ========== 生成日报 ==========
  async generateDailyReport() {
    try {
      logger.info('正在生成日报...');

      const now = moment();
      const yesterday = moment().subtract(1, 'day');

      // 获取数据
      const equity = await this.binance.getEquity();
      const positions = await this.binance.getPositions();
      const doctorStats = this.doctor.getStats();
      const strategyStatus = this.strategy.getStatus();

      // 计算昨日数据（从数据库或缓存获取）
      const yesterdayEquity = this.doctor.equityHistory.find(
        h => moment(h.timestamp).isSame(yesterday, 'day')
      );

      const dailyPnL = yesterdayEquity 
        ? equity.equity - yesterdayEquity.equity 
        : 0;

      const dailyPnLPercent = yesterdayEquity
        ? ((equity.equity - yesterdayEquity.equity) / yesterdayEquity.equity) * 100
        : 0;

      const report = {
        type: 'daily',
        date: now.format('YYYY-MM-DD'),
        generatedAt: now.format('YYYY-MM-DD HH:mm:ss'),
        
        // 账户概览
        account: {
          equity: equity.equity.toFixed(2),
          balance: equity.balance.toFixed(2),
          unrealizedPnl: equity.unrealizedPnl.toFixed(2),
          dailyPnL: dailyPnL.toFixed(2),
          dailyPnLPercent: dailyPnLPercent.toFixed(2) + '%',
          positionsCount: positions.length
        },

        // 策略表现
        strategy: {
          isRunning: strategyStatus.isRunning,
          currentMode: strategyStatus.currentMode || 'N/A',
          totalTrades: strategyStatus.stats.totalTrades,
          winTrades: strategyStatus.stats.winTrades,
          lossTrades: strategyStatus.stats.lossTrades,
          winRate: strategyStatus.stats.totalTrades > 0
            ? ((strategyStatus.stats.winTrades / strategyStatus.stats.totalTrades) * 100).toFixed(2) + '%'
            : '0%',
          totalProfit: strategyStatus.stats.totalProfit.toFixed(2)
        },

        // 风控状态
        risk: {
          careLevel: doctorStats.careLevel,
          currentDrawdown: (doctorStats.currentDrawdown * 100).toFixed(2) + '%',
          maxDrawdown: (strategyStatus.stats.drawdown * 100).toFixed(2) + '%',
          apiHealth: doctorStats.apiHealth
        },

        // 持仓详情
        positions: positions.map(p => ({
          symbol: p.symbol,
          side: p.side,
          contracts: p.contracts.toFixed(4),
          entryPrice: p.entryPrice.toFixed(2),
          markPrice: p.markPrice.toFixed(2),
          unrealizedPnl: p.unrealizedPnl.toFixed(2),
          percentage: p.percentage.toFixed(2) + '%'
        }))
      };

      logger.info('✅ 日报生成成功');
      return report;

    } catch (error) {
      logger.error('生成日报失败', { error: error.message });
      throw error;
    }
  }

  // ========== 生成周报 ==========
  async generateWeeklyReport() {
    try {
      logger.info('正在生成周报...');

      const now = moment();
      const weekStart = moment().startOf('week');
      const weekEnd = moment().endOf('week');

      const equity = await this.binance.getEquity();
      const strategyStatus = this.strategy.getStatus();

      // 获取本周数据
      const weekData = this.doctor.equityHistory.filter(
        h => moment(h.timestamp).isBetween(weekStart, weekEnd, null, '[]')
      );

      const weekStartEquity = weekData.length > 0 ? weekData[0].equity : equity.equity;
      const weekPnL = equity.equity - weekStartEquity;
      const weekPnLPercent = ((equity.equity - weekStartEquity) / weekStartEquity) * 100;

      // 计算周内最大回撤
      let maxEquity = weekStartEquity;
      let maxDrawdown = 0;
      weekData.forEach(d => {
        if (d.equity > maxEquity) maxEquity = d.equity;
        const dd = (d.equity - maxEquity) / maxEquity;
        if (dd < maxDrawdown) maxDrawdown = dd;
      });

      const report = {
        type: 'weekly',
        week: `${weekStart.format('YYYY-MM-DD')} ~ ${weekEnd.format('YYYY-MM-DD')}`,
        generatedAt: now.format('YYYY-MM-DD HH:mm:ss'),

        summary: {
          weekPnL: weekPnL.toFixed(2),
          weekPnLPercent: weekPnLPercent.toFixed(2) + '%',
          totalTrades: strategyStatus.stats.totalTrades,
          winRate: strategyStatus.stats.totalTrades > 0
            ? ((strategyStatus.stats.winTrades / strategyStatus.stats.totalTrades) * 100).toFixed(2) + '%'
            : '0%',
          maxDrawdown: (maxDrawdown * 100).toFixed(2) + '%',
          avgDailyReturn: (weekPnLPercent / 7).toFixed(2) + '%'
        },

        daily: weekData.map(d => ({
          date: moment(d.timestamp).format('YYYY-MM-DD'),
          equity: d.equity.toFixed(2)
        }))
      };

      logger.info('✅ 周报生成成功');
      return report;

    } catch (error) {
      logger.error('生成周报失败', { error: error.message });
      throw error;
    }
  }

  // ========== 生成月报 ==========
  async generateMonthlyReport() {
    try {
      logger.info('正在生成月报...');

      const now = moment();
      const monthStart = moment().startOf('month');
      const monthEnd = moment().endOf('month');

      const equity = await this.binance.getEquity();
      const strategyStatus = this.strategy.getStatus();

      // 获取本月数据
      const monthData = this.doctor.equityHistory.filter(
        h => moment(h.timestamp).isBetween(monthStart, monthEnd, null, '[]')
      );

      const monthStartEquity = monthData.length > 0 ? monthData[0].equity : equity.equity;
      const monthPnL = equity.equity - monthStartEquity;
      const monthPnLPercent = ((equity.equity - monthStartEquity) / monthStartEquity) * 100;

      const report = {
        type: 'monthly',
        month: monthStart.format('YYYY-MM'),
        generatedAt: now.format('YYYY-MM-DD HH:mm:ss'),

        summary: {
          monthPnL: monthPnL.toFixed(2),
          monthPnLPercent: monthPnLPercent.toFixed(2) + '%',
          totalTrades: strategyStatus.stats.totalTrades,
          winRate: strategyStatus.stats.totalTrades > 0
            ? ((strategyStatus.stats.winTrades / strategyStatus.stats.totalTrades) * 100).toFixed(2) + '%'
            : '0%',
          sharpeRatio: 'N/A', // 需要完整历史数据计算
          maxDrawdown: (strategyStatus.stats.drawdown * 100).toFixed(2) + '%'
        }
      };

      logger.info('✅ 月报生成成功');
      return report;

    } catch (error) {
      logger.error('生成月报失败', { error: error.message });
      throw error;
    }
  }

  // ========== 生成快照 ==========
  async generateSnapshot() {
    try {
      const equity = await this.binance.getEquity();
      const positions = await this.binance.getPositions();
      const doctorStats = this.doctor.getStats();
      const strategyStatus = this.strategy.getStatus();

      const snapshot = {
        timestamp: Date.now(),
        datetime: moment().format('YYYY-MM-DD HH:mm:ss'),
        equity: equity.equity,
        balance: equity.balance,
        unrealizedPnl: equity.unrealizedPnl,
        positionsCount: positions.length,
        careLevel: doctorStats.careLevel,
        strategyRunning: strategyStatus.isRunning,
        currentMode: strategyStatus.currentMode
      };

      // 保存到历史
      this.doctor.equityHistory.push({
        equity: equity.equity,
        timestamp: Date.now()
      });

      // 只保留最近30天
      const thirtyDaysAgo = Date.now() - 30 * 86400000;
      this.doctor.equityHistory = this.doctor.equityHistory.filter(
        h => h.timestamp > thirtyDaysAgo
      );

      return snapshot;

    } catch (error) {
      logger.error('生成快照失败', { error: error.message });
      throw error;
    }
  }

  // ========== 格式化为 HTML ==========
  formatReportToHTML(report) {
    if (report.type === 'daily') {
      return this.formatDailyReportHTML(report);
    } else if (report.type === 'weekly') {
      return this.formatWeeklyReportHTML(report);
    } else if (report.type === 'monthly') {
      return this.formatMonthlyReportHTML(report);
    }
  }

  formatDailyReportHTML(report) {
    const pnlColor = parseFloat(report.account.dailyPnL) >= 0 ? '#4CAF50' : '#f44336';

    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    body { font-family: Arial, sans-serif; background: #f5f5f5; padding: 20px; }
    .container { max-width: 800px; margin: 0 auto; background: #fff; padding: 30px; border-radius: 10px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }
    h1 { color: #1a237e; border-bottom: 3px solid #1a237e; padding-bottom: 10px; }
    h2 { color: #1976d2; margin-top: 30px; }
    .summary { background: #e3f2fd; padding: 20px; border-radius: 8px; margin: 20px 0; }
    .metric { display: inline-block; margin: 10px 20px 10px 0; }
    .label { color: #666; font-size: 14px; }
    .value { font-size: 24px; font-weight: bold; color: #1a237e; }
    .positive { color: #4CAF50; }
    .negative { color: #f44336; }
    table { width: 100%; border-collapse: collapse; margin: 20px 0; }
    th, td { padding: 12px; text-align: left; border-bottom: 1px solid #ddd; }
    th { background: #1976d2; color: white; }
    .footer { text-align: center; margin-top: 30px; color: #666; font-size: 12px; }
  </style>
</head>
<body>
  <div class="container">
    <h1>🦅 AEGIS 量化系統 - 日報</h1>
    <p><strong>日期：</strong>${report.date}</p>
    <p><strong>生成時間：</strong>${report.generatedAt}</p>

    <div class="summary">
      <h2>📊 賬戶概覽</h2>
      <div class="metric">
        <div class="label">淨值</div>
        <div class="value">${report.account.equity} USDT</div>
      </div>
      <div class="metric">
        <div class="label">今日盈虧</div>
        <div class="value" style="color: ${pnlColor}">
          ${report.account.dailyPnL} USDT (${report.account.dailyPnLPercent})
        </div>
      </div>
      <div class="metric">
        <div class="label">未實現盈虧</div>
        <div class="value">${report.account.unrealizedPnl} USDT</div>
      </div>
      <div class="metric">
        <div class="label">持倉數量</div>
        <div class="value">${report.account.positionsCount}</div>
      </div>
    </div>

    <h2>🎯 策略表現</h2>
    <table>
      <tr>
        <th>指標</th>
        <th>數值</th>
      </tr>
      <tr>
        <td>運行狀態</td>
        <td>${report.strategy.isRunning ? '✅ 運行中' : '⏸️ 已停止'}</td>
      </tr>
      <tr>
        <td>當前模式</td>
        <td>${report.strategy.currentMode}</td>
      </tr>
      <tr>
        <td>總交易次數</td>
        <td>${report.strategy.totalTrades}</td>
      </tr>
      <tr>
        <td>勝率</td>
        <td>${report.strategy.winRate}</td>
      </tr>
      <tr>
        <td>總盈利</td>
        <td>${report.strategy.totalProfit} USDT</td>
      </tr>
    </table>

    <h2>🛡️ 風控狀態</h2>
    <table>
      <tr>
        <th>指標</th>
        <th>數值</th>
      </tr>
      <tr>
        <td>Care Level</td>
        <td><strong style="color: ${report.risk.careLevel === 'GREEN' ? '#4CAF50' : '#f44336'}">${report.risk.careLevel}</strong></td>
      </tr>
      <tr>
        <td>當前回撤</td>
        <td>${report.risk.currentDrawdown}</td>
      </tr>
      <tr>
        <td>最大回撤</td>
        <td>${report.risk.maxDrawdown}</td>
      </tr>
      <tr>
        <td>API 健康度</td>
        <td>${report.risk.apiHealth}%</td>
      </tr>
    </table>

    ${report.positions.length > 0 ? `
    <h2>📍 當前持倉</h2>
    <table>
      <tr>
        <th>交易對</th>
        <th>方向</th>
        <th>數量</th>
        <th>入場價</th>
        <th>當前價</th>
        <th>未實現盈虧</th>
      </tr>
      ${report.positions.map(p => `
      <tr>
        <td>${p.symbol}</td>
        <td>${p.side === 'long' ? '做多' : '做空'}</td>
        <td>${p.contracts}</td>
        <td>${p.entryPrice}</td>
        <td>${p.markPrice}</td>
        <td style="color: ${parseFloat(p.unrealizedPnl) >= 0 ? '#4CAF50' : '#f44336'}">
          ${p.unrealizedPnl} (${p.percentage})
        </td>
      </tr>
      `).join('')}
    </table>
    ` : '<p>目前無持倉</p>'}

    <div class="footer">
      <p>AEGIS 量化系統 · Stay Safe. Trade Smart.</p>
      <p>此報告由系統自動生成 · ${report.generatedAt}</p>
    </div>
  </div>
</body>
</html>
    `;
  }

  formatWeeklyReportHTML(report) {
    // 类似日报格式，这里简化
    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    body { font-family: Arial, sans-serif; background: #f5f5f5; padding: 20px; }
    .container { max-width: 800px; margin: 0 auto; background: #fff; padding: 30px; border-radius: 10px; }
    h1 { color: #1a237e; }
    .summary { background: #e3f2fd; padding: 20px; border-radius: 8px; margin: 20px 0; }
  </style>
</head>
<body>
  <div class="container">
    <h1>🦅 AEGIS 量化系統 - 周報</h1>
    <p><strong>週期：</strong>${report.week}</p>
    <div class="summary">
      <h2>本週總結</h2>
      <p>週盈虧：${report.summary.weekPnL} USDT (${report.summary.weekPnLPercent})</p>
      <p>總交易：${report.summary.totalTrades} 次</p>
      <p>勝率：${report.summary.winRate}</p>
      <p>最大回撤：${report.summary.maxDrawdown}</p>
    </div>
  </div>
</body>
</html>
    `;
  }

  formatMonthlyReportHTML(report) {
    // 类似周报格式
    return this.formatWeeklyReportHTML(report);
  }
}

module.exports = ReportGenerator;
