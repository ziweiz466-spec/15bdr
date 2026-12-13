/**
 * 尖塔式轻教程：账号首次进战斗 2 页极简图解弹窗（支持设置内随时重看）
 */
import { TipTracker } from '../game/tutorial-tracker';
import { escapeHtml } from './tooltip';
import { getSharedTipTracker } from './tutorial-tips';

const GUIDE_PAGES: ReadonlyArray<{
  badge: string;
  title: string;
  subtitle: string;
  diagramHtml: string;
  bullets: ReadonlyArray<{ tag: string; tone: string; text: string }>;
}> = [
  {
    badge: 'GUIDE 1 / 2 · 舞台与后台',
    title: '排兵布阵 × 三色手牌 × 6格后台',
    subtitle: '出牌前可随时免费调整乐队站位，先加能力值、再叠倍率！',
    diagramHtml: `
      <div class="tut-diagram tut-diagram-p1" aria-hidden="true">
        <div class="tut-diag-box tut-diag-stage">
          <div class="tut-diag-cap">舞台 1→5 号位（3号为 C 位）</div>
          <div class="tut-slots-row">
            <span class="tut-slot">1</span>
            <span class="tut-slot">2</span>
            <span class="tut-slot is-center">3 C位</span>
            <span class="tut-slot">4</span>
            <span class="tut-slot">5</span>
          </div>
          <div class="tut-diag-hint">悬停 ◀ ▶ 或拖动免费换位</div>
        </div>
        <div class="tut-diag-arrow">➜</div>
        <div class="tut-diag-box tut-diag-colors">
          <div class="tut-color-chip is-red"><b>红</b> 加角色能力</div>
          <div class="tut-color-chip is-blue"><b>蓝</b> 抽牌/入后台</div>
          <div class="tut-color-chip is-yellow"><b>黄</b> 全队倍率</div>
        </div>
        <div class="tut-diag-arrow">➜</div>
        <div class="tut-diag-box tut-diag-rack">
          <div class="tut-diag-cap">后台 6 格堆栈</div>
          <div class="tut-rack-mini">
            <div class="tut-rack-row is-top">▲ 顶：投入 / 解放进出</div>
            <div class="tut-rack-row is-mid">【驻场】演完常留</div>
            <div class="tut-rack-row is-bot">▼ 底：紫牌负面落底</div>
          </div>
        </div>
      </div>
    `,
    bullets: [
      { tag: '自由换位', tone: 'blue', text: '战斗中可随时免费拖动或点击 ◀ ▶ 调序；结算按 1→5 号位从左到右触发。' },
      { tag: '出牌顺序', tone: 'red', text: '「先加能力、再乘倍率」收益最大！带代价的牌需场上有合法目标才可打出。' },
      { tag: '后台栈顶', tone: 'yellow', text: '后台上限 6 格：常规「投入 / 解放」从顶部进出；【后台演出】演完入弃牌堆，【驻场】常留。' },
    ],
  },
  {
    badge: 'GUIDE 2 / 2 · 算分与续航',
    title: '蓝×红公式冲分 × 体力续命 × 升星',
    subtitle: '点击 ▶ LIVE! 将舞台与后台转化为演出总分，冲击敌方目标线！',
    diagramHtml: `
      <div class="tut-diagram tut-diagram-p2" aria-hidden="true">
        <div class="tut-formula-mini">
          <span class="tut-box-blue">基本分 <b>BLUE</b></span>
          <span class="tut-times">×</span>
          <span class="tut-box-red">倍率 <b>RED</b></span>
          <span class="tut-eq">＝</span>
          <span class="tut-box-acid">回合得分</span>
        </div>
        <div class="tut-p2-split">
          <div class="tut-mini-panel">
            <span class="tut-mini-pill is-purple">🟣 紫牌落底</span>
            <p>「紧张/破音」落后台最底端，用底部解放或消耗清掉</p>
          </div>
          <div class="tut-mini-panel">
            <span class="tut-mini-pill is-battery">⚡ 3 格体力</span>
            <p>6 回合未达标时自动耗电 1 格加演 1 回合（回体力去排练室）</p>
          </div>
          <div class="tut-mini-panel">
            <span class="tut-mini-pill is-star">★ 双线升星</span>
            <p>点顶栏「★ 阵容」分配排练点，加分同时推进 2★/3★ 招牌卡进化</p>
          </div>
        </div>
      </div>
    `,
    bullets: [
      { tag: '目标冲刺', tone: 'blue', text: '任一回合累计总分达到目标分即刻胜利！提前胜出按剩余回合折算额外金币（封顶 +10 金）。' },
      { tag: '3 点体力', tone: 'red', text: '6 回合超时未达标不会直接失败，而是扣 1 格体力加演 1 回合；电量归零再败才结束巡演。' },
      { tag: '词条悬停', tone: 'yellow', text: '卡牌加粗词条、角色卡与遗物均支持悬停查看详细规则；随时可在右上 ⚙ 设置重看本教程。' },
    ],
  },
];

