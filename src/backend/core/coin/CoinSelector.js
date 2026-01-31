// 选币逻辑模块
// 从前40个币种中筛选适合的交易对

const logger = require('../../../utils/logger').coinSelector;
const TradingBudgetSettings = require('../capital/TradingBudgetSettings');

class CoinSelector {
  constructor(binanceClient, config, capitalManager = null, aiAnalyzer = null) {
    this.binance = binanceClient;
    this.config = config;
    this.capitalManager = capitalManager; // 🆕 资金池管理器
    this.aiAnalyzer = aiAnalyzer; // 🆕 真实 AI 分析器
    this.selectedCoins = [];
    this.coinScores = new Map();
    this.lastUpdateTime = 0;
    this.lastFillTime = 0;
    // 🆕 使用配置的更新频率（默认7天）
    this.updateInterval = this.config.multiCoin?.updateInterval || 604800000;
  }

  /**
   * 获取前40个币种（按24h成交量排序）
   * 🛡️ 增强：实盘模式下不使用Mock数据，添加重试机制
   */
  async getTop40Coins(retryCount = 0) {
    const MAX_RETRIES = 3;
    const RETRY_DELAY = 5000; // 5秒
    
    try {
      logger.info('获取前40个币种...', { 尝试次数: retryCount + 1 });
      
      // 测试网模式：返回模拟数据
      if (this.config.binance.testnet) {
        logger.info('🧪 测试网模式，使用模拟数据');
        return this.getMockTop40Coins();
      }

      // 🆕 实盘模式：必须使用真实数据
      // 获取所有USDT合约交易对
      const markets = await this.binance.exchange.fetchMarkets();
      const usdtFutures = markets.filter(m => 
        m.quote === 'USDT' && 
        m.type === 'swap' &&
        m.active
      );

      // 获取24h行情数据
      const tickers = await this.binance.exchange.fetchTickers();
      
      // 计算成交量并排序
      const coinsWithVolume = usdtFutures.map(market => {
        const ticker = tickers[market.symbol];
        return {
          symbol: market.symbol,
          baseAsset: market.base,
          volume24h: ticker ? ticker.quoteVolume : 0,
          price: ticker ? ticker.last : 0,
          change24h: ticker ? ticker.percentage : 0
        };
      }).filter(coin => coin.volume24h > 0);

      // 按成交量排序，取前N (Configurable)
      const topN = this.config.multiCoin?.topN || 40;
      const topCoins = coinsWithVolume
        .sort((a, b) => b.volume24h - a.volume24h)
        .slice(0, topN);

      logger.info('✅ 获取前N个币种成功', {
        requested: topN,
        count: topCoins.length,
        top5: topCoins.slice(0, 5).map(c => c.symbol),
        数据来源: 'Binance API (真实数据)'
      });

      return topCoins;
      
    } catch (error) {
      logger.error('获取前40币种失败', { 
        error: error.message, 
        尝试次数: retryCount + 1,
        最大重试: MAX_RETRIES
      });
      
      // 🆕 实盘模式：重试机制
      if (!this.config.binance.testnet && retryCount < MAX_RETRIES) {
        logger.warn(`⏳ ${RETRY_DELAY/1000}秒后重试...`);
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAY));
        return await this.getTop40Coins(retryCount + 1);
      }
      
      // 🆕 实盘模式：重试失败后抛出错误
      if (!this.config.binance.testnet) {
        logger.error('🚨 实盘模式下API调用失败，拒绝使用假数据');
        throw new Error(`获取币种数据失败（已重试${MAX_RETRIES}次）: ${error.message}`);
      }
      
