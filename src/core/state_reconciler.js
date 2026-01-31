const fs = require('fs');
const path = require('path');
const { beijingDateString } = require('./event_ledger');

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}

class StateReconciler {
  constructor({ ledger, rootDir } = {}) {
    this.ledger = ledger;
    this.rootDir = rootDir || path.join(process.cwd(), 'data', 'snapshots');
    ensureDir(this.rootDir);
    this.positionsPath = path.join(this.rootDir, 'positions.json');
  }

  loadPositions() {
    try {
      if (!fs.existsSync(this.positionsPath)) return { updatedAt: null, positions: {} };
      const raw = fs.readFileSync(this.positionsPath, 'utf8');
      const parsed = JSON.parse(raw || '{}');
      const positions = parsed?.positions && typeof parsed.positions === 'object' ? parsed.positions : {};
      return { updatedAt: parsed.updatedAt || null, positions };
    } catch {
      return { updatedAt: null, positions: {} };
    }
  }

  savePositions(state) {
    fs.writeFileSync(this.positionsPath, JSON.stringify(state, null, 2));
    return true;
  }

  reconcileOnce({ exchangeSnapshot } = {}) {
    const local = this.loadPositions();
    const positions = { ...(local.positions || {}) };
    let patched = false;

    for (const [k, v] of Object.entries(positions)) {
      if (!Number.isFinite(Number(v))) {
        positions[k] = 0;
        patched = true;
      }
    }

    if (exchangeSnapshot && typeof exchangeSnapshot === 'object') {
      for (const [k, v] of Object.entries(exchangeSnapshot)) {
        const n = Number(v);
        if (!Number.isFinite(n)) continue;
        if (Number(positions[k]) !== n) {
          positions[k] = n;
          patched = true;
        }
      }
    }

    if (patched) {
      const next = { updatedAt: Date.now(), day: beijingDateString(), positions };
      this.savePositions(next);
      if (this.ledger) {
        this.ledger.append({
          type: 'RECONCILE_PATCH',
          strategyId: 'SYSTEM',
          symbol: null,
          side: null,
          idemKey: null,
          payload: { positions }
        });
      }
      return { ok: true, patched: true, positions };
    }

    return { ok: true, patched: false, positions };
  }
}

module.exports = { StateReconciler };

