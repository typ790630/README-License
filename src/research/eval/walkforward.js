function splitByTime(rows, splitTs) {
  const left = [];
  const right = [];
  for (const r of rows) {
    if (Number(r.timestamp) < splitTs) left.push(r);
    else right.push(r);
  }
  return { left, right };
}

function walkForwardSplits({ rows, trainDays = 21, testDays = 7, steps = 8 } = {}) {
  const data = Array.isArray(rows) ? rows : [];
  if (!data.length) return [];
  const start = Number(data[0].timestamp) || 0;
  const end = Number(data[data.length - 1].timestamp) || 0;
  const dayMs = 24 * 60 * 60 * 1000;
  const trainMs = Number(trainDays) * dayMs;
  const testMs = Number(testDays) * dayMs;
  const totalMs = trainMs + testMs;
  const maxSteps = Math.max(1, Math.min(100, Number(steps) || 8));
  const span = end - start;
  if (span <= totalMs) {
    const splitTs = start + trainMs;
    const { left, right } = splitByTime(data, splitTs);
    return [{ train: left, test: right }];
  }
  const stepSize = Math.floor((span - totalMs) / Math.max(1, maxSteps - 1));
  const out = [];
  for (let i = 0; i < maxSteps; i++) {
    const windowStart = start + i * stepSize;
    const trainStart = windowStart;
    const trainEnd = trainStart + trainMs;
    const testEnd = trainEnd + testMs;
    const train = data.filter(r => Number(r.timestamp) >= trainStart && Number(r.timestamp) < trainEnd);
    const test = data.filter(r => Number(r.timestamp) >= trainEnd && Number(r.timestamp) < testEnd);
    if (train.length && test.length) out.push({ train, test });
  }
  return out;
}

module.exports = { walkForwardSplits };

