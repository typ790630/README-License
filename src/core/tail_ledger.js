const fs = require('fs');
const path = require('path');
const { beijingDateString } = require('./event_ledger');

function filePathToday() {
  return path.join(process.cwd(), 'data', 'ledger', `${beijingDateString()}.jsonl`);
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function main() {
  const fp = filePathToday();
  let pos = 0;
  while (true) {
    try {
      if (!fs.existsSync(fp)) {
        await sleep(500);
        continue;
      }
      const stat = fs.statSync(fp);
      if (stat.size < pos) pos = 0;
      if (stat.size > pos) {
        const fd = fs.openSync(fp, 'r');
        const buf = Buffer.alloc(stat.size - pos);
        fs.readSync(fd, buf, 0, buf.length, pos);
        fs.closeSync(fd);
        pos = stat.size;
        const text = buf.toString('utf8');
        for (const line of text.split(/\r?\n/).filter(Boolean)) console.log(line);
      }
    } catch (e) {
      console.error('tail error:', e.message);
    }
    await sleep(500);
  }
}

main();

