# JobHello 2.0.0 · 离线验证

[返回首页](../README.md) · [测试源码](../tests/offline-test.cjs) · [安装脚本](../jobhello.user.js)

## 结果

**82 项通过，0 项失败，0 个未匹配的页面请求。** 用户脚本和测试程序均通过 Node 语法检查。测试环境为 Windows、Node.js 24.14.0、Playwright 1.62.1、Chrome 159.0.8154.113。

本次验证针对仓库中的 `jobhello.user.js`，SHA-256 为 `daa326a1c33a2ee71428ea06d36e598065e69d4d34e3db7267fdb50eef3be389`。没有使用真实的求职账号、简历、聊天记录或投递目标。

## 如何复现

请在仓库根目录使用 Node.js 和 Playwright。已有 Playwright 及兼容浏览器时直接运行测试。若缺少依赖，可先在本地安装，安装步骤需要网络。

```sh
npm install --no-save --no-package-lock playwright
npx playwright install chromium
```

```sh
node --check jobhello.user.js
node --check tests/offline-test.cjs
node tests/offline-test.cjs
```

若浏览器未自动找到，可将 `CHROME_BIN` 设为本机 Chromium 系浏览器的可执行文件路径。也可只跑一部分用例。

```sh
node tests/offline-test.cjs multi fullPages drift history failure dedupe interruptedAgain stopBetween legacy
```

测试会建立断网的临时浏览器上下文，禁用 Service Worker。只向保留域名 `offline.invalid` 返回内存中构造的示例职位、会话与合成图形。其他请求全部拒绝并计入失败条件。测试页使用本地模拟的 GM 存储，并为断言临时开放 Shadow DOM。上述替换仅存在于测试文件中。

## 覆盖范围

| 方向 | 代表用例 | 验证内容 |
| --- | --- | --- |
| 连续处理 | `multi`、`imUI`、`jobCard` | 三位招聘者串行执行，顺序为开聊 → 发图 → 图片回执 → 发文字 → 文字回执 → 返回。覆盖普通输入框、富文本和图片确认弹窗 |
| 返回与翻页 | `paginate`、`fullPages`、`browserBack`、`detailFull`、`loadMore`、`scroll` | 同页、跨文档跳转、历史返回、翻页、追加与滚动加载 |
| 过滤与历史 | `filter`、`online`、`detail`、`history`、`drift` | 分隔符、大小写、排除词、在线与活跃度、历史发言、开聊前状态变化 |
| 身份核对 | `other`、`otherJob`、`otherPerson`、`sameCompany`、`stalePanel`、`changeBack` | 公司、岗位或招聘者不一致，上一位详情残留，瞬时换人后恢复，同公司同岗位不同人 |
| 回执 | `failure`、`briefFail`、`wrongPixels`、`unread`、`localOnly`、`stuck`、`wrongText` | 图片不确定时没有文字提交，文字不符时没有完成计数 |
| 去重与中断 | `dedupe`、`daySkip`、`failedDaySkip`、`interruptedAgain`、`stopBetween` | 跨页重复项，时钟前移三天后重载，成功、失败与中断均不重复开聊 |
| 平台和并发限制 | `verify`、`pageLimit`、`dayLimit`、`held`、`quota`、`legacy`、`upstream` | 验证、额度、互斥、存储错误，以及检测到旧版或上游脚本面板时停下 |

另有元数据断言检查名称、版本、安装更新地址、许可及 GM 权限。测试同时确保未触发附件简历按钮，存储中没有测试图片、原始文件名、通用语或收件人明文。

## 面板截图

[README 中的截图](panel.png) 由 `guard` 用例在离线模拟页面上截取。预览使用程序绘制的 DEMO 占位图。默认测试不会写出截图。若需要重现，可在 PowerShell 中运行下列命令，结果会覆盖本地的 `docs/panel.png`。

```powershell
$env:JOBHELLO_SCREENSHOT = '1'
node tests/offline-test.cjs guard
Remove-Item Env:JOBHELLO_SCREENSHOT
```

## 尚未验证的部分

- 未在真实 BOSS 网页、真实账户或脚本管理器沙箱中运行。站点改版、其他语言、浏览器权限和平台自身的自动问候都可能影响结果。模拟用例无法证明生产页面的选择器可用。
- 运行依赖同源、可见且可访问的工作窗口。返回时会核对可识别的城市、搜索条件与重合职位。跨域隔离、独立新标签页、刷新启动页或搜索结果完全改变都可能中断流程。没有断电续发。
- 职位和会话须能提供可核实的招聘者、公司与岗位。显示名称可能重复或发生变化。隐藏、异步加载、删除或虚拟化的消息可能让历史记录不完整。
- 两次开聊至少间隔 4 秒，页面转换等待上限 14 秒，图片与文字各等待最多 16 秒，回执需稳定至少 800 毫秒。网页上的成功标志无法独立证明接收方实际阅读。
- 原生图片按钮须关联兼容的文件输入控件。若出现图片确认弹窗，需核对唯一预览。本人图片气泡须有已加载的 HTTPS 图片及相符的比例。浏览器允许时还会核对缩略像素。若跨域图片不允许读取像素，最终气泡只能依据消息归属、加载结果、比例与明确的状态判断。

发现异常时请先核对原会话，不要清除防重记录来强制补发。
