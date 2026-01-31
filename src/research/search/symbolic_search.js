const templates = [
  { id: 't1', expr: 'zscore(ret_5m) - 0.7*zscore(vol_5m) + 0.3*zscore(oi_delta_5m)' },
  { id: 't2', expr: 'zscore(ret_15m) - 0.5*zscore(vol_5m)' },
  { id: 't3', expr: 'zscore(ret_5m) + 0.2*zscore(ret_15m) - 0.6*zscore(vol_1m)' },
  { id: 't4', expr: 'clip(zscore(ret_5m),-3,3) - 0.5*abs(zscore(vol_5m))' },
  { id: 't5', expr: 'zscore(ret_1m) - 0.3*zscore(vol_1m)' }
];

function generateCandidates() {
  const out = [];
  for (const t of templates) {
    out.push({
      id: `alpha_${t.id}`,
      expr: t.expr,
      direction: 'both',
      threshold: { long: 1.2, short: -1.2 }
    });
  }
  return out;
}

module.exports = { generateCandidates };

