const axios = require('axios');

async function main() {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!botToken || !chatId) {
    process.stdout.write('Telegram 未配置，跳过\n');
    return;
  }

  const botInfo = await axios.get(`https://api.telegram.org/bot${botToken}/getMe`, { timeout: 10000 });
  if (!botInfo.data?.ok) {
    process.stderr.write('Bot Token 无效\n');
    process.exitCode = 1;
    return;
  }

  const testMsg = await axios.post(
    `https://api.telegram.org/bot${botToken}/sendMessage`,
    { chat_id: chatId, text: '🧪 AEGIS Telegram 测试消息' },
    { timeout: 10000 }
  );

  if (!testMsg.data?.ok) {
    process.stderr.write('Telegram 消息发送失败\n');
    process.exitCode = 1;
    return;
  }

  process.stdout.write(`Telegram 正常，Bot: @${botInfo.data.result.username}\n`);
}

main().catch((err) => {
  const code = err?.response?.data?.error_code;
  if (code === 400) {
    process.stderr.write('Chat ID 错误或未给 Bot 发送 /start\n');
  } else {
    process.stderr.write(`Telegram 测试失败: ${err.message}\n`);
  }
  process.exitCode = 1;
});

