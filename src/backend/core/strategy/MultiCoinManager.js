// 多币种管理器
const config = require('../../../config');
const logger = require('../../../utils/logger').strategy;

class MultiCoinManager {
  constructor() {
    // 🆕 币种黑名单（高单价币种，易触发精度问题）
    this.blacklist = config.multiCoin?.blacklist || ['BTC', 'ETH'];
    this.maxPricePerCoin = config.multiCoin?.maxPricePerCoin || 5000; // 单价上限
    
    // 币种池配置（🆕 已排除BTC/ETH高单价币种）
    this.coinPool = {
      tier1: {  // 主力币种（70%资金）- 使用低价币避免精度问题
        'SOL/USDT': {
          allocation: 0.40,     // 40%总资金（约800 USDT）
          gridPercent: 0.5625,  // Grid占56.25%（450/800）
          sniperPercent: 0.3125,// Sniper占31.25%（250/800）
          reservePercent: 0.125,// 储备12.5%（100/800）
          minVolume: 800000000, // 8亿美元/日（SOL流动性充足）
          price: 185,           // 约185 USDT（低价币，无精度问题）
          gridConfig: {
            layers: 12,
            spacingMin: 0.004,  // 0.4%（适应SOL波动）
            spacingMax: 0.010,  // 1.0%
            orderSizePercent: 0.04  // 单格4%（18/450）
          },
          sniperConfig: {
            maxPositionPercent: 0.5,
            stopLoss: 0.05,     // SOL波动较大，止损5%
            takeProfit: 0.15,   // 止盈15%
            maxAddTimes: 2
          }
        },
        'BNB/USDT': {
          allocation: 0.30,     // 30%总资金（约600 USDT）
          gridPercent: 0.5833,
          sniperPercent: 0.3333,
          reservePercent: 0.0833,
          minVolume: 500000000, // 5亿美元/日
          price: 620,           // 约620 USDT（中等价格，可接受）
          gridConfig: {
            layers: 15,
            spacingMin: 0.003,  // 0.3%
            spacingMax: 0.008,  // 0.8%
            orderSizePercent: 0.033
          },
          sniperConfig: {
            maxPositionPercent: 0.5,
            stopLoss: 0.04,
            takeProfit: 0.12,
            maxAddTimes: 2
          }
        }
      },
      tier2: {  // 辅助币种（20%资金）- 超低价币，高数量
        'XRP/USDT': {
          allocation: 0.10,     // 10%总资金（约200 USDT）
          gridPercent: 0.60,
          sniperPercent: 0.40,
          reservePercent: 0,
          minVolume: 600000000, // 6亿美元/日
          price: 2.5,           // 约2.5 USDT（超低价，最佳选择）
          gridConfig: {
            layers: 10,
            spacingMin: 0.005,  // 0.5%（XRP波动适中）
            spacingMax: 0.012,  // 1.2%
            orderSizePercent: 0.05
          },
          sniperConfig: {
            maxPositionPercent: 0.625,
            stopLoss: 0.06,
            takeProfit: 0.20,
            maxAddTimes: 1
          }
        },
        'ADA/USDT': {
          allocation: 0.10,     // 10%总资金（约200 USDT）
          gridPercent: 0.60,
          sniperPercent: 0.40,
          reservePercent: 0,
          minVolume: 300000000, // 3亿美元/日
          price: 0.95,          // 约0.95 USDT（超低价，数量巨大）
          gridConfig: {
            layers: 10,
            spacingMin: 0.006,  // 0.6%
            spacingMax: 0.015,  // 1.5%
            orderSizePercent: 0.05
          },
          sniperConfig: {
            maxPositionPercent: 0.625,
            stopLoss: 0.07,
            takeProfit: 0.25,
            maxAddTimes: 1
          }
        }
      },
      tier3: {  // 应急储备（10%资金）
        reserve: 0.10
      }
    };

    // 当前激活的币种
    this.activeCoins = [];
    
    // 币种性能统计
    this.coinPerformance = {};
    
    // 总资金
    this.totalEquity = 0;
  }

  // ========== 初始化 ==========

