# ASIN 日记 · 亚马逊本地监控

在运行服务的 Mac 上采集 Amazon 美国站、德国站、日本站、墨西哥站商品的价格、活动、评分、评价与 BSR 排名，并保存截图和历史记录；新品评论记录目前支持美国站和德国站。页面可从本机访问；启用局域网启动方式后，同一 Wi-Fi 内的设备也可访问。数据保存在本机的 `data/`，不需要 Codex 或 Claude 持续运行。

## 文档入口

- [使用说明](使用说明.md)：启动、采集口径、异常处理、新品评论和备份，供日常使用。
- [协作约定](AGENTS.md)：Codex、Claude 等维护者的 Git 检查、并行修改、数据保护和验证规则。
- `CLAUDE.md` 只导入 `AGENTS.md`，两位维护者共用同一套约定。
- [设计与实施记录](docs/superpowers/)：较大功能的设计文档（specs）和实施计划（plans），如多站点价格监控。

## 启动

需要 macOS、Node.js 24 和 Google Chrome。双击 `启动亚马逊监控.command` 在本机运行，或双击 `启动亚马逊监控-局域网.command` 允许同一 Wi-Fi 内访问。启动脚本会在终端显示地址，但不会自动打开网页。两种模式不可同时运行。

代码更新后，正在运行的服务不会自动载入新版：在原 iTerm2 窗口按 Control+C，再运行原启动脚本。浏览器关闭不影响后台采集；终端退出或电脑休眠会中断采集。详细步骤见[使用说明](使用说明.md#启动与访问)。

## 开发

```sh
npm ci
npm run check
npm start
```

`npm run check` 运行测试、TypeScript 检查和前端构建。`npm start` 默认只监听 `127.0.0.1:4317`；局域网启动脚本会另外配置 Wi-Fi 私有地址和访问验证。`server/` 是采集与本地接口，`shared/` 是解析和数据类型（站点差异集中在 `shared/markets.ts`），`src/` 是页面，`tests/` 是自动化测试。

不访问网络的页面解析检查：`node scripts/strikethrough-dom-check.ts`（用本机 Chrome 加载内置的美、德、日、墨页面片段）。站点规则的实测核对：`node scripts/market-check.ts <US|DE|JP|MX> <ASIN>…`，使用临时浏览器配置真实访问商品页并逐项打印结果，不写入 `data/`；德国站、墨西哥站会弹出可见 Chrome 窗口。

`data/` 包含 SQLite 数据库、截图及独立浏览器配置，已被 Git 忽略。请先停止服务再备份或恢复整个目录；不要将它作为代码变更提交。
