export interface StageMemberView {
  id: string;
  name: string;
  level: number;
  baseScore: number;
  initialBaseScore: number;
  instrument: string;
  quality: number;
  passiveText: string;
  passiveLocked: boolean;
  ready: boolean;
  passiveDots?: boolean[];
  conditionLabel?: string | null;
  isLocked?: boolean;
  isAway?: boolean;
  glow?: boolean;
  tooltip: {
    lv1: string;
    lv3: string;
    nextLevel: string;
  };
}

let tooltipEl: HTMLElement | null = null;
let tooltipTimer = 0;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!);
}

function hideStageTooltip(): void {
  window.clearTimeout(tooltipTimer);
  tooltipEl?.remove();
  tooltipEl = null;
}

function showStageTooltip(anchor: HTMLElement, member: StageMemberView, seat: number): void {
  hideStageTooltip();
  const bonus = member.baseScore - member.initialBaseScore;
  const bonusText = bonus === 0 ? '±0' : bonus > 0 ? `+${bonus}` : String(bonus);
  const dots = (member.passiveDots ?? []).map((used) => (used ? '○' : '●')).join('');
  const tooltip = document.createElement('div');
  tooltip.className = 'stage-tooltip';
  tooltip.innerHTML = `
    <div class="stage-tooltip-head">
      <strong>${escapeHtml(member.name)}</strong>
      <span>${escapeHtml(member.instrument)} · 当前 ${seat} 号位 · LV.${member.level}</span>
    </div>
    <div class="stage-tooltip-score">
      <span>基础分 <b>${member.baseScore}</b></span>
      <span>初始 ${member.initialBaseScore}</span>
      <span>局内 ${bonusText}</span>
      ${dots ? `<span class="stage-tooltip-dots">${dots}</span>` : ''}
    </div>
    <div class="stage-tooltip-line"><em>LV1</em>${escapeHtml(member.tooltip.lv1)}</div>
    <div class="stage-tooltip-line"><em>LV3</em>${escapeHtml(member.tooltip.lv3)}</div>
    ${member.tooltip.nextLevel ? `<div class="stage-tooltip-next">${escapeHtml(member.tooltip.nextLevel)}</div>` : ''}
  `;
  document.body.append(tooltip);
  const rect = anchor.getBoundingClientRect();
  const width = tooltip.offsetWidth;
  const height = tooltip.offsetHeight;
  let left = rect.left + rect.width / 2 - width / 2;
  let top = rect.top - height - 12;
  left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
  if (top < 8) top = Math.min(window.innerHeight - height - 8, rect.bottom + 12);
  tooltip.style.left = `${Math.round(left)}px`;
  tooltip.style.top = `${Math.round(top)}px`;
  tooltipEl = tooltip;
}

export function createStageMemberEl(member: StageMemberView, index: number): HTMLElement {
  const seat = index + 1;
  const wrapper = document.createElement('div');
  wrapper.className = 'stage-seat';
  wrapper.dataset.char = member.id;
  wrapper.dataset.seat = String(index);
  wrapper.style.setProperty('--i', String(index));
  wrapper.classList.toggle('is-center', index === 2);
  wrapper.classList.toggle('is-locked', Boolean(member.isLocked));
  wrapper.classList.toggle('is-away', Boolean(member.isAway));

  const scoreDiff = member.baseScore - member.initialBaseScore;
  const base = document.createElement('div');
  base.className = 'seat-base';
  base.innerHTML = `
    <span class="seat-order">${seat}</span>
    ${index === 2 ? '<span class="seat-c">C位</span>' : ''}
    ${member.isLocked ? '<span class="seat-lock" title="被遗物固定">🔒</span>' : ''}
  `;

  const card = document.createElement('div');
  card.className = `stage-member-card char-card is-quality-${member.quality}`;
  card.dataset.char = member.id;
  card.dataset.seat = String(index);
  card.draggable = !member.isLocked;
  card.style.setProperty('--i', String(index));
  card.classList.toggle('passive-locked', member.passiveLocked);
  card.classList.toggle('is-away', Boolean(member.isAway));
  if (member.glow) card.classList.add('condition-glow');
  const dots = (member.passiveDots ?? [])
    .map((used) => `<span class="passive-dot${used ? ' is-used' : ''}">${used ? '○' : '●'}</span>`)
    .join('');
  card.innerHTML = `
    <div class="member-top">
      <span class="member-dots">${dots}</span>
      <span class="member-level">LV.${member.level}</span>
    </div>
    <div class="member-portrait" aria-hidden="true"><span>${escapeHtml(member.name.slice(0, 1))}</span></div>
    <div class="member-nameplate">
      <strong>${escapeHtml(member.name)}</strong>
      <span>${escapeHtml(member.instrument)}</span>
    </div>
    <div class="member-stats">
      <span class="member-score ${scoreDiff > 0 ? 'is-up' : scoreDiff < 0 ? 'is-down' : ''}">★ ${member.baseScore}</span>
      ${member.conditionLabel ? `<span class="condition-pill">${escapeHtml(member.conditionLabel)}</span>` : ''}
    </div>
    ${member.isAway ? '<span class="member-away">暂离</span>' : ''}
  `;

  card.addEventListener('mouseenter', () => {
    if (document.body.classList.contains('stage-dragging')) return;
    tooltipTimer = window.setTimeout(() => showStageTooltip(card, member, seat), 150);
  });
  card.addEventListener('mouseleave', hideStageTooltip);
  card.addEventListener('dragstart', hideStageTooltip);
  const oldPassive = card.querySelector<HTMLElement>('.member-passive');
  if (oldPassive) oldPassive.remove();

  wrapper.append(base, card);
  return wrapper;
}

export function hideStageMemberTooltip(): void {
  hideStageTooltip();
}
