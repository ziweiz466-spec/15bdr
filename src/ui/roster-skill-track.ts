/**
 * 排练点技能树/节点格进度条渲染与星级里程碑悬浮预览（P3-11b）
 * 5 格节点轨道：[+2] ─ [2★] ─ [+2] ─ [+2] ─ [3★]（满 3★ 解锁 ∞ 超限 +4 节点）
 */
import { CARD_BY_ID, getMemberBoundCardId, getMemberPassive, MEMBER_BY_ID } from '../content/catalog';
import type { MemberDef, MemberStar } from '../content/types';
import type { RunMemberState } from '../game/run-types';
import { getSharedCardTooltip } from './card-renderer';
import { escapeHtml } from './tooltip';

export const SKILL_TRACK_TOTAL_NODES = 5;

/** 将成员当前星级与升星点数映射为 0..5 的技能节点进度 */
export function getMemberSkillTrackProgress(star: MemberStar, starPoints: number): number {
  if (star >= 3) return SKILL_TRACK_TOTAL_NODES;
  if (star === 2) return 2 + Math.min(3, Math.max(0, starPoints));
  return Math.min(2, Math.max(0, starPoints));
}

interface SkillNodeSpec {
  index: number;
  label: string;
  milestoneStar?: 2 | 3;
}

const SKILL_NODES: readonly SkillNodeSpec[] = [
  { index: 0, label: '+2' },
  { index: 1, label: '2★', milestoneStar: 2 },
  { index: 2, label: '+2' },
  { index: 3, label: '+2' },
  { index: 4, label: '3★', milestoneStar: 3 },
];

/** 渲染单个成员卡片内的图形化技能点进度轨道 */
export function renderMemberSkillTrackHtml(
  m: RunMemberState,
  def: MemberDef,
  canAllocate: boolean,
  gain: number,
): string {
  if (def.rarity === 'N') {
    return `
      <div class="rm-skill-track is-npc" data-testid="skill-track-${escapeHtml(def.id)}">
        <span class="rm-npc-track-tag">1★ 固定 · 路人</span>
      </div>
    `;
  }

  const progress = getMemberSkillTrackProgress(m.star, m.starPoints);
  const parts: string[] = [];

  for (let i = 0; i < SKILL_NODES.length; i += 1) {
    const node = SKILL_NODES[i]!;
    if (i > 0) {
      const linkFilled = progress >= i;
      parts.push(`<span class="rm-node-link ${linkFilled ? 'is-filled' : ''}" aria-hidden="true"></span>`);
    }
    const isFilled = i < progress;
    const isNext = i === progress;
    const isInteractive = isNext && canAllocate;
    const cls = [
      'rm-skill-node',
      node.milestoneStar ? `is-milestone is-star-${node.milestoneStar}` : 'is-pip',
      isFilled ? 'is-filled' : isInteractive ? 'is-next' : isNext ? 'is-current' : 'is-locked',
    ].join(' ');
    const starTipAttr = node.milestoneStar
      ? ` data-rm-star-tip="${escapeHtml(def.id)}:${node.milestoneStar}"`
      : '';
    const inner = node.milestoneStar
      ? node.label
      : isFilled
        ? '✓'
        : isInteractive
          ? `+${gain}`
          : '';

    if (isInteractive) {
      parts.push(
        `<button type="button" class="${cls}" data-roster-node-allocate="${escapeHtml(def.id)}"${starTipAttr} title="点击投入 1 点排练点（能力 +${gain}${node.milestoneStar ? `，突破 ${node.milestoneStar}★` : ''}）">${inner}</button>`,
      );
    } else {
      parts.push(`<span class="${cls}"${starTipAttr}>${inner}</span>`);
    }
  }

  if (m.star >= 3) {
    const ocCls = ['rm-skill-node', 'is-overclock', canAllocate ? 'is-next' : 'is-filled'].join(' ');
    parts.push('<span class="rm-node-link is-filled is-overclock" aria-hidden="true"></span>');
    if (canAllocate) {
      parts.push(
        `<button type="button" class="${ocCls}" data-roster-node-allocate="${escapeHtml(def.id)}" title="3★ 满星双倍强化：点击投入 1 点排练点，能力 +${gain}">+${gain}</button>`,
      );
    } else {
      parts.push(`<span class="${ocCls}" title="3★ 满星双倍强化（每点 +${gain}）">∞</span>`);
    }
  }

  return `
    <div class="rm-skill-track" data-testid="skill-track-${escapeHtml(def.id)}" data-progress="${progress}" data-star="${m.star}">
      ${parts.join('')}
    </div>
  `;
}

/** 为 2★ / 3★ 里程碑节点绑定悬浮窗，悬停即可预览对应星级的进化被动与招牌卡 */
export function bindSkillMilestoneTooltips(container: HTMLElement): void {
  const tooltip = getSharedCardTooltip();
  container.querySelectorAll<HTMLElement>('[data-rm-star-tip]').forEach((el) => {
    const raw = el.dataset.rmStarTip ?? '';
    const [defId, starStr] = raw.split(':');
    const star = Number(starStr) as MemberStar;
    const def = defId ? MEMBER_BY_ID.get(defId) : undefined;
    if (!def || (star !== 2 && star !== 3)) return;

    const passive = getMemberPassive(def, star);
    const boundCard = CARD_BY_ID.get(getMemberBoundCardId(def, star));
    const entries = [
      { term: `${star}★ 被动 · ${passive.title}`, desc: passive.desc },
      ...(boundCard
        ? [{ term: `${star}★ 招牌卡 · 《${boundCard.name}》`, desc: boundCard.text }]
        : []),
    ];
    const payload = {
      title: `${def.name} · ${'★'.repeat(star)} 突破预览`,
      subtitle: star === 3 ? '满星进化 · 自动解锁炫彩工艺 & 双倍排练成长' : '2★ 进化 · 被动与招牌卡同步升级',
      body: `累计投入 ${star === 2 ? '2' : '5'} 点进度解锁该档位。`,
      entries,
    };

    el.addEventListener('pointerenter', (e) => {
      e.stopPropagation();
      tooltip.show(payload, e.clientX, e.clientY, { anchorEl: el, preferSide: 'top', padAnchorX: 8 });
    });
    el.addEventListener('pointerleave', () => tooltip.hide());
  });
}
