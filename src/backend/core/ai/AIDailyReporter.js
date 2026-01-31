// AI日报生成器 - 每日总结交易表现
// 使用GPT-3.5 Turbo，成本低
const OpenAI = require('openai');
const config = require('../../../config');
const logger = require('../../../utils/logger').ai;

class AIDailyReporter {
  constructor() {
    this.apiKey = config.openai.apiKey;
    this.openai = this.apiKey ? new OpenAI({ apiKey: this.apiKey }) : null;

    if (!this.apiKey) {
      logger.warn('⚠️ OpenAI API Key 未配置，AI日报将使用降级模式');
    }

    // 统计
    this.stats = {
      totalReports: 0,
      totalCost: 0
    };

    // 报告历史
    this.reportHistory = [];
  }

  // ========== 生成日报 ==========

  async generate(dailySummary) {
    try {
      // 0. 检查是否启用了 AI
      if (!this.openai) {
        logger.info('AI未启用，使用模板生成日报');
        return this.fallbackReport(dailySummary);
      }

      logger.info('📝 生成AI日报');

      // 1. 构建prompt
      const prompt = this.buildPrompt(dailySummary);

      // 2. 调用GPT-3.5 Turbo
      const response = await this.openai.chat.completions.create({
        model: 'gpt-3.5-turbo',
        messages: [
          {
            role: 'system',
            content: '你是专业的量化交易分析师。用简洁专业的语言总结每日表现，重点突出，易读易懂。'
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.5,
        max_tokens: 300
      });

      // 3. 更新统计
      this.stats.totalReports++;
      
      const cost = this.estimateCost(response.usage);
      this.stats.totalCost += cost;

      logger.info('💰 AI调用成本', {
        tokens: response.usage.total_tokens,
        cost: cost.toFixed(4) + ' USD'
      });

      // 4. 获取报告内容
      const reportText = response.choices[0].message.content.trim();

      const report = {
        date: dailySummary.date,
        summary: reportText,
        data: dailySummary,
        timestamp: Date.now(),
        source: 'ai'
      };

      // 5. 记录历史
      this.reportHistory.push(report);
      
      // 只保留最近30天
      if (this.reportHistory.length > 30) {
        this.reportHistory.shift();
      }

      logger.info('✅ AI日报生成完成');

      return report;

    } catch (error) {
      logger.error('❌ AI日报生成失败', { error: error.message });
      
      // 返回简单模板报告
      return this.fallbackReport(dailySummary);
    }
  }

  // ========== 构建Prompt ==========

  buildPrompt(summary) {
    const {
      date,
      pnl = 0,
      trades = 0,
      winRate = 0,
      activeStrategy = 'unknown',
      switchCount = 0,
      topPerformer = 'unknown',
      alerts = [],
      equity = 0,
      gridTrades = 0,
      sniperTrades = 0,
      fundingIncome = 0
    } = summary;

    // 计算收益率
    const returnPercent = equity > 0 ? ((pnl / (equity - pnl)) * 100).toFixed(2) : 0;

    return `总结今天(${date})的量化交易表现：

【核心数据】
- 净收益：$${pnl.toFixed(2)}（${returnPercent}%）
- 总交易：${trades}笔
- 胜率：${winRate.toFixed(1)}%
- 当前资金：$${equity.toFixed(2)}

【策略表现】
- 主策略：${activeStrategy}
- 策略切换：${switchCount}次
- 最佳表现：${topPerformer}

【分策略明细】
- Grid：${gridTrades}笔交易
- Sniper：${sniperTrades}笔交易
- Funding：$${fundingIncome.toFixed(2)}费率收入

【系统状态】
- 风险提示：${alerts.length > 0 ? alerts.join('、') : '无'}

要求：
1. 3-5句话总结，突出重点
2. 专业但易懂
3. 如果有异常要明确指出
4. 给出明天的简短建议
5. 用中文，语气专业但友好

直接输出文本，不要标题和格式符号。`
  }

  // ========== 降级报告（模板）==========

  fallbackReport(summary) {
    logger.info('🔧 使用模板生成降级报告');

    const {
      date,
      pnl = 0,
      trades = 0,
      winRate = 0,
      activeStrategy = 'unknown',
      equity = 0
    } = summary;

    const returnPercent = equity > 0 ? ((pnl / (equity - pnl)) * 100).toFixed(2) : 0;
    
    let emoji = '';
    let mood = '';
    
    if (pnl > 50) {
      emoji = '🎉';
      mood = '表现优异';
    } else if (pnl > 0) {
      emoji = '✅';
      mood = '稳步盈利';
    } else if (pnl > -50) {
      emoji = '⚠️';
      mood = '小幅亏损';
    } else {
      emoji = '❌';
      mood = '需要关注';
    }

    const reportText = `${emoji} ${date} 交易日报

今日${mood}，净收益$${pnl.toFixed(2)}（${returnPercent}%），完成${trades}笔交易，胜率${winRate.toFixed(1)}%。主要使用${activeStrategy}策略。当前总资金$${equity.toFixed(2)}。

${pnl > 0 ? '继续保持当前策略，关注市场变化。' : '建议检查策略参数，适当调整风控。'}`;

    return {
      date,
      summary: reportText,
      data: summary,
      timestamp: Date.now(),
      source: 'fallback'
    };
  }

  // ========== 生成周报 ==========

  async generateWeeklyReport(weeklyData) {
    try {
      logger.info('📊 生成AI周报');

      const {
        startDate,
        endDate,
        totalPnl,
        totalTrades,
        avgWinRate,
        bestDay,
        worstDay,
        strategiesPerformance,
        weeklyEquity
      } = weeklyData;

      const prompt = `总结本周(${startDate} - ${endDate})的量化交易表现：

【周度汇总】
- 净收益：$${totalPnl.toFixed(2)}
- 总交易：${totalTrades}笔
- 平均胜率：${avgWinRate.toFixed(1)}%
- 最佳日：${bestDay.date}（$${bestDay.pnl.toFixed(2)}）
- 最差日：${worstDay.date}（$${worstDay.pnl.toFixed(2)}）
- 周末资金：$${weeklyEquity.toFixed(2)}

【策略表现】
${Object.entries(strategiesPerformance).map(([strategy, perf]) => 
  `- ${strategy}: ${perf.trades}笔，$${perf.pnl.toFixed(2)}`
).join('\n')}

要求：
1. 5-8句话总结
2. 分析表现好坏的原因
3. 指出需要改进的地方
4. 给出下周建议
5. 中文，专业友好

直接输出文本。`

      const response = await this.openai.chat.completions.create({
        model: 'gpt-3.5-turbo',
        messages: [
          {
            role: 'system',
            content: '你是专业的量化交易分析师。总结周度表现，给出改进建议。'
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.5,
        max_tokens: 500
      });

      const cost = this.estimateCost(response.usage);
      this.stats.totalCost += cost;

      const reportText = response.choices[0].message.content.trim();

      logger.info('✅ AI周报生成完成', { cost: cost.toFixed(4) + ' USD' });

      return {
        startDate,
        endDate,
        summary: reportText,
        data: weeklyData,
        timestamp: Date.now(),
        source: 'ai'
      };

    } catch (error) {
      logger.error('❌ AI周报生成失败', { error: error.message });
      return null;
    }
  }

  // ========== 成本估算 ==========

  estimateCost(usage) {
    // GPT-3.5 Turbo 价格
    const inputTokens = usage.prompt_tokens || 0;
    const outputTokens = usage.completion_tokens || 0;
    
    const inputCost = (inputTokens / 1000) * 0.0005;
    const outputCost = (outputTokens / 1000) * 0.0015;
    
    return inputCost + outputCost;
  }

  // ========== 获取统计 ==========

  getStats() {
    return {
      totalReports: this.stats.totalReports,
      totalCost: this.stats.totalCost.toFixed(4) + ' USD',
      avgCost: this.stats.totalReports > 0
        ? (this.stats.totalCost / this.stats.totalReports).toFixed(4) + ' USD'
        : '0 USD',
      recentReports: this.reportHistory.slice(-7).map(r => ({
        date: r.date,
        summary: r.summary.substring(0, 50) + '...'
      }))
    };
  }

  getTotalCost() {
    return this.stats.totalCost;
  }

  getRecentReports(count = 7) {
    return this.reportHistory.slice(-count).reverse();
  }
}

module.exports = AIDailyReporter;
