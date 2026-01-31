function rejectReason({ train, test, metrics } = {}) {
  const m = metrics || {};
  const minTrades = Number(m.minTrades) || 120;
  const minSharpe = Number(m.minSharpe) || 1.2;
  const maxMddPct = Number(m.maxMddPct) || 12;
  const minExpectancy = Number(m.minExpectancy) || 0.002;

  if ((test?.trades || 0) < minTrades) return 'minTrades';
  if ((test?.sharpe || 0) < minSharpe) return 'minSharpe';
  if ((test?.mdd_pct || 0) > maxMddPct) return 'maxMddPct';
  if ((test?.expectancy || 0) < minExpectancy) return 'minExpectancy';

  const gapSharpe = Math.abs((train?.sharpe || 0) - (test?.sharpe || 0));
  if (gapSharpe > 3) return 'train_test_gap';

  return null;
}

function guardWalkForward({ wfResults, metrics } = {}) {
  const rows = Array.isArray(wfResults) ? wfResults : [];
  if (!rows.length) return { ok: false, reason: 'no_wf' };
  const reasons = [];
  for (const r of rows) {
    const reason = rejectReason({ train: r.train, test: r.test, metrics });
    if (reason) reasons.push(reason);
  }
  if (reasons.length) return { ok: false, reason: reasons[0], reasons };
  const scores = rows.map(r => Number(r.test?.score) || 0);
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  const v = scores.reduce((a, b) => a + (b - mean) * (b - mean), 0) / Math.max(1, scores.length - 1);
  const std = Math.sqrt(v);
  if (std > 1.5) return { ok: false, reason: 'unstable_wf', std };
  return { ok: true, mean, std };
}

module.exports = { guardWalkForward };

