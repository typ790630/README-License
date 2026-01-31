// Coin Pool Manager - 智能币池管理系统
// 管理前40个优质币种，AI自动选币，最多同时操作5个
const config = require('../../../config');
const logger = require('../../../utils/logger').pool;

class CoinPoolManager {
  constructor(binanceClient, aiAgent) {
    this.binance = binanceClient;
    this.ai = aiAgent;
    
    // 币池配置
    this.poolSize = 40; // 币池大小
    this.maxHoldings = 5; // 最多同时持有
    this.coinPool = []; // 币池数据
    
    // 评分权重
    this.weights = {
      marketCap: 0.15,      // 市值权重
      volume: 0.15,         // 成交量权重
      volatility: 0.20,     // 波动率权重
      technical: 0.25,      // 技术指标权重
      fundingRate: 0.15,    // 资金费率权重
      trend: 0.10           // 趋势强度权重
    };
    
    // 黑名单（可配置）
    this.blacklist = new Set(['USDT', 'USDC', 'BUSD', 'DAI']);
    
    // 启动定时更新
    const autoUpdateEnabled = config.coinPool?.autoUpdateEnabled !== false && !config.system?.stableMode;
    if (autoUpdateEnabled) {
      this.startAutoUpdate();
    }
  }

  // ========== 初始化币池 ==========

  async initializeCoinPool() {
    try {
      logger.info('初始化智能币池...');
      
      // 获取所有可交易的 USDT 合约
      const markets = await this.getAvailableMarkets();
      
      // 筛选并评分
      const scored = await this.scoreCoins(markets);
      
      // 排序并取前40
      this.coinPool = scored
        .sort((a, b) => b.score - a.score)
        .slice(0, this.poolSize);
      
      logger.info(`✅ 币池初始化完成，共 ${this.coinPool.length} 个币种`);
      
      return this.coinPool;
    } catch (error) {
      logger.error('币池初始化失败', { error: error.message });
      throw error;
    }
  }

  // ========== 获取可交易市场 ==========

  async getAvailableMarkets() {
    try {
      // 测试网模式：返回模拟数据
      if (config.binance.testnet) {
        return this.getMockMarkets();
      }
      
      // 真实环境：从币安获取
      // TODO: 实现真实 API 调用
      return this.getMockMarkets();
    } catch (error) {
      logger.error('获取市场数据失败', { error: error.message });
      return this.getMockMarkets();
    }
  }

  // 生成模拟市场数据
  getMockMarkets() {
    const coins = [
      'BTC', 'ETH', 'BNB', 'SOL', 'XRP', 'ADA', 'AVAX', 'DOGE', 'DOT', 'MATIC',
      'LTC', 'LINK', 'UNI', 'ATOM', 'XLM', 'FIL', 'ALGO', 'VET', 'ICP', 'NEAR',
      'APT', 'ARB', 'OP', 'SUI', 'SEI', 'TIA', 'INJ', 'RUNE', 'FTM', 'SAND',
      'MANA', 'AXS', 'GALA', 'ENJ', 'CHZ', 'THETA', 'AAVE', 'MKR', 'SNX', 'CRV',
      'COMP', 'YFI', 'BAL', 'SUSHI', '1INCH', 'LDO', 'IMX', 'APE', 'DYDX', 'GMX'
    ];
    
    return coins
      .filter(coin => !this.blacklist.has(coin))
      .map(coin => ({
        symbol: `${coin}/USDT`,
        base: coin,
        quote: 'USDT'
      }));
  }

  // ========== 币种评分系统 ==========

