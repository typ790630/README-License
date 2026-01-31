// AI市场状态分析器 - 每小时分析市场状态
// 使用GPT-3.5 Turbo，成本低，速度快
const OpenAI = require('openai');
const config = require('../../../config');
const logger = require('../../../utils/logger').ai;

class AIMarketAnalyzer {
  constructor() {
    this.apiKey = config.openai.apiKey;
    this.openai = this.apiKey ? new OpenAI({ apiKey: this.apiKey }) : null;
    
    if (!this.apiKey) {
      logger.warn('⚠️ OpenAI API Key 未配置，AI市场分析将使用降级模式');
    }

    // 统计
    this.stats = {
      totalCalls: 0,
      totalCost: 0,
      lastCallTime: 0
    };

    // 缓存上次结果
    this.lastResult = null;
  }

  // ========== 主分析方法 ==========

  async analyze(marketData) {
    try {
      // 0. 检查是否启用了 AI
      if (!this.openai) {
        logger.info('AI未启用，直接使用规则引擎');
        return this.fallbackAnalysis(marketData);
      }

      // 1. 检查调用频率（防止滥用）
      const now = Date.now();
      if (now - this.stats.lastCallTime < 3600000) { // 1小时
        logger.warn('⚠️  距离上次AI调用不足1小时，返回缓存结果');
        return this.lastResult;
      }

      logger.info('🤖 AI市场状态分析开始');

      // 2. 构建精简prompt
      const prompt = this.buildPrompt(marketData);

      // 3. 调用GPT-3.5 Turbo
      const response = await this.openai.chat.completions.create({
        model: 'gpt-3.5-turbo',  // 便宜模型
        messages: [
          {
            role: 'system',
            content: '你是专业的加密货币市场分析专家。简洁分析市场状态，只返回JSON。'
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.3,  // 低温度，更稳定
        max_tokens: 200    // 限制输出
      });

      // 4. 更新统计
      this.stats.totalCalls++;
      this.stats.lastCallTime = now;
      
      const cost = this.estimateCost(response.usage);
      this.stats.totalCost += cost;

      logger.info('💰 AI调用成本', {
        tokens: response.usage.total_tokens,
        cost: cost.toFixed(4) + ' USD',
        cumulative: this.stats.totalCost.toFixed(4) + ' USD'
      });

      // 5. 解析响应
      const aiResponse = response.choices[0].message.content;
      const result = this.parseResponse(aiResponse, marketData);

      // 6. 缓存结果
      this.lastResult = result;

      logger.info('✅ AI市场分析完成', {
        state: result.state,
        confidence: result.confidence,
        strategy: result.strategy
      });

      return result;

    } catch (error) {
      logger.error('❌ AI市场分析失败', { error: error.message });
      
      // 返回降级结果（基于规则）
      return this.fallbackAnalysis(marketData);
    }
  }

  // ========== 构建Prompt ==========

  buildPrompt(data) {
    const {
      adx = 0,
      rsi = 50,
      volatility = 0,
      price = 0,
      fundingRate = 0,
      volume24h = 0,
      lastAIState = 'unknown',
      lastAIConfidence = 0
    } = data;

    // 🛡️ 安全数值转换
    const safeAdx = Number(adx) || 0;
    const safeRsi = Number(rsi) || 50;
    const safeVol = Number(volatility) || 0;
    const safePrice = Number(price) || 0;
    const safeFunding = Number(fundingRate) || 0;
    const safeVolume = Number(volume24h) || 0;

    return `分析BTC市场状态：

技术指标：
- ADX: ${safeAdx.toFixed(2)} (趋势强度)
- RSI: ${safeRsi.toFixed(2)} (超买超卖)
- 波动率: ${(safeVol * 100).toFixed(2)}%
- 资金费率: ${(safeFunding * 100).toFixed(4)}%

市场数据：
- 价格: $${safePrice.toFixed(0)}
- 24h成交量: $${(safeVolume / 1e9).toFixed(2)}B

上次判断: ${lastAIState}（置信度${lastAIConfidence}）

请判断当前市场状态：
1. state: "sideways"（横盘，ADX<25）/ "weak_trend"（弱趋势，25≤ADX<40）/ "strong_trend"（强趋势，ADX≥40）
2. confidence: 0-1（判断置信度）
3. strategy: "grid"（建议网格）/ "sniper"（建议狙击）/ "carry"（建议持有）
4. reason: 一句话解释（中文，15字内）

只返回JSON：{"state":"...","confidence":0.8,"strategy":"...","reason":"..."}`
  }

  // ========== 解析响应 ==========

  parseResponse(aiResponse, marketData) {
    try {
      // 提取JSON
      const jsonMatch = aiResponse.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error('AI响应无有效JSON');
      }

      const parsed = JSON.parse(jsonMatch[0]);

      // 验证字段
      const validStates = ['sideways', 'weak_trend', 'strong_trend'];
      const validStrategies = ['grid', 'sniper', 'carry'];

      if (!validStates.includes(parsed.state)) {
        throw new Error('无效的state值');
      }

      if (!validStrategies.includes(parsed.strategy)) {
        throw new Error('无效的strategy值');
      }

      if (parsed.confidence < 0 || parsed.confidence > 1) {
        throw new Error('置信度超出范围');
      }

      return {
        state: parsed.state,
        confidence: parsed.confidence,
        strategy: parsed.strategy,
        reason: parsed.reason || '基于技术指标分析',
        timestamp: Date.now(),
        source: 'ai'
      };

    } catch (error) {
      logger.error('解析AI响应失败', { error: error.message, aiResponse });
      return this.fallbackAnalysis(marketData);
    }
  }

  // ========== 降级分析（规则引擎）==========

  fallbackAnalysis(marketData) {
    logger.info('🔧 使用规则引擎降级分析');

    const { adx = 0, rsi = 50, volatility = 0 } = marketData;

    let state, strategy, reason;

    // 简单规则
    if (adx < 25) {
      state = 'sideways';
      strategy = 'grid';
      reason = 'ADX低，横盘市场';
    } else if (adx < 40) {
      state = 'weak_trend';
      strategy = 'sniper';
      reason = 'ADX中等，弱趋势';
    } else {
      state = 'strong_trend';
      strategy = 'carry';
      reason = 'ADX高，强趋势';
    }

    // 基于波动率调整置信度
    const confidence = Math.min(0.7, 0.5 + volatility * 10);

    return {
      state,
      confidence,
      strategy,
      reason,
      timestamp: Date.now(),
      source: 'fallback'
    };
  }

  // ========== 成本估算 ==========

  estimateCost(usage) {
    // GPT-3.5 Turbo 价格（2024年）
    // Input: $0.0005 / 1K tokens
    // Output: $0.0015 / 1K tokens
    
    const inputTokens = usage.prompt_tokens || 0;
    const outputTokens = usage.completion_tokens || 0;
    
    const inputCost = (inputTokens / 1000) * 0.0005;
    const outputCost = (outputTokens / 1000) * 0.0015;
    
    return inputCost + outputCost;
  }

  // ========== 获取统计 ==========

  getStats() {
    return {
      totalCalls: this.stats.totalCalls,
      totalCost: this.stats.totalCost.toFixed(4) + ' USD',
      avgCost: this.stats.totalCalls > 0 
        ? (this.stats.totalCost / this.stats.totalCalls).toFixed(4) + ' USD'
        : '0 USD',
      lastCallTime: this.stats.lastCallTime,
      hoursSinceLastCall: this.stats.lastCallTime > 0
        ? ((Date.now() - this.stats.lastCallTime) / 3600000).toFixed(1) + ' hours'
        : 'N/A'
    };
  }

  getTotalCost() {
    return this.stats.totalCost;
  }
}

module.exports = AIMarketAnalyzer;
