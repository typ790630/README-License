// 配置检查和测试脚本
// 用于验证所有环境变量是否正确配置

require('dotenv').config();
const axios = require('axios');
const nodemailer = require('nodemailer');
const ccxt = require('ccxt');

// 颜色输出
const colors = {
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  blue: '\x1b[36m',
  reset: '\x1b[0m'
};

function log(type, message) {
  const icons = {
    success: '✅',
    error: '❌',
    warning: '⚠️',
    info: '📋'
  };
  
  const colorMap = {
    success: colors.green,
    error: colors.red,
    warning: colors.yellow,
    info: colors.blue
  };
  
  console.log(`${colorMap[type]}${icons[type]} ${message}${colors.reset}`);
}

// 测试结果汇总
const results = {
  binance: false,
  openai: false,
  telegram: false,
  email: false
};

async function testBinanceAPI() {
  console.log('\n' + '='.repeat(50));
  console.log('📊 测试币安 API');
  console.log('='.repeat(50));
  
  try {
    const apiKey = process.env.BINANCE_API_KEY;
    const apiSecret = process.env.BINANCE_API_SECRET;
    const isTestnet = process.env.BINANCE_TESTNET === 'true';
    
    if (!apiKey || !apiSecret) {
      log('error', '未配置 BINANCE_API_KEY 或 BINANCE_API_SECRET');
      return false;
    }
    
    log('info', 'API Key: 已配置');
    log('info', `环境: ${isTestnet ? '测试网' : '实盘'}`);
    
    // 创建交易所实例（USDT 永续）
    const exchange = new ccxt.binanceusdm({
      apiKey: apiKey,
      secret: apiSecret,
      enableRateLimit: true,
      options: {
        defaultType: 'future',
        adjustForTimeDifference: true
      }
    });
    
    if (isTestnet) {
      const testnetBase = 'https://testnet.binancefuture.com';
      exchange.urls = {
        logo: exchange.urls.logo,
        api: {
          public: testnetBase + '/fapi/v1',
          private: testnetBase + '/fapi/v1',
          fapiPublic: testnetBase + '/fapi/v1',
          fapiPrivate: testnetBase + '/fapi/v1',
          fapiData: testnetBase + '/fapi/v1',
          fapiPrivateV2: testnetBase + '/fapi/v2',
          fapiPublicV3: testnetBase + '/fapi/v3',
          fapiPrivateV3: testnetBase + '/fapi/v3',
          dapiPublic: testnetBase + '/dapi/v1',
          dapiPrivate: testnetBase + '/dapi/v1',
          sapi: testnetBase + '/sapi/v1',
        },
        test: {
          public: testnetBase + '/fapi/v1',
          private: testnetBase + '/fapi/v1',
        },
        www: 'https://testnet.binancefuture.com',
        doc: exchange.urls.doc,
        api_management: exchange.urls.api_management,
        fees: exchange.urls.fees,
      };
      log('info', '使用测试网 URL');
    }
    
    // 测试1: 获取账户余额
    log('info', '正在测试账户余额...');
    const balance = await exchange.fetchBalance();
    log('success', `账户余额获取成功`);
    console.log(`   USDT 余额: ${balance.USDT?.free || 0} USDT`);
    
    // 测试2: 获取仓位
    log('info', '正在测试仓位获取...');
    const positions = await exchange.fetchPositions();
    log('success', `仓位获取成功，当前持仓: ${positions.length} 个`);
    
    // 测试3: 获取市场价格
    log('info', '正在测试市场价格...');
    const ticker = await exchange.fetchTicker('BTC/USDT');
    log('success', `BTC/USDT 价格: $${ticker.last}`);
    
    results.binance = true;
    log('success', '币安 API 测试通过！');
    return true;
    
  } catch (error) {
    log('error', `币安 API 测试失败: ${error.message}`);
    if (error.message.includes('Invalid API-key')) {
      log('warning', '提示: API Key 或 Secret 错误');
    } else if (error.message.includes('Timestamp')) {
      log('warning', '提示: 系统时间不同步，请校准时间');
    }
    return false;
  }
}

async function testOpenAI() {
  console.log('\n' + '='.repeat(50));
  console.log('🤖 测试 OpenAI API');
  console.log('='.repeat(50));
  
  try {
    const apiKey = process.env.OPENAI_API_KEY;
    
    if (!apiKey) {
      log('error', '未配置 OPENAI_API_KEY');
      return false;
    }
    
    if (!apiKey.startsWith('sk-')) {
      log('error', 'OpenAI API Key 格式错误（应该以 sk- 开头）');
      return false;
    }
    
    log('info', 'API Key: 已配置');
    
    // 测试 API 调用
    log('info', '正在测试 API 连接...');
    
    const response = await axios.post(
      'https://api.openai.com/v1/chat/completions',
      {
        model: 'gpt-3.5-turbo',
        messages: [
          { role: 'user', content: 'Say "API test successful"' }
        ],
        max_tokens: 10
      },
      {
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        timeout: 15000
      }
    );
    
    log('success', `API 响应: ${response.data.choices[0].message.content}`);
    results.openai = true;
    log('success', 'OpenAI API 测试通过！');
    return true;
    
  } catch (error) {
    log('error', `OpenAI API 测试失败: ${error.response?.data?.error?.message || error.message}`);
    if (error.response?.status === 401) {
      log('warning', '提示: API Key 无效或已过期');
    } else if (error.response?.status === 429) {
      log('warning', '提示: 超出配额或速率限制');
    }
    return false;
  }
}

