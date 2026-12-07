import { execSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const SRC_DIR = join(ROOT, 'src');
const MAX_LINES = 350;

const FORBIDDEN_LOGIC_PATTERNS = [
  { regex: /\bMath\.random\s*\(/, label: 'Math.random()' },
  { regex: /\bwindow\b/, label: 'window (DOM/Browser API)' },
  { regex: /\bdocument\b/, label: 'document (DOM/Browser API)' },
  { regex: /\blocalStorage\b/, label: 'localStorage (Browser API)' },
  { regex: /\bsessionStorage\b/, label: 'sessionStorage (Browser API)' },
  { regex: /\bnavigator\b/, label: 'navigator (Browser API)' },
];

function collectFiles(dir, exts) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      results.push(...collectFiles(fullPath, exts));
    } else if (exts.some((ext) => entry.endsWith(ext))) {
      results.push(fullPath);
    }
  }
  return results;
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
}

function checkLineLimitsAndIsolation() {
  const files = collectFiles(SRC_DIR, ['.ts', '.css']);
  const errors = [];

  for (const file of files) {
    const rel = relative(ROOT, file).replace(/\\/g, '/');
    const raw = readFileSync(file, 'utf8');
    const lines = raw.split(/\r?\n/).length;

    if (lines > MAX_LINES) {
      errors.push(`[红线超限] ${rel}: ${lines} 行 > 上限 ${MAX_LINES} 行`);
    }

    if (rel.startsWith('src/core/') || rel.startsWith('src/game/')) {
      const codeOnly = stripComments(raw);
      for (const rule of FORBIDDEN_LOGIC_PATTERNS) {
        if (rule.regex.test(codeOnly)) {
          errors.push(`[逻辑隔离违规] ${rel} 禁止使用 ${rule.label}`);
        }
      }
    }
  }

  if (errors.length > 0) {
    console.error('❌ 静态红线检查失败：');
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(`✅ 静态红线检查通过（共扫描 ${files.length} 个文件，均 ≤ ${MAX_LINES} 行且逻辑/表现隔离完好）`);
}

function runStep(label, cmd) {
  console.log(`\n▶ ${label}: ${cmd}`);
  execSync(cmd, { stdio: 'inherit', cwd: ROOT });
}

function cleanDist() {
  const distDir = join(ROOT, 'dist');
  if (process.platform === 'win32') {
    execSync('if exist dist rmdir /s /q dist', { cwd: ROOT, stdio: 'ignore' });
  } else {
    rmSync(distDir, { recursive: true, force: true });
  }
}

checkLineLimitsAndIsolation();
runStep('TypeScript 严格类型检查', 'npm run typecheck');
runStep('Vitest 单元测试', 'npm run test');
cleanDist();
runStep('Vite 生产构建', 'npm run build');

console.log('\n🎉 npm run check 全部通过！');
