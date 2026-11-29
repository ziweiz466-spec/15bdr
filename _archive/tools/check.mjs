#!/usr/bin/env node
/**
 * 统一体检入口：npm run check
 *
 * 阶段：
 *  1. 结构：关键文件/目录存在
 *  2. 数据与引用：由 tests/content.test.ts 中的 validateContent 覆盖
 *  3. 类型：tsc --noEmit
 *  4. 测试：vitest run（含数据正/负向测试）
 *  5. 构建：vite build
 *
 * 任一阶段失败立即退出，返回非零码。检查逻辑本身由负向测试保障。
 */
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
process.chdir(root);

const REQUIRED_PATHS = [
  'package.json',
  'tsconfig.json',
  'index.html',
  'src',
  'src/content',
  'src/content/cards.json',
  'src/content/characters.json',
  'src/content/bands.json',
  'src/content/fixed-cards.json',
  'src/content/enemies.json',
  'src/game/data/types.ts',
  'src/game/data/validate.ts',
  'src/game/draft/deck.ts',
  'tests',
  'tools/check.mjs',
  'docs',
];

let step = 0;

function heading(name) {
  step += 1;
  console.log(`\n[${step}] ${name}`);
}

function fail(message) {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

heading('结构检查');
const missing = REQUIRED_PATHS.filter((path) => !existsSync(path));
if (missing.length > 0) fail(`缺少必需路径：\n  - ${missing.join('\n  - ')}`);
console.log(`✓ ${REQUIRED_PATHS.length} 个必需路径存在`);

function runNpm(script, label) {
  heading(label);
  const result = spawnSync(`npm run ${script}`, {
    stdio: 'inherit',
    shell: true,
  });
  if (result.status !== 0) fail(`${label}失败（退出码 ${result.status}）`);
  console.log(`✓ ${label}通过`);
}

runNpm('typecheck', '类型检查（数据 Schema 组件）');
runNpm('test', '数据校验与自动化测试');
runNpm('build', '生产构建');

console.log('\n✓ 体检全部通过');
