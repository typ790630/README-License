function tokenize(input) {
  const s = String(input || '');
  const out = [];
  let i = 0;
  const isSpace = (c) => /\s/.test(c);
  const isDigit = (c) => /[0-9]/.test(c);
  const isIdentStart = (c) => /[a-zA-Z_]/.test(c);
  const isIdent = (c) => /[a-zA-Z0-9_]/.test(c);
  const two = (a, b) => s.slice(i, i + 2) === `${a}${b}`;
  while (i < s.length) {
    const c = s[i];
    if (isSpace(c)) {
      i++;
      continue;
    }
    if (two('&', '&') || two('|', '|') || two('=', '=') || two('!', '=') || two('<', '=') || two('>', '=')) {
      out.push({ type: 'op', value: s.slice(i, i + 2) });
      i += 2;
      continue;
    }
    if ('+-*/()<>!,'.includes(c)) {
      const t = c === '(' || c === ')' ? 'paren' : c === ',' ? 'comma' : 'op';
      out.push({ type: t, value: c });
      i++;
      continue;
    }
    if (isDigit(c) || (c === '.' && isDigit(s[i + 1]))) {
      let j = i + 1;
      while (j < s.length && (isDigit(s[j]) || s[j] === '.')) j++;
      out.push({ type: 'num', value: Number(s.slice(i, j)) });
      i = j;
      continue;
    }
    if (isIdentStart(c)) {
      let j = i + 1;
      while (j < s.length && isIdent(s[j])) j++;
      out.push({ type: 'id', value: s.slice(i, j) });
      i = j;
      continue;
    }
    throw new Error(`invalid char: ${c}`);
  }
  return out;
}

const precedence = {
  'u-': 9,
  'abs': 9,
  'sign': 9,
  '*': 8,
  '/': 8,
  '+': 7,
  '-': 7,
  '<': 6,
  '<=': 6,
  '>': 6,
  '>=': 6,
  '==': 5,
  '!=': 5,
  '&&': 4,
  '||': 3
};

const rightAssoc = { 'u-': true };

const functions = new Set(['zscore', 'sma', 'ema', 'rank', 'clip', 'abs', 'sign']);

function toRpn(tokens) {
  const output = [];
  const stack = [];
  const argCount = [];
  let prev = null;
  for (let idx = 0; idx < tokens.length; idx++) {
    const t = tokens[idx];
    if (t.type === 'num') {
      output.push(t);
      prev = t;
      continue;
    }
    if (t.type === 'id') {
      const next = tokens[idx + 1];
      if (next && next.type === 'paren' && next.value === '(' && functions.has(t.value)) {
        stack.push({ type: 'fn', value: t.value });
        prev = t;
      } else {
        output.push(t);
        prev = t;
      }
      continue;
    }
    if (t.type === 'comma') {
      while (stack.length && !(stack[stack.length - 1].type === 'paren' && stack[stack.length - 1].value === '(')) {
        output.push(stack.pop());
      }
      if (!argCount.length) throw new Error('comma outside function');
      argCount[argCount.length - 1] += 1;
      prev = t;
      continue;
    }
    if (t.type === 'paren') {
      if (t.value === '(') {
        stack.push(t);
        if (prev && prev.type === 'id' && functions.has(prev.value)) {
          argCount.push(1);
        }
        prev = t;
        continue;
      }
      while (stack.length && !(stack[stack.length - 1].type === 'paren' && stack[stack.length - 1].value === '(')) {
        output.push(stack.pop());
      }
      if (!stack.length) throw new Error('mismatched parens');
      stack.pop();
      if (stack.length && stack[stack.length - 1].type === 'fn') {
        const fn = stack.pop();
        const n = argCount.length ? argCount.pop() : 0;
        output.push({ ...fn, argc: n });
      }
      prev = t;
      continue;
    }
    if (t.type === 'op') {
      let op = t.value;
      if (op === '-' && (!prev || (prev.type === 'op' || (prev.type === 'paren' && prev.value === '(') || prev.type === 'comma'))) {
        op = 'u-';
      }
      const p = precedence[op];
      if (p === undefined) throw new Error(`unknown op: ${op}`);
      while (stack.length) {
        const top = stack[stack.length - 1];
        if (top.type === 'fn') break;
        if (top.type === 'paren') break;
        const tp = precedence[top.value];
        if (tp === undefined) break;
        const cond = rightAssoc[op] ? p < tp : p <= tp;
        if (!cond) break;
        output.push(stack.pop());
      }
      stack.push({ type: 'op', value: op });
      prev = t;
      continue;
    }
    throw new Error('invalid token');
  }
  while (stack.length) {
    const t = stack.pop();
    if (t.type === 'paren') throw new Error('mismatched parens');
    output.push(t);
  }
  return output;
}

function bool(x) {
  return !!x && x !== 0;
}

function evalFn(name, args) {
  if (name === 'abs') return Math.abs(Number(args[0]) || 0);
  if (name === 'sign') {
    const v = Number(args[0]) || 0;
    return v > 0 ? 1 : v < 0 ? -1 : 0;
  }
  if (name === 'clip') {
    const x = Number(args[0]) || 0;
    const lo = Number(args[1]) || 0;
    const hi = Number(args[2]) || 0;
    return Math.max(lo, Math.min(hi, x));
  }
  if (name === 'zscore' || name === 'sma' || name === 'ema' || name === 'rank') {
    return Number(args[0]) || 0;
  }
  throw new Error(`unknown fn: ${name}`);
}

function evaluateRpn(rpn, row = {}) {
  const stack = [];
  for (const t of rpn) {
    if (t.type === 'num') {
      stack.push(t.value);
      continue;
    }
    if (t.type === 'id') {
      stack.push(Number(row[t.value]) || 0);
      continue;
    }
    if (t.type === 'op') {
      if (t.value === 'u-') {
        const a = stack.pop();
        stack.push(-(Number(a) || 0));
        continue;
      }
      const b = stack.pop();
      const a = stack.pop();
      const x = Number(a) || 0;
      const y = Number(b) || 0;
      if (t.value === '+') stack.push(x + y);
      else if (t.value === '-') stack.push(x - y);
      else if (t.value === '*') stack.push(x * y);
      else if (t.value === '/') stack.push(y === 0 ? 0 : x / y);
      else if (t.value === '<') stack.push(bool(x < y) ? 1 : 0);
      else if (t.value === '<=') stack.push(bool(x <= y) ? 1 : 0);
      else if (t.value === '>') stack.push(bool(x > y) ? 1 : 0);
      else if (t.value === '>=') stack.push(bool(x >= y) ? 1 : 0);
      else if (t.value === '==') stack.push(bool(x === y) ? 1 : 0);
      else if (t.value === '!=') stack.push(bool(x !== y) ? 1 : 0);
      else if (t.value === '&&') stack.push(bool(bool(x) && bool(y)) ? 1 : 0);
      else if (t.value === '||') stack.push(bool(bool(x) || bool(y)) ? 1 : 0);
      else throw new Error(`unknown op: ${t.value}`);
      continue;
    }
    if (t.type === 'fn') {
      const argc = Number(t.argc) || 0;
      const args = [];
      for (let i = 0; i < argc; i++) args.unshift(stack.pop());
      stack.push(evalFn(t.value, args));
      continue;
    }
    throw new Error('invalid rpn token');
  }
  return Number(stack.pop()) || 0;
}

function compileExpr(expr) {
  const tokens = tokenize(expr);
  const rpn = toRpn(tokens);
  return { expr: String(expr), rpn };
}

module.exports = { compileExpr, evaluateRpn };

