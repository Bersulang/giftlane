# 安全说明

## 只从这里下载

Giftlane 的官方版本只在 [Bersulang/giftlane 的 Releases](https://github.com/Bersulang/giftlane/releases) 发布。网盘、群文件、其他网站和其他仓库里的安装包都不是官方版本，我们无法确认里面有没有被加过东西。

下载后可以核对文件有没有被改过。Windows 在 PowerShell 里运行（换成你下载的文件名）：

```powershell
Get-FileHash .\Giftlane-Setup-0.4.0.exe
```

macOS 在终端里运行：

```sh
shasum -a 256 Giftlane-0.4.0-mac-arm64.dmg
```

结果要和 Releases 页面上同名文件旁边的 SHA-256 一致，不区分大小写。不一致就不要打开。

## 官方版本怎么处理银行卡

- 卡号和有效期默认不保存。只有勾选“保存卡号和有效期”后，才会用系统密钥加密存在本机。
- CVV 从不写入磁盘。
- 银行卡信息只填进 Apple 官网的付款页面，不会发给作者或其他服务器。
- 不会通过私信、邮件或群聊向你要卡号、CVV、短信验证码或兑换码。

发现哪个版本不是这样，请按下面的方式报告。

## 报告安全漏洞

请**不要**发公开的 Issue。到仓库的 [Security 页面](https://github.com/Bersulang/giftlane/security/advisories/new) 私密提交，只有维护者能看到。

请写明版本号、操作系统、复现步骤和可能的影响。**不要附上真实的卡号、CVV、验证码、兑换码或订单号。**

项目由个人维护，会尽快查看，但不承诺固定的回复时间。只修复最新版本。

## 发现假冒版本

假冒版本指冒充官方、使用 Giftlane 名称或 Logo 误导用户，或加入了窃取信息代码的版本。

1. **不要运行它**，也不要转发安装包。
2. **向所在平台举报**：
   - GitHub 仓库：打开对方的仓库或主页，使用 “Report repository” 或 “Report abuse”；具体步骤见 [GitHub 的举报说明](https://docs.github.com/en/communities/maintaining-your-safety-on-github/reporting-abuse-or-spam)。
   - 网盘、应用商店、社交平台：使用该平台自己的举报入口，选择假冒或恶意软件。
3. **告诉我们**：发一个 [Issue](https://github.com/Bersulang/giftlane/issues)，写清楚在哪里看到的。涉及恶意代码的细节请改用上面的私密报告。

## 已经在可疑版本里填过银行卡

1. 马上联系发卡银行，冻结或挂失这张卡，并要求换卡。
2. 查看最近的交易，对不认识的扣款提出争议。
3. 卸载该软件并查杀病毒。如果在同一台电脑上登录过重要账户，换一台设备修改密码。
4. 已经造成损失的，保留安装包、下载地址和交易记录，并向警方报案。
