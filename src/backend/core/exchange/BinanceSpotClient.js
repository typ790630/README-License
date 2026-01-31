const ccxt = require('ccxt');
const config = require('../../../config');
const logger = require('../../../utils/logger').exchange;
const RuntimeSecrets = require('../runtime/RuntimeSecrets');

class BinanceSpotClient {
  constructor() {
    this.exchange = null;
    this.isConnected = false;
    this._initPromise = null;
    this.runtime = { apiKey: null, apiSecret: null, testnet: null };
    this.attributionDB = null;
  }

  static getInstance() {
    if (!BinanceSpotClient.instance) {
      BinanceSpotClient.instance = new BinanceSpotClient();
    }
    return BinanceSpotClient.instance;
  }

  setAttributionDB(db) {
    this.attributionDB = db || null;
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

  buildClientOrderId(strategy, symbol) {
    const s = String(strategy || 'unknown').replace(/[^a-zA-Z0-9:_-]/g, '').slice(0, 12) || 'unknown';
    const sym = String(symbol || '').replace(/[^A-Z0-9]/g, '').slice(0, 8);
    const t = Date.now().toString(36);
    const r = Math.random().toString(36).slice(2, 6);
    const raw = `st_${s}_${sym}_${t}_${r}`;
    return raw.slice(0, 32);
  }

  isTestnet() {
    return this.getEffectiveCredentials().testnet;
  }

  async init() {
    if (this.isConnected) return true;
    if (this._initPromise) return this._initPromise;
    this._initPromise = (async () => {
      try {
        const { apiKey, apiSecret, testnet } = this.getEffectiveCredentials();
        const exchangeConfig = {
          apiKey,
          secret: apiSecret,
          enableRateLimit: true,
          timeout: parseInt(process.env.BINANCE_HTTP_TIMEOUT) || 20000,
          options: {
            defaultType: 'spot',
            adjustForTimeDifference: true
          }
        };
        this.exchange = new ccxt.binance(exchangeConfig);
        if (testnet) {
          const testnetBase = 'https://testnet.binance.vision';
          this.exchange.urls = {
            api: {
              public: testnetBase + '/api',
              private: testnetBase + '/api'
            },
            www: testnetBase
          };
          logger.warn('⚠️  Spot 使用测试网模式');
        }
        await this.exchange.loadMarkets().catch(() => {});
        this.isConnected = true;
        return true;
      } catch (error) {
        logger.error('Spot 初始化失败', { error: error.message });
        throw error;
      } finally {
        this._initPromise = null;
      }
    })();
    return this._initPromise;
  }

  async getBalance() {
    try {
      if (this.isTestnet()) {
        return {
          total: 5000,
          free: 4800,
          used: 200,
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
      logger.error('Spot 获取余额失败', { error: error.message });
      throw error;
    }
  }

  async getAssetBalance(asset) {
    await this.init();
    const key = String(asset || '').trim().toUpperCase();
    if (!key) return 0;
    if (this.isTestnet()) return 0;
    const balance = await this.exchange.fetchBalance();
    const row = balance[key] || {};
    const total = Number(row.total ?? 0);
    const free = Number(row.free ?? 0);
    const used = Number(row.used ?? 0);
    if (Number.isFinite(total) && total > 0) return total;
    const derived = free + used;
    return Number.isFinite(derived) ? derived : 0;
  }

  async getTicker(symbol) {
    await this.init();
    if (this.isTestnet()) {
      return { symbol, last: 1, timestamp: Date.now() };
    }
    return await this.exchange.fetchTicker(symbol);
  }

  async getPrice(symbol) {
    const ticker = await this.getTicker(symbol);
    return Number(ticker?.last) || 0;
  }

  amountToPrecision(symbol, amount) {
    if (!this.exchange || !this.exchange.markets) return amount;
    return this.exchange.amountToPrecision(symbol, amount);
  }

  async createMarketOrder(symbol, side, amount, params = {}) {
    await this.init();
    const safeAmount = this.amountToPrecision(symbol, Number(amount));
    if (!params?.skipMinNotionalCheck) {
      const price = await this.getPrice(symbol);
      if (safeAmount * price < config.risk.minOrderSize) {
        throw new Error(`訂單金額小於最小值 ${config.risk.minOrderSize} USDT`);
      }
    }
    const { skipMinNotionalCheck, strategy, clientOrderId, ...safeParams } = params || {};
    const cid = clientOrderId || (strategy ? this.buildClientOrderId(strategy, symbol) : null);
    if (cid) safeParams.newClientOrderId = cid;
    const order = await this.exchange.createOrder(symbol, 'market', side, safeAmount, undefined, safeParams);
    if (strategy && this.attributionDB && typeof this.attributionDB.recordOrder === 'function') {
      this.attributionDB.recordOrder({ orderId: order.id, clientOrderId: cid, strategy, symbol, side, venue: 'spot', timestamp: Date.now() });
      if (typeof this.attributionDB.save === 'function') this.attributionDB.save().catch(() => {});
    }
    return order;
  }

  async close() {
    this.isConnected = false;
  }
}

module.exports = BinanceSpotClient;
