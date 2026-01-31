const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { beijingDateString } = require('./event_ledger');

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}

function sha256Hex(input) {
  return crypto.createHash('sha256').update(String(input)).digest('hex');
}

class IdempotencyStore {
  constructor({ rootDir } = {}) {
    this.rootDir = rootDir || path.join(process.cwd(), 'data', 'idempotency');
    ensureDir(this.rootDir);
    this.index = new Map();
    this.loadedDate = null;
  }

  computeKey({ strategyId, symbol, side, barTimestamp, signalId }) {
    const raw = `${strategyId || ''}|${symbol || ''}|${side || ''}|${Number(barTimestamp) || 0}|${signalId || ''}`;
    return `sha256:${sha256Hex(raw)}`;
  }

  getFilePath(dateStr) {
    const d = dateStr || beijingDateString();
    return path.join(this.rootDir, `${d}.jsonl`);
  }

  loadToday() {
    const d = beijingDateString();
    if (this.loadedDate === d) return;
    this.index.clear();
    this.loadedDate = d;
    const fp = this.getFilePath(d);
    if (!fs.existsSync(fp)) return;
    const lines = fs.readFileSync(fp, 'utf8').split(/\r?\n/).filter(Boolean);
    for (const line of lines) {
      try {
        const row = JSON.parse(line);
        if (row?.idemKey) this.index.set(String(row.idemKey), row);
      } catch {}
    }
  }

  get(idemKey) {
    this.loadToday();
    return this.index.get(String(idemKey)) || null;
  }

  record({ idemKey, strategyId, symbol, side, barTimestamp, signalId, orderId, status, payload } = {}) {
    this.loadToday();
    const row = {
      ts: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().replace('Z', '+08:00'),
      idemKey: String(idemKey),
      strategyId: strategyId || null,
      symbol: symbol || null,
      side: side || null,
      barTimestamp: Number(barTimestamp) || null,
      signalId: signalId || null,
      orderId: orderId || null,
      status: status || 'RECORDED',
      payload: payload || null
    };
    fs.appendFileSync(this.getFilePath(), `${JSON.stringify(row)}\n`);
    this.index.set(String(idemKey), row);
    return row;
  }
}

module.exports = { IdempotencyStore };

