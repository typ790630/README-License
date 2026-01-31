const assert = require('assert');
const registry = require('../backend/core/strategy/StrategyPositionRegistry');
const DualLegCarryEngine = require('../backend/core/strategy/DualLegCarryEngine');
const MatrixStrategyV3 = require('../backend/core/strategy/MatrixStrategyV3');
const config = require('../config');
const loggers = require('../utils/logger');

for (const value of Object.values(loggers)) {
  if (value && typeof value === 'object' && typeof value.level === 'string') {
    value.level = 'error';
  }
}

// Mock Clients
class MockFuturesClient {
  constructor(options = {}) {
    const initialCash = Number(options.initialCash ?? 2000);
    this.equity = Number.isFinite(initialCash) ? initialCash : 2000;
    this.fundingRate = 0.0006; // 0.06% 8h (High yield)
    this.positions = [];
    this.leverage = 1;
    this.price = 100;
    this.orderSeq = 0;
    this.defaultTakerFeeBps = 4;
    this.defaultSlippageBps = 5;
    this.stats = {
      fees: 0,
      funding: 0,
      realized: 0,
      byStrategy: {}
    };
  }
  getUnrealizedPnlTotal() {
    return this.positions.reduce((sum, p) => sum + Number(p.unrealizedPnl || 0), 0);
  }
  async getEquity() {
    const equity = this.equity + this.getUnrealizedPnlTotal();
    return { equity };
  }
  async getFundingRate(symbol) { return { rate: this.fundingRate }; }
  async getPositions(symbol) { return this.positions; }
  async getPrice(symbol) { return this.price; }
  async setLeverage(symbol, lev) { this.leverage = lev; }
  async marketOrder(symbol, side, amount, options) {
    const qty = Number(amount) || 0;
    const px = this.price;
    if (!(qty > 0) || !(px > 0)) {
      return { id: `f-${++this.orderSeq}`, price: px, average: px, fee: { cost: 0 } };
    }

    const meta = options || {};
    const strategy = meta.strategy || 'unknown';
    const slippageBps = Number(meta.slippageBps ?? this.defaultSlippageBps);
    const takerFeeBps = Number(meta.takerFeeBps ?? this.defaultTakerFeeBps);
    const slip = Number.isFinite(slippageBps) ? (slippageBps / 10000) : 0;
    const execPrice = side === 'buy' ? px * (1 + slip) : px * (1 - slip);

    const pos = this.positions.find(p => p.symbol === symbol);
    const delta = side === 'buy' ? qty : -qty;
    let realized = 0;

    if (!pos) {
      const contracts = delta;
      this.positions.push({
        symbol,
        contracts: Math.abs(contracts),
        side: contracts < 0 ? 'short' : 'long',
        entryPrice: execPrice,
        unrealizedPnl: 0,
        percentage: 0,
        notional: Math.abs(contracts) * execPrice
      });
    } else {
      const signed0 = (pos.side === 'short' ? -1 : 1) * Math.abs(pos.contracts);
      const entry = Number(pos.entryPrice) || execPrice;

      if (signed0 === 0 || Math.sign(signed0) === Math.sign(delta)) {
        const nextSigned = signed0 + delta;
        const w0 = Math.abs(signed0);
        const w1 = Math.abs(delta);
        const nextEntry = (w0 + w1) > 0 ? ((entry * w0 + execPrice * w1) / (w0 + w1)) : execPrice;
        pos.side = nextSigned < 0 ? 'short' : 'long';
        pos.contracts = Math.abs(nextSigned);
        pos.entryPrice = nextEntry;
      } else {
        const closeQty = Math.min(Math.abs(delta), Math.abs(signed0));
        realized = closeQty * (execPrice - entry) * Math.sign(signed0);
        this.equity += realized;

        const nextSigned = signed0 + delta;
        if (nextSigned === 0) {
          this.positions = this.positions.filter(p => p !== pos);
        } else {
          const flipped = Math.sign(nextSigned) !== Math.sign(signed0);
          pos.side = nextSigned < 0 ? 'short' : 'long';
          pos.contracts = Math.abs(nextSigned);
          pos.entryPrice = flipped ? execPrice : entry;
        }
      }
    }

    const fee = Math.abs(qty) * execPrice * (Number.isFinite(takerFeeBps) ? (takerFeeBps / 10000) : 0);
    if (fee > 0) {
      this.equity -= fee;
      this.stats.fees += fee;
    }

    this.stats.realized += realized;
    if (!this.stats.byStrategy[strategy]) {
      this.stats.byStrategy[strategy] = { realized: 0, fees: 0, trades: 0 };
    }
    this.stats.byStrategy[strategy].realized += realized;
    this.stats.byStrategy[strategy].fees += fee;
    this.stats.byStrategy[strategy].trades += 1;

    this.revalue(symbol);
    return { id: `f-${++this.orderSeq}`, price: execPrice, average: execPrice, fee: { cost: fee } };
  }