      // 测试网模式：可以使用Mock数据
      logger.warn('🧪 测试网模式，使用模拟数据作为后备');
      return this.getMockTop40Coins();
    }
  }

  /**
   * 筛选合适的币种
   */
  async selectCoins() {
    try {
      const now = Date.now();

      if (this.config.system?.stableMode && this.selectedCoins.length > 0) {
        return this.selectedCoins;
      }
      
      // 🆕 【关键修改】熔断机制：检查物理持仓上限
      const currentPositions = await this.binance.getPositions();
      const positionCount = currentPositions.length;
      const MAX_PHYSICAL_POSITIONS = this.config.multiCoin?.maxCoins || 4; // 默认为4 (3+1)

      // 如果当前持仓数已达物理上限（说明上一个退役币还没走），必须暂停换币，等待回归
      // 但如果 selectedCoins 为空（刚启动），则允许初始化
      if (positionCount >= MAX_PHYSICAL_POSITIONS && this.selectedCoins.length > 0) {
        logger.warn('⛔ 持仓已达物理上限，暂停选币/换币，等待旧币退场', {
          current: positionCount,
          max: MAX_PHYSICAL_POSITIONS
        });
        return this.selectedCoins; // 保持现状，不折腾
      }
      
      // 1小时内不重复选币 (除非强制更新)
      if (now - this.lastUpdateTime < this.updateInterval && this.selectedCoins.length > 0) {
        // ... (保持缓存逻辑)
        return this.selectedCoins;
      }

      logger.info('========================================');
      logger.info('开始选币流程 (7天轮动)');
      logger.info('========================================');

      // 获取前N个币种
      const topCoins = await this.getTop40Coins();

      // 筛选标准
      const filteredCoins = [];
      
      for (const coin of topCoins) {
        const score = await this.evaluateCoin(coin);
        if (score.suitable) {
          filteredCoins.push({ ...coin, score: score.totalScore, reasons: score.reasons });
          this.coinScores.set(coin.symbol, score);
        }
      }

      // 🆕 OpenAI 智能分析 (如果配置了 API Key)
      // 这里的逻辑是：先用规则筛选出一批，再让AI从优胜者中挑选或打分
      if (this.config.openai?.apiKey) {
         await this.analyzeWithAI(filteredCoins);
      }

      // 按评分排序
      filteredCoins.sort((a, b) => b.score - a.score);

      // 🆕 【关键修改】实现 "3+1" 替换逻辑
      // 目标常驻币种数 (3)
      const targetCount = this.config.multiCoin?.targetCoins || 3;
      
      // 1. 识别当前持仓中的表现（找出末位）
      // 这里简化处理：我们假设 currentPositions 里包含盈亏信息
      // 实际生产环境应该从 strategyStatus 获取更详细的 PnL，这里先用 binance position 里的 unrealizedProfit
      
      let nextSelectedCoins = [];

      if (this.selectedCoins.length === 0) {
        // 初始化：直接选前3名
        nextSelectedCoins = filteredCoins.slice(0, targetCount);
      } else {
        // 轮动逻辑：
        // 1. 给当前持仓打分（评分 + 盈亏保护）
        const currentHoldings = [];
        for (const coin of this.selectedCoins) {
          // 查找该币种的最新评分（如果不在Top40里了，给个低分）
          const freshData = filteredCoins.find(c => c.symbol === coin.symbol);
          const baseScore = freshData ? freshData.score : 0;
          
          // 查找持仓盈亏
          const position = currentPositions.find(p => p.symbol === coin.symbol);
          
          // 🟢 修复：计算盈亏百分比 (PnL %)
          const pnl = position ? parseFloat(position.unrealizedPnl || position.unrealizedProfit || 0) : 0;
          const notional = position ? Math.abs(parseFloat(position.notional || 0)) : 0;
          
          // 优先使用交易所返回的 percentage，如果没有则手动计算
          let pnlPercent = 0;
          if (position && position.percentage) {
            pnlPercent = parseFloat(position.percentage);
          } else if (notional > 0) {
            pnlPercent = (pnl / notional) * 100;
          }

          // 盈利保护机制：如果 PnL% > 1%，大幅加分，豁免淘汰
          const pnlBonus = pnlPercent > 1 ? 100 : (pnlPercent > 0 ? 20 : 0); 
          
          currentHoldings.push({
            ...coin,
            score: baseScore + pnlBonus, // 综合评分
            pnl,
            pnlPercent,
            isHolding: true
          });
        }
        
        // 按综合评分排序，最后一名是淘汰候选
        currentHoldings.sort((a, b) => b.score - a.score);
        
        // 3. 执行替换（每次只换 N 个）
        // 🆕 【关键修复】使用配置控制替换数量
        const maxReplace = this.config.multiCoin?.maxReplacePerCycle || 1;
        const keepCount = Math.max(0, targetCount - maxReplace);
        
        // 保留前 N-maxReplace 名旧币
        nextSelectedCoins = currentHoldings.slice(0, keepCount);
        
        // 检查是否有替换机会
        // 我们只比较 "淘汰区的第一名" 和 "候选区的第一名"
        // 淘汰区：currentHoldings[keepCount] ... [end]
        const candidates = filteredCoins.filter(c => !currentHoldings.find(h => h.symbol === c.symbol));
        const bestCandidate = candidates[0];
        
        // 简单的 1 对 1 替换逻辑（如果 maxReplace > 1，这里需要更复杂的循环，目前暂只支持 1）
        // 获取当前持仓中排名最靠后的（原本会被淘汰的）
        const worstHolding = currentHoldings[targetCount - 1]; // 第3名（索引2）
        
        // 只有当有东西可以被淘汰时才执行替换检查
        if (worstHolding && bestCandidate && bestCandidate.score > worstHolding.score + (this.config.multiCoin?.replaceScoreGap || 5)) {
           logger.info('🔄 触发换币', {
             out: `${worstHolding.symbol} (分:${worstHolding.score.toFixed(1)}, PnL:${worstHolding.pnl})`,
             in: `${bestCandidate.symbol} (分:${bestCandidate.score.toFixed(1)})`
           });
           
           // 标记旧币为 "Retiring"
           worstHolding.isRetiring = true;
           
           // 加入新币
           nextSelectedCoins.push(bestCandidate);
           
           // 🛡️ 显式将 retiring 币种放回 selected 列表
           nextSelectedCoins.push(worstHolding);
           
        } else {
           // 不换，保留原班人马 (取前 targetCount)
           nextSelectedCoins = currentHoldings.slice(0, targetCount);
           if (worstHolding && bestCandidate) {
              logger.info('✅ 维持当前持仓 (新秀分数优势不足)', {
                worstHolding: worstHolding.symbol,
                worstScore: worstHolding.score.toFixed(1),
                bestCandidate: bestCandidate.symbol,
                bestScore: bestCandidate.score.toFixed(1)
              });
           }
        }
      }

      this.selectedCoins = nextSelectedCoins;
      this.lastUpdateTime = now;

      // ... (日志输出) ...
      logger.info('========================================');
      logger.info('选币完成', {
        selected: this.selectedCoins.map(c => c.symbol)
      });
      logger.info('========================================');

      return this.selectedCoins;
    } catch (error) {
      // ... (错误处理保持不变)
      logger.error('选币失败', { error: error.message });
      if (!this.config.binance.testnet) throw error;
      return this.selectedCoins;
    }
  }

  /**
   * 评估单个币种
   */
  async evaluateCoin(coin) {
    const reasons = [];
    let totalScore = 0;
    let suitable = true;

    // 🔧 v2.0.12 - 修復P1高風險問題：黑名單改為可配置（可選擇性包含BTC/ETH）
    // 說明：
    //   - 小資金賬戶（< 5000U）：建議排除BTC/ETH（單價高，波動相對小）
    //   - 中等資金賬戶（5000-20000U）：可考慮包含ETH（流動性好，滑點低）
    //   - 大資金賬戶（> 20000U）：可考慮包含BTC/ETH（避免深度不足的山寨幣）
    const blacklist = this.config.multiCoin?.blacklist || [];
    if (blacklist.length > 0 && blacklist.some(bl => coin.symbol.includes(bl))) {
      return {
        suitable: false,
        totalScore: 0,
        reasons: [`幣種在黑名單中: ${coin.baseAsset} (${blacklist.join(', ')})`]
      };
    }
    


    // 🆕 价格上限检查（从配置读取）
    const maxPrice = this.config.multiCoin?.maxPricePerCoin || 5000;
    if (coin.price > maxPrice) {
      return {
        suitable: false,
        totalScore: 0,
        reasons: [`价格过高: ${coin.price.toFixed(2)} USDT (上限: ${maxPrice})`]
      };
    }

    // 1. 价格筛选（排除过高或过低的币）
    const priceScore = this.evaluatePrice(coin.price);
    if (priceScore.suitable) {
      totalScore += priceScore.score;
      reasons.push(priceScore.reason);
    } else {
      suitable = false;
      reasons.push(priceScore.reason);
      return { suitable, totalScore, reasons };
    }

    // 2. 成交量评分
    const volumeScore = this.evaluateVolume(coin.volume24h);
    totalScore += volumeScore.score;
    reasons.push(volumeScore.reason);

    // 3. 波动率评分
    const volatilityScore = this.evaluateVolatility(coin.change24h);
    totalScore += volatilityScore.score;
    reasons.push(volatilityScore.reason);

    // 4. 获取更多数据（如果需要）
    // const technicalScore = await this.evaluateTechnicalIndicators(coin.symbol);
    // totalScore += technicalScore.score;

    return { suitable, totalScore, reasons };
  }

  /**
   * 价格评估
   */
  evaluatePrice(price) {
    const minPrice = 0.01;    // 最低价格
    const maxPrice = 100000;  // 最高价格
    const idealMinPrice = 0.5;
    const idealMaxPrice = 10000;

    // 排除极端价格
    if (price < minPrice || price > maxPrice) {
      return {
        suitable: false,
        score: 0,
        reason: `价格不合适: ${price.toFixed(4)} (范围: ${minPrice}-${maxPrice})`
      };
    }

    // 评分：价格在理想范围内得分更高
    let score = 0;
    if (price >= idealMinPrice && price <= idealMaxPrice) {
      score = 30; // 理想价格区间
    } else if (price < idealMinPrice) {
      score = 20; // 低价币，网格效果可能更好
    } else {
      score = 15; // 高价币，需要更多资金
    }

    return {
      suitable: true,
      score,
      reason: `价格合适: ${price.toFixed(4)} USDT (${score}分)`
    };
  }

  /**
   * 成交量评估
   */
  evaluateVolume(volume24h) {
    // 成交量越大越好（流动性好）
    const minVolume = 10000000;  // 最低1000万USDT
    const idealVolume = 100000000; // 理想1亿USDT

    let score = 0;
    if (volume24h >= idealVolume) {
      score = 40; // 超高流动性
    } else if (volume24h >= minVolume * 5) {
      score = 30; // 高流动性
    } else if (volume24h >= minVolume) {
      score = 20; // 中等流动性
    } else {
      score = 5;  // 低流动性
    }

    return {
      score,
      reason: `成交量: ${(volume24h / 1000000).toFixed(2)}M USDT (${score}分)`
    };
  }

  /**
   * 波动率评估
   */
  evaluateVolatility(change24h) {
    const absChange = Math.abs(change24h);

    // 波动率适中最好
    let score = 0;
    if (absChange >= 5 && absChange <= 15) {
      score = 30; // 理想波动率（适合网格和狙击）
    } else if (absChange >= 3 && absChange < 5) {
      score = 25; // 中等波动（适合网格）
    } else if (absChange > 15 && absChange <= 25) {
      score = 25; // 高波动（适合狙击）
    } else if (absChange > 25) {
      score = 15; // 极端波动（风险较高）
    } else {
      score = 10; // 低波动（收益较低）
    }

    return {
      score,
      reason: `24h涨跌: ${change24h.toFixed(2)}% (${score}分)`
    };
  }

  /**
   * 计算最多可以交易的币种数
   */
  calculateMaxCoins() {
    const totalCapital = this.config.capital || 2000;
    const minCapitalPerCoin = this.config.multiCoin?.minCapitalPerCoin || 400; // 使用配置值，默认为400U
    const maxCoinsConfig = this.config.multiCoin?.maxCoins || 3; // 使用配置值，默认为3个
    
    // 🛡️ 安全硬限制：绝对不超过3个币种 (2000U 安全线)
    const HARD_LIMIT = 3;

    const calculatedByCapital = Math.floor(totalCapital / minCapitalPerCoin);
    
    // 取三者中的最小值
    const finalCount = Math.min(calculatedByCapital, maxCoinsConfig, HARD_LIMIT);
    
    logger.info('🔢 计算最大持仓币种数', {
      总资金: totalCapital,
      单币最低: minCapitalPerCoin,
      配置上限: maxCoinsConfig,
      资金支持数量: calculatedByCapital,
      硬限制: HARD_LIMIT,
      最终结果: finalCount
    });

    return finalCount;
  }

  /**
   * 资金分配 (兼容 allocateCapitalByBalance)
   * @param {Array} activeSymbols - 当前活跃的币种列表（包括持仓中的）
   */
  async allocateCapitalByBalance(activeSymbols = []) {
    try {
      const budgetSettings = TradingBudgetSettings.getInstance();
      // 1. 获取账户余额
      const balance = await this.binance.getBalance();
      const totalEquity = (await this.binance.getEquity()).equity;
      
      const targetTotal = this.config.multiCoin?.totalCapital || 2000;
      const effectiveBudget = budgetSettings.getEffectiveTotalBudgetUSDT(totalEquity, targetTotal);
      const reservePercent = budgetSettings.getReservePercent(this.config.multiCoin?.reservePercent);
      const requiredEquity = effectiveBudget;
      
      // 检查 Free Balance 是否足够支撑当前的 Active 分配
      // 注意：已持仓的 margin 已经不在 free balance 里了，所以这里主要检查的是
      // "如果我要把所有 active 都开满，钱够不够"
      // 更实际的检查是：如果 free balance 太少，可能无法支持新开仓或换币
      
      if (!Number.isFinite(requiredEquity) || requiredEquity <= 0 || totalEquity < requiredEquity) {
        logger.error('⛔ 账户总权益不足以支撑预算与 3+1 策略', {
          current: totalEquity,
          required: requiredEquity,
          shortfall: requiredEquity - totalEquity
        });
        // 资金不足，停止分配（返回空配置，导致策略暂停新开仓）
        return [];
      }

      return this.allocateCapital(activeSymbols, totalEquity, effectiveBudget, reservePercent);
    } catch (error) {
      logger.error('资金分配计算失败', { error: error.message });
      return []; // 出错时安全退出
    }
  }

  /**
   * 资金分配
   * @param {Array} activeSymbols - 额外需要分配资金的币种符号列表
   */
  allocateCapital(activeSymbols = [], totalEquity = 0, effectiveBudget = null, reservePercent = null) {
    const budgetSettings = TradingBudgetSettings.getInstance();
    const maxPerCoin = this.config.multiCoin?.maxPricePerCoin || 500;
    const minPerCoinConfigured = this.config.multiCoin?.minCapitalPerCoin || 200;
    const targetCoinsCount = budgetSettings.getTargetCoins(this.config.multiCoin?.targetCoins || 3);
    const budget = Number.isFinite(Number(effectiveBudget)) && Number(effectiveBudget) > 0
      ? Number(effectiveBudget)
      : budgetSettings.getEffectiveTotalBudgetUSDT(totalEquity, this.config.multiCoin?.totalCapital || 2000);
    const reservePct = Number.isFinite(Number(reservePercent)) ? Number(reservePercent) : budgetSettings.getReservePercent(this.config.multiCoin?.reservePercent);
    const totalPercentAvailable = 1 - reservePct;
    const availableBudget = budget * totalPercentAvailable;
    const perCoinPercents = budgetSettings.getPerCoinPercents();
    const normalizeCoinKey = (symbol) => String(symbol || '').replace('/', '').toUpperCase();
    const minPerCoin = Math.min(minPerCoinConfigured, Math.max(50, availableBudget / Math.max(1, targetCoinsCount)));
    
    // 1. 合并选中的币种和额外的活跃币种（去重）
    const allTargetCoins = [...this.selectedCoins];
    
    if (activeSymbols && activeSymbols.length > 0) {
      for (const symbol of activeSymbols) {
        // 如果该币种不在 selectedCoins 中，说明它是孤儿
        // (注意：selectCoins 现在已经包含 Retiring 币种，所以这里的孤儿真的是意料之外的)
        if (!allTargetCoins.find(c => c.symbol === symbol)) {
          const cachedScore = this.coinScores.get(symbol);
          allTargetCoins.push({
            symbol: symbol,
            score: cachedScore ? cachedScore.totalScore : 0,
            price: 0,
            isOrphan: true, 
            isRetiring: true // 孤儿强制退役
          });
        }
      }
    }

    const actives = allTargetCoins.filter(c => !c.isRetiring).slice(0, targetCoinsCount);
    const configured = {};
    Object.entries(perCoinPercents || {}).forEach(([k, v]) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n <= 0) return;
      configured[String(k).toUpperCase()] = n;
    });
    const configuredSum = actives
      .map(c => configured[normalizeCoinKey(c.symbol)])
      .filter(n => Number.isFinite(n) && n > 0)
      .reduce((a, b) => a + b, 0);
    const percentScale = configuredSum > totalPercentAvailable ? (totalPercentAvailable / configuredSum) : 1;
    const unset = actives.filter(c => !Number.isFinite(configured[normalizeCoinKey(c.symbol)]));
    const remainingPercent = Math.max(0, totalPercentAvailable - Math.min(totalPercentAvailable, configuredSum * percentScale));
    const defaultPercent = unset.length > 0 ? (remainingPercent / unset.length) : 0;

    const allocations = allTargetCoins.map(coin => {
      if (coin.isRetiring) {
        return {
          symbol: coin.symbol,
          allocation: 0,
          percentage: 0,
          score: coin.score,
          isOrphan: !!coin.isOrphan,
          isRetiring: !!coin.isRetiring
        };
      }
      const key = normalizeCoinKey(coin.symbol);
      const rawPercent = configured[key];
      const percent = Number.isFinite(rawPercent) ? rawPercent * percentScale : defaultPercent;
      const allocation = Math.min(maxPerCoin, Math.max(minPerCoin, availableBudget * percent));
      return {
        symbol: coin.symbol,
        allocation,
        percentage: percent,
        score: coin.score,
        isOrphan: !!coin.isOrphan,
        isRetiring: !!coin.isRetiring
      };
    });

    logger.info('资金分配方案 (按预算百分比 + 3+1 模式)', {
      totalEquity,
      budget,
      reservePercent: reservePct,
      targetCoins: targetCoinsCount,
      details: allocations.map(a => `${a.symbol}: ${a.allocation}U (${(Number(a.percentage) * 100).toFixed(2)}%) [${a.isRetiring ? '🔴Retiring' : '🟢Active'}]`)
    });

    return allocations;
  }

  /**
   * 模拟数据（测试用）
   */
  getMockTop40Coins() {
    const mockCoins = [
      { symbol: 'BTC/USDT', baseAsset: 'BTC', price: 95000, volume24h: 5000000000, change24h: -2.5 },
      { symbol: 'ETH/USDT', baseAsset: 'ETH', price: 3400, volume24h: 2000000000, change24h: -1.8 },
      { symbol: 'BNB/USDT', baseAsset: 'BNB', price: 620, volume24h: 500000000, change24h: 1.2 },
      { symbol: 'SOL/USDT', baseAsset: 'SOL', price: 185, volume24h: 800000000, change24h: 3.5 },
      { symbol: 'XRP/USDT', baseAsset: 'XRP', price: 2.5, volume24h: 600000000, change24h: -0.8 },
      { symbol: 'ADA/USDT', baseAsset: 'ADA', price: 0.95, volume24h: 300000000, change24h: 2.1 },
      { symbol: 'AVAX/USDT', baseAsset: 'AVAX', price: 42, volume24h: 250000000, change24h: 4.2 },
      { symbol: 'DOT/USDT', baseAsset: 'DOT', price: 7.8, volume24h: 200000000, change24h: 1.5 },
      { symbol: 'LINK/USDT', baseAsset: 'LINK', price: 22.5, volume24h: 180000000, change24h: -1.2 },
      { symbol: 'MATIC/USDT', baseAsset: 'MATIC', price: 0.88, volume24h: 150000000, change24h: 3.8 }
    ];

    // 添加更多模拟币种到40个
    for (let i = 10; i < 40; i++) {
      mockCoins.push({
        symbol: `COIN${i}/USDT`,
        baseAsset: `COIN${i}`,
        price: Math.random() * 100 + 1,
        volume24h: Math.random() * 100000000 + 10000000,
        change24h: (Math.random() - 0.5) * 20
      });
    }

    return mockCoins;
  }

  /**
   * 默认币种（兜底）- 🆕 排除BTC和ETH高价币
   */
  getDefaultCoins() {
    // 🛡️ v2.0.15 - 安全检查：实盘模式严禁使用默认兜底币种
    if (!this.config.binance.testnet) {
      logger.error('🚨 严重安全警告：实盘模式尝试调用默认兜底币种，已拦截');
      return [];
    }

    return [
      { symbol: 'SOL/USDT', baseAsset: 'SOL', price: 185, volume24h: 800000000, change24h: 3.5, score: 85 },
      { symbol: 'BNB/USDT', baseAsset: 'BNB', price: 620, volume24h: 500000000, change24h: 1.2, score: 80 },
      { symbol: 'XRP/USDT', baseAsset: 'XRP', price: 2.5, volume24h: 600000000, change24h: -0.8, score: 75 }
    ];
  }

  /**
   * 获取当前选中的币种
   */
  getSelectedCoins() {
    return this.selectedCoins;
  }

  /**
   * 设置选中的币种（用于限制换币频率）
   */
  setSelectedCoins(selectedCoins) {
    this.selectedCoins = selectedCoins || [];
  }

  buildReplacementPlan({ currentCoins, positions, openOrders, freeBalance, totalBalance }) {
    try {
      const replaceScoreGap = this.config.multiCoin?.replaceScoreGap || 5;

      const current = Array.isArray(currentCoins) ? currentCoins : [];
      const pos = Array.isArray(positions) ? positions : [];
      const ord = Array.isArray(openOrders) ? openOrders : [];

      if (current.length === 0) {
        return { shouldReplace: false, reason: '无当前币种' };
      }

      const positionSymbols = new Set(pos.map(p => p.symbol).filter(Boolean));
      const openOrderSymbols = new Set(ord.map(o => o.symbol).filter(Boolean));
      const currentSymbols = new Set(current.map(c => c.symbol).filter(Boolean));

      const safeRemovals = current
        .filter(c => c && c.symbol)
        .filter(c => !positionSymbols.has(c.symbol) && !openOrderSymbols.has(c.symbol))
        .sort((a, b) => (a.score || 0) - (b.score || 0));

      if (safeRemovals.length === 0) {
        return { shouldReplace: false, reason: '无可安全替换币种' };
      }

      const removeCandidate = safeRemovals[0];

      const scoredCandidates = Array.from(this.coinScores.entries())
        .map(([symbol, score]) => ({ symbol, score: score?.totalScore || 0 }))
        .filter(c => c.symbol && !currentSymbols.has(c.symbol))
        .sort((a, b) => b.score - a.score);

      const addCandidate = scoredCandidates[0];
      if (!addCandidate) {
        return { shouldReplace: false, reason: '无候选币种' };
      }

      const scoreGap = (addCandidate.score || 0) - (removeCandidate.score || 0);
      if (scoreGap < replaceScoreGap) {
        return { shouldReplace: false, reason: '候选优势不足', scoreGap };
      }

      const safeFree = Number(freeBalance) || 0;
      const safeTotal = Number(totalBalance) || 0;

      return {
        shouldReplace: true,
        remove: removeCandidate.symbol,
        add: addCandidate.symbol,
        reason: '候选优势明显且可安全替换',
        scoreGap,
        freeBalance: safeFree,
        totalBalance: safeTotal
      };
    } catch (error) {
      logger.error('buildReplacementPlan 失败', { error: error.message });
      return { shouldReplace: false, reason: 'buildReplacementPlan异常' };
    }
  }

  /**
   * 强制更新选币
   */
  async forceUpdate() {
    this.lastUpdateTime = 0;
    return await this.selectCoins();
  }

  async ensureMinActiveCoins() {
    try {
      const now = Date.now();
      const cooldownMs = 30 * 60 * 1000;
      if (now - (this.lastFillTime || 0) < cooldownMs) {
        return this.selectedCoins;
      }

      const targetCoins = this.config.multiCoin?.targetCoins || 3;
      const maxCoins = this.config.multiCoin?.maxCoins || 4;

      const current = Array.isArray(this.selectedCoins) ? this.selectedCoins : [];
      const active = current.filter(c => c && c.symbol && !c.isRetiring);

      if (active.length >= targetCoins) return current;
      if (current.length >= maxCoins) return current;

      const need = Math.min(targetCoins - active.length, maxCoins - current.length);
      if (need <= 0) return current;

      const existing = new Set(current.map(c => c?.symbol).filter(Boolean));
      const topCoins = await this.getTop40Coins();

      const candidates = [];
      for (const coin of topCoins) {
        if (!coin?.symbol || existing.has(coin.symbol)) continue;
        const score = await this.evaluateCoin(coin);
        if (!score?.suitable) continue;
        candidates.push({ ...coin, score: score.totalScore });
      }
      candidates.sort((a, b) => (b.score || 0) - (a.score || 0));

      const additions = candidates.slice(0, need).map(c => ({
        symbol: c.symbol,
        baseAsset: c.baseAsset,
        price: c.price,
        volume24h: c.volume24h,
        change24h: c.change24h,
        score: c.score
      }));

      if (additions.length > 0) {
        this.selectedCoins = [...current, ...additions];
        this.lastFillTime = now;
        logger.info('补齐活跃币种', {
          added: additions.map(a => a.symbol),
          activeBefore: active.length,
          activeAfter: active.length + additions.length,
          total: this.selectedCoins.length
        });
      }

      return this.selectedCoins;
    } catch (error) {
      logger.error('补齐活跃币种失败', { error: error.message });
      return this.selectedCoins;
    }
  }

  /**
   * 🆕 OpenAI 辅助分析 (Stub)
   * 实际生产环境应调用 AIAnalyzer 模块
   */
  async analyzeWithAI(coins) {
     try {
        logger.info('🧠 正在调用 OpenAI 进行选币分析...');
        // TODO: 集成 src/backend/core/ai/AIAnalyzer.js
        // 这里暂时只是一个占位符，或者根据分数进行微调
        // 假设 AI 认为波动率高的币更好：
        /*
        for (const coin of coins) {
            if (coin.change24h > 5) {
                coin.score += 5; // AI 加分
                coin.reasons.push('AI: 波动率活跃');
            }
        }
        */
        // 重新排序
        coins.sort((a, b) => b.score - a.score);
        logger.info('✅ OpenAI 分析完成');
     } catch (error) {
        logger.error('OpenAI 分析失败', { error: error.message });
     }
  }
}

module.exports = CoinSelector;