  async initialize(binanceClient) {
    this.binance = binanceClient;
    
    // 获取总资金
    const equity = await this.binance.getEquity();
    this.totalEquity = equity.equity;
    
    logger.info('多币种管理器初始化', {
      totalEquity: this.totalEquity.toFixed(2) + ' USDT',
      tier1Allocation: (this.totalEquity * 0.7).toFixed(2) + ' USDT',
      tier2Allocation: (this.totalEquity * 0.2).toFixed(2) + ' USDT',
      reserveAllocation: (this.totalEquity * 0.1).toFixed(2) + ' USDT'
    });

    // 验证币种可交易性
    await this.validateCoins();
    
    return true;
  }

  // ========== 验证币种 ==========

  async validateCoins() {
    const allCoins = [
      ...Object.keys(this.coinPool.tier1),
      ...Object.keys(this.coinPool.tier2)
    ];

    for (const symbol of allCoins) {
      try {
        // 检查市场信息
        const ticker = await this.binance.getTicker(symbol);
        const volume24h = parseFloat(ticker.quoteVolume);
        
        const coinConfig = this.getCoinConfig(symbol);
        
        if (volume24h >= coinConfig.minVolume) {
          this.activeCoins.push(symbol);
          this.coinPerformance[symbol] = {
            volume24h,
            trades: 0,
            pnl: 0,
            sharpeRatio: 0,
            lastUpdate: Date.now()
          };
          
          logger.info('✅ 币种验证通过', {
            symbol,
            volume24h: (volume24h / 1000000000).toFixed(2) + 'B USDT'
          });
        } else {
          logger.warn('⚠️  币种流动性不足', {
            symbol,
            volume24h: (volume24h / 1000000000).toFixed(2) + 'B USDT',
            required: (coinConfig.minVolume / 1000000000).toFixed(2) + 'B USDT'
          });
        }
      } catch (error) {
        logger.error('❌ 币种验证失败', {
          symbol,
          error: error.message
        });
      }
    }

    logger.info('币种池初始化完成', {
      activeCoins: this.activeCoins.length,
      coins: this.activeCoins
    });
  }

  // ========== 获取币种配置 ==========

  getCoinConfig(symbol) {
    if (this.coinPool.tier1[symbol]) {
      return this.coinPool.tier1[symbol];
    }
    if (this.coinPool.tier2[symbol]) {
      return this.coinPool.tier2[symbol];
    }
    return null;
  }

  // ========== 计算币种资金分配 ==========

  async calculateAllocation(symbol) {
    const coinConfig = this.getCoinConfig(symbol);
    if (!coinConfig) return null;

    const equity = await this.binance.getEquity();
    const totalCapital = equity.equity * coinConfig.allocation;

    return {
      total: totalCapital,
      grid: totalCapital * coinConfig.gridPercent,
      sniper: totalCapital * coinConfig.sniperPercent,
      reserve: totalCapital * coinConfig.reservePercent,
      gridConfig: coinConfig.gridConfig,
      sniperConfig: coinConfig.sniperConfig
    };
  }

  // ========== 获取所有激活币种 ==========

  getActiveCoins() {
    return this.activeCoins;
  }

  // ========== 获取币种统计 ==========

  getCoinStats(symbol) {
    return this.coinPerformance[symbol] || null;
  }

  // ========== 更新币种统计 ==========

  updateCoinStats(symbol, trade) {
    if (!this.coinPerformance[symbol]) {
      this.coinPerformance[symbol] = {
        trades: 0,
        pnl: 0,
        sharpeRatio: 0,
        lastUpdate: Date.now()
      };
    }

    const stats = this.coinPerformance[symbol];
    stats.trades++;
    stats.pnl += trade.pnl || 0;
    stats.lastUpdate = Date.now();
  }

  // ========== 评估币种表现（每周） ==========

