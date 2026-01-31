const fs = require('fs');
const path = require('path');

class RuntimeSecrets {
  constructor() {
    this.dataDir = path.join(__dirname, '../../../../data');
    this.filePath = path.join(this.dataDir, 'runtime_secrets.json');
    this.binance = { apiKey: null, apiSecret: null, testnet: null };
    this.email = { user: null, password: null, to: null, host: null, port: null };
    this.updatedAt = null;
    this.load();
  }

  static getInstance() {
    if (!RuntimeSecrets.instance) {
      RuntimeSecrets.instance = new RuntimeSecrets();
    }
    return RuntimeSecrets.instance;
  }

  load() {
    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      if (!raw) return;
      const data = JSON.parse(raw);
      if (data && typeof data === 'object') {
        if (data.binance) this.binance = { ...this.binance, ...data.binance };
        if (data.email) this.email = { ...this.email, ...data.email };
        if (data.updatedAt) this.updatedAt = data.updatedAt;
      }
    } catch (e) {
    }
  }

  save() {
    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      const payload = {
        binance: this.binance,
        email: this.email,
        updatedAt: this.updatedAt
      };
      fs.writeFileSync(this.filePath, JSON.stringify(payload, null, 2), 'utf8');
    } catch (e) {
    }
  }

  setBinance({ apiKey, apiSecret, testnet }) {
    if (apiKey !== undefined) this.binance.apiKey = apiKey || null;
    if (apiSecret !== undefined) this.binance.apiSecret = apiSecret || null;
    if (testnet !== undefined) this.binance.testnet = testnet === null ? null : Boolean(testnet);
    this.updatedAt = Date.now();
    this.save();
  }

  getBinance() {
    return { ...this.binance };
  }

  setEmail({ user, password, to, host, port }) {
    if (user !== undefined) this.email.user = user || null;
    if (password !== undefined) this.email.password = password || null;
    if (to !== undefined) this.email.to = to || null;
    if (host !== undefined) this.email.host = host || null;
    if (port !== undefined) this.email.port = port || null;
    this.updatedAt = Date.now();
    this.save();
  }

  getEmail() {
    return { ...this.email };
  }

  getStatus() {
    return {
      binance: {
        hasKey: Boolean(this.binance.apiKey),
        hasSecret: Boolean(this.binance.apiSecret),
        testnet: this.binance.testnet
      },
      email: {
        hasUser: Boolean(this.email.user),
        hasPassword: Boolean(this.email.password),
        hasRecipient: Boolean(this.email.to)
      },
      updatedAt: this.updatedAt
    };
  }
}

module.exports = RuntimeSecrets;
