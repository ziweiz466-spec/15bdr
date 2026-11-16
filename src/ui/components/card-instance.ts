import type { CardView } from '../../game/cards/view';
import type { CardDef } from '../../game/data/types';

const KEYWORD_TIPS: Record<string, string> = {
  保留: '回合结束时不被弃置，留存在手牌中。',
  消耗: '打出后移出本场战斗，不进入弃牌堆。',
  装备: '在后台顶时持续生效。',
  回收: '从弃牌堆取回牌。',
  铺垫: '把牌加入后台顶。',
};

function costText(def: CardDef): string {
  const pos = def.cost.kind === 'discardBackstage' || def.cost.kind === 'exhaustBackstage' ? def.cost.position ?? 'top' : 'top';
  const label = pos === 'bottom' ? '底' : pos === 'random' ? '随机' : pos === 'choose' ? '自选' : '顶';
  if (def.cost.kind === 'moveHandToBackstage') return `放入后台顶 ${def.cost.count} 张。`;
  if (def.cost.kind === 'discardBackstage') return `弃置后台${label} ${def.cost.count} 张。`;
  if (def.cost.kind === 'exhaustBackstage') return `消耗后台${label} ${def.cost.count} 张。`;
  if (def.cost.kind === 'releaseBackstage') return `取回后台顶 ${def.cost.count} 张。`;
  return '';
}

function highlightKeywords(text: string): string {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const withKeywords = Object.keys(KEYWORD_TIPS).reduce(
    (html, word) =>
      html.replace(new RegExp(word, 'g'), `<span class="card-keyword" data-tip="${KEYWORD_TIPS[word]}">${word}</span>`),
    escaped,
  );
  return withKeywords.replace(/([+\-×]\d+(?:\.\d+)?|\d+(?:\.\d+)?)/g, '<span class="card-num">$1</span>');
}

export interface CardElementOptions {
  def: CardDef;
  currentScore?: number | null;
  badges?: string[];
  disabled?: boolean;
  selected?: boolean;
  targetable?: boolean;
}

export function createCardInstanceEl(view: CardView, options: CardElementOptions): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'card card-instance';
  el.dataset.uid = view.uid;
  el.dataset.color = view.color;
  el.dataset.rarity = view.rarity;
  el.classList.toggle('selected', Boolean(options.selected));
  el.classList.toggle('targetable', Boolean(options.targetable));
  el.classList.toggle('upgraded', view.upgraded);
  el.disabled = Boolean(options.disabled);

  const upgrade = view.upgraded ? '<span class="upgrade-mark">+1</span>' : '';
  const badges = (options.badges ?? [])
    .map((badge) => `<span class="card-badge badge-${badge}">${badge === 'battle-growth' ? '成长' : badge === 'pending-bonus' ? '待触发' : badge === 'remove' ? '精简' : badge === 'exclusive' ? '专属' : '强化'}</span>`)
    .join('');
  const baseScore = options.def.effects.find((effect) => effect.kind === 'score')?.amount ?? 0;
  let bodyText = highlightKeywords(costText(options.def) + view.text);
  if (options.currentScore !== null && options.currentScore !== undefined && options.currentScore > baseScore) {
    bodyText = bodyText.replace(
      `<span class="card-num">+${baseScore}</span>`,
      `<span class="card-num card-live-score">+${options.currentScore}</span>`,
    );
  }
  el.title = view.text;
  el.innerHTML = `
    <header class="card-instance-head">
      <span class="rarity-gem"></span>
      <span class="card-instance-title">${view.name}${upgrade}</span>
    </header>
    <div class="card-art-frame"><span class="card-art-placeholder">♪</span></div>
    <div class="card-desc-box">
      <p>${bodyText}</p>
      ${view.battleBonus > 0 ? `<div class="card-growth-line">本场永久成长 +${view.battleBonus}</div>` : ''}
    ${view.growthSources.length ? `<div class="card-growth-source" title="${view.growthSources.join('；')}">来自：${view.growthSources.join('、')}</div>` : ''}
    </div>
    ${badges ? `<footer class="card-instance-badges">${badges}</footer>` : ''}
  `;

  el.querySelectorAll<HTMLElement>('.card-keyword').forEach((node) => {
    node.addEventListener('mouseenter', () => showTooltip(node, node.dataset.tip ?? ''));
    node.addEventListener('mouseleave', hideTooltip);
  });
  return el;
}

let tooltip: HTMLElement | null = null;

export function showTooltip(anchor: HTMLElement, text: string): void {
  if (!tooltip) {
    tooltip = document.createElement('div');
    tooltip.className = 'global-tooltip';
    document.body.append(tooltip);
  }
  tooltip.textContent = text;
  const rect = anchor.getBoundingClientRect();
  tooltip.style.left = `${Math.max(8, rect.left)}px`;
  tooltip.style.top = `${Math.max(8, rect.top - 38)}px`;
  tooltip.classList.add('visible');
}

export function hideTooltip(): void {
  tooltip?.classList.remove('visible');
}
