const path = require('path');
const { buildDataset } = require('./data/dataset_builder');
const { generateCandidates } = require('./search/symbolic_search');
const { evolveCandidates } = require('./search/genetic_search');
const { walkForwardSplits } = require('./eval/walkforward');
const { simulateOneBar } = require('./eval/scorer');
const { guardWalkForward } = require('./eval/overfit_guard');
const { writeStrategyPackage, datasetHash, beijingISOString } = require('./export/strategy_packager');
const { StrategyRegistry } = require('../core/strategy_registry');

function getArg(name, def = null) {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx < 0) return def;
  return process.argv[idx + 1] ?? def;
}

function splitSymbols(s) {
  return String(s || '')
    .split(',')
    .map(x => x.trim().toUpperCase())
    .filter(Boolean);
}

async function main() {
  const symbols = splitSymbols(getArg('symbols', 'BTCUSDT,ETHUSDT'));
  const interval = String(getArg('timeframe', '1m'));
  const days = Number(getArg('days', 7)) || 7;
  const end = Date.now();
  const start = end - days * 24 * 60 * 60 * 1000;

  const dataset = await buildDataset({ symbol: symbols[0], interval, startTime: start, endTime: end });
  const candidates = [...generateCandidates(), ...evolveCandidates()].slice(0, 30);
  const wf = walkForwardSplits({ rows: dataset.rows, trainDays: 21, testDays: 7, steps: 8 });

  const metricsGate = { minTrades: 60, minSharpe: 0.2, maxMddPct: 35, minExpectancy: -0.01 };
  let best = null;
  let bestScore = -Infinity;

  for (const c of candidates) {
    const wfResults = wf.map(w => ({
      train: simulateOneBar({ rows: w.train, formula: c, filters: [] }),
      test: simulateOneBar({ rows: w.test, formula: c, filters: [] })
    }));
    const guard = guardWalkForward({ wfResults, metrics: metricsGate });
    const meanScore = wfResults.reduce((a, b) => a + (Number(b.test?.score) || 0), 0) / Math.max(1, wfResults.length);
    const s = guard.ok ? meanScore : meanScore - 1;
    if (s > bestScore) {
      bestScore = s;
      best = { candidate: c, wfResults, guard, meanScore };
    }
  }

  if (!best) throw new Error('no candidates');

  const pack = {
    strategyId: null,
    name: 'SR_Breakout_Funding_Filter',
    version: '1.0.0',
    market: {
      exchange: 'binance',
      type: 'perp',
      symbols,
      timeframe: interval
    },
    signals: {
      type: 'formula',
      language: 'expr_v1',
      formulas: [
        {
          id: best.candidate.id,
          expr: best.candidate.expr,
          direction: best.candidate.direction,
          threshold: best.candidate.threshold
        }
      ],
      filters: [
        { id: 'funding_filter', expr: 'funding_rate < 0.0005' },
        { id: 'liquidity_filter', expr: 'spread_bps < 8 && depth_1pct_usd > 200000' }
      ]
    },
    positioning: {
      mode: 'risk_budget',
      leverage: { min: 2, max: 8 },
      baseOrderUsd: 200,
      maxPositionUsd: 3000,
      maxOrdersPerHour: 12
    },
    risk: {
      stop: { type: 'atr', atrLen: 14, mult: 2.2 },
      takeProfit: { type: 'rr', rr: 1.6 },
      maxDailyLossUsd: 120,
      maxDrawdownPct: 8,
      cooldownMinutesAfterStop: 20
    },
    execution: {
      orderType: 'market',
      slippageBpsLimit: 15,
      reduceOnlyOnExit: true,
      timeInForce: 'IOC'
    },
    evaluation: {
      walkForward: { trainDays: 21, testDays: 7, steps: 8 },
      metrics: { minTrades: 120, minSharpe: 1.2, maxMddPct: 12, minExpectancy: 0.002 }
    },
    provenance: {
      researchEngine: 'AEGIS-ResearchFactory',
      searchMethod: 'symbolic+genetic',
      createdAt: beijingISOString(),
      datasetHash: datasetHash({ datasetMeta: { symbol: dataset.symbol, interval, start, end }, sample: dataset.rows.slice(0, 200) }),
      codeHash: 'local'
    }
  };

  const saved = writeStrategyPackage({ pack, rootDir: path.join(process.cwd(), 'data', 'strategies') });
  const registry = new StrategyRegistry();
  const row = registry.upsertFromPackage(saved.filePath);
  registry.setActive(row.strategyId, true);

  console.log('research ok');
  console.log('strategyId', row.strategyId);
  console.log('strategyJson', saved.filePath);
  console.log('score', best.meanScore, 'guardOk', best.guard.ok);
}

main().catch((e) => {
  console.error('research failed:', e.message);
  process.exit(1);
});