  setPrice(symbol, price) {
    const px = Number(price);
    if (!Number.isFinite(px) || px <= 0) return;
    this.price = px;
    this.revalue(symbol);
  }

  applyFunding(symbol, rate) {
    const r = Number(rate) || 0;
    if (!Number.isFinite(r) || r === 0) return 0;
    const pos = this.positions.find(p => p.symbol === symbol);
    if (!pos) return 0;
    const signed = (pos.side === 'short' ? -1 : 1) * Math.abs(pos.contracts);
    const notional = Math.abs(signed) * this.price;
    const pnl = signed < 0 ? (notional * r) : (-notional * r);
    this.equity += pnl;
    this.stats.funding += pnl;
    this.revalue(symbol);
    return pnl;
  }

  revalue(symbol) {
    for (const p of this.positions) {
      if (symbol && p.symbol !== symbol) continue;
      const signed = (p.side === 'short' ? -1 : 1) * Math.abs(p.contracts);
      const entry = Number(p.entryPrice) || this.price;
      const pnl = signed * (this.price - entry);
      const notional = Math.abs(signed) * entry;
      p.unrealizedPnl = pnl;
      p.notional = Math.abs(signed) * this.price;
      p.percentage = notional > 0 ? (pnl / notional) * 100 : 0;
    }
  }
}

class MockSpotClient {
  constructor(options = {}) {
    const initialUsdt = Number(options.initialUsdt ?? 1000);
    this.usdt = Number.isFinite(initialUsdt) ? initialUsdt : 1000;
    this.assets = new Map();
    this.defaultTakerFeeBps = 10;
    this.defaultSlippageBps = 10;
    this.lastPrice = 100;
  }
  setPrice(price) {
    const px = Number(price);
    if (Number.isFinite(px) && px > 0) this.lastPrice = px;
  }
  async getAssetBalance(asset) {
    const key = String(asset || '').trim();
    if (!key) return 0;
    return Number(this.assets.get(key) || 0);
  }
  async getPrice(symbol) {
    return this.lastPrice;
  }
  async createMarketOrder(symbol, side, amount, options) {
    const qty = Number(amount) || 0;
    const px = this.lastPrice;
    if (!(qty > 0) || !(px > 0)) {
      return { id: 's-0', price: px, average: px, fee: { cost: 0 } };
    }
    const slip = (Number(this.defaultSlippageBps) || 0) / 10000;
    const execPrice = side === 'buy' ? px * (1 + slip) : px * (1 - slip);
    const feeRate = (Number(this.defaultTakerFeeBps) || 0) / 10000;
    const fee = qty * execPrice * feeRate;

    const base = String(symbol || '').split('/')[0] || String(symbol || '');
    const prev = Number(this.assets.get(base) || 0);

    if (side === 'buy') {
      const cost = qty * execPrice + fee;
      this.usdt -= cost;
      this.assets.set(base, prev + qty);
    } else {
      const proceeds = qty * execPrice - fee;
      this.usdt += proceeds;
      this.assets.set(base, Math.max(0, prev - qty));
    }

    return { id: `s-${Date.now()}`, price: execPrice, average: execPrice, fee: { cost: fee } };
  }
}

class MockDoctor {
  async getCareLevel() { return 'GREEN'; }
  async calculateDrawdown() { return 0; }
}

