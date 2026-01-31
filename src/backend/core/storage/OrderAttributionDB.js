const fs = require('fs').promises;
const path = require('path');
const logger = require('../../../utils/logger').storage;

class OrderAttributionDB {
  constructor() {
    this.dataDir = path.join(__dirname, '../../../../data');
    this.filePath = path.join(this.dataDir, 'order_attribution.json');
    this.records = [];
    this.saveTimer = null;
    this.SAVE_DELAY = 3000;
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
      await this.ensureDataDir();
      const raw = await fs.readFile(this.filePath, 'utf8');
      this.records = JSON.parse(raw) || [];
    } catch (error) {
      if (error.code !== 'ENOENT') {
        logger.error('加载订单归因失败', { error: error.message });
      }
      this.records = [];
    }
  }

  async save() {
    try {
      await this.ensureDataDir();
      await fs.writeFile(this.filePath, JSON.stringify(this.records, null, 2), 'utf8');
      this.saveTimer = null;
    } catch (error) {
      logger.error('保存订单归因失败', { error: error.message });
    }
  }

  scheduleSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), this.SAVE_DELAY);
  }

  recordOrder(payload = {}) {
    const record = {
      orderId: payload.orderId ? String(payload.orderId) : null,
      clientOrderId: payload.clientOrderId ? String(payload.clientOrderId) : null,
      strategy: payload.strategy || 'unknown',
      symbol: payload.symbol || null,
      side: payload.side || null,
      venue: payload.venue || null,
      timestamp: payload.timestamp || Date.now()
    };
    this.records.push(record);
    if (this.records.length > 50000) {
      this.records.shift();
    }
    this.scheduleSave();
    return record;
  }

  getStrategyByOrderId(orderId) {
    const id = String(orderId || '');
    const found = this.records.find(r => r.orderId === id || r.clientOrderId === id);
    return found ? found.strategy : null;
  }

  queryByStrategy(strategy, { limit } = {}) {
    const key = String(strategy || '');
    const rows = this.records.filter(r => r.strategy === key);
    if (limit) return rows.slice(-limit);
    return rows;
  }
}

module.exports = OrderAttributionDB;
