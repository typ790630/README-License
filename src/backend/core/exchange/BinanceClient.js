// Binance 交易所客戶端 - 真實 API 連接
const ccxt = require('ccxt');
const WebSocket = require('ws');
const config = require('../../../config');
const logger = require('../../../utils/logger').exchange;
const RuntimeSecrets = require('../runtime/RuntimeSecrets');
const { OfflineBinanceUSDM } = require('./OfflineExchanges');
const { ReplayBinanceUSDM, loadReplayFeed } = require('./ReplayExchanges');

class BinanceClient {
  constructor() {
    this.exchange = null;
    this.ws = null;
    this.isConnected = false;
    this.attributionDB = null;
    this.priceCache = new Map();
    this.subscribers = new Map();
    this._initPromise = null;
    this.runtime = {
      apiKey: null,
      apiSecret: null,
      testnet: null
    };
  }

  setRuntimeCredentials({ apiKey, apiSecret, testnet }) {
    this.runtime.apiKey = apiKey || null;
    this.runtime.apiSecret = apiSecret || null;
    this.runtime.testnet = testnet === undefined || testnet === null ? null : Boolean(testnet);
    this.isConnected = false;
    this.exchange = null;
  }

  getEffectiveCredentials() {
    const secrets = RuntimeSecrets.getInstance().getBinance();
    const apiKey = this.runtime.apiKey || secrets.apiKey || config.binance.apiKey;
    const apiSecret = this.runtime.apiSecret || secrets.apiSecret || config.binance.apiSecret;
    const testnet = this.runtime.testnet !== null && this.runtime.testnet !== undefined
      ? this.runtime.testnet
      : (secrets.testnet !== null && secrets.testnet !== undefined ? secrets.testnet : config.binance.testnet);
    return { apiKey, apiSecret, testnet: Boolean(testnet) };
  }

  isTestnet() {
    return this.getEffectiveCredentials().testnet;
  }

  setAttributionDB(db) {
    this.attributionDB = db || null;
  }

  buildClientOrderId(strategy, symbol) {
    const s = String(strategy || 'unknown').replace(/[^a-zA-Z0-9:_-]/g, '').slice(0, 12) || 'unknown';
    const sym = String(symbol || '').replace(/[^A-Z0-9]/g, '').slice(0, 8);
    const t = Date.now().toString(36);
    const r = Math.random().toString(36).slice(2, 6);
    const raw = `st_${s}_${sym}_${t}_${r}`;
    return raw.slice(0, 32);
  }

  resolveSymbol(symbol) {
    const s = String(symbol || '').trim();
    if (!s) return s;
    const markets = this.exchange?.markets || null;
    if (!markets) return s;
    if (!s.includes(':') && s.includes('/')) {
      const [base, quote] = s.split('/');
      const q = quote || 'USDT';
      const candidate = `${base}/${q}:${q}`;
      if (markets[candidate]) return candidate;
    }
    if (markets[s]) return s;
    return s;
  }