  async scoreCoins(markets) {
    const scored = [];
    
    // 如果是真实环境，批量获取 24h 行情数据
    let tickers = {};
    if (!config.binance.testnet) {
      try {
        tickers = await this.binance.exchange.fetchTickers();
      } catch (error) {
        logger.error('获取行情数据失败', { error: error.message });
      }
    }
    
    for (const market of markets) {
      try {
        let score;
        
        if (config.binance.testnet) {
           score = await this.calculateCoinScore(market.symbol);
        } else {
           // 真实环境评分逻辑
           const ticker = tickers[market.symbol];
           if (ticker) {
             score = this.calculateRealScore(ticker);
           } else {
             score = this.getMockScore(market.symbol); // 降级
           }
        }
        
        scored.push({
          symbol: market.symbol,
          base: market.base,
          score: score.total,
          scores: score,
          rank: 0, // 稍后排序后填充
          recommended: score.total >= 70, // 70分以上推荐
          timestamp: Date.now()
        });
      } catch (error) {
        logger.error(`评分失败: ${market.symbol}`, { error: error.message });
      }
    }
    
    return scored;
  }

  // 真实环境评分逻辑
  calculateRealScore(ticker) {
    const volume = parseFloat(ticker.quoteVolume);
    const change = Math.abs(parseFloat(ticker.percentage));
    
    // 简单的评分模型
    let volumeScore = 0;
    if (volume > 500000000) volumeScore = 100; // > 5亿
    else if (volume > 100000000) volumeScore = 80; // > 1亿
    else if (volume > 50000000) volumeScore = 60;
    else volumeScore = 40;
    
    let volatilityScore = 0;
    if (change > 3 && change < 10) volatilityScore = 100; // 3-10% 波动最佳
    else if (change > 1 && change <= 3) volatilityScore = 80;
    else if (change >= 10 && change < 20) volatilityScore = 60;
    else volatilityScore = 40;
    
    // 综合得分 (简单加权)
    const total = Math.floor(volumeScore * 0.6 + volatilityScore * 0.4);
    
    return {
      marketCap: 0, // 暂时无法获取
      volume: volumeScore,
      volatility: volatilityScore,
      technical: 0,
      fundingRate: 0,
      trend: 0,
      total
    };
  }

  // 计算单个币种得分
  async calculateCoinScore(symbol) {
    try {
      // 测试网模式：生成模拟评分
      if (config.binance.testnet) {
        return this.getMockScore(symbol);
      }
      
      // 真实环境：计算实际得分
      // TODO: 实现真实评分逻辑
      return this.getMockScore(symbol);
    } catch (error) {
      logger.error(`计算评分失败: ${symbol}`, { error: error.message });
      return this.getMockScore(symbol);
    }
  }

  // 生成模拟评分
  getMockScore(symbol) {
    const base = Math.random() * 40 + 40; // 40-80 基础分
    
    return {
      marketCap: Math.floor(Math.random() * 100),
      volume: Math.floor(Math.random() * 100),
      volatility: Math.floor(Math.random() * 100),
      technical: Math.floor(Math.random() * 100),
      fundingRate: Math.floor(Math.random() * 100),
      trend: Math.floor(Math.random() * 100),
      total: Math.floor(base + Math.random() * 40) // 总分 40-100
    };
  }

  // ========== AI 推荐币种 ==========

  getRecommendedCoins(count = 5) {
    // 获取高分推荐币种
    return this.coinPool
      .filter(coin => coin.recommended)
      .slice(0, count);
  }

  // ========== 自动更新 ==========

  startAutoUpdate() {
    // 每小时更新一次币池
    this.updateInterval = setInterval(async () => {
      try {
        await this.initializeCoinPool();
        logger.info('币池已自动更新');
      } catch (error) {
        logger.error('自动更新失败', { error: error.message });
      }
    }, 3600000); // 1小时
  }

  stopAutoUpdate() {
    if (this.updateInterval) {
      clearInterval(this.updateInterval);
    }
  }

  // ========== 获取币池数据 ==========

  getCoinPool() {
    return this.coinPool.map((coin, index) => ({
      ...coin,
      rank: index + 1
    }));
  }

  getPoolStats() {
    return {
      total: this.coinPool.length,
      recommended: this.coinPool.filter(c => c.recommended).length,
      maxHoldings: this.maxHoldings,
      lastUpdate: this.coinPool[0]?.timestamp || Date.now()
    };
  }
}

module.exports = CoinPoolManager;
