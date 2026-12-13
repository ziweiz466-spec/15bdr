/**
 * 尖塔式轻教程：账号首次进战斗 3 页极简图解弹窗（支持设置内随时回顾）
 * 每页仅聚焦 1 个核心概念 + 直观图示 + 2 句短文案，去除长段落列表。
 */
import { TipTracker } from '../game/tutorial-tracker';
import { escapeHtml } from './tooltip';
import { getSharedTipTracker } from './tutorial-tips';

interface TutorialGuidePage {
  stepLabel: string;
  title: string;
  visualHtml: string;
  linesHtml: readonly string[];
}

const GUIDE_PAGES: readonly TutorialGuidePage[] = [
  {
    stepLabel: '1 / 3 · 回合循环',
    title: '每回合怎么玩？',
    visualHtml: `
      <div class="tut-visual tut-loop-grid" aria-hidden="true">
        <div class="tut-loop-step">
          <span class="tut-step-num">1</span>
          <div class="tut-mini-fan">
            <span class="tut-mcard is-red">红</span>
            <span class="tut-mcard is-blue">蓝</span>
            <span class="tut-mcard is-yellow">黄</span>
          </div>
          <div class="tut-step-name">打出手牌</div>
        </div>
        <div class="tut-loop-arrow">➜</div>
        <div class="tut-loop-step">
          <span class="tut-step-num">2</span>
          <div class="tut-mini-stage">
            <span>1</span><span>2</span><span class="is-c">C</span><span>4</span><span>5</span>
          </div>
          <div class="tut-step-name">免费换位 ◀▶</div>
        </div>
        <div class="tut-loop-arrow">➜</div>
        <div class="tut-loop-step">
          <span class="tut-step-num">3</span>
          <div class="tut-live-btn">▶ LIVE!</div>
          <div class="tut-step-name">点击演出</div>
        </div>
        <div class="tut-loop-arrow">➜</div>
        <div class="tut-loop-step">
          <span class="tut-step-num">4</span>
          <div class="tut-goal-bar"><span class="tut-goal-fill">WIN!</span></div>
          <div class="tut-step-name">冲破目标分</div>
        </div>
      </div>
    `,
    linesHtml: [
      '出牌与调整 <b>1–5 号位</b> 均不消耗回合，准备好后点击 <em class="is-acid">▶ LIVE!</em> 结算得分。',
      '<b>6 回合</b> 内累计达标即胜；超时将消耗 <em class="is-green">1 格体力</em> 加演 1 回合。',
    ],
  },
  {
    stepLabel: '2 / 3 · 三色与后台',
    title: '三色手牌 × 6 格后台',
    visualHtml: `
      <div class="tut-visual tut-p2-grid" aria-hidden="true">
        <div class="tut-p2-cards">
          <div class="tut-role-card is-red"><b>红牌</b><span>角色加分 / 乘算</span></div>
          <div class="tut-role-card is-blue"><b>蓝牌</b><span>抽牌 / 投入后台</span></div>
          <div class="tut-role-card is-yellow"><b>黄牌</b><span>解放后台叠倍率</span></div>
        </div>
        <div class="tut-p2-rack">
          <div class="tut-rack-title">后台 6 格磁带堆栈</div>
          <div class="tut-rack-slot is-top">▲ 栈顶：常规 投入 / 解放</div>
          <div class="tut-rack-slot is-mid">★ 驻场：演完常留持续生效</div>
          <div class="tut-rack-slot is-bot">▼ 栈底：紫牌负面落最底端</div>
        </div>
      </div>
    `,
    linesHtml: [
      '<em class="is-red">红</em> 强角色、<em class="is-blue">蓝</em> 过牌或装填后台、<em class="is-yellow">黄</em> 消耗后台拉高全队倍率。',
      '后台最多 <b>6 格</b>：常规牌从顶部进出，<em class="is-purple">紫牌</em> 沉底需用底部解放或消耗清除。',
    ],
  },
  {
    stepLabel: '3 / 3 · 算分与成长',
    title: '蓝×红算分 & 巡演提示',
    visualHtml: `
      <div class="tut-visual tut-p3-wrap" aria-hidden="true">
        <div class="tut-formula-row">
          <span class="tut-fbox is-blue">基本分</span>
          <span class="tut-fop">×</span>
          <span class="tut-fbox is-red">倍率</span>
          <span class="tut-fop">＝</span>
          <span class="tut-fbox is-acid">回合得分</span>
        </div>
        <div class="tut-p3-order">按 1→5 号位依次结算 · <b>先加能力、再叠倍率</b>收益最高</div>
        <div class="tut-p3-chips">
          <span class="tut-info-chip"><b>★ 阵容</b> 顶栏分排练点加分升星</span>
          <span class="tut-info-chip"><b>🔍 悬停</b> 加粗词条 / 角色 / 遗物看详情</span>
        </div>
      </div>
    `,
    linesHtml: [
      '演出先将舞台 <b>1→5 号位</b> 计入 <em class="is-blue">蓝盒基本分</em>，再乘以 <em class="is-red">红盒倍率</em> 冲击目标线。',
      '随时可点右上 <b>⚙ 设置</b> 回顾本教程。',
    ],
  },
];

export const TUTORIAL_GUIDE_PAGE_COUNT = GUIDE_PAGES.length;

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
          <span class="tut-badge">${escapeHtml(page.stepLabel)}</span>
          <button type="button" class="tut-close-btn" id="tut-close-btn" data-testid="tut-close-btn" aria-label="关闭教程">✕</button>
        </div>
        <h2 class="tut-title">${escapeHtml(page.title)}</h2>
        ${page.visualHtml}
        <div class="tut-lines">
          ${page.linesHtml.map((line) => `<p class="tut-line">${line}</p>`).join('')}
        </div>
        <div class="tut-foot">
          <div class="tut-dots" role="tablist" aria-label="教程页码">
            ${GUIDE_PAGES.map(
              (_, idx) =>
                `<button type="button" class="tut-dot ${idx === pageIdx ? 'is-active' : ''}" data-tut-page="${idx}" aria-label="第 ${idx + 1} 页"></button>`,
            ).join('')}
          </div>
          <div class="tut-actions">
            ${!isLast ? '<button type="button" class="shell-btn shell-btn-ghost tut-btn-skip" id="tut-skip-btn" data-testid="tut-skip-btn">跳过</button>' : ''}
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
    overlay.querySelectorAll<HTMLButtonElement>('[data-tut-page]').forEach((dot) => {
      dot.addEventListener('click', () => {
        const nextIdx = Number(dot.dataset.tutPage);
        if (Number.isInteger(nextIdx) && nextIdx >= 0 && nextIdx < GUIDE_PAGES.length && nextIdx !== pageIdx) {
          pageIdx = nextIdx;
          render();
        }
      });
    });
  };

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  window.addEventListener('keydown', onKey);
  render();
  host.appendChild(overlay);
}