  // 初始化交易所連接
  async init() {
    if (this.isConnected) return true;
    if (this._initPromise) return this._initPromise;

    this._initPromise = (async () => {
      try {
      logger.info('正在初始化 Binance 連接...');
      const { apiKey, apiSecret, testnet } = this.getEffectiveCredentials();

      if (process.env.BINANCE_REPLAY === 'true') {
        const feedPath = process.env.BINANCE_REPLAY_FEED;
        const feed = loadReplayFeed(feedPath);
        this.exchange = new ReplayBinanceUSDM(feed);
        await this.exchange.loadMarkets();
        this.isConnected = true;
        logger.warn('⚠️  使用回放模式（Binance公共数据回放）');
        return true;
      }

      if (process.env.BINANCE_OFFLINE === 'true') {
        this.exchange = new OfflineBinanceUSDM();
        await this.exchange.loadMarkets();
        this.isConnected = true;
        logger.warn('⚠️  使用离线模式（不连接Binance）');
        return true;
      }
      
      const exchangeConfig = {
        apiKey,
        secret: apiSecret,
        enableRateLimit: true,
        timeout: parseInt(process.env.BINANCE_HTTP_TIMEOUT) || 20000,
        options: {
          defaultType: 'future',
          adjustForTimeDifference: true
        }
      };

      this.exchange = new ccxt.binanceusdm(exchangeConfig);

      // 如果是測試網，完全覆蓋所有 URL
      if (testnet) {
        const testnetBase = 'https://testnet.binancefuture.com';
        this.exchange.urls = {
          logo: this.exchange.urls.logo,
          api: {
            public: testnetBase + '/fapi/v1',
            private: testnetBase + '/fapi/v1',
            fapiPublic: testnetBase + '/fapi/v1',
            fapiPrivate: testnetBase + '/fapi/v1',
            fapiData: testnetBase + '/fapi/v1',
            fapiPrivateV2: testnetBase + '/fapi/v2',
            dapiPublic: testnetBase + '/dapi/v1',
            dapiPrivate: testnetBase + '/dapi/v1',
            sapi: testnetBase + '/sapi/v1',
          },
          test: {
            public: testnetBase + '/fapi/v1',
            private: testnetBase + '/fapi/v1',
          },
          www: 'https://testnet.binancefuture.com',
          doc: this.exchange.urls.doc,
          api_management: this.exchange.urls.api_management,
          fees: this.exchange.urls.fees,
        };
        logger.warn('⚠️  使用測試網模式（模擬數據）');
      } else {
        logger.warn('🔴 實盤模式 - 真實資金運行');
      }

      await this.exchange.loadMarkets().catch((e) => {
        logger.warn('⚠️  加載 markets 失敗，精度可能不準', { error: e.message.substring(0, 100) });
      });

      await this.testConnectionWithRetry();
      
      this.isConnected = true;
      logger.info('✅ Binance 連接成功');
      
      return true;
      } catch (error) {
      logger.error('❌ Binance 初始化失敗', { error: error.message });
      throw error;
      } finally {
        this._initPromise = null;
      }
    })();

    return this._initPromise;
  }

  // 測試連接
  async testConnection() {
    try {
      // 直接嘗試獲取 BTC/USDT 價格來測試連接（不需要 API Key）
      try {
        const ticker = await this.exchange.fetchTicker('BTC/USDT');
        logger.info('連接測試成功', { btcPrice: ticker.last });
      } catch (tickerError) {
        logger.warn('獲取行情失敗，嘗試服務器時間', { error: tickerError.message });
        // 如果行情失敗，嘗試獲取服務器時間
        await this.exchange.fetchTime();
        logger.info('連接測試成功（通過時間API）');
      }
      
      // 嘗試獲取餘額（需要 API Key，可能失敗）
      try {
        const balance = await this.exchange.fetchBalance();
        logger.info('✅ 餘額查詢成功', {
          totalUSDT: balance.USDT?.total || 0,
          freeUSDT: balance.USDT?.free || 0
        });
      } catch (balanceError) {
        logger.warn('⚠️  餘額查詢失敗（可能是權限問題），但連接正常', { 
          error: balanceError.message.substring(0, 100) 
        });
      }
      
      return true;
    } catch (error) {
      logger.error('❌ 連接測試失敗', { error: error.message });
      throw error;
    }
  }

  async testConnectionWithRetry() {
    const maxRetries = parseInt(process.env.BINANCE_CONNECT_RETRIES) || 3;
    const baseDelayMs = parseInt(process.env.BINANCE_CONNECT_RETRY_DELAY) || 2000;

    let lastError = null;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        await this.testConnection();
        return true;
      } catch (error) {
        lastError = error;
        logger.warn('连接测试失败，准备重试', { attempt, maxRetries, error: error.message });
        const delay = baseDelayMs * attempt;
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }

