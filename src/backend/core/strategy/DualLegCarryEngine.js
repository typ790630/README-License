let config = require('../../../config');
let logger = require('../../../utils/logger').system;
const registry = require('./StrategyPositionRegistry');

// For testing purposes, allow overriding config and logger
if (process.env.NODE_ENV === 'test') {
  if (global.testConfig) config = global.testConfig;
  if (global.testLogger) logger = global.testLogger;
}

class DualLegCarryEngine {
  constructor(futuresClient, spotClient, doctor = null) {
    this.futures = futuresClient;
    this.spot = spotClient;
    this.doctor = doctor;
    this.enabled = config.dualLeg?.enabled || false;
    this.paperMode = config.dualLeg?.simulateTrades || process.env.DUAL_LEG_SIMULATE_TRADES === 'true';
    const initialSpot = Number(config.dualLeg?.paperInitialSpotUSDT || 1000);
    const initialFutures = Number(config.dualLeg?.paperInitialFuturesUSDT || 1000);
    this.paperEquity = initialSpot + initialFutures;
    this.paperEquityCurve = [];
    this.activeCoins = (config.dualLeg?.fixedSymbols || []).filter(Boolean);
    this.lastTickAt = null;
    this.running = false;
    this.tradeDB = null;
    this.rebalanceTimer = null;
    this.lastRebalanceAt = 0;
    this.symbolStates = new Map();
    this.leverageSetAt = new Map();
    this.lastTickResult = null;
  }

  setTradeDB(db) {
    this.tradeDB = db;
  }

  start() {
    if (this.running) return;
    this.running = true;
    if (this.paperMode && process.env.DUAL_LEG_PAPER_RESET_ON_START === 'true') {
      this.resetPaperLedger();
    }
    const interval = Math.max(30000, config.dualLeg?.rebalanceIntervalMs || 180000);
    this.rebalanceTimer = setInterval(async () => {
      try {
        await this.tick();
      } catch (error) {
        logger.error('DualLeg tick 失败', { error: error.message });
      }
    }, interval);
    this.tick().catch((error) => logger.error('DualLeg 首次 tick 失败', { error: error.message }));
  }

  stop() {
    this.running = false;
    if (this.rebalanceTimer) {
      clearInterval(this.rebalanceTimer);
      this.rebalanceTimer = null;
    }
  }

  resetPaperLedger() {
    const initialSpot = Number(config.dualLeg?.paperInitialSpotUSDT || 1000);
    const initialFutures = Number(config.dualLeg?.paperInitialFuturesUSDT || 1000);
    this.paperEquity = initialSpot + initialFutures;
    this.paperEquityCurve = [];
  }

  async tick() {
    this.lastTickAt = Date.now();
    if (!this.enabled) {
      this.lastTickResult = { ok: false, reason: 'disabled' };
      return this.lastTickResult;
    }
    if (!this.running) {
      this.lastTickResult = { ok: false, reason: 'not_running' };
      return this.lastTickResult;
    }
    if (this.paperMode) {
      const point = { timestamp: this.lastTickAt, equity: this.paperEquity };
      this.paperEquityCurve.push(point);
      if (this.paperEquityCurve.length > 2000) this.paperEquityCurve.shift();
      this.lastTickResult = { ok: true, mode: 'paper', point };
      return this.lastTickResult;
    }
    if (global.SYSTEM_LOCKED) {
      this.lastTickResult = { ok: false, reason: 'system_locked' };
      return this.lastTickResult;
    }
    if (global.TRADING_BLOCKED) {
      this.lastTickResult = { ok: false, reason: 'trading_blocked' };
      return this.lastTickResult;
    }
    if (!config.system?.autoTradingEnabled) {
      this.lastTickResult = { ok: false, reason: 'auto_trading_disabled' };
      return this.lastTickResult;
    }
    if (process.env.DUAL_LEG_ARMED !== 'true') {
      this.lastTickResult = { ok: false, reason: 'not_armed' };
      return this.lastTickResult;
    }
    const careLevel = this.doctor?.getCareLevel?.() || 'GREEN';
    if (careLevel === 'RED' || careLevel === 'ORANGE') {
      this.lastTickResult = { ok: false, reason: 'risk_blocked', careLevel };
      return this.lastTickResult;
    }
    const symbols = this.getActiveSymbols();
    if (symbols.length === 0) {
      this.lastTickResult = { ok: false, reason: 'no_symbols' };
      return this.lastTickResult;
    }
    const results = [];
    for (const symbol of symbols) {
      try {
        const result = await this.handleSymbol(symbol);
        results.push(result);
      } catch (error) {
        results.push({ symbol, ok: false, reason: error.message });
      }
    }
    this.lastTickResult = { ok: true, mode: 'real', results };
    return this.lastTickResult;
  }

