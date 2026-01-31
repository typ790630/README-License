// Telegram Bot Notifier - Telegram 通知系统
// 用于发送关键事件通知到 Telegram
const axios = require('axios');
const config = require('../../../config');
const logger = require('../../../utils/logger').system;
const { formatBeijingTime } = require('../../../utils/timezone');

class TelegramNotifier {
  constructor() {
    // 从环境变量或配置读取
    this.botToken = process.env.TELEGRAM_BOT_TOKEN || '';
    this.chatId = process.env.TELEGRAM_CHAT_ID || '';
    this.enabled = !!(this.botToken && this.chatId);
    this.displayName = process.env.TELEGRAM_DISPLAY_NAME || '波段杀手';
    this.messagePrefix = process.env.TELEGRAM_MESSAGE_PREFIX || '';
    
    // 通知配置
    this.config = {
      // 风控通知
      riskControl: {
        careLevel: true,        // Care Level 变化
        drawdown: true,         // 回撤警告
        exposure: true,         // 暴露过高
        panicButton: true       // Panic Button 触发
      },
      
      // 交易通知
      trading: {
        largeProfit: true,      // 大额盈利
        largeLoss: true,        // 大额亏损
        position: true,         // 开平仓（开启，因为现在单量少，方便监控）
        threshold: 10           // 通知阈值（从100降到10U，让小额盈利也通知）
      },
      
      // 系统通知
      system: {
        startup: true,          // 启动
        shutdown: true,         // 关闭
        error: true,            // 错误
        evolution: true,        // 进化完成
        maintenance: false      // 维护任务（关闭，太频繁）
      }
    };
    
    // 通知历史（防止重复）
    this.notificationHistory = new Map();
    this.dedupWindow = 300000; // 5分钟内相同消息不重复发送
    
    if (this.enabled) {
      logger.info('✅ Telegram 通知已启用');
      this.sendMessage(`🦅 ${this.displayName} 已啟動\n\n系統正在運行中...`);
    } else {
      logger.warn('⚠️ Telegram 通知未配置（需要 BOT_TOKEN 和 CHAT_ID）');
    }
  }

  title(text) {
    const base = String(text || '').replace(/AEGIS/g, this.displayName);
    const p = String(this.messagePrefix || '').trim();
    if (!p) return base;
    if (base.startsWith(p)) return base;
    return `${p} ${base}`.trim();
  }

  // ========== 核心发送功能 ==========

  async sendMessage(message, options = {}) {
    if (!this.enabled) {
      logger.debug('Telegram未启用，跳过发送');
      return false;
    }

    try {
      const finalMessage = this.title(String(message || ''));
      // 检查是否重复
      if (this.isDuplicate(finalMessage)) {
        logger.debug('重复消息，跳过发送');
        return false;
      }

      const url = `https://api.telegram.org/bot${this.botToken}/sendMessage`;
      
      const payload = {
        chat_id: this.chatId,
        text: finalMessage,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...options
      };

      const response = await axios.post(url, payload, {
        timeout: 10000,
        proxy: false // 🔧 强制禁用代理，防止环境变量干扰
      });

      if (response.data.ok) {
        logger.info('✅ Telegram消息发送成功');
        this.recordNotification(finalMessage);
        return true;
      } else {
        logger.error('Telegram消息发送失败', {
          error_code: response.data.error_code,
          description: response.data.description
        });
        return false;
      }

    } catch (error) {
      // 增强错误日志
      const errorInfo = {
        message: error.message,
        code: error.code
      };
      
      if (error.response) {
        errorInfo.status = error.response.status;
        errorInfo.data = error.response.data;
      }
      
      logger.error('Telegram发送异常', errorInfo);
      return false;
    }
  }

  // ========== 风控通知 ==========

  async notifyCareLevelChange(oldLevel, newLevel, stats) {
    if (!this.config.riskControl.careLevel) return;

    const emoji = {
      'GREEN': '🟢',
      'YELLOW': '🟡',
      'ORANGE': '🟠',
      'RED': '🔴'
    };

    const message = `
🛡️ <b>風控等級變化</b>

${emoji[oldLevel]} ${oldLevel} → ${emoji[newLevel]} ${newLevel}

📊 當前狀態：
• 回撤: ${(stats.currentDrawdown * 100).toFixed(2)}%
• 總暴露: ${stats.exposure.gross.toFixed(2)} USDT
• 淨暴露: ${stats.exposure.net.toFixed(2)} USDT

${newLevel === 'RED' ? '⚠️ <b>系統已進入緊急狀態！</b>' : ''}
${newLevel === 'ORANGE' ? '⚠️ 請注意風險控制' : ''}
    `.trim();

    await this.sendMessage(message);
  }

  async notifyDrawdownWarning(drawdown, threshold) {
    if (!this.config.riskControl.drawdown) return;

    const message = `
⚠️ <b>回撤警告</b>

當前回撤: ${(drawdown * 100).toFixed(2)}%
警戒線: ${(threshold * 100).toFixed(2)}%

請檢查持倉並考慮降低風險！
    `.trim();

    await this.sendMessage(message);
  }

  async notifyPanicButton(trigger) {
    if (!this.config.riskControl.panicButton) return;

    const message = `
🚨 <b>PANIC BUTTON 已觸發！</b>

觸發方式: ${trigger === 'manual' ? '手動' : '自動'}
時間: ${formatBeijingTime('YYYY/M/D HH:mm:ss')}

⏸️ 系統已停止所有交易
📊 正在平倉所有持倉...
    `.trim();

    await this.sendMessage(message);
  }

  // ========== 交易通知 ==========

