# 华尔街聚合日报

每天自动抓取付费 Discord 服务器「华尔街聚合」里**已置顶频道**过去 24 小时的消息，按五类整理成日报。

> 公开仓库：2026-12-08 由私有改为公开。

## 看哪里
- [summaries.md](summaries.md)：每天的「总结」汇总，最新的在最上面
- [reports/](reports/)：每天的完整日报（`YYYY-MM-DD.md`）
- [data/20261025/channel_review.md](data/20261025/channel_review.md)：首轮频道筛选结果（置顶了哪些、为什么）

## 五类和优先级
宏观/指标 > 数据监控 > 海外交易员 > 中文行情观点 > 中文喊单

## 怎么运行
本地定时任务「【每日】华尔街聚合日报」每晚 20:30 触发（实际约 20:31；Claude App 没开时，下次打开会补跑），每份日报覆盖前一晚到当晚约 24 小时。步骤：

1. 用你的 Chrome（Claude in Chrome）打开 Discord
2. 注入 [daily/harvest.js](daily/harvest.js)：读取「已置顶频道」区，逐个抓取过去 24 小时的消息；清算、持仓、现货异常这类数据频道直接在页面里汇总
3. 按五类读取压缩后的摘要，按 [daily/RUNBOOK.md](daily/RUNBOOK.md) 里的模板写日报到 `reports/`
4. 运行 [daily/build_summaries.js](daily/build_summaries.js) 更新 `summaries.md`，提交并推送到本仓库

定时任务的提示词副本在 [daily/task-prompt.md](daily/task-prompt.md)，实际生效的在 `~/.claude/scheduled-tasks/wallstreet-daily-report/SKILL.md`。

## 运行条件
- Claude App 开着
- Chrome 开着、Discord 已登录、Claude in Chrome 已连接
- 本机 git 能推送到 GitHub（gh 已登录）

## 怎么调整
- **增减关注频道**：直接在 Discord 里置顶或取消置顶，第二天自动生效。新置顶的频道会先归到「未分类」，需要在 `harvest.js` 的 `TYPES` 里补上类别。
- **改日报格式**：改 `daily/RUNBOOK.md` 里的模板。
- **回看更长时间**：手动运行时先执行 `window.__dailyHours = 48`。

## 文件
| 文件 | 作用 |
|---|---|
| `daily/harvest.js` | 页面内抓取和清洗脚本 |
| `daily/RUNBOOK.md` | 每次运行的步骤、规则和日报模板 |
| `daily/build_summaries.js` | 从日报提取总结，生成 `summaries.md` |
| `daily/task-prompt.md` | 定时任务提示词副本 |
| `reports/YYYY-MM-DD.md` | 每日日报 |
| `summaries.md` | 每日总结汇总 |