  getPaperEquityCurve(limit = 500) {
    const n = Math.min(2000, Math.max(1, Number(limit) || 500));
    return this.paperEquityCurve.slice(-n);
  }

  getStatus() {
    return {
      enabled: this.enabled,
      running: this.running,
      activeCoins: this.activeCoins,
      mode: this.paperMode ? 'paper' : 'real',
      paper: {
        mode: 'paper',
        equity: this.paperEquity,
        points: this.getPaperEquityCurve(200)
      },
      lastTickAt: this.lastTickAt,
      lastTickResult: this.lastTickResult
    };
  }

  getActiveSymbols() {
    const fixed = Array.isArray(this.activeCoins) ? this.activeCoins.filter(Boolean) : [];
    if (fixed.length > 0) return fixed;
    const configSymbols = Array.isArray(config.dualLeg?.fixedSymbols) ? config.dualLeg.fixedSymbols : [];
    return configSymbols.filter(Boolean);
  }

  getSpotSymbol(symbol) {
    const raw = String(symbol || '').trim();
    if (!raw) return raw;
    return raw.includes(':') ? raw.split(':')[0] : raw;
  }

  getBaseAsset(symbol) {
    const spotSymbol = this.getSpotSymbol(symbol);
    const parts = spotSymbol.split('/');
    return parts[0] || spotSymbol;
  }

  async getAccountEquity() {
    if (!this.futures || typeof this.futures.getEquity !== 'function') return null;
    const row = await this.futures.getEquity();
    const equity = Number(row?.equity);
    return Number.isFinite(equity) && equity > 0 ? equity : null;
  }

  async getEffectiveTargetNotional(symbol, price) {
    // 獲取配置的基礎資金分配
    const capitalPerCoin = Number(config.dualLeg?.capitalPerCoin || 0);
    const carryPercent = Number(config.dualLeg?.carryPercent || 0);
    
    // 實施混合動力分配策略：
    // 如果費率極高 (>= 0.05%)，允許分配更多資金 (1.5x) 以衝擊 50% APY
    const funding = await this.futures.getFundingRate(symbol);
    let multiplier = 1.0;
    if (funding && funding.rate >= 0.0005) {
      multiplier = 1.5;
      logger.info(`🚀 高收益幣種探測 (${symbol}): 費率 ${(funding.rate * 100).toFixed(4)}%, 分配倍率提升至 ${multiplier}x`);
    }

    const baseNotional = capitalPerCoin * carryPercent * multiplier;
    if (!Number.isFinite(baseNotional) || baseNotional <= 0) return 0;
    
    let target = baseNotional;
    const equity = await this.getAccountEquity();
    if (Number.isFinite(equity) && equity > 0) {
      const caps = [];
      const maxPositionRatio = Number(config.riskManagement?.maxPositionSize || 0);
      
      // 靈活調整風控上限：高收益模式下適度放寬單幣上限
      const dynamicMaxPosition = multiplier > 1.0 ? maxPositionRatio * 1.2 : maxPositionRatio;
      
      if (Number.isFinite(dynamicMaxPosition) && dynamicMaxPosition > 0) caps.push(equity * dynamicMaxPosition);
      
      if (caps.length > 0) target = Math.min(target, ...caps);
    }
    return target;
  }

