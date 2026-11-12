import './styles/main.css';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) {
  throw new Error('缺少 #app 容器');
}

app.innerHTML = `
  <main class="shell">
    <div class="beacon" aria-hidden="true"></div>
    <header class="hero">
      <p class="eyebrow">BEACON ABYSS · 项目初始化</p>
      <h1>灯渊</h1>
      <p class="subtitle">深海之下，灯塔仍在呼唤。</p>
    </header>

    <section class="status" aria-label="项目状态">
      <article class="panel">
        <h2>当前阶段</h2>
        <p>M0 初始化完成</p>
        <p class="muted">技术脚手架、文档体系、设计提案已就绪。</p>
      </article>
      <article class="panel">
        <h2>等待确认</h2>
        <p>游戏方向与预算口径</p>
        <p class="muted">确认后进入 M1：可连续进行 3 场战斗的垂直切片。</p>
      </article>
      <article class="panel">
        <h2>如何开始</h2>
        <p><code>npm run dev</code></p>
        <p class="muted">游戏画面将在 M1 阶段替换此页面。</p>
      </article>
    </section>

    <footer class="foot">
      <span>Roguelike Deckbuilder</span>
      <span>v0.0.1 · M0</span>
    </footer>
  </main>
`;
