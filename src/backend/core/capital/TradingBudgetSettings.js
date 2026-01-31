const fs = require('fs');
const path = require('path');
const config = require('../../../config');
const logger = require('../../../utils/logger').system;

class TradingBudgetSettings {
  constructor() {
    this.dataDir = path.join(__dirname, '../../../../data');
    this.filePath = path.join(this.dataDir, 'trading_budget.json');
    this.enabled = true;
    this.totalBudgetUSDT = Number(config.multiCoin?.totalCapital || config.capital || 2000);
    this.reservePercent = Number.isFinite(Number(config.multiCoin?.reservePercent)) ? Number(config.multiCoin.reservePercent) : 0.25;
    this.perCoinPercents = {};
    this.targetCoins = Number(config.multiCoin?.targetCoins || 3);
    this.updatedAt = null;
    this.load();
  }

  static getInstance() {
    if (!TradingBudgetSettings.instance) {
      TradingBudgetSettings.instance = new TradingBudgetSettings();
    }
    return TradingBudgetSettings.instance;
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
      if (Number.isFinite(Number(data.totalBudgetUSDT))) this.totalBudgetUSDT = Number(data.totalBudgetUSDT);
      if (Number.isFinite(Number(data.reservePercent))) this.reservePercent = Number(data.reservePercent);
      if (data.perCoinPercents && typeof data.perCoinPercents === 'object') this.perCoinPercents = { ...data.perCoinPercents };
      if (Number.isFinite(Number(data.targetCoins))) this.targetCoins = Math.max(1, Math.floor(Number(data.targetCoins)));
      if (Number.isFinite(Number(data.updatedAt))) this.updatedAt = Number(data.updatedAt);
    } catch (error) {
      logger.error('读取预算配置失败', { error: error.message });
    }
  }

  save() {
    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      const payload = {
        enabled: this.enabled,
        totalBudgetUSDT: this.totalBudgetUSDT,
        reservePercent: this.reservePercent,
        perCoinPercents: this.perCoinPercents,
        targetCoins: this.targetCoins,
        updatedAt: this.updatedAt
      };
      fs.writeFileSync(this.filePath, JSON.stringify(payload, null, 2), 'utf8');
    } catch (error) {
      logger.error('保存预算配置失败', { error: error.message });
    }
  }

  getSettings() {
    return {
      enabled: this.enabled,
      totalBudgetUSDT: this.totalBudgetUSDT,
      reservePercent: this.reservePercent,
      perCoinPercents: { ...this.perCoinPercents },
      targetCoins: this.targetCoins,
      updatedAt: this.updatedAt
    };
  }

  updateFromApi(payload = {}) {
    if (typeof payload.enabled === 'boolean') this.enabled = payload.enabled;
    if (Number.isFinite(Number(payload.totalBudgetUSDT))) this.totalBudgetUSDT = Number(payload.totalBudgetUSDT);
    if (Number.isFinite(Number(payload.reservePercent))) this.reservePercent = Number(payload.reservePercent);
    if (payload.perCoinPercents && typeof payload.perCoinPercents === 'object') {
      this.perCoinPercents = { ...payload.perCoinPercents };
    }
    if (Number.isFinite(Number(payload.targetCoins))) {
      this.targetCoins = Math.max(1, Math.floor(Number(payload.targetCoins)));
    }
    this.updatedAt = Date.now();
    this.save();
    return this.getSettings();
  }

  getEffectiveTotalBudgetUSDT(totalEquity, targetTotal) {
    if (!this.enabled) return 0;
    const equity = Number(totalEquity);
    const target = Number.isFinite(Number(targetTotal)) ? Number(targetTotal) : Number(this.totalBudgetUSDT);
    if (!Number.isFinite(equity) || equity <= 0) {
      return Number.isFinite(target) && target > 0 ? target : Number(this.totalBudgetUSDT) || 0;
    }
    if (Number.isFinite(target) && target > 0) {
      return Math.min(equity, target);
    }
    return equity;
  }

  getReservePercent(override = null) {
    const v = Number(override);
    const base = Number.isFinite(v) ? v : Number(this.reservePercent);
    if (!Number.isFinite(base)) return 0;
    return Math.min(0.9, Math.max(0, base));
  }

  getTargetCoins(override = null) {
    const v = Number(override);
    if (Number.isFinite(v)) return Math.max(1, Math.floor(v));
    return Math.max(1, Math.floor(Number(this.targetCoins) || 3));
  }

  getPerCoinPercents() {
    return { ...this.perCoinPercents };
  }
}

module.exports = TradingBudgetSettings;
