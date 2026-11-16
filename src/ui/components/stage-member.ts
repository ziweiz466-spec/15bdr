export interface StageMemberView {
  id: string;
  name: string;
  level: number;
  baseScore: number;
  roleTag: string;
  passiveText: string;
  passiveLocked: boolean;
  ready: boolean;
  passiveDots?: boolean[];
}

import { hideTooltip, showTooltip } from './card-instance';

export function createStageMemberEl(member: StageMemberView, index: number): HTMLElement {
  const card = document.createElement('div');
  card.className = 'stage-member-card char-card';
  card.dataset.char = member.id;
  card.style.setProperty('--i', String(index));
  card.classList.toggle('passive-locked', member.passiveLocked);

  card.innerHTML = `
    <div class="member-header">
      <span class="member-level">Lv.${member.level}</span>
      <span class="member-name">${member.name}</span>
      <span class="member-tag">${member.roleTag}</span>
    </div>
    <div class="member-viewport">
      <span class="member-avatar">♪</span>
      <div class="member-passive" title="${member.passiveText}">
        ${member.passiveLocked ? 'Lv1 解锁：' : ''}${member.passiveText}
      </div>
    </div>
    <div class="member-footer">
      <span class="member-score">${member.baseScore}</span>
      <span class="member-score-label">基础分</span>
      ${(member.passiveDots ?? []).map((used) => `<span class="passive-dot ${used ? 'is-used' : ''}">${used ? '○' : '●'}</span>`).join('')}
      <span class="skill-pip ${member.ready ? 'is-ready' : ''}">被动</span>
    </div>
  `;
  const passive = card.querySelector<HTMLElement>('.member-passive');
  if (passive) {
    passive.addEventListener('mouseenter', () => showTooltip(passive, member.passiveText));
    passive.addEventListener('mouseleave', hideTooltip);
  }
  return card;
}