  async notifyLargeProfit(symbol, amount, percent) {
    if (!this.config.trading.largeProfit) return;
    if (Math.abs(amount) < this.config.trading.threshold) return;

    const message = `
💰 <b>大額盈利</b>

幣種: ${symbol}
盈利: +${amount.toFixed(2)} USDT
漲幅: +${(percent * 100).toFixed(2)}%

🎉 恭喜！
    `.trim();

    await this.sendMessage(message);
  }

  async notifyLargeLoss(symbol, amount, percent) {
    if (!this.config.trading.largeLoss) return;
    if (Math.abs(amount) < this.config.trading.threshold) return;

    const message = `
📉 <b>大額虧損</b>

幣種: ${symbol}
虧損: ${amount.toFixed(2)} USDT
跌幅: ${(percent * 100).toFixed(2)}%

⚠️ 請關注風險！
    `.trim();

    await this.sendMessage(message);
  }

  async notifyTrade(trade) {
    if (!this.config.trading.position) return;

    const action = trade.side === 'buy' ? '開多' : trade.side === 'sell' ? '開空' : '平倉';
    const emoji = trade.side === 'buy' ? '📈' : trade.side === 'sell' ? '📉' : '💼';

    const message = `
${emoji} <b>${action}</b>

幣種: ${trade.symbol}
數量: ${trade.amount}
價格: ${trade.price}
策略: ${trade.strategy || 'N/A'}
    `.trim();

    await this.sendMessage(message);
  }

  // ========== 系统通知 ==========

  async notifySystemStartup() {
    if (!this.config.system.startup) return;

    const message = `
🦅 <b>AEGIS 量化系統已啟動</b>

時間: ${formatBeijingTime('YYYY/M/D HH:mm:ss')}
環境: ${config.binance.testnet ? '測試網' : '實盤'}
自動交易: ${config.system.autoTradingEnabled ? '✅ 啟用' : '❌ 禁用'}

系統運行中...
    `.trim();

    await this.sendMessage(message);
  }

  async notifySystemShutdown(reason = '正常關閉') {
    if (!this.config.system.shutdown) return;

    const message = `
🛑 <b>AEGIS 系統已關閉</b>

時間: ${formatBeijingTime('YYYY/M/D HH:mm:ss')}
原因: ${reason}

系統已安全退出。
    `.trim();

    await this.sendMessage(message);
  }

  async notifySystemError(error, context = '') {
    if (!this.config.system.error) return;

    const message = `
❌ <b>系統錯誤</b>

${context ? `位置: ${context}\n` : ''}錯誤: ${error.message}

請檢查日誌並處理問題！
    `.trim();

    await this.sendMessage(message);
  }

  async notifyEvolution(generation, oldParams, newParams, reason) {
    if (!this.config.system.evolution) return;

    const message = `
🔄 <b>系統進化完成</b>

世代: 第 ${generation} 代
原因: ${reason}

參數已優化，系統性能預期提升！
    `.trim();

    await this.sendMessage(message);
  }

  // ========== 每日報告 ==========

  async sendDailyReport(report) {
    const message = `
📊 <b>AEGIS 每日報告</b>
${formatBeijingTime('YYYY年M月D日')}

💰 <b>賬戶狀態</b>
• 淨值: ${report.equity.toFixed(2)} USDT
• 今日盈虧: ${report.dailyPnl >= 0 ? '+' : ''}${report.dailyPnl.toFixed(2)} USDT
• 未實現盈虧: ${report.unrealizedPnl >= 0 ? '+' : ''}${report.unrealizedPnl.toFixed(2)} USDT

📈 <b>交易統計</b>
• 總交易: ${report.totalTrades}
• 勝率: ${(report.winRate * 100).toFixed(2)}%
• 今日交易: ${report.todayTrades}

🛡️ <b>風控狀態</b>
• Care Level: ${report.careLevel}
• 回撤: ${(report.drawdown * 100).toFixed(2)}%
• 倉位: ${(report.positionRatio * 100).toFixed(2)}%

🔄 <b>策略狀態</b>
• 趨勢狙擊: ${report.strategies.sniper ? '🟢' : '⚪'}
• 網格套利: ${report.strategies.grid ? '🟢' : '⚪'}
• 資金費套利: ${report.strategies.funding ? '🟢' : '⚪'}
• 波動率套利: ${report.strategies.volatility ? '🟢' : '⚪'}
    `.trim();

    await this.sendMessage(message);
  }

  // ========== 工具方法 ==========

  isDuplicate(message) {
    const hash = this.hashMessage(message);
    const lastTime = this.notificationHistory.get(hash);
    
    if (lastTime && (Date.now() - lastTime) < this.dedupWindow) {
      return true;
    }
    
    return false;
  }

  recordNotification(message) {
    const hash = this.hashMessage(message);
    this.notificationHistory.set(hash, Date.now());
    
    // 清理过期记录
    if (this.notificationHistory.size > 100) {
      const now = Date.now();
      for (const [key, time] of this.notificationHistory.entries()) {
        if (now - time > this.dedupWindow) {
          this.notificationHistory.delete(key);
        }
      }
    }
  }

  hashMessage(message) {
    // 简单hash
    return message.split('\n')[0]; // 使用第一行作为hash
  }

  // ========== 配置管理 ==========

  enableNotification(category, type) {
    if (this.config[category]) {
      this.config[category][type] = true;
    }
  }

  disableNotification(category, type) {
    if (this.config[category]) {
      this.config[category][type] = false;
    }
  }

  getConfig() {
    return {
      enabled: this.enabled,
      config: this.config,
      chatId: this.chatId ? '已配置' : '未配置',
      botToken: this.botToken ? '已配置' : '未配置'
    };
  }
}

module.exports = TelegramNotifier;
