const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function beijingISOString(ts = Date.now()) {
  const d = new Date((Number(ts) || Date.now()) + 8 * 60 * 60 * 1000);
  return d.toISOString().replace('Z', '+08:00');
}

function strategyIdNow() {
  const d = beijingISOString().slice(0, 10).replace(/-/g, '');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `AEGIS-SR-${d}-${rand}`;
}

function writeStrategyPackage({ pack, rootDir } = {}) {
  const baseDir = rootDir || path.join(process.cwd(), 'data', 'strategies');
  ensureDir(baseDir);
  const id = pack.strategyId || strategyIdNow();
  const dir = path.join(baseDir, id);
  ensureDir(dir);
  const fp = path.join(dir, 'strategy.json');
  fs.writeFileSync(fp, JSON.stringify({ ...pack, strategyId: id }, null, 2));
  return { strategyId: id, dir, filePath: fp };
}

function datasetHash(dataset) {
  const raw = Buffer.from(JSON.stringify(dataset || {}));
  return `sha256:${sha256Hex(raw)}`;
}

module.exports = { writeStrategyPackage, datasetHash, beijingISOString, strategyIdNow };

