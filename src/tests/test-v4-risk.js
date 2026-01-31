const RiskEngine = require('../v4/risk/risk_engine');
const assert = require('assert');

async function testRiskEngine() {
  console.log('🧪 Testing RiskEngine...');
  
  const config = {
    risk_budget_ratio: 0.01,
    leverage_cap: 3,
    max_drawdown_limit: 0.15,
    daily_loss_limit: 0.03
  };
  
  const risk = new RiskEngine(config);

  // 1. Normal Market (RANGE)
  const regimeRange = { state: 'RANGE', confidence: 1.0 };
  const plan1 = risk.compute({ equity: 10000 }, regimeRange);
  console.log('RANGE Plan:', plan1);
  assert.strictEqual(plan1.leverageCap, 3);
  assert.strictEqual(plan1.riskBudgetUsd, 100); // 10000 * 0.01 * 1.0

  // 2. High Volatility (HIGH_VOL)
  const regimeHighVol = { state: 'HIGH_VOL', confidence: 0.8 };
  const plan2 = risk.compute({ equity: 10000 }, regimeHighVol);
  console.log('HIGH_VOL Plan:', plan2);
  assert(plan2.riskBudgetUsd < 100);
  assert(plan2.leverageCap < 3);

  // 3. Trend Up (TREND_UP)
  const regimeTrend = { state: 'TREND_UP', confidence: 1.0 };
  const plan3 = risk.compute({ equity: 10000 }, regimeTrend);
  console.log('TREND_UP Plan:', plan3);
  assert(plan3.riskBudgetUsd > 100);
  assert(plan3.leverageCap > 3);

  // 4. Drawdown Protection
  risk.compute({ equity: 8000 }, regimeRange); // Simulate peak 10000, now 8000 (20% DD)
  const plan4 = risk.compute({ equity: 8000 }, regimeRange);
  console.log('Drawdown Plan:', plan4);
  assert(plan4.riskBudgetUsd < 80); // Should be heavily reduced

  // 5. Daily Loss Protection
  risk.updateDailyLoss(-500); // $500 loss on $10000 equity is 5% (> 3% limit)
  const plan5 = risk.compute({ equity: 10000 }, regimeRange);
  console.log('Daily Loss Plan:', plan5);
  assert.strictEqual(plan5.riskBudgetUsd, 0);
  assert.strictEqual(plan5.leverageCap, 0);

  console.log('✅ RiskEngine tests passed!');
}

testRiskEngine().catch(err => {
  console.error('❌ RiskEngine tests failed:', err);
  process.exit(1);
});
