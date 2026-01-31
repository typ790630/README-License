// 數據庫初始化腳本
// 創建必要的表結構（PostgreSQL）
require('dotenv').config();
const { Pool } = require('pg');
const config = require('../config');

const pool = new Pool({
  host: config.database.postgres.host,
  port: config.database.postgres.port,
  database: 'postgres', // 先連接到默認數據庫
  user: config.database.postgres.user,
  password: config.database.postgres.password
});

async function initDatabase() {
  console.log('========================================');
  console.log('🔧 初始化數據庫...');
  console.log('========================================\n');

  try {
    // 1. 創建數據庫（如果不存在）
    console.log('[1/5] 檢查數據庫是否存在...');
    const dbName = config.database.postgres.database;
    
    const checkDB = await pool.query(
      `SELECT 1 FROM pg_database WHERE datname = $1`,
      [dbName]
    );

    if (checkDB.rows.length === 0) {
      console.log(`創建數據庫: ${dbName}`);
      await pool.query(`CREATE DATABASE ${dbName}`);
      console.log('✅ 數據庫創建成功\n');
    } else {
      console.log('✅ 數據庫已存在\n');
    }

    // 切換到目標數據庫
    await pool.end();
    const appPool = new Pool({
      host: config.database.postgres.host,
      port: config.database.postgres.port,
      database: dbName,
      user: config.database.postgres.user,
      password: config.database.postgres.password
    });

    // 2. 創建交易記錄表
    console.log('[2/5] 創建交易記錄表...');
    await appPool.query(`
      CREATE TABLE IF NOT EXISTS trades (
        id SERIAL PRIMARY KEY,
        symbol VARCHAR(20) NOT NULL,
        side VARCHAR(10) NOT NULL,
        type VARCHAR(10) NOT NULL,
        price DECIMAL(20, 8) NOT NULL,
        amount DECIMAL(20, 8) NOT NULL,
        value DECIMAL(20, 8) NOT NULL,
        fee DECIMAL(20, 8) DEFAULT 0,
        pnl DECIMAL(20, 8) DEFAULT 0,
        strategy VARCHAR(50),
        order_id VARCHAR(100),
        status VARCHAR(20),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log('✅ 交易記錄表創建成功\n');

    // 3. 創建淨值歷史表
    console.log('[3/5] 創建淨值歷史表...');
    await appPool.query(`
      CREATE TABLE IF NOT EXISTS equity_history (
        id SERIAL PRIMARY KEY,
        equity DECIMAL(20, 8) NOT NULL,
        balance DECIMAL(20, 8) NOT NULL,
        unrealized_pnl DECIMAL(20, 8) DEFAULT 0,
        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    
    // 創建索引
    await appPool.query(`
      CREATE INDEX IF NOT EXISTS idx_equity_timestamp 
      ON equity_history(timestamp DESC)
    `);
    console.log('✅ 淨值歷史表創建成功\n');

    // 4. 創建策略參數歷史表
    console.log('[4/5] 創建策略參數歷史表...');
    await appPool.query(`
      CREATE TABLE IF NOT EXISTS parameter_history (
        id SERIAL PRIMARY KEY,
        generation INTEGER NOT NULL,
        parameters JSONB NOT NULL,
        performance JSONB,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log('✅ 參數歷史表創建成功\n');

    // 5. 創建系統日誌表
    console.log('[5/5] 創建系統日誌表...');
    await appPool.query(`
      CREATE TABLE IF NOT EXISTS system_logs (
        id SERIAL PRIMARY KEY,
        level VARCHAR(10) NOT NULL,
        category VARCHAR(20) NOT NULL,
        message TEXT NOT NULL,
        meta JSONB,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    
    // 創建索引
    await appPool.query(`
      CREATE INDEX IF NOT EXISTS idx_logs_category 
      ON system_logs(category, created_at DESC)
    `);
    console.log('✅ 系統日誌表創建成功\n');

    console.log('========================================');
    console.log('✅ 數據庫初始化完成');
    console.log('========================================');

    await appPool.end();
    process.exit(0);

  } catch (error) {
    console.error('❌ 數據庫初始化失敗:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

// 如果直接運行此腳本
if (require.main === module) {
  console.log('⚠️  注意：需要先安裝並啟動 PostgreSQL');
  console.log('⚠️  或者跳過此步驟，系統會使用內存存儲\n');
  
  initDatabase();
}

module.exports = { initDatabase };
