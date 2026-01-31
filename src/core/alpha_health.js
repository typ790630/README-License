const fs = require('fs');
const path = require('path');
const { beijingDateString } = require('./event_ledger');

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}

class AlphaHealth {
  constructor({ rootDir } = {}) {
    this.rootDir = rootDir || path.join(process.cwd(), 'data', 'snapshots');
    ensureDir(this.rootDir);
    this.filePath = path.join(this.rootDir, 'alpha_health.json');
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

  get(strategyId) {
    this.rotateIfNeeded();
    const id = String(strategyId || 'unknown');
    this.state.strategies[id] = this.state.strategies[id] || {
      degraded: false,
      reason: null,
      lastCheckAt: null,
      lastActionAt: null,
      params: { leverageScale: 1, orderUsdScale: 1, maxOrdersPerHourScale: 1 }
    };
    return this.state.strategies[id];
  }

  computeFromSummary({ strategyId, rollingExpectancy, rollingWinrate, slippageDriftBps, mddPct, packRisk } = {}) {
    const s = this.get(strategyId);
    s.lastCheckAt = Date.now();
    const r = packRisk || {};
    const maxMdd = Number(r.maxDrawdownPct) || 999;
    if (Number(mddPct) > maxMdd) {
      s.degraded = true;
      s.reason = 'maxDrawdownPct';
      s.params = { leverageScale: 0, orderUsdScale: 0, maxOrdersPerHourScale: 0 };
      this.save();
      return s;
    }
    if (Number(rollingExpectancy) < 0) {
      s.degraded = true;
      s.reason = 'expectancy_negative';
      s.params = { leverageScale: 0.5, orderUsdScale: 0.5, maxOrdersPerHourScale: 0.5 };
      this.save();
      return s;
    }
    if (Number(slippageDriftBps) > 30) {
      s.degraded = true;
      s.reason = 'slippage_drift';
      s.params = { leverageScale: 0.5, orderUsdScale: 0.5, maxOrdersPerHourScale: 0.5 };
      this.save();
      return s;
    }
    if (Number(rollingWinrate) === 0 && rollingWinrate !== null && rollingWinrate !== undefined) {
      s.degraded = true;
      s.reason = 'winrate_zero';
      s.params = { leverageScale: 0.5, orderUsdScale: 0.5, maxOrdersPerHourScale: 0.5 };
      this.save();
      return s;
    }
    s.degraded = false;
    s.reason = null;
    s.params = { leverageScale: 1, orderUsdScale: 1, maxOrdersPerHourScale: 1 };
    this.save();
    return s;
  }
}

module.exports = { AlphaHealth };

