const fs = require('fs');
const path = require('path');

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}

class StrategyRegistry {
  constructor({ rootDir } = {}) {
    this.rootDir = rootDir || path.join(process.cwd(), 'data', 'strategies');
    ensureDir(this.rootDir);
    this.registryPath = path.join(this.rootDir, 'registry.json');
    this.state = this.load();
  }

  load() {
    try {
      if (!fs.existsSync(this.registryPath)) return { strategies: [] };
      const raw = fs.readFileSync(this.registryPath, 'utf8');
      const parsed = JSON.parse(raw || '{}');
      const strategies = Array.isArray(parsed.strategies) ? parsed.strategies : [];
      return { strategies };
    } catch {
      return { strategies: [] };
    }
  }

  save() {
    fs.writeFileSync(this.registryPath, JSON.stringify(this.state, null, 2));
    return true;
  }

  list() {
    return this.state.strategies.slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }

  getActive() {
    return this.list().filter(s => s.active);
  }

  getById(strategyId) {
    return this.state.strategies.find(s => s.strategyId === strategyId) || null;
  }

  upsertFromPackage(strategyJsonPath) {
    const raw = fs.readFileSync(strategyJsonPath, 'utf8');
    const pack = JSON.parse(raw);
    const id = String(pack.strategyId || '').trim();
    if (!id) throw new Error('missing strategyId');
    const dir = path.dirname(strategyJsonPath);
    const row = {
      strategyId: id,
      name: pack.name || id,
      version: pack.version || '0.0.0',
      path: dir,
      strategyJson: strategyJsonPath,
      active: false,
      createdAt: pack.provenance?.createdAt || new Date().toISOString()
    };
    const idx = this.state.strategies.findIndex(s => s.strategyId === id);
    if (idx >= 0) this.state.strategies[idx] = { ...this.state.strategies[idx], ...row };
    else this.state.strategies.push(row);
    this.save();
    return row;
  }

  setActive(strategyId, active) {
    const id = String(strategyId || '').trim();
    const idx = this.state.strategies.findIndex(s => s.strategyId === id);
    if (idx < 0) return false;
    this.state.strategies[idx].active = Boolean(active);
    this.save();
    return true;
  }
}

module.exports = { StrategyRegistry };

