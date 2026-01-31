const { compileExpr, evaluateRpn } = require('../../core/expr_v1');

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function std(arr) {
  if (arr.length <= 1) return 0;
  const m = mean(arr);
  const v = arr.reduce((a, b) => a + (b - m) * (b - m), 0) / (arr.length - 1);
  return Math.sqrt(v);
}

function sharpeDaily(returnsByTrade) {
  if (!returnsByTrade.length) return 0;
  const m = mean(returnsByTrade);
  const s = std(returnsByTrade);
  if (s === 0) return 0;
  return (m / s) * Math.sqrt(252);
}

function equityCurveFromReturns(returns) {
  let eq = 1;
  const curve = [];
  for (const r of returns) {
    eq *= (1 + r);
    curve.push(eq);
  }
  return curve;
}

function maxDrawdownPct(curve) {
  let peak = 1;
  let mdd = 0;
  for (const v of curve) {
    if (v > peak) peak = v;
    const dd = peak === 0 ? 0 : (peak - v) / peak;
    if (dd > mdd) mdd = dd;
  }
  return mdd * 100;
}

function profitFactor(returns) {
  let win = 0;
  let loss = 0;
  for (const r of returns) {
    if (r > 0) win += r;
    if (r < 0) loss += Math.abs(r);
  }
  if (loss === 0) return win > 0 ? 99 : 0;
  return win / loss;
}

function simulateOneBar({ rows, formula, filters } = {}) {
  const data = Array.isArray(rows) ? rows : [];
  const f = formula || {};
  const compiled = compileExpr(f.expr);
  const filterCompiled = (Array.isArray(filters) ? filters : []).map(x => ({ id: x.id, compiled: compileExpr(x.expr) }));

  const rets = [];
  let trades = 0;
  let turnover = 0;

  for (let i = 0; i < data.length - 1; i++) {
    const row = data[i];
    const next = data[i + 1];
    let ok = true;
    for (const flt of filterCompiled) {
      const v = evaluateRpn(flt.compiled.rpn, row);
      if (v === 0) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;

    const alpha = evaluateRpn(compiled.rpn, row);
    const longTh = Number(f.threshold?.long) || 1.2;
    const shortTh = Number(f.threshold?.short) || -1.2;
    let dir = 0;
    if (alpha >= longTh) dir = 1;
    else if (alpha <= shortTh) dir = -1;
    if (dir === 0) continue;

    const c0 = Number(row.close) || 0;
    const c1 = Number(next.close) || c0;
    const r = c0 === 0 ? 0 : dir * ((c1 - c0) / c0);
    rets.push(r);
    trades += 1;
    turnover += 1;
  }

  const curve = equityCurveFromReturns(rets);
  const expectancy = mean(rets);
  const sharpe = sharpeDaily(rets);
  const mdd_pct = maxDrawdownPct(curve);
  const pf = profitFactor(rets);
  const slippage_penalty = 0;
  const score = scoreComposite({ sharpe, expectancy, profit_factor: pf, mdd_pct, turnover });
  return {
    trades,
    expectancy,
    sharpe,
    mdd_pct,
    profit_factor: pf,
    turnover,
    slippage_penalty,
    score
  };
}

function norm(x) {
  const v = Number(x) || 0;
  return Math.max(-5, Math.min(5, v));
}

function scoreComposite({ sharpe, expectancy, profit_factor, mdd_pct, turnover } = {}) {
  const s = 0.35 * norm(sharpe) + 0.30 * norm(expectancy * 100) + 0.15 * norm(profit_factor) - 0.15 * norm(mdd_pct / 10) - 0.05 * norm(turnover / 100);
  return s;
}

module.exports = { simulateOneBar, scoreComposite };

