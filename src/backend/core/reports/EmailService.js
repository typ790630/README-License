// 邮件服务 - 发送报告
const nodemailer = require('nodemailer');
const config = require('../../../config');
const logger = require('../../../utils/logger').system;
const RuntimeSecrets = require('../runtime/RuntimeSecrets');

class EmailService {
  constructor() {
    this.transporter = null;
    this.init();
  }

  // 初始化邮件服务
  init() {
    try {
      const runtimeEmail = RuntimeSecrets.getInstance().getEmail();
      const runtimeConfigured = Boolean(runtimeEmail.user && runtimeEmail.password);
      const configEnabled = Boolean(config.email && config.email.enabled);
      if (!configEnabled && !runtimeConfigured) {
        logger.warn('⚠️  邮件服务未启用');
        return;
      }

      // 檢查 nodemailer 是否正確加載
      if (!nodemailer || typeof nodemailer.createTransport !== 'function') {
        logger.error('❌ nodemailer 模組加載失敗');
        return;
      }

      const host = runtimeEmail.host || config.email.host;
      const port = runtimeEmail.port || config.email.port;
      const user = runtimeEmail.user || config.email.user;
      const pass = runtimeEmail.password || config.email.password;
      const secure = config.email.secure === true || port === 465;

      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: { user, pass }
      });

      logger.info('✅ 邮件服务初始化成功');
    } catch (error) {
      logger.error('❌ 邮件服务初始化失败', { error: error.message });
    }
  }

  // 发送邮件
  async sendEmail(to, subject, htmlContent) {
    try {
      if (!this.transporter) {
        this.init();
        if (!this.transporter) {
          logger.warn('邮件服务未初始化，跳过发送');
          return false;
        }
      }

      const runtimeEmail = RuntimeSecrets.getInstance().getEmail();
      const fromUser = runtimeEmail.user || config.email.user;
      const mailOptions = {
        from: `"AEGIS 量化系统" <${fromUser}>`,
        to: to,
        subject: subject,
        html: htmlContent
      };

      const info = await this.transporter.sendMail(mailOptions);
      
      logger.info('✅ 邮件发送成功', {
        to,
        subject,
        messageId: info.messageId
      });

      return true;
    } catch (error) {
      logger.error('❌ 邮件发送失败', {
        to,
        subject,
        error: error.message
      });
      return false;
    }
  }

  // 发送日报
  async sendDailyReport(reportHTML) {
    const subject = `📊 AEGIS 日报 - ${new Date().toLocaleDateString('zh-CN')}`;
    const runtimeEmail = RuntimeSecrets.getInstance().getEmail();
    const to = runtimeEmail.to || config.email.recipient;
    return await this.sendEmail(to, subject, reportHTML);
  }

  // 发送周报
  async sendWeeklyReport(reportHTML) {
    const subject = `📈 AEGIS 周报 - ${new Date().toLocaleDateString('zh-CN')}`;
    const runtimeEmail = RuntimeSecrets.getInstance().getEmail();
    const to = runtimeEmail.to || config.email.recipient;
    return await this.sendEmail(to, subject, reportHTML);
  }

  // 发送月报
  async sendMonthlyReport(reportHTML) {
    const subject = `📊 AEGIS 月报 - ${new Date().toLocaleDateString('zh-CN')}`;
    const runtimeEmail = RuntimeSecrets.getInstance().getEmail();
    const to = runtimeEmail.to || config.email.recipient;
    return await this.sendEmail(to, subject, reportHTML);
  }

  // 发送告警邮件
  async sendAlert(title, message, level = 'warning') {
    const emoji = level === 'error' ? '🔴' : '⚠️';
    const subject = `${emoji} AEGIS 告警 - ${title}`;
    
    const htmlContent = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    body { font-family: Arial, sans-serif; background: #f5f5f5; padding: 20px; }
    .container { max-width: 600px; margin: 0 auto; background: #fff; padding: 30px; border-radius: 10px; }
    .alert { background: ${level === 'error' ? '#ffebee' : '#fff3e0'}; padding: 20px; border-left: 4px solid ${level === 'error' ? '#f44336' : '#ff9800'}; }
    h1 { color: ${level === 'error' ? '#f44336' : '#ff9800'}; }
  </style>
</head>
<body>
  <div class="container">
    <h1>${emoji} ${title}</h1>
    <div class="alert">
      <p>${message}</p>
      <p><small>时间：${new Date().toLocaleString('zh-CN')}</small></p>
    </div>
  </div>
</body>
</html>
    `;

    const runtimeEmail = RuntimeSecrets.getInstance().getEmail();
    const to = runtimeEmail.to || config.email.recipient;
    return await this.sendEmail(to, subject, htmlContent);
  }
}

module.exports = EmailService;
