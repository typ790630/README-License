const logger = require('../../../utils/logger').system;

class PerformanceReport {
  static beijingTimeString(timestamp) {
    const ts = Number(timestamp) || Date.now();
    const date = new Date(ts + 8 * 60 * 60 * 1000);
    return date.toISOString().replace('T', ' ').slice(0, 19);
  }

  static async fetchIncomeHistoryAll(binance, { startTime, endTime, limit = 1000, maxPages = 30 } = {}) {
    if (!binance || typeof binance.getIncomeHistory !== 'function') return [];
    const results = [];
    let cursor = Number(startTime) || null;
    const end = Number(endTime) || null;
    for (let page = 0; page < maxPages; page += 1) {
      const rows = await binance.getIncomeHistory(null, cursor, limit);
      if (!rows || rows.length === 0) break;
      for (const row of rows) {
        const time = Number(row.time || row.timestamp || row.info?.time || Date.now());
        if (end && time > end) continue;
        results.push({ ...row, time });
      }
      const last = rows[rows.length - 1];
      const lastTime = Number(last.time || last.timestamp || last.info?.time);
      if (!Number.isFinite(lastTime)) break;
      if (end && lastTime >= end) break;
      cursor = lastTime + 1;
    }
    return results;
  }

  static summarizeIncome(rows = []) {
    const summary = { total: 0, count: 0, byType: {} };
    rows.forEach((row) => {
      const income = Number(row.income || 0);
      const type = row.incomeType || 'UNKNOWN';
      summary.total += income;
      summary.count += 1;
      summary.byType[type] = (summary.byType[type] || 0) + income;
    });
    return summary;
  }

  static parseStrategyFromClientId(clientOrderId) {
    const raw = String(clientOrderId || '');
    if (!raw.startsWith('st_')) return null;
    const parts = raw.split('_');
    if (parts.length < 3) return null;
    return parts[1] || null;
  }

  static async buildTradeIdToStrategyMap(binance, incomeRows = [], { startTime, endTime } = {}) {
    const map = {};
    if (!binance || typeof binance.getMyTradesHistory !== 'function') return map;
    const symbols = Array.from(new Set(incomeRows.map(r => r.symbol).filter(Boolean)));
    for (const symbol of symbols) {
      try {
        const trades = await binance.getMyTradesHistory(symbol, startTime, 1000);
        for (const trade of trades || []) {
          const clientId = trade.info?.clientOrderId || trade.info?.clientOrderID || trade.clientOrderId;
          const strategy = PerformanceReport.parseStrategyFromClientId(clientId);
          if (!strategy) continue;
          if (trade.id) map[String(trade.id)] = strategy;
          if (trade.orderId) map[String(trade.orderId)] = strategy;
        }
      } catch (error) {
        logger.error('读取成交历史失败', { symbol, error: error.message });
      }
    }
    return map;
  }

  static summarizeIncomeByStrategy(rows = [], { tradeIdToStrategy = {} } = {}) {
    const totals = {};
    rows.forEach((row) => {
      const tradeId = row.info?.tradeId || row.info?.orderId || row.tradeId || row.orderId;
      const strategy = tradeIdToStrategy[String(tradeId)] || 'unknown';
      if (!totals[strategy]) totals[strategy] = { strategy, net: 0, count: 0 };
      totals[strategy].net += Number(row.income || 0);
      totals[strategy].count += 1;
    });
    return Object.values(totals).sort((a, b) => b.net - a.net);
  }

  static summarizeInternalTrades(tradeDB, { startTime, endTime } = {}) {
    if (!tradeDB || typeof tradeDB.queryTrades !== 'function') return [];
    const rows = tradeDB.queryTrades({ startDate: startTime, endDate: endTime }) || [];
    const totals = {};
    rows.forEach((t) => {
      const strategy = t.strategy || 'unknown';
      if (!totals[strategy]) totals[strategy] = { strategy, net: 0, count: 0 };
      const pnl = Number(t.pnl || 0);
      const fee = Number(t.fee || 0);
      totals[strategy].net += pnl - fee;
      totals[strategy].count += 1;
    });
    return Object.values(totals).sort((a, b) => b.net - a.net);
  }

  static markdownTable(periods = []) {
    const headers = ['周期', 'Binance净收益', '内部净收益'];
    const rows = periods.map(p => [
      `${p.days}天`,
      Number(p.binanceIncome?.total || 0).toFixed(2),
      Number(p.internalNet || 0).toFixed(2)
    ]);
    const lines = [];
    lines.push(`|${headers.join('|')}|`);
    lines.push(`|${headers.map(() => '---').join('|')}|`);
    rows.forEach(r => lines.push(`|${r.join('|')}|`));
    return lines.join('\n');
  }

  static markdownTableByStrategy(periods = []) {
    const lines = [];
    periods.forEach((p) => {
      lines.push(`### ${p.days}天`);
      lines.push('|策略|Binance净收益|内部净收益|');
      lines.push('|---|---|---|');
      const binanceMap = {};
      (p.binanceByStrategy || []).forEach(r => { binanceMap[r.strategy] = r; });
      const internalMap = {};
      (p.internalByStrategy || []).forEach(r => { internalMap[r.strategy] = r; });
      const keys = Array.from(new Set([...Object.keys(binanceMap), ...Object.keys(internalMap)])).sort();
      keys.forEach((k) => {
        const b = Number(binanceMap[k]?.net || 0).toFixed(2);
        const i = Number(internalMap[k]?.net || 0).toFixed(2);
        lines.push(`|${k}|${b}|${i}|`);
      });
      lines.push('');
    });
    return lines.join('\n').trim();
  }
}

module.exports = PerformanceReport;
