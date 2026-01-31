// 系统备份脚本
// 在实盘前备份整个系统

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const timestamp = new Date().toISOString().replace(/[:.]/g, '-').split('T')[0];
const backupDir = path.join(process.cwd(), '..', `AEGIS-Backup-${timestamp}`);

console.log('\n╔════════════════════════════════════════════════════════════╗');
console.log('║              AEGIS 系统备份工具                           ║');
console.log('╚════════════════════════════════════════════════════════════╝\n');

console.log(`备份目录: ${backupDir}\n`);

// 需要备份的文件和目录
const itemsToBackup = [
  'src',
  'dashboard',
  'package.json',
  'package-lock.json',
  '.env',
  'config-2000u.js',
  '实盘启动指南.md',
  'TELEGRAM_SETUP.md',
  'CONFIG_CHECK.md',
  '快速操作指南.txt'
];

// 排除的目录
const excludeDirs = ['node_modules', 'logs', '.git'];

function copyRecursive(src, dest) {
  const exists = fs.existsSync(src);
  const stats = exists && fs.statSync(src);
  const isDirectory = exists && stats.isDirectory();
  
  if (isDirectory) {
    // 检查是否是排除目录
    const dirname = path.basename(src);
    if (excludeDirs.includes(dirname)) {
      return;
    }
    
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(dest, { recursive: true });
    }
    
    fs.readdirSync(src).forEach(childItemName => {
      copyRecursive(
        path.join(src, childItemName),
        path.join(dest, childItemName)
      );
    });
  } else {
    fs.copyFileSync(src, dest);
  }
}

try {
  console.log('步骤 1: 创建备份目录...');
  
  if (fs.existsSync(backupDir)) {
    console.log('⚠️  备份目录已存在，将覆盖...');
  }
  
  fs.mkdirSync(backupDir, { recursive: true });
  console.log('✅ 备份目录已创建\n');
  
  console.log('步骤 2: 备份文件...\n');
  
  for (const item of itemsToBackup) {
    const srcPath = path.join(process.cwd(), item);
    const destPath = path.join(backupDir, item);
    
    if (fs.existsSync(srcPath)) {
      console.log(`📦 备份: ${item}`);
      
      const stats = fs.statSync(srcPath);
      if (stats.isDirectory()) {
        copyRecursive(srcPath, destPath);
      } else {
        const destDir = path.dirname(destPath);
        if (!fs.existsSync(destDir)) {
          fs.mkdirSync(destDir, { recursive: true });
        }
        fs.copyFileSync(srcPath, destPath);
      }
      
      console.log(`   ✅ 完成\n`);
    } else {
      console.log(`   ⚠️  跳过（不存在）: ${item}\n`);
    }
  }
  
  console.log('步骤 3: 创建备份信息文件...\n');
  
  const backupInfo = {
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    environment: process.env.BINANCE_TESTNET === 'true' ? '测试网' : '实盘',
    files: itemsToBackup.filter(item => fs.existsSync(path.join(process.cwd(), item))),
    notes: '实盘前备份 - 2000 USDT'
  };
  
  fs.writeFileSync(
    path.join(backupDir, 'BACKUP_INFO.json'),
    JSON.stringify(backupInfo, null, 2)
  );
  
  fs.writeFileSync(
    path.join(backupDir, 'README.txt'),
    `
╔════════════════════════════════════════════════════════════╗
║              AEGIS 系统备份                               ║
╚════════════════════════════════════════════════════════════╝

备份时间: ${backupInfo.timestamp}
备份版本: ${backupInfo.version}
交易环境: ${backupInfo.environment}

备份内容:
${backupInfo.files.map(f => `  - ${f}`).join('\n')}

恢复方法:
1. 停止当前运行的系统
2. 将此备份目录的内容复制回原目录
3. 运行 npm install 重新安装依赖
4. 检查 .env 配置
5. 启动系统

注意事项:
- 备份不包含 node_modules（请重新安装）
- 备份不包含 logs 目录
- 备份包含 .env 配置文件

═══════════════════════════════════════════════════════════

AEGIS 量化系统 v1.0
  `.trim()
  );
  
  console.log('✅ 备份信息文件已创建\n');
  
  console.log('━'.repeat(60));
  console.log('  备份完成！');
  console.log('━'.repeat(60));
  console.log(`\n备份位置: ${backupDir}`);
  console.log(`备份时间: ${new Date().toLocaleString('zh-CN')}`);
  console.log(`备份大小: ${getDirectorySize(backupDir)} MB\n`);
  
  console.log('✅ 系统已成功备份！\n');
  console.log('建议: 将备份目录复制到其他位置（U盘、云盘）作为二次备份\n');
  
} catch (error) {
  console.error('\n❌ 备份失败:', error.message);
  process.exit(1);
}

function getDirectorySize(dirPath) {
  let totalSize = 0;
  
  function calcSize(itemPath) {
    const stats = fs.statSync(itemPath);
    
    if (stats.isFile()) {
      totalSize += stats.size;
    } else if (stats.isDirectory()) {
      fs.readdirSync(itemPath).forEach(item => {
        calcSize(path.join(itemPath, item));
      });
    }
  }
  
  calcSize(dirPath);
  return (totalSize / 1024 / 1024).toFixed(2);
}
