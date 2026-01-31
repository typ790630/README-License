const fs = require('fs');
const path = require('path');
const { beijingDateString } = require('./event_ledger');

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}

class RiskBudget {
  constructor({ rootDir } = {}) {
    this.rootDir = rootDir || path.join(process.cwd(), 'data', 'snapshots');
    ensureDir(this.rootDir);
    this.filePath = path.join(this.rootDir, 'risk_budget.json');
    this.state = this.load();
  }

  load() {
    try {
      if (!fs.existsSync(this.filePath)) return { day: beijingDateString(), strategies: {} };
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw || '{}');
      return parsed && typeof parsed === 'object' ? parsed : { day: beijingDateString(), strategies: {} };
    } catch {
      return { day: beijingDateString(), strategies: {} };
    }
  }

  save() {
    fs.writeFileSync(this.filePath, JSON.stringify(this.state, null, 2));
    return true;
  }

  rotateIfNeeded() {
    const d = beijingDateString();
    if (this.state.day === d) return;
    this.state = { day: d, strategies: {} };
    this.save();
  }

  getCounters(strategyId) {
    this.rotateIfNeeded();
    const id = String(strategyId || 'unknown');
    this.state.strategies[id] = this.state.strategies[id] || { ordersThisHour: 0, lastHourBucket: null, dailyLossUsd: 0 };
    return this.state.strategies[id];
  }

  recordOrder(strategyId) {
    const c = this.getCounters(strategyId);
    const bucket = Math.floor(Date.now() / (60 * 60 * 1000));
    if (c.lastHourBucket !== bucket) {
      c.lastHourBucket = bucket;
      c.ordersThisHour = 0;
    }
    c.ordersThisHour += 1;
    this.save();
  }

  recordPnl(strategyId, pnlUsd) {
    const c = this.getCounters(strategyId);
    const v = Number(pnlUsd) || 0;
    if (v < 0) c.dailyLossUsd += Math.abs(v);
    this.save();
  }

  authorize({ intent, strategyPack } = {}) {
    const pack = strategyPack || {};
    const strategyId = intent?.strategyId || pack.strategyId || 'unknown';
    const positioning = pack.positioning || {};
    const risk = pack.risk || {};
    const maxOrdersPerHour = Number(positioning.maxOrdersPerHour) || 12;
    const maxDailyLossUsd = Number(risk.maxDailyLossUsd) || Infinity;
    const baseOrderUsd = Number(positioning.baseOrderUsd) || 200;
    const maxPositionUsd = Number(positioning.maxPositionUsd) || 3000;

    const c = this.getCounters(strategyId);
    const bucket = Math.floor(Date.now() / (60 * 60 * 1000));
    if (c.lastHourBucket !== bucket) {
      c.lastHourBucket = bucket;
      c.ordersThisHour = 0;
    }

    if (c.ordersThisHour >= maxOrdersPerHour) {
      return { allowed: false, adjustedOrderUsd: 0, reason: 'maxOrdersPerHour' };
    }
    if (c.dailyLossUsd >= maxDailyLossUsd) {
      return { allowed: false, adjustedOrderUsd: 0, reason: 'maxDailyLossUsd' };
    }

    const orderUsd = Math.max(0, baseOrderUsd);
    const adjustedOrderUsd = Math.min(orderUsd, maxPositionUsd);
    return { allowed: adjustedOrderUsd > 0, adjustedOrderUsd, reason: 'ok' };
  }
}

module.exports = { RiskBudget };