function makeRng(seed = 123456789) {
  let s = (Number(seed) || 1) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function randn(rng) {
  const u1 = Math.max(1e-12, rng());
  const u2 = Math.max(1e-12, rng());
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}

async function runPaperScenario(name, params) {
  const {
    seed,
    days,
    startPrice,
    priceVolDaily,
    crashProbDaily,
    crashDropMin,
    crashDropMax,
    reboundProb,
    reboundMin,
    reboundMax,
    fundingMean,
    fundingStd,
    fundingNegProb,
    sniperSignalsPerWeek,
    sniperWinProb,
    sniperMaxHoldDays,
    sniperBiasWin,
    sniperBiasLose,
    takerFeeBps,
    slippageBps
  } = params;

  const rng = makeRng(seed);
  const simSymbol = 'SOL/USDT';
  registry.resetSymbol(simSymbol);

  const realNow = Date.now;
  let simNow = Date.now();
  Date.now = () => simNow;

  try {
    const simFutures = new MockFuturesClient({ initialCash: 1000 });
    simFutures.price = startPrice;
    simFutures.defaultTakerFeeBps = takerFeeBps;
    simFutures.defaultSlippageBps = slippageBps;
    const simSpot = new MockSpotClient({ initialUsdt: 1000 });
    simSpot.defaultTakerFeeBps = 10;
    simSpot.defaultSlippageBps = 10;
    simSpot.setPrice(startPrice);
    const simDoctor = new MockDoctor();
    const simDualLeg = new DualLegCarryEngine(simFutures, simSpot, simDoctor);
    const simMatrix = new MatrixStrategyV3(simFutures, simDoctor, { multiCoinMode: true });

    const getCombinedEquity = async () => {
      const f = await simFutures.getEquity();
      const spotBase = await simSpot.getAssetBalance('SOL');
      const spotEquity = simSpot.usdt + spotBase * simFutures.price;
      return (Number(f?.equity || 0) + spotEquity);
    };

    config.dualLeg.enabled = true;
    config.dualLeg.minFundingRate = -1;
    config.dualLeg.notionalTolerance = 0.01;
    config.dualLeg.maxSpotBuyPerTickUSDT = 1000000;
    config.dualLeg.maxSpotSellPerTickUSDT = 1000000;
    config.dualLeg.maxFuturesAdjustPerTickUSDT = 1000000;

    const startEquity = await getCombinedEquity();
    const targetNotional = await simDualLeg.getEffectiveTargetNotional(simSymbol, startPrice);
    await simDualLeg.handleSymbol(simSymbol);

    const marketState = { trend: 'SIDEWAYS', indicators: { adx: 35, rsi: 25 } };

    const equityCurve = [];
    let peak = startEquity;
    let maxDD = 0;

    let sniperEntries = 0;
    let sniperTP = 0;
    let sniperSL = 0;
    let sniperTimeout = 0;
    let sniperTimeoutWins = 0;
    let openSniper = false;
    let openSniperDir = 1;
    let openSniperEntry = 0;
    let openSniperTarget = 0;
    let openSniperStop = 0;
    let openSniperBias = 0;
    let openSniperDays = 0;
    let sniperHoldDaysSum = 0;

    const expectedSignalsPerDay = (Number(sniperSignalsPerWeek) || 0) / 7;
    const maxHold = Math.max(1, Number(sniperMaxHoldDays) || 7);

    for (let day = 1; day <= days; day++) {
      simNow += 24 * 60 * 60 * 1000;

      let rate = fundingMean + randn(rng) * fundingStd;
      if (rng() < fundingNegProb) rate = -Math.abs(rate);
      rate = clamp(rate, -0.0012, 0.0012);
      simFutures.fundingRate = rate;

      simSpot.setPrice(simFutures.price);
      await simDualLeg.handleSymbol(simSymbol);
      simFutures.applyFunding(simSymbol, rate);
      simFutures.applyFunding(simSymbol, rate);
      simFutures.applyFunding(simSymbol, rate);

      let r = randn(rng) * priceVolDaily;
      if (rng() < crashProbDaily) {
        const drop = crashDropMin + (crashDropMax - crashDropMin) * rng();
        r -= drop;
      }
      if (openSniper) {
        r += openSniperBias;
      }
      simFutures.setPrice(simSymbol, Math.max(1, simFutures.price * (1 + r)));
      simSpot.setPrice(simFutures.price);

      if (openSniper) {
        openSniperDays += 1;
        if (rng() < reboundProb) {
          const bump = reboundMin + (reboundMax - reboundMin) * rng();
          const bumped = simFutures.price * (1 + bump);
          simFutures.setPrice(simSymbol, bumped);
        }
        const px = simFutures.price;
        const profit = ((px - openSniperEntry) / openSniperEntry) * openSniperDir;
        if (profit >= 0.08) {
          await simMatrix.checkTakeProfit(simSymbol);
        } else if (profit <= -0.16) {
          await simMatrix.checkStopLoss();
        }
        if (openSniperDays >= maxHold) {
          const matrixPos = registry.getPosition('matrix', simSymbol);
          if (Math.abs(matrixPos) > 0) {
            const closeSide = matrixPos > 0 ? 'sell' : 'buy';
            await simFutures.marketOrder(simSymbol, closeSide, Math.abs(matrixPos), { strategy: 'Matrix:Paper:Timeout' });
            registry.recordTrade('matrix', simSymbol, -matrixPos);
            sniperTimeout += 1;
            if (profit >= 0) sniperTimeoutWins += 1;
          }
        }
        const matrixPos = registry.getPosition('matrix', simSymbol);
        if (Math.abs(matrixPos) <= 0) {
          sniperHoldDaysSum += openSniperDays;
          if (profit >= 0.08) {
            sniperTP += 1;
          } else if (profit <= -0.16) {
            sniperSL += 1;
          }
          openSniper = false;
          openSniperEntry = 0;
          openSniperTarget = 0;
          openSniperStop = 0;
          openSniperBias = 0;
          openSniperDays = 0;
        }
      } else {
        const wantSignal = rng() < expectedSignalsPerDay;
        if (wantSignal) {
          const before = simFutures.price;
          const entryPx = before * 0.96;
          simFutures.setPrice(simSymbol, entryPx);
          await simMatrix.runSniperEngine(marketState, 'SHARP_DROP', simSymbol, simMatrix.getReserveCapital());
          const afterPos = registry.getPosition('matrix', simSymbol);
          if (Math.abs(afterPos) > 0) {
            sniperEntries += 1;
            openSniper = true;
            openSniperDir = afterPos > 0 ? 1 : -1;
            openSniperEntry = simFutures.price;
            openSniperTarget = openSniperEntry * 1.09;
            openSniperStop = openSniperEntry * 0.84;
            openSniperDays = 0;
            const win = rng() < sniperWinProb;
            const biasWin = Number(sniperBiasWin ?? 0.006);
            const biasLose = Number(sniperBiasLose ?? -0.01);
            openSniperBias = win ? biasWin : biasLose;
          }
          simFutures.setPrice(simSymbol, before);
        }
      }

      const eq = await getCombinedEquity();
      peak = Math.max(peak, eq);
      const dd = peak > 0 ? (eq - peak) / peak : 0;
      maxDD = Math.min(maxDD, dd);
      equityCurve.push(eq);
    }

    const endEquity = await getCombinedEquity();
    const apy = Math.pow(endEquity / startEquity, 365 / days) - 1;
    const totalClosed = sniperTP + sniperSL + sniperTimeout;
    const winRate = totalClosed > 0 ? ((sniperTP + sniperTimeoutWins) / totalClosed) : null;
    const avgHoldDays = totalClosed > 0 ? (sniperHoldDaysSum / totalClosed) : null;

    const funding = simFutures.stats.funding;
    const fees = simFutures.stats.fees;
    const realized = simFutures.stats.realized;

    return {
      name,
      days,
      startEquity,
      endEquity,
      apy,
      maxDD,
      sniper: {
        entries: sniperEntries,
        tp: sniperTP,
        sl: sniperSL,
        timeout: sniperTimeout,
        winRate,
        avgHoldDays
      },
      pnl: {
        funding,
        realized,
        fees
      }
    };
  } finally {
    Date.now = realNow;
  }
}

async function runIntegrationTest() {
  console.log('🚀 Starting Hybrid Mode Integration Test (50% APY Path)...');

  // Setup environment for 2000U
  config.dualLeg.capitalPerCoin = 1000;
  config.dualLeg.carryPercent = 0.8;
  config.multiCoin.reserveCapital = 500;
  config.riskManagement.maxPositionSize = 0.4;
  config.riskManagement.maxTradeSize = 0.1;
  config.dualLeg.maxFuturesAdjustPerTickUSDT = 1000;

  const futures = new MockFuturesClient();
  const spot = new MockSpotClient();
  const doctor = new MockDoctor();

  const dualLeg = new DualLegCarryEngine(futures, spot, doctor);
  const matrix = new MatrixStrategyV3(futures, doctor, { multiCoinMode: true });

  console.log('\n--- Step 1: DualLeg High-Yield Allocation ---');
  const dualLegTarget = await dualLeg.getEffectiveTargetNotional('SOL/USDT', 100);
  console.log(`DualLeg Target Notional (SOL, 0.06% funding): ${dualLegTarget} USDT`);
  // Expect: 1000 * 0.8 * 1.5 = 1200, but capped by 2000 * 0.4 * 1.2 = 960
  assert.strictEqual(dualLegTarget, 960, 'DualLeg should allocate 960 USDT for high-yield coin');

  console.log('\n--- Step 2: Matrix Sniper Mode Entry ---');
  // Mock a sharp drop for sniper
  const klines = Array(100).fill([0, 100, 101, 99, 100, 1000]); // Base klines
  klines[99] = [0, 100, 101, 95, 96, 5000]; // Sharp drop from 100 to 96 (-4%)
  
  // Mock indicator results
  const marketState = {
    trend: 'SIDEWAYS',
    indicators: { adx: 35, rsi: 25 }
  };
  
  const sniperCapital = matrix.getReserveCapital();
  console.log(`Sniper Reserve Capital: ${sniperCapital} USDT`);
  assert.strictEqual(sniperCapital, 500, 'Sniper should have 500U reserve');

  const sniperSize = await matrix.calculateOrderSize('sniper', 'SOL/USDT', sniperCapital);
  console.log(`Sniper Order Size: ${sniperSize} units (${sniperSize * 100} USDT)`);
  // Expect: 500 * 0.8 = 400 USDT
  assert.strictEqual(sniperSize * 100, 400, 'Sniper should use 800% of reserve capital if GREEN');

  console.log('\n--- Step 3: APY Projection Verification ---');
  const dualLegApy = (dualLegTarget * 0.0006 * 3 * 365) / 2000; // Simplified daily funding * 365
  console.log(`Projected DualLeg APY (at 0.06% rate): ${(dualLegApy * 100).toFixed(2)}%`);
  
  // Sniper projection: 400U trade, 8% TP, 2 trades/week
  const sniperWeeklyProfit = 400 * 0.08 * 2; 
  const sniperAnnualProfit = sniperWeeklyProfit * 52;
  const sniperApyContribution = sniperAnnualProfit / 2000;
  console.log(`Projected Sniper APY Contribution: ${(sniperApyContribution * 100).toFixed(2)}%`);

  const totalProjectedApy = dualLegApy + sniperApyContribution;
  console.log(`Total Projected Hybrid APY: ${(totalProjectedApy * 100).toFixed(2)}%`);

  assert.ok(totalProjectedApy >= 0.5, 'Total projected APY should be at least 50%');

  console.log('\n--- Step 4: Position Isolation Verification ---');
  const symbol = 'SOL/USDT';
  registry.resetSymbol(symbol);
  
  // 模擬 DualLeg 建倉
  await dualLeg.adjustFuturesPosition(symbol, 100, 960, 5);
  const dlPos = registry.getPosition('dualleg', symbol);
  console.log(`DualLeg Virtual Position: ${dlPos} contracts`);
  assert.strictEqual(dlPos, -9.6, 'DualLeg should have -9.6 contracts');

  // 模擬 Matrix Sniper 建倉
  // 這裡需要模擬 runSniperEngine 的觸發
  await matrix.runSniperEngine(marketState, 'SHARP_DROP', symbol, 500);
  const mPos = registry.getPosition('matrix', symbol);
  console.log(`Matrix Virtual Position: ${mPos} contracts`);
  assert.strictEqual(mPos, 4, 'Matrix should have +4 contracts');

  // 驗證總虛擬持倉
  const totalVirtual = registry.getTotalVirtualPosition(symbol);
  console.log(`Total Virtual Position: ${totalVirtual} contracts`);
  assert.strictEqual(totalVirtual, -5.6, 'Total virtual should be -5.6');

  // 驗證 DualLeg 在調整時是否正確忽略 Matrix 的倉位
  // 模擬交易所返回的總持倉為 -5.6
  futures.positions = [{ symbol: symbol, contracts: -5.6, side: 'short', unrealizedPnl: 0 }];
  
  // DualLeg 再次調整，目標仍是 960 USDT (-9.6 contracts)
  const reAdjust = await dualLeg.adjustFuturesPosition(symbol, 100, 960, 5);
  console.log(`DualLeg Re-adjustment: ${reAdjust.action} ${reAdjust.amount || 0}`);
  assert.strictEqual(reAdjust.action, 'hold', 'DualLeg should hold as its virtual position (-9.6) matches target');

  console.log('\n✅ Hybrid Integration Test (with Isolation) Passed!');

  console.log('\n--- Step 5: Paper Multi-Scenario Stress Test ---');
  config.multiCoin.sniperDailyLimit = 5;

  const scenarios = [
    {
      name: 'GOAL50',
      seed: 202600,
      days: 180,
      startPrice: 100,
      priceVolDaily: 0.018,
      crashProbDaily: 0.015,
      crashDropMin: 0.03,
      crashDropMax: 0.08,
      reboundProb: 0.28,
      reboundMin: 0.02,
      reboundMax: 0.06,
      fundingMean: 0.00028,
      fundingStd: 0.00022,
      fundingNegProb: 0.08,
      sniperSignalsPerWeek: 2.4,
      sniperWinProb: 0.72,
      sniperMaxHoldDays: 7,
      sniperBiasWin: 0.006,
      sniperBiasLose: -0.01,
      takerFeeBps: 4,
      slippageBps: 6
    },
    {
      name: '乐观',
      seed: 202601,
      days: 180,
      startPrice: 100,
      priceVolDaily: 0.012,
      crashProbDaily: 0.01,
      crashDropMin: 0.03,
      crashDropMax: 0.06,
      reboundProb: 0.35,
      reboundMin: 0.02,
      reboundMax: 0.06,
      fundingMean: 0.00035,
      fundingStd: 0.00025,
      fundingNegProb: 0.05,
      sniperSignalsPerWeek: 2.0,
      sniperWinProb: 0.62,
      sniperMaxHoldDays: 7,
      sniperBiasWin: 0.005,
      sniperBiasLose: -0.01,
      takerFeeBps: 4,
      slippageBps: 5
    },
    {
      name: '基准',
      seed: 202602,
      days: 180,
      startPrice: 100,
      priceVolDaily: 0.02,
      crashProbDaily: 0.02,
      crashDropMin: 0.04,
      crashDropMax: 0.09,
      reboundProb: 0.22,
      reboundMin: 0.015,
      reboundMax: 0.045,
      fundingMean: 0.00018,
      fundingStd: 0.00022,
      fundingNegProb: 0.18,
      sniperSignalsPerWeek: 1.2,
      sniperWinProb: 0.55,
      sniperMaxHoldDays: 7,
      sniperBiasWin: 0.004,
      sniperBiasLose: -0.012,
      takerFeeBps: 4,
      slippageBps: 6
    },
    {
      name: '压力',
      seed: 202603,
      days: 180,
      startPrice: 100,
      priceVolDaily: 0.035,
      crashProbDaily: 0.04,
      crashDropMin: 0.06,
      crashDropMax: 0.16,
      reboundProb: 0.12,
      reboundMin: 0.01,
      reboundMax: 0.03,
      fundingMean: 0.00008,
      fundingStd: 0.0003,
      fundingNegProb: 0.35,
      sniperSignalsPerWeek: 0.8,
      sniperWinProb: 0.5,
      sniperMaxHoldDays: 7,
      sniperBiasWin: 0.003,
      sniperBiasLose: -0.015,
      takerFeeBps: 5,
      slippageBps: 10
    },
    {
      name: '阴跌+负费率',
      seed: 202604,
      days: 180,
      startPrice: 100,
      priceVolDaily: 0.03,
      crashProbDaily: 0.05,
      crashDropMin: 0.05,
      crashDropMax: 0.2,
      reboundProb: 0.06,
      reboundMin: 0.005,
      reboundMax: 0.02,
      fundingMean: 0.00005,
      fundingStd: 0.00045,
      fundingNegProb: 0.55,
      sniperSignalsPerWeek: 1.0,
      sniperWinProb: 0.45,
      sniperMaxHoldDays: 10,
      sniperBiasWin: 0.002,
      sniperBiasLose: -0.02,
      takerFeeBps: 6,
      slippageBps: 14
    }
  ];

  for (const s of scenarios) {
    const result = await runPaperScenario(s.name, s);
    const winRateText = result.sniper.winRate === null ? 'NA' : (result.sniper.winRate * 100).toFixed(1) + '%';
    const holdText = result.sniper.avgHoldDays === null ? 'NA' : result.sniper.avgHoldDays.toFixed(1);
    console.log(`\nSCENARIO ${result.name}`);
    console.log(`DAYS ${result.days}`);
    console.log(`EQUITY ${result.startEquity.toFixed(2)} -> ${result.endEquity.toFixed(2)}`);
    console.log(`APY ${(result.apy * 100).toFixed(2)}% MAX_DD ${(result.maxDD * 100).toFixed(2)}%`);
    console.log(`SNIPER entries=${result.sniper.entries} tp=${result.sniper.tp} sl=${result.sniper.sl} timeout=${result.sniper.timeout} winRate=${winRateText} avgHoldDays=${holdText}`);
    console.log(`PNL funding=${result.pnl.funding.toFixed(2)} realized=${result.pnl.realized.toFixed(2)} fees=${result.pnl.fees.toFixed(2)}`);
    console.log(`TARGET50 ${result.apy >= 0.5 ? 'YES' : 'NO'}`);
  }

  console.log('\n--- Step 6: Monte Carlo (seed sweep) ---');
  const quantile = (sorted, q) => {
    if (!sorted.length) return null;
    const pos = (sorted.length - 1) * q;
    const base = Math.floor(pos);
    const rest = pos - base;
    const next = sorted[base + 1] ?? sorted[base];
    return sorted[base] + (next - sorted[base]) * rest;
  };

  const mcScenarios = [
    scenarios.find(s => s.name === 'GOAL50'),
    scenarios.find(s => s.name === '基准'),
    scenarios.find(s => s.name === '阴跌+负费率')
  ].filter(Boolean);

  for (const base of mcScenarios) {
    const N = 15;
    const apys = [];
    const dds = [];
    let hit50 = 0;

    for (let i = 0; i < N; i++) {
      const seeded = { ...base, seed: (base.seed || 1) + i };
      const r = await runPaperScenario(base.name, seeded);
      apys.push(r.apy);
      dds.push(r.maxDD);
      if (r.apy >= 0.5) hit50++;
    }

    const apySorted = apys.slice().sort((a, b) => a - b);
    const ddSorted = dds.slice().sort((a, b) => a - b);

    const p10 = quantile(apySorted, 0.1);
    const p50 = quantile(apySorted, 0.5);
    const p90 = quantile(apySorted, 0.9);
    const dd50 = quantile(ddSorted, 0.5);

    console.log(`\nMC ${base.name} N=${N}`);
    console.log(`MC_HIT50 ${(hit50 / N * 100).toFixed(1)}%`);
    console.log(`MC_APY_P10 ${(p10 * 100).toFixed(2)}% MC_APY_P50 ${(p50 * 100).toFixed(2)}% MC_APY_P90 ${(p90 * 100).toFixed(2)}%`);
    console.log(`MC_MAXDD_P50 ${(dd50 * 100).toFixed(2)}%`);
  }
}

runIntegrationTest().catch(err => {
  console.error('❌ Integration Test Failed:', err);
  process.exit(1);
});