export interface TutorialGuideModalOptions {
  tracker?: TipTracker;
  markSeenOnClose?: boolean;
  onClosed?: () => void;
}

export function openTutorialGuideModal(
  host: HTMLElement,
  opts: TutorialGuideModalOptions = {},
): void {
  host.querySelector('.tutorial-guide-overlay')?.remove();
  const tracker = opts.tracker ?? getSharedTipTracker();
  const markSeen = opts.markSeenOnClose !== false;
  let pageIdx = 0;

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay tutorial-guide-overlay';
  overlay.dataset.testid = 'tutorial-guide-modal';

  const close = () => {
    window.removeEventListener('keydown', onKey);
    overlay.remove();
    if (markSeen) tracker.markIntroGuideSeen();
    opts.onClosed?.();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowRight' && pageIdx < GUIDE_PAGES.length - 1) {
      pageIdx += 1;
      render();
    } else if (e.key === 'ArrowLeft' && pageIdx > 0) {
      pageIdx -= 1;
      render();
    }
  };

  const render = () => {
    const page = GUIDE_PAGES[pageIdx]!;
    const isLast = pageIdx === GUIDE_PAGES.length - 1;
    overlay.innerHTML = `
      <div class="tutorial-guide-card" role="dialog" aria-modal="true" aria-label="新手教程">
        <div class="tut-head">
          <span class="tut-badge">${escapeHtml(page.badge)}</span>
          <button type="button" class="tut-close-btn" id="tut-close-btn" data-testid="tut-close-btn" aria-label="关闭教程">✕</button>
        </div>
        <h2 class="tut-title">${escapeHtml(page.title)}</h2>
        <p class="tut-subtitle">${escapeHtml(page.subtitle)}</p>
        ${page.diagramHtml}
        <ul class="tut-bullets">
          ${page.bullets
            .map((b) => `<li><span class="tut-tag is-${b.tone}">${escapeHtml(b.tag)}</span><span>${escapeHtml(b.text)}</span></li>`)
            .join('')}
        </ul>
        <div class="tut-foot">
          <div class="tut-dots" aria-hidden="true">
            ${GUIDE_PAGES.map((_, idx) => `<span class="tut-dot ${idx === pageIdx ? 'is-active' : ''}"></span>`).join('')}
          </div>
          <div class="tut-actions">
            <button type="button" class="shell-btn shell-btn-ghost tut-btn-skip" id="tut-skip-btn" data-testid="tut-skip-btn">跳过教程</button>
            ${pageIdx > 0 ? '<button type="button" class="shell-btn shell-btn-secondary" id="tut-prev-btn" data-testid="tut-prev-btn">← 上一页</button>' : ''}
            ${
              isLast
                ? '<button type="button" class="shell-btn shell-btn-primary" id="tut-finish-btn" data-testid="tut-finish-btn">🎸 开始演出！</button>'
                : '<button type="button" class="shell-btn shell-btn-primary" id="tut-next-btn" data-testid="tut-next-btn">下一页 →</button>'
            }
          </div>
        </div>
      </div>
    `;
    overlay.querySelector('#tut-close-btn')?.addEventListener('click', close);
    overlay.querySelector('#tut-skip-btn')?.addEventListener('click', close);
    overlay.querySelector('#tut-finish-btn')?.addEventListener('click', close);
    overlay.querySelector('#tut-prev-btn')?.addEventListener('click', () => {
      if (pageIdx > 0) {
        pageIdx -= 1;
        render();
      }
    });
    overlay.querySelector('#tut-next-btn')?.addEventListener('click', () => {
      if (pageIdx < GUIDE_PAGES.length - 1) {
        pageIdx += 1;
        render();
      }
    });
  };

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  window.addEventListener('keydown', onKey);
  render();
  host.appendChild(overlay);
}
