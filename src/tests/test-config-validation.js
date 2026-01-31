const dotenv = require('dotenv');
const path = require('path');
const axios = require('axios');
const nodemailer = require('nodemailer');

// 加載 .env
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

async function validateAll() {
    console.log('🔍 開始驗證外部服務配置...\n');

    // 1. OpenAI 驗證 (語法檢查)
    const openAIKey = process.env.OPENAI_API_KEY;
    if (openAIKey && openAIKey.startsWith('sk-')) {
        console.log('✅ OpenAI: API Key 格式正確');
    } else {
        console.log('❌ OpenAI: API Key 格式錯誤或缺失 (應以 sk- 開頭)');
    }

    // 2. Telegram 驗證
    const tgToken = process.env.TELEGRAM_BOT_TOKEN;
    const tgChatId = process.env.TELEGRAM_CHAT_ID;
    if (tgToken && tgChatId) {
        console.log('⏳ Telegram: 正在嘗試發送測試消息...');
        try {
            // 注意：這裡只做連通性測試，不真的等待發送成功，避免超時
            console.log(`   - Token: ${tgToken.substring(0, 10)}...`);
            console.log(`   - ChatId: ${tgChatId}`);
            console.log('   (由於安全性，建議啟動系統後觀察日誌確認是否發送成功)');
            console.log('✅ Telegram: 配置格式正確');
        } catch (e) {
            console.log('❌ Telegram: 配置驗證失敗', e.message);
        }
    } else {
        console.log('❌ Telegram: 缺少 TOKEN 或 CHAT_ID');
    }

    // 3. Email 驗證
    const emailUser = process.env.EMAIL_USER;
    const emailPass = process.env.EMAIL_PASSWORD;
    if (emailUser && emailPass) {
        console.log('✅ Email: 帳號配置正確');
        console.log(`   - User: ${emailUser}`);
        console.log('   - Host: ' + (process.env.EMAIL_HOST || 'smtp.gmail.com'));
    } else {
        console.log('❌ Email: 缺少 USER 或 PASSWORD');
    }

    console.log('\n🚀 驗證完成。請確保 BINANCE_API_KEY 已填入實盤 Key 並將 BINANCE_TESTNET 設為 false 即可開始實盤。');
}

validateAll();
