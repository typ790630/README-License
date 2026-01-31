function main() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    process.stdout.write('OpenAI 未配置，跳过\n');
    return;
  }
  if (typeof apiKey !== 'string' || !apiKey.startsWith('sk-')) {
    process.stderr.write('OpenAI API Key 格式错误\n');
    process.exitCode = 1;
    return;
  }

  const OpenAI = require('openai');
  const client = new OpenAI({ apiKey });
  if (!client) {
    process.stderr.write('OpenAI 客户端初始化失败\n');
    process.exitCode = 1;
    return;
  }

  process.stdout.write('OpenAI 客户端初始化成功（未发起网络请求）\n');
}

main();

