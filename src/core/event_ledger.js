const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}

function beijingISOString(ts = Date.now()) {
  const t = Number(ts) || Date.now();
  const d = new Date(t + 8 * 60 * 60 * 1000);
  const iso = d.toISOString();
  return iso.replace('Z', '+08:00');
}

function beijingDateString(ts = Date.now()) {
  return beijingISOString(ts).slice(0, 10);
}

function sha256Hex(input) {
  return crypto.createHash('sha256').update(String(input)).digest('hex');
}

class EventLedger {
  constructor({ rootDir } = {}) {
    this.rootDir = rootDir || path.join(process.cwd(), 'data', 'ledger');
    ensureDir(this.rootDir);
  }

  getFilePath(dateStr) {
    const d = dateStr || beijingDateString();
    return path.join(this.rootDir, `${d}.jsonl`);
  }

  append(event) {
    const e = event && typeof event === 'object' ? { ...event } : {};
    e.ts = e.ts || beijingISOString();
    e.eventId = e.eventId || `sha256:${sha256Hex(`${e.ts}|${e.type || ''}|${e.strategyId || ''}|${e.symbol || ''}|${e.idemKey || ''}|${Math.random()}`)}`;
    fs.appendFileSync(this.getFilePath(), `${JSON.stringify(e)}\n`);
    return e;
  }

  readToday({ offset = 0, limit = 200 } = {}) {
    const fp = this.getFilePath();
    if (!fs.existsSync(fp)) return { rows: [], total: 0, file: fp };
    const raw = fs.readFileSync(fp, 'utf8');
    const lines = raw.split(/\r?\n/).filter(Boolean);
    const total = lines.length;
    const start = Math.max(0, Number(offset) || 0);
    const end = Math.min(total, start + Math.max(1, Math.min(2000, Number(limit) || 200)));
    const rows = [];
    for (let i = start; i < end; i++) {
      try {
        rows.push(JSON.parse(lines[i]));
      } catch {}
    }
    return { rows, total, file: fp };
  }
}

module.exports = { EventLedger, beijingISOString, beijingDateString };

