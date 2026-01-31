const fs = require('fs');
const path = require('path');
const logger = require('../../../utils/logger').system;

class ProfitIsolator {
  constructor(binanceClient) {
    this.binance = binanceClient;
    this.dataDir = path.join(__dirname, '../../../../data');
    this.filePath = path.join(this.dataDir, 'profit_isolation.json');
    this.enabled = false;
    this.ratio = 0.5;
    this.minTransferUSDT = 50;
    this.baselineEquity = null;
    this.running = false;
    this.lastRunAt = null;
    this.lastResult = null;
    this.load();
  }

  load() {
    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return;
      if (typeof data.enabled === 'boolean') this.enabled = data.enabled;
      if (Number.isFinite(Number(data.ratio))) this.ratio = Number(data.ratio);
      if (Number.isFinite(Number(data.minTransferUSDT))) this.minTransferUSDT = Number(data.minTransferUSDT);
      if (Number.isFinite(Number(data.baselineEquity))) this.baselineEquity = Number(data.baselineEquity);
      if (Number.isFinite(Number(data.lastRunAt))) this.lastRunAt = Number(data.lastRunAt);
      if (data.lastResult) this.lastResult = data.lastResult;
    } catch (error) {
      logger.error('读取利润隔离配置失败', { error: error.message });
    }
  }

  save() {
    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      const payload = {
        enabled: this.enabled,
        ratio: this.ratio,
        minTransferUSDT: this.minTransferUSDT,
        baselineEquity: this.baselineEquity,
        lastRunAt: this.lastRunAt,
        lastResult: this.lastResult
      };
      fs.writeFileSync(this.filePath, JSON.stringify(payload, null, 2), 'utf8');
    } catch (error) {
      logger.error('保存利润隔离配置失败', { error: error.message });
    }
  }

  start() {
    this.running = true;
  }

  stop() {
    this.running = false;
  }

  getStatus() {
    return {
      enabled: this.enabled,
      ratio: this.ratio,
      minTransferUSDT: this.minTransferUSDT,
      baselineEquity: this.baselineEquity,
      running: this.running,
      lastRunAt: this.lastRunAt,
      lastResult: this.lastResult
    };
  }

  updateSettings(payload = {}) {
    if (typeof payload.enabled === 'boolean') this.enabled = payload.enabled;
    if (Number.isFinite(Number(payload.ratio))) this.ratio = Math.min(1, Math.max(0, Number(payload.ratio)));
    if (Number.isFinite(Number(payload.minTransferUSDT))) this.minTransferUSDT = Math.max(0, Number(payload.minTransferUSDT));
    this.save();
    return this.getStatus();
  }

  async runOnce(reason = 'manual') {
    const now = Date.now();
    this.lastRunAt = now;
    if (!this.enabled) {
      this.lastResult = { ok: false, reason: 'disabled', timestamp: now };
      this.save();
      return this.lastResult;
    }
    if (!this.binance || typeof this.binance.getEquity !== 'function') {
      this.lastResult = { ok: false, reason: 'binance_not_ready', timestamp: now };
      this.save();
      return this.lastResult;
    }
    try {
      const equityInfo = await this.binance.getEquity();
      const equity = Number(equityInfo?.equity);
      if (!Number.isFinite(equity)) throw new Error('invalid equity');
      if (!Number.isFinite(this.baselineEquity)) {
        this.baselineEquity = equity;
      }
      const profit = equity - this.baselineEquity;
      if (profit <= this.minTransferUSDT) {
        this.lastResult = { ok: true, skipped: true, profit, reason, timestamp: now };
        this.save();
        return this.lastResult;
      }
      const amount = Math.max(0, profit * this.ratio);
      if (!Number.isFinite(amount) || amount <= 0) {
        this.lastResult = { ok: true, skipped: true, profit, reason, timestamp: now };
        this.save();
        return this.lastResult;
      }
      if (typeof this.binance.isolateProfitToFundingUSDT !== 'function') {
        this.lastResult = { ok: false, reason: 'transfer_not_supported', amount, profit, timestamp: now };
        this.save();
        return this.lastResult;
      }
      const transferResult = await this.binance.isolateProfitToFundingUSDT(amount);
      this.baselineEquity = equity - amount;
      this.lastResult = { ok: true, amount, profit, reason, timestamp: now, transferResult };
      this.save();
      return this.lastResult;
    } catch (error) {
      this.lastResult = { ok: false, reason: error.message, timestamp: now };
      this.save();
      logger.error('利润隔离执行失败', { error: error.message });
      return this.lastResult;
    }
  }
}

module.exports = ProfitIsolator;