  async checkRiskExit(symbol, price) {
    const stopLoss = Number(config.riskManagement?.stopLossPercent || 0);
    const takeProfit = Number(config.riskManagement?.takeProfitPercent || 0);
    if (!(stopLoss > 0 || takeProfit > 0)) {
      return { ok: false, action: 'none' };
    }
    const positions = await this.futures.getPositions(symbol);
    const totalPosition = positions && positions[0] ? positions[0] : null;
    if (!totalPosition) return { ok: false, action: 'none' };
    
    // 🆕 獲取屬於 DualLeg 的虛擬倉位
    const dualLegContracts = registry.getPosition('dualleg', symbol);
    if (Math.abs(dualLegContracts) <= 0) return { ok: false, action: 'none' };

    const notional = Math.abs(dualLegContracts) * price;
    if (!Number.isFinite(notional) || notional <= 0) return { ok: false, action: 'none' };
    
    // 計算 PnL (基於虛擬倉位和當前價格，簡化處理：假設入場價接近當前價格或從 Registry 獲取)
    // 這裡暫且使用 totalPosition 的未實現盈虧比例，或者更精確地跟蹤入場價
    const pnlPercent = Number(totalPosition.unrealizedPnl || 0) / (Math.abs(totalPosition.contracts) * price);
    
    const hitStop = stopLoss > 0 && pnlPercent <= -stopLoss;
    const hitTake = takeProfit > 0 && pnlPercent >= takeProfit;
    if (!hitStop && !hitTake) return { ok: false, action: 'none', pnlPercent };

    const closeSide = dualLegContracts < 0 ? 'buy' : 'sell';
    const closeAmount = Math.abs(dualLegContracts);
    let futuresOrder = null;
    if (Number.isFinite(closeAmount) && closeAmount > 0) {
      futuresOrder = await this.futures.marketOrder(symbol, closeSide, closeAmount, { reduceOnly: true, skipMinNotionalCheck: true, strategy: 'dualleg:exit' });
      
      // 🆕 更新策略持倉註冊器 (平倉)
      registry.recordTrade('dualleg', symbol, -dualLegContracts);

      await this.recordTrade({
        symbol,
        side: closeSide,
        type: 'market',
        price: Number(futuresOrder?.average || futuresOrder?.price || price),
        quantity: closeAmount,
        value: closeAmount * price,
        fee: Number(futuresOrder?.fee?.cost || 0),
        strategy: 'dualleg:exit:futures',
        orderId: futuresOrder?.id || null
      });
    }

    const baseAsset = this.getBaseAsset(symbol);
    const spotSymbol = this.getSpotSymbol(symbol);
    const spotAmount = await this.spot.getAssetBalance(baseAsset);
    let spotOrder = null;
    if (Number.isFinite(spotAmount) && spotAmount > 0) {
      const safeAmount = typeof this.spot.amountToPrecision === 'function'
        ? Number(this.spot.amountToPrecision(spotSymbol, spotAmount))
        : spotAmount;
      if (safeAmount * price >= config.risk.minOrderSize) {
        spotOrder = await this.spot.createMarketOrder(spotSymbol, 'sell', safeAmount, { strategy: 'dualleg:exit' });
        await this.recordTrade({
          symbol,
          side: 'sell',
          type: 'market',
          price: Number(spotOrder?.average || spotOrder?.price || price),
          quantity: safeAmount,
          value: safeAmount * price,
          fee: Number(spotOrder?.fee?.cost || 0),
          strategy: 'dualleg:exit:spot',
          orderId: spotOrder?.id || null
        });
      }
    }

    return {
      ok: true,
      action: hitStop ? 'stop_loss' : 'take_profit',
      pnlPercent,
      futuresOrderId: futuresOrder?.id || null,
      spotOrderId: spotOrder?.id || null
    };
  }

  async ensureLeverage(symbol) {
    const now = Date.now();
    const last = this.leverageSetAt.get(symbol) || 0;
    if (now - last < 6 * 60 * 60 * 1000) return;
    const leverage = Number(config.dualLeg?.leverage || 1);
    if (this.futures?.setLeverage) {
      await this.futures.setLeverage(symbol, leverage);
      this.leverageSetAt.set(symbol, now);
    }
  }

  async handleSymbol(symbol) {
    const price = await this.futures.getPrice(symbol);
    const exitResult = await this.checkRiskExit(symbol, price);
    if (exitResult && exitResult.ok) {
      return { symbol, ok: true, action: 'exit', exit: exitResult };
    }
    const funding = await this.futures.getFundingRate(symbol);
    const minFundingRate = Number(config.dualLeg?.minFundingRate || 0);
    if (!Number.isFinite(funding?.rate) || funding.rate < minFundingRate) {
      return { symbol, ok: false, reason: 'funding_rate_too_low', rate: funding?.rate ?? null };
    }
    const targetNotional = await this.getEffectiveTargetNotional(symbol, price);
    if (!Number.isFinite(targetNotional) || targetNotional <= 0) {
      return { symbol, ok: false, reason: 'target_notional_invalid' };
    }
    const tolerance = targetNotional * Number(config.dualLeg?.notionalTolerance || 0);
    const baseAsset = this.getBaseAsset(symbol);
    const spotSymbol = this.getSpotSymbol(symbol);
    const spotAmount = await this.spot.getAssetBalance(baseAsset);
    const spotNotional = spotAmount * price;
    const spotDelta = targetNotional - spotNotional;
    const spotResult = await this.adjustSpotPosition(spotSymbol, price, spotDelta, tolerance, symbol);
    const futuresResult = await this.adjustFuturesPosition(symbol, price, targetNotional, tolerance);
    const state = {
      symbol,
      fundingRate: funding.rate,
      targetNotional,
      spotNotional,
      spotAmount,
      futuresTarget: -targetNotional,
      updatedAt: Date.now()
    };
    this.symbolStates.set(symbol, state);
    return { symbol, ok: true, fundingRate: funding.rate, spot: spotResult, futures: futuresResult };
  }

