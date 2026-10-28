// 从 reports/YYYY-MM-DD.md 提取「总结」章节，重新生成根目录的 summaries.md（最新在前）
// 用法：node daily/build_summaries.js
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const dir = path.join(root, 'reports');
const files = fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort().reverse();

const out = ['# 华尔街聚合每日总结', '', '每次生成日报后自动从日报里提取「总结」章节，最新的在最上面。完整内容见各日期的日报。', ''];
for (const f of files) {
  const text = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n');
  const title = (text.match(/^# .*｜(.+)$/m) || [])[1] || f.slice(0, 10);
  const meta = (text.match(/^> (统计窗口.*)$/m) || [])[1];
  const summary = (text.match(/^## 总结\n([\s\S]*?)(?=\n## |(?![\s\S]))/m) || [])[1];
  out.push(`## ${title}`, '');
  if (meta) out.push(`> ${meta}`, '');
  out.push(summary ? summary.trim() : '（这份日报没有「总结」章节）', '', `[完整日报](reports/${f})`, '');
}

fs.writeFileSync(path.join(root, 'summaries.md'), out.join('\n'));
console.log(`summaries.md 已更新：${files.length} 天`);
