// AI异常检测器 - 触发式深度分析
// 使用GPT-4o-mini，平衡成本和质量
const OpenAI = require('openai');
const config = require('../../../config');
const logger = require('../../../utils/logger').ai;

class AIAnomalyDetector {
  constructor() {
    this.apiKey = config.openai.apiKey;
    this.openai = this.apiKey ? new OpenAI({ apiKey: this.apiKey }) : null;
    
    if (!this.apiKey) {
      logger.warn('⚠️ OpenAI API Key 未配置，AI异常检测将使用降级模式');
    }

    // 统计
    this.stats = {
      totalCalls: 0,
      totalCost: 0,
      anomaliesDetected: 0,
      criticalAlerts: 0
    };

    // 异常历史
    this.anomalyHistory = [];
  }

  // ========== 主分析方法 ==========

  async analyze(anomalyData) {
    try {
      // 0. 检查是否启用了 AI
      if (!this.openai) {
        logger.warn('AI未启用，直接使用规则引擎降级分析');
        return this.fallbackAnalysis(anomalyData);
      }

      logger.warn('🚨 检测到异常，启动AI深度分析');

      // 1. 构建详细prompt
      const prompt = this.buildPrompt(anomalyData);

      // 2. 调用GPT-4o-mini（更智能，成本适中）
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: '你是专业的量化交易风险分析专家。深度分析异常原因，给出具体可执行的建议。'
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.2,  // 低温度，精准分析
        max_tokens: 500
      });

      // 3. 更新统计
      this.stats.totalCalls++;
      this.stats.anomaliesDetected++;
      
      const cost = this.estimateCost(response.usage);
      this.stats.totalCost += cost;

      logger.info('💰 AI调用成本', {
        tokens: response.usage.total_tokens,
        cost: cost.toFixed(4) + ' USD'
      });

      // 4. 解析响应
      const aiResponse = response.choices[0].message.content;
      const result = this.parseResponse(aiResponse, anomalyData);

      // 5. 记录历史
      this.anomalyHistory.push({
        ...result,
        anomalyData,
        timestamp: Date.now()
      });

      // 只保留最近20条
      if (this.anomalyHistory.length > 20) {
        this.anomalyHistory.shift();
      }

      // 6. 统计严重等级
      if (result.severity === 'critical') {
        this.stats.criticalAlerts++;
      }

      logger.warn('✅ AI异常分析完成', {
        severity: result.severity,
        reasons: result.reasons.length,
        needHumanIntervention: result.needHumanIntervention
      });