  async adjustSpotPosition(symbol, price, spotDelta, tolerance, strategySymbol) {
    if (!Number.isFinite(spotDelta)) return { ok: false, reason: 'spot_delta_invalid' };
    if (Math.abs(spotDelta) <= tolerance) {
      return { ok: true, action: 'hold', delta: spotDelta };
    }
    const maxBuy = Number(config.dualLeg?.maxSpotBuyPerTickUSDT || 0);
    const maxSell = Number(config.dualLeg?.maxSpotSellPerTickUSDT || 0);
    if (spotDelta > 0 && maxBuy <= 0) return { ok: false, reason: 'spot_buy_disabled' };
    if (spotDelta < 0 && maxSell <= 0) return { ok: false, reason: 'spot_sell_disabled' };
    const capped = spotDelta > 0 ? Math.min(spotDelta, maxBuy) : Math.max(spotDelta, -maxSell);
    const amount = Number((Math.abs(capped) / price).toFixed(6));
    if (!Number.isFinite(amount) || amount <= 0) return { ok: false, reason: 'spot_amount_invalid' };
    if (amount * price < config.risk.minOrderSize) return { ok: false, reason: 'spot_order_too_small' };
    const side = capped > 0 ? 'buy' : 'sell';
    const order = await this.spot.createMarketOrder(symbol, side, amount, { strategy: 'dualleg:carry' });
    await this.recordTrade({
      symbol: strategySymbol,
      side,
      type: 'market',
      price: Number(order?.average || order?.price || price),
      quantity: amount,
      value: amount * price,
      fee: Number(order?.fee?.cost || 0),
      strategy: 'dualleg:carry:spot',
      orderId: order?.id || null
    });
    return { ok: true, action: side, amount, price: Number(order?.average || order?.price || price) };
  }

  async adjustFuturesPosition(symbol, price, targetNotional, tolerance) {
    await this.ensureLeverage(symbol);
    const positions = await this.futures.getPositions(symbol);
    const totalPosition = positions && positions[0] ? positions[0] : null;
    const totalContractsSigned = totalPosition
      ? (totalPosition.side === 'short' ? -1 : 1) * Math.abs(totalPosition.contracts)
      : 0;

    // 🆕 獲取其他策略佔用的倉位
    const otherStrategyContracts = registry.getOtherStrategiesPosition('dualleg', symbol);

    // 🆕 計算屬於 DualLeg 的「虛擬」倉位
    const dualLegContracts = totalContractsSigned - otherStrategyContracts;
    const currentNotional = dualLegContracts * price;
    const desiredNotional = -targetNotional;
    const deltaNotional = desiredNotional - currentNotional;

    if (Math.abs(deltaNotional) <= tolerance) {
      return { ok: true, action: 'hold', delta: deltaNotional, currentNotional };
    }
    const cap = Number(config.dualLeg?.maxFuturesAdjustPerTickUSDT || 0);
    if (cap <= 0) return { ok: false, reason: 'futures_adjust_disabled' };
    const capped = Math.abs(deltaNotional) > cap ? (deltaNotional > 0 ? cap : -cap) : deltaNotional;
    const amount = Number((Math.abs(capped) / price).toFixed(6));
    if (!Number.isFinite(amount) || amount <= 0) return { ok: false, reason: 'futures_amount_invalid' };
    if (amount * price < config.risk.minOrderSize) return { ok: false, reason: 'futures_order_too_small' };
    const side = capped < 0 ? 'sell' : 'buy';
    const reduceOnly = capped > 0;
    const order = await this.futures.marketOrder(symbol, side, amount, { reduceOnly, strategy: 'dualleg:carry' });
    
    // 🆕 更新策略持倉註冊器
    const amountSigned = side === 'buy' ? amount : -amount;
    registry.recordTrade('dualleg', symbol, amountSigned);

    await this.recordTrade({
      symbol,
      side,
      type: 'market',
      price: Number(order?.average || order?.price || price),
      quantity: amount,
      value: amount * price,
      fee: Number(order?.fee?.cost || 0),
      strategy: 'dualleg:carry:futures',
      orderId: order?.id || null
    });
    return { ok: true, action: side, amount, reduceOnly, price: Number(order?.average || order?.price || price) };
  }

  async recordTrade(trade) {
    if (!this.tradeDB || typeof this.tradeDB.recordTrade !== 'function') return null;
    try {
      return await this.tradeDB.recordTrade(trade);
    } catch (error) {
      logger.error('DualLeg 记录交易失败', { error: error.message });
      return null;
    }
  }
}

module.exports = DualLegCarryEngine;