    throw lastError || new Error('Binance connection failed');
  }

  // ========== 賬戶相關 ==========

  // 獲取賬戶餘額
  async getBalance() {
    try {
      // 測試網模式：返回模擬數據
      if (this.isTestnet()) {
        logger.info('測試網模式：使用模擬餘額數據');
        return {
          total: 10000.00,
          free: 9500.00,
          used: 500.00,
          timestamp: Date.now()
        };
      }
      
      const balance = await this.exchange.fetchBalance();
      return {
        total: balance.USDT?.total || 0,
        free: balance.USDT?.free || 0,
        used: balance.USDT?.used || 0,
        timestamp: Date.now()
      };
    } catch (error) {
      logger.error('獲取餘額失敗', { error: error.message });
      throw error;
    }
  }

  // 獲取持倉信息
  async getPositions(symbol = null) {
    try {
      // 測試網模式：返回空持倉（或模擬數據）
      if (this.isTestnet()) {
        logger.info('測試網模式：使用模擬持倉數據');
        return []; // 暫時返回空持倉
      }
      
      const positions = await this.exchange.fetchPositions(symbol ? [symbol] : undefined);
      return positions
        .filter(p => parseFloat(p.contracts) !== 0)
        .map(p => ({
          symbol: p.symbol,
          side: p.side, // 'long' or 'short'
          contracts: parseFloat(p.contracts),
          notional: parseFloat(p.notional),
          entryPrice: parseFloat(p.entryPrice),
          markPrice: parseFloat(p.markPrice),
          liquidationPrice: parseFloat(p.liquidationPrice),
          unrealizedPnl: parseFloat(p.unrealizedPnl),
          percentage: parseFloat(p.percentage),
          leverage: parseFloat(p.leverage),
          timestamp: Date.now()
        }));
    } catch (error) {
      logger.error('獲取持倉失敗', { error: error.message });
      throw error;
    }
  }

  // 獲取賬戶權益（淨值）
  async getEquity() {
    try {
      const balance = await this.getBalance();
      const positions = await this.getPositions();
      
      const unrealizedPnl = positions.reduce((sum, p) => sum + p.unrealizedPnl, 0);
      const equity = balance.total + unrealizedPnl;
      
      return {
        equity,
        balance: balance.total,
        unrealizedPnl,
        positions: positions.length,
        timestamp: Date.now()
      };
    } catch (error) {
      logger.error('獲取權益失敗', { error: error.message });
      throw error;
    }
  }

  // 🆕 設置杠杆倍数
  async setLeverage(symbol, leverage) {
    try {
      logger.info('設置杠杆', { symbol, leverage });
      
      // 測試網模式：跳過杠杆設置
      if (this.isTestnet()) {
        logger.info('[測試網] 跳過杠杆設置');
        return { leverage, symbol };
      }

      // 检查杠杆范围（1-125倍，但我们限制在1-5倍）
      const maxAllowed = config.riskManagement?.maxLeverage || config.risk?.maxLeverage || 5;
      const safeLeverage = Math.min(Math.max(1, leverage), maxAllowed);
      
      if (safeLeverage !== leverage) {
        logger.warn('杠杆已调整到安全范围', { 
          requested: leverage, 
          actual: safeLeverage,
          maxAllowed: maxAllowed 
        });
      }

      // 使用 CCXT 设置杠杆
      const result = await this.exchange.setLeverage(safeLeverage, symbol);
      
      logger.info('✅ 杠杆設置成功', { 
        symbol, 
        leverage: safeLeverage,
        result 
      });
      
      return { leverage: safeLeverage, symbol, result };
    } catch (error) {
      logger.error('❌ 設置杠杆失敗', { 
        symbol, 
        leverage, 
        error: error.message 
      });
      // 杠杆设置失败不应中断交易，继续使用当前杠杆
      logger.warn('继续使用当前杠杆设置');
      return { leverage, symbol, error: error.message };
    }
  }

  // ========== 交易相關 ==========

  // 市價單
  async marketOrder(symbol, side, amount, params = {}) {
    try {
      const marketSymbol = this.resolveSymbol(symbol);
      const safeAmount = this.amountToPrecision(marketSymbol, Number(amount));
      // Pre-Trade 檢查
      if (!params?.skipMinNotionalCheck) {
        if (safeAmount * await this.getPrice(marketSymbol) < config.risk.minOrderSize) {
          throw new Error(`訂單金額小於最小值 ${config.risk.minOrderSize} USDT`);
        }
      }

      const { skipMinNotionalCheck, strategy, clientOrderId, ...safeParams } = params || {};
      const cid = clientOrderId || (strategy ? this.buildClientOrderId(strategy, symbol) : null);
      if (cid) safeParams.newClientOrderId = cid;

      logger.info('準備下市價單', { symbol: marketSymbol, side, amount: safeAmount });
      
      const order = await this.exchange.createMarketOrder(marketSymbol, side, safeAmount, safeParams);
      if (strategy && this.attributionDB && typeof this.attributionDB.recordOrder === 'function') {
        this.attributionDB.recordOrder({ orderId: order.id, clientOrderId: cid, strategy, symbol: marketSymbol, side, venue: 'futures', timestamp: Date.now() });
        if (typeof this.attributionDB.save === 'function') this.attributionDB.save().catch(() => {});
      }
      
      logger.info('✅ 市價單成功', {
        orderId: order.id,
        symbol: order.symbol,
        side: order.side,
        amount: order.amount,
        price: order.average
      });
      
      return order;
    } catch (error) {
      logger.error('❌ 市價單失敗', {
        symbol,
        side,
        amount,
        error: error.message
      });
      throw error;
    }
  }

  // 限價單
  async limitOrder(symbol, side, amount, price, params = {}) {
    try {
      const marketSymbol = this.resolveSymbol(symbol);
      const safeAmount = this.amountToPrecision(marketSymbol, Number(amount));
      const safePrice = this.priceToPrecision(marketSymbol, Number(price));
      const { strategy, clientOrderId, ...safeParams } = params || {};
      const cid = clientOrderId || (strategy ? this.buildClientOrderId(strategy, symbol) : null);
      if (cid) safeParams.newClientOrderId = cid;

      logger.info('準備下限價單', { symbol: marketSymbol, side, amount: safeAmount, price: safePrice });
      
      const order = await this.exchange.createLimitOrder(marketSymbol, side, safeAmount, safePrice, safeParams);
      if (strategy && this.attributionDB && typeof this.attributionDB.recordOrder === 'function') {
        this.attributionDB.recordOrder({ orderId: order.id, clientOrderId: cid, strategy, symbol: marketSymbol, side, venue: 'futures', timestamp: Date.now() });
        if (typeof this.attributionDB.save === 'function') this.attributionDB.save().catch(() => {});
      }
      
      logger.info('✅ 限價單成功', {
        orderId: order.id,
        symbol: order.symbol,
        side: order.side,
        amount: order.amount,
        price: order.price
      });
      
      return order;
    } catch (error) {
      logger.error('❌ 限價單失敗', {
        symbol,
        side,
        amount,
        price,
        error: error.message
      });
      throw error;
    }
  }

  // 取消訂單
  async cancelOrder(orderId, symbol) {
    try {
      const result = await this.exchange.cancelOrder(orderId, symbol);
      logger.info('訂單已取消', { orderId, symbol });
      return result;
    } catch (error) {
      logger.error('取消訂單失敗', { orderId, symbol, error: error.message });
      throw error;
    }
  }

  // 平倉（市價）
  async closePosition(symbol) {
    try {
      const positions = await this.getPositions(symbol);
      if (positions.length === 0) {
        logger.warn('沒有持倉需要平倉', { symbol });
        return null;
      }

      const position = positions[0];
      const closeSide = position.side === 'long' ? 'sell' : 'buy';
      
      logger.warn('🔴 執行平倉', {
        symbol,
        side: position.side,
        amount: Math.abs(position.contracts)
      });
      
      return await this.marketOrder(symbol, closeSide, Math.abs(position.contracts), { reduceOnly: true, skipMinNotionalCheck: true });
    } catch (error) {
      logger.error('❌ 平倉失敗', { symbol, error: error.message });
      throw error;
    }
  }

  // 全部平倉（緊急）
  async closeAllPositions() {
    try {
      logger.warn('🚨 執行全部平倉（緊急）');
      
      const positions = await this.getPositions();
      const results = [];
      
      for (const position of positions) {
        try {
          const result = await this.closePosition(position.symbol);
          results.push(result);
        } catch (error) {
          logger.error('平倉失敗', {
            symbol: position.symbol,
            error: error.message
          });
        }
      }
      
      logger.warn('✅ 全部平倉完成', { closedPositions: results.length });
      return results;
    } catch (error) {
      logger.error('❌ 全部平倉失敗', { error: error.message });
      throw error;
    }
  }

  // ========== 行情相關 ==========

  // 獲取當前價格
  async getPrice(symbol) {
    try {
      const marketSymbol = this.resolveSymbol(symbol);
      // 測試網模式：返回模擬價格
      if (this.isTestnet() && process.env.BINANCE_REPLAY !== 'true') {
        const mockPrices = {
          'BTC/USDT': 95234.50,
          'ETH/USDT': 3456.78,
          'BNB/USDT': 612.34
        };
        const key = String(marketSymbol).split(':')[0];
        const price = mockPrices[key] || 100.00;
        this.priceCache.set(marketSymbol, { price, timestamp: Date.now() });
        return price;
      }
      
      const ticker = await this.exchange.fetchTicker(marketSymbol);
      this.priceCache.set(marketSymbol, {
        price: ticker.last,
        timestamp: Date.now()
      });
      return ticker.last;
    } catch (error) {
      // 如果失敗，嘗試從緩存獲取
      const cached = this.priceCache.get(this.resolveSymbol(symbol));
      if (cached && Date.now() - cached.timestamp < 5000) {
        return cached.price;
      }
      throw error;
    }
  }

  async getTicker(symbol) {
    try {
      if (this.isTestnet() && process.env.BINANCE_REPLAY !== 'true') {
        const last = await this.getPrice(symbol);
        return {
          symbol,
          last,
          bid: last,
          ask: last,
          baseVolume: 0,
          quoteVolume: 0,
          timestamp: Date.now()
        };
      }

      const marketSymbol = this.resolveSymbol(symbol);
      const ticker = await this.exchange.fetchTicker(marketSymbol);
      return {
        symbol: ticker.symbol || marketSymbol || symbol,
        last: Number(ticker.last) || 0,
        bid: Number(ticker.bid) || 0,
        ask: Number(ticker.ask) || 0,
        baseVolume: Number(ticker.baseVolume) || 0,
        quoteVolume: Number(ticker.quoteVolume) || 0,
        timestamp: ticker.timestamp || Date.now()
      };
    } catch (error) {
      logger.error('獲取Ticker失敗', { symbol, error: error.message });
      throw error;
    }
  }

  async getOrderBook(symbol, limit = 20) {
    if (!this.exchange || typeof this.exchange.fetchOrderBook !== 'function') {
      throw new Error('futures orderbook not supported');
    }
    if (this.isTestnet() && process.env.BINANCE_REPLAY !== 'true') {
      const t = await this.getTicker(symbol);
      const mid = Number(t.last) || 0;
      const bid = Number(t.bid) || mid;
      const ask = Number(t.ask) || mid;
      return {
        symbol,
        bids: [[bid, 999999]],
        asks: [[ask, 999999]],
        timestamp: Date.now()
      };
    }
    const marketSymbol = this.resolveSymbol(symbol);
    const ob = await this.exchange.fetchOrderBook(marketSymbol, limit);
    return {
      symbol: marketSymbol || symbol,
      bids: Array.isArray(ob.bids) ? ob.bids : [],
      asks: Array.isArray(ob.asks) ? ob.asks : [],
      timestamp: ob.timestamp || Date.now()
    };
  }

  // 獲取 K 線數據
  async getKlines(symbol, timeframe = '1h', limit = 100) {
    try {
      // 測試網模式：生成模擬K線數據
      if (this.isTestnet() && process.env.BINANCE_REPLAY !== 'true') {
        logger.info('測試網模式：使用模擬K線數據');
        const now = Date.now();
        const hour = 3600000;
        const mockKlines = [];
        
        for (let i = limit; i > 0; i--) {
          const basePrice = 95000 + Math.sin(i / 10) * 2000;
          mockKlines.push({
            timestamp: now - (i * hour),
            open: basePrice + Math.random() * 100,
            high: basePrice + Math.random() * 200,
            low: basePrice - Math.random() * 200,
            close: basePrice + Math.random() * 100,
            volume: 1000 + Math.random() * 500
          });
        }
        
        return mockKlines;
      }
      
      const marketSymbol = this.resolveSymbol(symbol);
      const ohlcv = await this.exchange.fetchOHLCV(marketSymbol, timeframe, undefined, limit);
      return ohlcv.map(([timestamp, open, high, low, close, volume]) => ({
        timestamp,
        open,
        high,
        low,
        close,
        volume
      }));
    } catch (error) {
      logger.error('獲取 K 線失敗', { symbol, timeframe, error: error.message });
      throw error;
    }
  }

  // 獲取資金費率
  async getFundingRate(symbol) {
    try {
      // 測試網模式：返回模擬資金費率
      if (this.isTestnet() && process.env.BINANCE_REPLAY !== 'true') {
        logger.info('測試網模式：使用模擬資金費率');
        return {
          rate: 0.0001, // 0.01% 模擬費率
          nextFundingTime: Date.now() + 8 * 3600000, // 8小時後
          symbol,
          timestamp: Date.now()
        };
      }
      
      const marketSymbol = this.resolveSymbol(symbol);
      const fundingRate = await this.exchange.fetchFundingRate(marketSymbol);
      return {
        rate: parseFloat(fundingRate.fundingRate),
        nextFundingTime: fundingRate.fundingTimestamp,
        symbol: marketSymbol || symbol,
        timestamp: Date.now()
      };
    } catch (error) {
      logger.error('獲取資金費率失敗', { symbol, error: error.message });
      throw error;
    }
  }

  async getIncomeHistory(symbol = null, startTime = null, limit = 100) {
    await this.init();
    if (this.isTestnet()) return [];
    if (typeof this.exchange?.fetchIncomeHistory !== 'function') return [];
    const params = {};
    if (startTime) params.startTime = startTime;
    if (limit) params.limit = limit;
    const marketSymbol = symbol || undefined;
    const rows = await this.exchange.fetchIncomeHistory(marketSymbol, startTime || undefined, limit || undefined, params);
    return (rows || []).map(r => ({
      symbol: r.symbol || marketSymbol || null,
      incomeType: r.type || r.info?.incomeType || r.info?.incomeType || r.info?.type || 'UNKNOWN',
      income: Number(r.amount ?? r.info?.income ?? 0),
      time: Number(r.timestamp ?? r.info?.time ?? Date.now()),
      info: r.info
    }));
  }

  async getMyTradesHistory(symbol, startTime = null, limit = 1000) {
    await this.init();
    if (this.isTestnet()) return [];
    if (typeof this.exchange?.fetchMyTrades !== 'function') return [];
    const since = startTime || undefined;
    const rows = await this.exchange.fetchMyTrades(symbol, since, limit, {});
    return (rows || []).map(t => ({
      id: String(t.id || t.info?.id || t.info?.tradeId || ''),
      orderId: String(t.order || t.info?.orderId || ''),
      symbol: t.symbol || symbol || null,
      side: t.side || null,
      fee: t.fee ? Number(t.fee.cost || 0) : Number(t.info?.commission || 0),
      cost: Number(t.cost || t.info?.quoteQty || 0),
      timestamp: Number(t.timestamp || t.info?.time || Date.now()),
      info: t.info
    }));
  }

  // ========== WebSocket 實時行情 ==========

  subscribePrice(symbol, callback) {
    const wsUrl = this.isTestnet()
      ? `wss://stream.binancefuture.com/ws/${symbol.toLowerCase().replace('/', '')}@trade`
      : `wss://fstream.binance.com/ws/${symbol.toLowerCase().replace('/', '')}@trade`;

    const ws = new WebSocket(wsUrl);

    ws.on('open', () => {
      logger.info('WebSocket 價格訂閱成功', { symbol });
    });

    ws.on('message', (data) => {
      try {
        const trade = JSON.parse(data);
        const price = parseFloat(trade.p);
        this.priceCache.set(symbol, { price, timestamp: Date.now() });
        callback(price);
      } catch (error) {
        logger.error('WebSocket 數據解析失敗', { error: error.message });
      }
    });

    ws.on('error', (error) => {
      logger.error('WebSocket 錯誤', { symbol, error: error.message });
    });

    ws.on('close', () => {
      logger.warn('WebSocket 連接關閉', { symbol });
    });

    this.subscribers.set(symbol, ws);
    return ws;
  }

  // ========== 訂單管理 ==========

  // 獲取當前挂單
  async getOpenOrders(symbol = null) {
    try {
      logger.debug('獲取當前挂單', { symbol });
      
      // 測試網模式：返回空數組
      if (this.isTestnet()) {
        logger.info('[測試網] 返回模擬挂單數據');
        return [];
      }

      // 真實交易
      const orders = await this.exchange.fetchOpenOrders(symbol || undefined);
      
      const formattedOrders = orders.map(order => ({
        id: order.id,
        symbol: order.symbol,
        price: parseFloat(order.price),
        amount: parseFloat(order.amount),
        side: order.side,
        type: order.type,
        status: order.status,
        timestamp: order.timestamp
      }));

      logger.info('獲取挂單成功', {
        symbol,
        count: formattedOrders.length
      });

      return formattedOrders;
    } catch (error) {
      logger.error('獲取挂單失敗', {
        symbol,
        error: error.message
      });
      return [];
    }
  }

  // 撤銷訂單
  async cancelOrder(orderId, symbol) {
    try {
      logger.info('撤銷訂單', { orderId, symbol });

      // 測試網模式：模擬撤銷
      if (this.isTestnet()) {
        logger.info('[測試網] 模擬撤銷訂單', { orderId });
        return { success: true, orderId };
      }

      // 真實交易
      const result = await this.exchange.cancelOrder(orderId, symbol);
      
      logger.info('✅ 撤銷訂單成功', {
        orderId: result.id,
        symbol: result.symbol,
        status: result.status
      });

      return {
        success: true,
        orderId: result.id,
        symbol: result.symbol
      };
    } catch (error) {
      logger.error('❌ 撤銷訂單失敗', {
        orderId,
        symbol,
        error: error.message
      });
      throw error;
    }
  }

  // 批量撤銷訂單
  async cancelAllOrders(symbol) {
    try {
      logger.warn('批量撤銷所有訂單', { symbol });

      // 測試網模式
      if (this.isTestnet()) {
        logger.info('[測試網] 模擬批量撤銷');
        return { success: true, count: 0 };
      }

      // 真實交易
      const result = await this.exchange.cancelAllOrders(symbol);
      
      logger.info('✅ 批量撤銷成功', {
        symbol,
        cancelled: result.length || 0
      });

      return {
        success: true,
        count: result.length || 0
      };
    } catch (error) {
      logger.error('❌ 批量撤銷失敗', {
        symbol,
        error: error.message
      });
      throw error;
    }
  }

  // ========== 精度處理（v2.0.11/v2.0.16 關鍵修復）==========
  
  /**
   * 🔧 v2.0.16 - 緊急修復：格式化價格到交易所要求的精度
   * 防止 Binance 拒絕訂單（FILTER_FAILURE / INVALID_PRICE）
   */
  priceToPrecision(symbol, price) {
    try {
      const marketSymbol = this.resolveSymbol(symbol);
      // 優先使用 CCXT 的精度方法
      if (this.exchange && typeof this.exchange.priceToPrecision === 'function') {
        return parseFloat(this.exchange.priceToPrecision(marketSymbol, price));
      }
      
      // 後備方案：從 markets 獲取精度信息
      if (this.exchange && this.exchange.markets && this.exchange.markets[marketSymbol]) {
        const market = this.exchange.markets[marketSymbol];
        const precision = market.precision?.price;
        
        if (precision !== undefined) {
          // 如果precision是小數位數
          if (Number.isInteger(precision)) {
            return parseFloat(price.toFixed(precision));
          }
          // 如果precision是最小變動單位
          return parseFloat((Math.floor(price / precision) * precision).toFixed(8));
        }
      }
      
      // 最後兜底：保留4位小數（大多數幣種適用）
      logger.warn('⚠️  無法獲取精度信息，使用默認精度', { symbol: marketSymbol, price });
      return parseFloat(price.toFixed(4));
      
    } catch (error) {
      logger.error('❌ 價格精度處理失敗', { symbol, price, error: error.message });
      return parseFloat(price.toFixed(4));
    }
  }

  /**
   * 🔧 v2.0.16 - 緊急修復：格式化數量到交易所要求的精度
   * 防止 Binance 拒絕訂單（FILTER_FAILURE / INVALID_QUANTITY）
   */
  amountToPrecision(symbol, amount) {
    try {
      const marketSymbol = this.resolveSymbol(symbol);
      // 優先使用 CCXT 的精度方法
      if (this.exchange && typeof this.exchange.amountToPrecision === 'function') {
        return parseFloat(this.exchange.amountToPrecision(marketSymbol, amount));
      }
      
      // 後備方案：從 markets 獲取精度信息
      if (this.exchange && this.exchange.markets && this.exchange.markets[marketSymbol]) {
        const market = this.exchange.markets[marketSymbol];
        const precision = market.precision?.amount;
        
        if (precision !== undefined) {
          // 如果precision是小數位數
          if (Number.isInteger(precision)) {
            return parseFloat(amount.toFixed(precision));
          }
          // 如果precision是最小變動單位
          return parseFloat((Math.floor(amount / precision) * precision).toFixed(8));
        }
      }
      
      // 最後兜底：保留3位小數
      logger.warn('⚠️  無法獲取數量精度，使用默認精度', { symbol: marketSymbol, amount });
      return parseFloat(amount.toFixed(3));
      
    } catch (error) {
      logger.error('❌ 數量精度處理失敗', { symbol, amount, error: error.message });
      return parseFloat(amount.toFixed(3));
    }
  }

  async transferFuturesToSpotUSDT(amount) {
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) throw new Error('invalid amount');
    if (this.isTestnet()) {
      logger.info('[测试网] 模拟合约->现货划转', { asset: 'USDT', amount: amt });
      return { simulated: true };
    }
    const params = { asset: 'USDT', amount: String(amt), type: 2 };
    if (typeof this.exchange?.sapiPostFuturesTransfer === 'function') {
      return await this.exchange.sapiPostFuturesTransfer(params);
    }
    if (typeof this.exchange?.request === 'function') {
      return await this.exchange.request('futures/transfer', 'sapi', 'POST', params);
    }
    throw new Error('transfer api not supported by exchange');
  }

  async transferSpotToFuturesUSDT(amount) {
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) throw new Error('invalid amount');
    if (this.isTestnet()) {
      logger.info('[测试网] 模拟现货->合约划转', { asset: 'USDT', amount: amt });
      return { simulated: true };
    }
    const params = { asset: 'USDT', amount: String(amt), type: 1 };
    if (typeof this.exchange?.sapiPostFuturesTransfer === 'function') {
      return await this.exchange.sapiPostFuturesTransfer(params);
    }
    if (typeof this.exchange?.request === 'function') {
      return await this.exchange.request('futures/transfer', 'sapi', 'POST', params);
    }
    throw new Error('transfer api not supported by exchange');
  }

  async transferSpotToFundingUSDT(amount) {
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) throw new Error('invalid amount');
    if (this.isTestnet()) {
      logger.info('[测试网] 模拟现货->资金账户划转', { asset: 'USDT', amount: amt });
      return { simulated: true };
    }
    const params = { type: 'MAIN_FUNDING', asset: 'USDT', amount: String(amt) };
    if (typeof this.exchange?.sapiPostAssetTransfer === 'function') {
      return await this.exchange.sapiPostAssetTransfer(params);
    }
    if (typeof this.exchange?.request === 'function') {
      return await this.exchange.request('asset/transfer', 'sapi', 'POST', params);
    }
    throw new Error('transfer api not supported by exchange');
  }

  async isolateProfitToFundingUSDT(amount) {
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) throw new Error('invalid amount');
    await this.transferFuturesToSpotUSDT(amt);
    await this.transferSpotToFundingUSDT(amt);
    return { ok: true, amount: amt };
  }

  // 關閉連接
  async close() {
    logger.info('正在關閉 Binance 連接...');
    
    // 關閉所有 WebSocket
    for (const [symbol, ws] of this.subscribers.entries()) {
      ws.close();
      logger.info('WebSocket 已關閉', { symbol });
    }
    
    this.isConnected = false;
    logger.info('✅ Binance 連接已關閉');
  }
}

// 單例模式
let instance = null;

module.exports = {
  getInstance: () => {
    if (!instance) {
      instance = new BinanceClient();
    }
    return instance;
  }
};