      return result;

    } catch (error) {
      logger.error('❌ AI异常分析失败', { error: error.message });
      
      // 返回降级结果
      return this.fallbackAnalysis(anomalyData);
    }
  }

  // ========== 构建Prompt ==========

  buildPrompt(data) {
    const {
      anomalyType,
      recentLosses = 0,
      dailyLoss = 0,
      winRate = 0,
      previousWinRate = 0,
      tradesPerHour = 0,
      apiErrors = 0,
      marketData = {},
      recentTrades = []
    } = data;

    let anomalyDesc = '';
    
    switch (anomalyType) {
      case 'consecutive_losses':
        anomalyDesc = `连续亏损${recentLosses}笔`;
        break;
      case 'daily_loss':
        anomalyDesc = `单日亏损$${Math.abs(dailyLoss).toFixed(2)}`;
        break;
      case 'win_rate_drop':
        anomalyDesc = `胜率从${previousWinRate}%骤降至${winRate}%`;
        break;
      case 'abnormal_frequency':
        anomalyDesc = `交易频率异常：${tradesPerHour}笔/小时`;
        break;
      case 'api_errors':
        anomalyDesc = `API错误激增：${apiErrors}次`;
        break;
      default:
        anomalyDesc = '未知异常';
    }

    return `系统检测到交易异常，请深度分析：

【异常类型】${anomalyDesc}

【详细数据】
- 连续亏损：${recentLosses}笔
- 今日亏损：$${Math.abs(dailyLoss).toFixed(2)}
- 当前胜率：${winRate}%（之前${previousWinRate}%）
- 交易频率：${tradesPerHour}笔/小时
- API错误：${apiErrors}次

【最近交易】
${recentTrades.slice(0, 5).map((t, i) => 
  `${i+1}. ${t.side} ${t.size} @ $${t.price}, PnL: $${t.pnl}`
).join('\n') || '无数据'}

【市场状态】
- ADX: ${marketData.adx || 'N/A'}
- 波动率: ${((marketData.volatility || 0) * 100).toFixed(2)}%
- 价格变化: ${((marketData.priceChange || 0) * 100).toFixed(2)}%

请分析：
1. reasons: 最可能的3个原因（数组）
2. severity: "low"（轻微）/ "medium"（中等）/ "high"（严重）/ "critical"（危急）
3. actions: 具体建议行动（数组，3-5条）
4. needHumanIntervention: true/false（是否需要人工介入）
5. estimatedImpact: 预估影响（字符串，简短）

只返回JSON格式`
  }

  // ========== 解析响应 ==========

  parseResponse(aiResponse, anomalyData) {
    try {
      // 提取JSON
      const jsonMatch = aiResponse.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error('AI响应无有效JSON');
      }

      const parsed = JSON.parse(jsonMatch[0]);

      // 验证字段
      const validSeverities = ['low', 'medium', 'high', 'critical'];
      
      if (!validSeverities.includes(parsed.severity)) {
        throw new Error('无效的severity值');
      }

      if (!Array.isArray(parsed.reasons) || parsed.reasons.length === 0) {
        throw new Error('reasons必须是非空数组');
      }

      if (!Array.isArray(parsed.actions) || parsed.actions.length === 0) {
        throw new Error('actions必须是非空数组');
      }

      return {
        anomalyType: anomalyData.anomalyType,
        reasons: parsed.reasons,
        severity: parsed.severity,
        actions: parsed.actions,
        needHumanIntervention: parsed.needHumanIntervention || false,
        estimatedImpact: parsed.estimatedImpact || '未知影响',
        timestamp: Date.now(),
        source: 'ai'
      };

    } catch (error) {
      logger.error('解析AI响应失败', { error: error.message, aiResponse });
      return this.fallbackAnalysis(anomalyData);
    }
  }

  // ========== 降级分析（规则引擎）==========

  fallbackAnalysis(anomalyData) {
    logger.info('🔧 使用规则引擎降级分析');

    const { anomalyType, recentLosses, dailyLoss, winRate } = anomalyData;

    let reasons = [];
    let severity = 'medium';
    let actions = [];
    let needHumanIntervention = false;

    // 基于类型的规则
    if (anomalyType === 'consecutive_losses') {
      reasons = [
        '市场状态改变，策略不再适用',
        '参数设置可能不合理',
        '止损设置可能过于激进'
      ];
      severity = recentLosses > 8 ? 'critical' : 'high';
      actions = [
        '立即检查市场状态（ADX、波动率）',
        '暂停新开仓，观察市场',
        '检查最近交易记录',
        '考虑调整止损参数'
      ];
      needHumanIntervention = recentLosses > 10;
    }
    
    else if (anomalyType === 'daily_loss') {
      reasons = [
        '单笔大亏损或多笔累积亏损',
        '风控未及时生效',
        '市场极端波动'
      ];
      severity = Math.abs(dailyLoss) > 150 ? 'critical' : 'high';
      actions = [
        '立即检查风控系统是否正常',
        '检查是否触发熔断机制',
        '暂停所有自动交易24小时',
        '人工审查所有持仓'
      ];
      needHumanIntervention = Math.abs(dailyLoss) > 200;
    }
    
    else if (anomalyType === 'win_rate_drop') {
      reasons = [
        '策略适应性下降',
        '市场进入新的regime',
        '参数过时'
      ];
      severity = winRate < 30 ? 'high' : 'medium';
      actions = [
        '分析胜率下降的具体时间段',
        '对比市场状态变化',
        '考虑切换策略',
        '等待30天数据后用AI优化参数'
      ];
      needHumanIntervention = winRate < 25;
    }
    
    else {
      reasons = ['未知异常类型'];
      severity = 'medium';
      actions = ['人工检查日志', '联系技术支持'];
      needHumanIntervention = true;
    }

    return {
      anomalyType,
      reasons,
      severity,
      actions,
      needHumanIntervention,
      estimatedImpact: `${severity}级影响`,
      timestamp: Date.now(),
      source: 'fallback'
    };
  }

  // ========== 成本估算 ==========

  estimateCost(usage) {
    // GPT-4o-mini 价格（2024年）
    // Input: $0.00015 / 1K tokens
    // Output: $0.00060 / 1K tokens
    
    const inputTokens = usage.prompt_tokens || 0;
    const outputTokens = usage.completion_tokens || 0;
    
    const inputCost = (inputTokens / 1000) * 0.00015;
    const outputCost = (outputTokens / 1000) * 0.00060;
    
    return inputCost + outputCost;
  }

  // ========== 获取统计 ==========

  getStats() {
    return {
      totalCalls: this.stats.totalCalls,
      totalCost: this.stats.totalCost.toFixed(4) + ' USD',
      anomaliesDetected: this.stats.anomaliesDetected,
      criticalAlerts: this.stats.criticalAlerts,
      recentAnomalies: this.anomalyHistory.slice(-5).map(a => ({
        type: a.anomalyType,
        severity: a.severity,
        timestamp: a.timestamp,
        needHuman: a.needHumanIntervention
      }))
    };
  }

  getTotalCost() {
    return this.stats.totalCost;
  }

  getRecentAnomalies(count = 10) {
    return this.anomalyHistory.slice(-count).reverse();
  }
}

module.exports = AIAnomalyDetector;