  async evaluateCoins() {
    logger.info('📊 开始评估币种表现');

    const evaluations = [];

    for (const symbol of this.activeCoins) {
      const stats = this.coinPerformance[symbol];
      const allocation = await this.calculateAllocation(symbol);
      
      // 计算收益率
      const roi = allocation.total > 0 ? stats.pnl / allocation.total : 0;
      
      // 计算交易频率
      const daysActive = (Date.now() - stats.lastUpdate) / (86400000);
      const tradesPerDay = daysActive > 0 ? stats.trades / daysActive : 0;

      evaluations.push({
        symbol,
        roi,
        pnl: stats.pnl,
        trades: stats.trades,
        tradesPerDay,
        allocation: allocation.total,
        score: this.calculateCoinScore(roi, tradesPerDay, stats.trades)
      });
    }

    // 排序（按分数）
    evaluations.sort((a, b) => b.score - a.score);

    logger.info('币种表现排名', {
      evaluations: evaluations.map(e => ({
        symbol: e.symbol,
        roi: (e.roi * 100).toFixed(2) + '%',
        pnl: e.pnl.toFixed(2) + ' USDT',
        score: e.score.toFixed(2)
      }))
    });

    return evaluations;
  }

  // ========== 计算币种分数 ==========

  calculateCoinScore(roi, tradesPerDay, totalTrades) {
    // 综合评分：收益率（60%）+ 交易频率（30%）+ 总交易数（10%）
    const roiScore = Math.max(0, Math.min(100, roi * 100 + 50)); // 0-100
    const frequencyScore = Math.min(100, tradesPerDay * 10);      // 0-100
    const volumeScore = Math.min(100, totalTrades);                // 0-100

    return roiScore * 0.6 + frequencyScore * 0.3 + volumeScore * 0.1;
  }

  // ========== 动态调整币种池（每周） ==========

  async rebalanceCoinPool() {
    const evaluations = await this.evaluateCoins();
    
    logger.info('🔄 开始币种池再平衡');

    // 找出表现最差的币种
    const worstCoin = evaluations[evaluations.length - 1];
    
    if (worstCoin.score < 30) {  // 分数低于30
      logger.warn('⚠️  发现表现不佳的币种', {
        symbol: worstCoin.symbol,
        score: worstCoin.score.toFixed(2),
        roi: (worstCoin.roi * 100).toFixed(2) + '%'
      });

      // TODO: 考虑替换或降低仓位
      // 这里需要更复杂的逻辑，暂时只记录
    }

    // 找出表现最好的币种
    const bestCoin = evaluations[0];
    if (bestCoin.score > 80) {
      logger.info('🏆 发现表现优异的币种', {
        symbol: bestCoin.symbol,
        score: bestCoin.score.toFixed(2),
        roi: (bestCoin.roi * 100).toFixed(2) + '%'
      });

      // TODO: 考虑增加仓位
    }
  }

  // ========== 获取资金使用率 ==========

  async getCapitalUtilization() {
    let totalAllocated = 0;

    for (const symbol of this.activeCoins) {
      const allocation = await this.calculateAllocation(symbol);
      totalAllocated += allocation.grid + allocation.sniper;
    }

    const equity = await this.binance.getEquity();
    const utilizationRate = totalAllocated / equity.equity;

    return {
      totalCapital: equity.equity,
      allocated: totalAllocated,
      utilizationRate,
      reserve: equity.equity - totalAllocated
    };
  }

  // ========== 获取完整报告 ==========

  async getReport() {
    const utilization = await this.getCapitalUtilization();
    const evaluations = await this.evaluateCoins();

    return {
      totalCapital: utilization.totalCapital.toFixed(2) + ' USDT',
      allocated: utilization.allocated.toFixed(2) + ' USDT',
      utilizationRate: (utilization.utilizationRate * 100).toFixed(2) + '%',
      reserve: utilization.reserve.toFixed(2) + ' USDT',
      activeCoins: this.activeCoins.length,
      coinPerformance: evaluations.map(e => ({
        symbol: e.symbol,
        allocation: e.allocation.toFixed(2) + ' USDT',
        pnl: e.pnl.toFixed(2) + ' USDT',
        roi: (e.roi * 100).toFixed(2) + '%',
        trades: e.trades,
        score: e.score.toFixed(2)
      }))
    };
  }
}

module.exports = MultiCoinManager;