async function testTelegram() {
  console.log('\n' + '='.repeat(50));
  console.log('📱 测试 Telegram 通知');
  console.log('='.repeat(50));
  
  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID;
    
    if (!botToken || !chatId) {
      log('error', '未配置 TELEGRAM_BOT_TOKEN 或 TELEGRAM_CHAT_ID');
      return false;
    }
    
    log('info', 'Bot Token: 已配置');
    log('info', 'Chat ID: 已配置');
    
    // 测试1: 验证 Bot Token
    log('info', '正在验证 Bot Token...');
    const botInfo = await axios.get(
      `https://api.telegram.org/bot${botToken}/getMe`,
      { timeout: 10000 }
    );
    
    if (botInfo.data.ok) {
      log('success', `Bot 名称: @${botInfo.data.result.username}`);
    }
    
    // 测试2: 发送测试消息
    log('info', '正在发送测试消息...');
    const message = `
🧪 <b>AEGIS 配置测试</b>

时间: ${new Date().toLocaleString('zh-CN')}
状态: ✅ Telegram 通知正常

这是一条测试消息，如果你收到了，说明配置成功！
    `.trim();
    
    const sendResult = await axios.post(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        chat_id: chatId,
        text: message,
        parse_mode: 'HTML'
      },
      { timeout: 10000 }
    );
    
    if (sendResult.data.ok) {
      log('success', '测试消息发送成功！请检查你的 Telegram');
      results.telegram = true;
      log('success', 'Telegram 通知测试通过！');
      return true;
    }
    
  } catch (error) {
    log('error', `Telegram 测试失败: ${error.response?.data?.description || error.message}`);
    if (error.response?.data?.error_code === 404) {
      log('warning', '提示: Bot Token 无效');
    } else if (error.response?.data?.error_code === 400) {
      log('warning', '提示: Chat ID 错误或 Bot 未收到 /start 命令');
    }
    return false;
  }
}

async function testEmail() {
  console.log('\n' + '='.repeat(50));
  console.log('📧 测试邮件服务');
  console.log('='.repeat(50));
  
  try {
    const service = process.env.EMAIL_SERVICE;
    const user = process.env.EMAIL_USER;
    const password = process.env.EMAIL_PASSWORD;
    const to = process.env.EMAIL_TO;
    
    if (!service || !user || !password || !to) {
      log('error', '未配置邮件服务（EMAIL_SERVICE, EMAIL_USER, EMAIL_PASSWORD, EMAIL_TO）');
      return false;
    }
    
    log('info', `邮件服务: ${service}`);
    log('info', `发件人: ${user}`);
    log('info', `收件人: ${to}`);
    
    // 创建邮件传输器
    const transporter = nodemailer.createTransport({
      service: service,
      auth: {
        user: user,
        pass: password
      }
    });
    
    // 验证配置
    log('info', '正在验证邮件配置...');
    await transporter.verify();
    log('success', '邮件服务器连接成功');
    
    // 发送测试邮件
    log('info', '正在发送测试邮件...');
    const info = await transporter.sendMail({
      from: `"AEGIS 量化系统" <${user}>`,
      to: to,
      subject: '🧪 AEGIS 配置测试',
      html: `
        <h2>📊 AEGIS 系统配置测试</h2>
        <p>时间: ${new Date().toLocaleString('zh-CN')}</p>
        <p>状态: <strong>✅ 邮件服务正常</strong></p>
        <p>这是一封测试邮件，如果你收到了，说明邮件配置成功！</p>
        <hr>
        <p><em>AEGIS 量化交易系统</em></p>
      `
    });
    
    log('success', `测试邮件已发送: ${info.messageId}`);
    log('success', '请检查收件箱（可能在垃圾邮件中）');
    results.email = true;
    log('success', '邮件服务测试通过！');
    return true;
    
  } catch (error) {
    log('error', `邮件测试失败: ${error.message}`);
    if (error.message.includes('Invalid login')) {
      log('warning', '提示: 邮箱或密码错误（Gmail 需要使用"应用专用密码"）');
    } else if (error.message.includes('self signed certificate')) {
      log('warning', '提示: SSL 证书问题，可能需要更新 Node.js');
    }
    return false;
  }
}

async function runAllTests() {
  console.log('\n');
  console.log('╔════════════════════════════════════════════════╗');
  console.log('║     AEGIS 配置检查和测试脚本 v1.0             ║');
  console.log('╚════════════════════════════════════════════════╝');
  console.log('\n');
  
  // 运行所有测试
  await testBinanceAPI();
  await testOpenAI();
  await testTelegram();
  await testEmail();
  
  // 显示汇总结果
  console.log('\n' + '='.repeat(50));
  console.log('📋 测试结果汇总');
  console.log('='.repeat(50));
  
  console.log(`币安 API:     ${results.binance ? '✅ 通过' : '❌ 失败'}`);
  console.log(`OpenAI API:   ${results.openai ? '✅ 通过' : '❌ 失败'}`);
  console.log(`Telegram:     ${results.telegram ? '✅ 通过' : '❌ 失败'}`);
  console.log(`邮件服务:     ${results.email ? '✅ 通过' : '❌ 失败'}`);
  
  const allPassed = Object.values(results).every(r => r === true);
  
  console.log('\n' + '='.repeat(50));
  if (allPassed) {
    log('success', '所有配置测试通过！可以启动系统了 🎉');
    console.log('\n运行: npm run dev');
  } else {
    log('warning', '部分配置测试失败，请检查上述错误信息');
    console.log('\n修复配置后重新运行: node src/tests/test-config.js');
  }
  console.log('='.repeat(50) + '\n');
}

// 运行测试
runAllTests().catch(error => {
  console.error('测试脚本异常:', error);
  process.exit(1);
});
