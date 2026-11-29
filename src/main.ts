import './ui/styles.css';
import { GameEngine } from './game/engine';

function resolveBootParams(): { seed: string; devMode: boolean } {
  const params = new URLSearchParams(window.location.search);
  const devMode = params.get('dev') === '1';
  const seedParam = params.get('seed')?.trim();
  const seed = seedParam && seedParam.length > 0 ? seedParam : 'V4-BOOT-SEED';
  return { seed, devMode };
}

function renderBootShell(root: HTMLElement, engine: GameEngine): void {
  const { state } = engine;
  root.innerHTML = `
    <main class="boot-shell">
      <section class="boot-card">
        <span class="boot-badge">V4 FOUNDATION READY</span>
        <h1 class="boot-title">15块组乐队 · V4 工程骨架</h1>
        <p class="boot-desc">
          Phase 0 工程基础已就绪：多流可复现随机种子、操作回放记录、房间防坏档存储、内容 Schema 校验与 350 行文件红线检查。
        </p>
        <div class="boot-meta">
          <div>当前种子：<strong>${state.seed}</strong></div>
          <div>开发者模式：<strong>${state.devMode ? '已开启 (?dev=1)' : '未开启'}</strong></div>
          <div>初始状态：<strong>第 ${state.act} 幕 · 第 ${state.floor} 层 · 排练点 ${state.rehearsalPoints}</strong></div>
        </div>
      </section>
    </main>
  `;
}

const app = document.querySelector<HTMLElement>('#app');
if (app) {
  const boot = resolveBootParams();
  const engine = new GameEngine(boot);
  renderBootShell(app, engine);
}
