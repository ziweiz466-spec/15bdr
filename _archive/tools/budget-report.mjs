#!/usr/bin/env node
/**
 * 预算观测脚本：只读解析 DSH Desktop 的用量文件，输出按日/按月汇总。
 *
 * 用法：
 *   node tools/budget-report.mjs [用量文件路径] [--month YYYY-MM]
 *
 * 默认路径：D:/DSH_Data/.dsh/.dshw-usage.json
 * 注意：不同 DSH 版本文件结构可能变化，解析失败会明确报错而不是猜测。
 */

import { readFileSync } from 'node:fs';

const DEFAULT_PATH = 'D:/DSH_Data/.dsh/.dshw-usage.json';
const args = process.argv.slice(2);
const monthArgIndex = args.indexOf('--month');
const month = monthArgIndex >= 0 ? args[monthArgIndex + 1] : currentMonth();
const filePath = args.find((a, i) => !a.startsWith('--') && i !== monthArgIndex + 1) ?? DEFAULT_PATH;

function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

let raw;
try {
  raw = JSON.parse(readFileSync(filePath, 'utf8'));
} catch (err) {
  console.error(`无法读取用量文件：${filePath}\n${err.message}`);
  process.exit(1);
}

if (!Array.isArray(raw.events)) {
  console.error('用量文件缺少 events 数组，结构可能已变化。请人工检查后再使用。');
  process.exit(1);
}

const days = new Map();
let totalCny = 0;
let totalTokens = 0;
let totalRequests = 0;

for (const event of raw.events) {
  const day = typeof event.day === 'string' ? event.day : null;
  if (!day || !day.startsWith(month)) continue;
  const cost = Number(event.cost) || 0;
  const tokens = Number(event.tokens) || 0;
  const row = days.get(day) ?? { cost: 0, tokens: 0, requests: 0 };
  row.cost += cost;
  row.tokens += tokens;
  row.requests += 1;
  days.set(day, row);
  totalCny += cost;
  totalTokens += tokens;
  totalRequests += 1;
}

const sorted = [...days.entries()].sort(([a], [b]) => a.localeCompare(b));

console.log(`月份：${month}    来源：${filePath}`);
console.log('');
console.log('| 日期 | 费用 (CNY) | tokens | 请求数 |');
console.log('|---|---:|---:|---:|');
for (const [day, row] of sorted) {
  console.log(`| ${day} | ${row.cost.toFixed(4)} | ${row.tokens.toLocaleString('en-US')} | ${row.requests} |`);
}
console.log(`| **合计** | **${totalCny.toFixed(4)}** | ${totalTokens.toLocaleString('en-US')} | ${totalRequests} |`);
console.log('');
console.log(`月度累计（事件流口径，CNY）：¥${totalCny.toFixed(4)}（按 7.2 约合 US$${(totalCny / 7.2).toFixed(2)}）`);
console.log('提示：该数字来自本机事件流 cost 字段，可能与 API 后台账单/充值账本口径不同；币种以账本为准。');
console.log('预算硬上限 US$20（约 ¥144），预警线 US$18（约 ¥130）。');
