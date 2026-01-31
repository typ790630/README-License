# 🔧 修复 SSH 连接问题

问题：`Permission denied (publickey)`

---

## 🔍 问题原因

```
Warning: Identity file C:\Users\wangping\Desktop\服務器密鑰\radrs-tokyo.pem not accessible
```

**原因**：密钥文件路径不存在或不正确

---

## ✅ 解决方法

### 步骤 1：查找密钥文件

在 PowerShell 中执行：

```powershell
# 方法 1：搜索整个桌面
Get-ChildItem -Path "C:\Users\wangping\Desktop" -Recurse -Filter "*.pem" -ErrorAction SilentlyContinue | Select-Object FullName

# 方法 2：搜索常见位置
Get-ChildItem -Path "C:\Users\wangping" -Recurse -Filter "*tokyo*.pem" -ErrorAction SilentlyContinue | Select-Object FullName

# 方法 3：搜索所有 .pem 文件
Get-ChildItem -Path "C:\Users\wangping" -Recurse -Filter "*.pem" -ErrorAction SilentlyContinue | Select-Object FullName, LastWriteTime
```

### 步骤 2：找到文件后

假设找到密钥在：`C:\Users\wangping\.ssh\radrs-tokyo.pem`

**测试连接**：
```powershell
ssh -i "C:\Users\wangping\.ssh\radrs-tokyo.pem" ubuntu@57.180.58.2 "echo 'Connected!'"
```

如果成功显示 `Connected!`，说明路径正确。

### 步骤 3：更新所有脚本

**需要修改的文件**：
1. `check-why-no-orders.ps1`
2. `快速部署-暴跌狙擊修復.ps1`
3. `快速部署-暴跌狙擊修復.bat`

**修改方法**：

#### 文件 1：`check-why-no-orders.ps1`
```powershell
# 找到这一行（第3行左右）：
$serverKey = "C:\Users\wangping\Desktop\服務器密鑰\radrs-tokyo.pem"

# 改为正确路径：
$serverKey = "C:\Users\wangping\.ssh\radrs-tokyo.pem"  # 改成你找到的路径
```

#### 文件 2：`快速部署-暴跌狙擊修復.ps1`
```powershell
# 找到这一行（第5行左右）：
$serverKey = "C:\Users\wangping\Desktop\服務器密鑰\radrs-tokyo.pem"

# 改为正确路径：
$serverKey = "C:\Users\wangping\.ssh\radrs-tokyo.pem"  # 改成你找到的路径
```

#### 文件 3：`快速部署-暴跌狙擊修復.bat`
```batch
# 找到这一行（第9行左右）：
set SERVER_KEY=C:\Users\wangping\Desktop\服務器密鑰\radrs-tokyo.pem

# 改为正确路径：
set SERVER_KEY=C:\Users\wangping\.ssh\radrs-tokyo.pem
```

### 步骤 4：重新测试

```powershell
cd "c:\Users\wangping\Desktop\策略终极版"
.\check-why-no-orders.ps1
```

应该能正常连接了！

---

## 🆘 如果还是找不到密钥文件

### 方法 1：从服务器提供商下载

1. 登录到 AWS/阿里云/腾讯云控制台
2. 找到你的 EC2/ECS 实例
3. 查看密钥对，重新下载

### 方法 2：创建新密钥对

如果原密钥丢失，需要：
1. 在云服务器控制台创建新密钥对
2. 将新公钥添加到服务器的 `~/.ssh/authorized_keys`

### 方法 3：使用密码登录（临时）

如果服务器允许密码登录：
```powershell
ssh ubuntu@57.180.58.2
# 输入密码
```

然后在服务器上设置新密钥。

---

## 📞 需要帮助？

把搜索结果发给我，我帮你确认哪个是正确的密钥文件。

执行这个命令并把结果发给我：
```powershell
Get-ChildItem -Path "C:\Users\wangping" -Recurse -Filter "*.pem" -ErrorAction SilentlyContinue | Select-Object FullName, Length, LastWriteTime | Format-Table -AutoSize
```
