const path = require('path');
const { execFile } = require('child_process');

function execNode(args) {
  return new Promise((resolve, reject) => {
    const node = process.execPath;
    execFile(node, args, { cwd: process.cwd(), timeout: 20 * 60 * 1000 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function isLocalRequest(req) {
  const ip = String(req.ip || req.connection?.remoteAddress || '');
  return ip.includes('127.0.0.1') || ip === '::1' || ip.includes('::ffff:127.0.0.1');
}

function registerResearchRoutes(app) {
  app.post('/api/research/run', async (req, res) => {
    try {
      if (!isLocalRequest(req)) return res.status(403).json({ ok: false, error: 'local only' });
      const adminKey = process.env.ADMIN_API_KEY;
      if (adminKey) {
        const k = req.headers['x-api-key'];
        if (String(k || '') !== String(adminKey)) return res.status(403).json({ ok: false, error: 'forbidden' });
      }
      const symbols = String(req.body?.symbols || 'BTCUSDT,ETHUSDT');
      const timeframe = String(req.body?.timeframe || '1m');
      const days = String(req.body?.days || '7');
      const script = path.join(process.cwd(), 'src', 'research', 'run_research.js');
      const r = await execNode([script, '--symbols', symbols, '--timeframe', timeframe, '--days', days]);
      res.json({ ok: true, stdout: r.stdout, stderr: r.stderr });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });
}

module.exports = { registerResearchRoutes };

