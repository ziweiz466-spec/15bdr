/**
 * V6.4-A1 突发事件选项与内嵌卡/遗物标签悬停 Tooltip 预览
 * - 自动识别选项/结果文本中的【卡名】【遗物名】并渲染为可悬停行内标签；
 * - 悬停选项按钮或内嵌芯片时，展示完整卡牌（含词条字典）、遗物、工艺或成员详情。
 */
import {
  ALL_RELICS,
  CARD_BY_ID,
  getMemberBaseScore,
  getMemberBoundCardId,
  getMemberPassive,
  MEMBER_BY_ID,
  PHASE1_CARDS,
  RELIC_BY_ID,
} from '../content/catalog';
import type { CardCraftKind, CardDef, EventChoiceDef, EventDef, RelicDef } from '../content/types';
import { CARD_CRAFT_META } from '../game/crafts';
import type { RunState } from '../game/run-types';
import { renderMemberStarsText } from './battle-art';
import { getSharedCardTooltip, hideSharedCardTooltip, toReadonlyCardInstance } from './card-renderer';
import { buildCardTooltipData, type GlossaryEntry } from './glossary';
import { escapeHtml, type TooltipPayload } from './tooltip';

const CARD_BY_NAME = new Map<string, CardDef>(PHASE1_CARDS.map((c) => [c.name, c]));
const RELIC_BY_NAME = new Map<string, RelicDef>(ALL_RELICS.map((r) => [r.name, r]));
const RELIC_NAME_ALIASES: Readonly<Record<string, string>> = {
  探测器: 'relic_scouter',
};

const COLOR_LABEL: Record<string, string> = {
  red: '红',
  blue: '蓝',
  yellow: '黄',
  prism: '彩',
  white: '白',
  green: '绿',
  purple: '紫',
  black: '黑',
};

const RARITY_LABEL: Record<string, string> = {
  common: '普通',
  uncommon: '进阶',
  rare: '稀有',
  boss: '首领',
  starter: '初始',
  token: '衍生',
};

export interface EventChoiceTipInput {
  id: string;
  label: string;
  resultHint: string;
  memberDefId?: string;
}

function resolveCardByName(name: string): CardDef | undefined {
  return CARD_BY_NAME.get(name);
}

function resolveRelicByName(name: string): RelicDef | undefined {
  const direct = RELIC_BY_NAME.get(name);
  if (direct) return direct;
  const aliasId = RELIC_NAME_ALIASES[name];
  return aliasId ? RELIC_BY_ID.get(aliasId) : undefined;
}

/** 将文本中的【卡名】【遗物名】渲染为带悬停数据属性的微高亮行内标签 */
export function renderEventInlineRefsHtml(text: string): string {
  if (!text) return '';
  const re = /【([^】]+)】/g;
  let out = '';
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    out += escapeHtml(text.slice(lastIdx, match.index));
    const innerName = match[1] ?? '';
    const relic = resolveRelicByName(innerName);
    const card = relic ? undefined : resolveCardByName(innerName);
    if (relic) {
      out += `<span class="event-inline-ref is-relic" data-event-relic-tip="${escapeHtml(relic.id)}">【${escapeHtml(innerName)}】</span>`;
    } else if (card) {
      out += `<span class="event-inline-ref is-card" data-event-card-tip="${escapeHtml(card.id)}">【${escapeHtml(innerName)}】</span>`;
    } else {
      out += escapeHtml(match[0]);
    }
    lastIdx = re.lastIndex;
  }
  out += escapeHtml(text.slice(lastIdx));
  return out;
}

function buildRelicTooltipPayload(relic: RelicDef): TooltipPayload {
  return {
    title: `${relic.icon ?? '🏅'} ${relic.name}`,
    subtitle: `${RARITY_LABEL[relic.rarity] ?? relic.rarity}遗物`,
    body: relic.text,
  };
}

function buildCardOnlyTooltipPayload(cardId: string): TooltipPayload | null {
  const inst = toReadonlyCardInstance(cardId);
  if (!inst) return null;
  return buildCardTooltipData(null, inst, inst.text, {});
}

interface CollectedChoiceEntities {
  cardIds: string[];
  relicIds: string[];
  crafts: CardCraftKind[];
  memberDefId?: string;
}

function collectFromStaticEffects(defChoice: EventChoiceDef | undefined, out: CollectedChoiceEntities): void {
  if (!defChoice) return;
  for (const eff of defChoice.effects) {
    if (eff.type === 'add_card_by_id') {
      out.cardIds.push(eff.cardId);
      if (eff.altCardId) out.cardIds.push(eff.altCardId);
    } else if (eff.type === 'remove_card_by_id') {
      out.cardIds.push(eff.cardId);
    } else if (eff.type === 'add_relic_by_id') {
      out.relicIds.push(eff.relicId);
      if (eff.fallbackRelicId) out.relicIds.push(eff.fallbackRelicId);
    } else if (eff.type === 'remove_relic_by_id') {
      out.relicIds.push(eff.relicId);
    } else if (eff.type === 'pick_relic_from_list') {
      out.relicIds.push(...eff.relicIds);
    } else if (eff.type === 'add_next_battle_nervous') {
      out.cardIds.push('status_nervous');
    } else if (eff.type === 'pick_card_craft') {
      out.crafts.push(...eff.crafts);
    } else if (eff.type === 'apply_random_card_craft' || eff.type === 'craft_and_copy_deck_card') {
      out.crafts.push(eff.craft);
    }
  }
}

function collectEntitiesForChoice(
  def: EventDef,
  state: RunState,
  choice: EventChoiceTipInput,
): CollectedChoiceEntities {
  const out: CollectedChoiceEntities = {
    cardIds: [],
    relicIds: [],
    crafts: [],
    memberDefId: choice.memberDefId,
  };

  if (def.id === 'evt_act1_crazy_thursday' && choice.id === 'thursday_pocket') {
    out.relicIds.push(state.gold <= 50 ? 'relic_crazy_thursday' : 'relic_konbini_stamp');
  } else if (def.id === 'evt_act3_scalper_stall' && choice.id === 'scalper_ticket') {
    out.relicIds.push('relic_miracle_ticket');
    if (state.gold < 90) out.cardIds.push('curse_lyric_freeze');
  } else if (def.kind === 'dynamic_member_crisis' && choice.id === 'crisis_persuade' && state.gold < 75) {
    out.cardIds.push('token_stage_fright');
  } else {
    collectFromStaticEffects(def.choices.find((c) => c.id === choice.id), out);
  }

  const scanText = `${choice.label} ${choice.resultHint}`;
  for (const m of scanText.matchAll(/【([^】]+)】/g)) {
    const name = m[1] ?? '';
    const relic = resolveRelicByName(name);
    if (relic) { out.relicIds.push(relic.id); continue; }
    const card = resolveCardByName(name);
    if (card) out.cardIds.push(card.id);
  }

  out.cardIds = [...new Set(out.cardIds)].filter((id) => CARD_BY_ID.has(id));
  out.relicIds = [...new Set(out.relicIds)].filter((id) => RELIC_BY_ID.has(id));
  out.crafts = [...new Set(out.crafts)];
  return out;
}

export function buildChoiceTooltipPayload(
  def: EventDef,
  state: RunState,
  choice: EventChoiceTipInput,
): TooltipPayload | null {
  const entities = collectEntitiesForChoice(def, state, choice);
  const { cardIds, relicIds, crafts, memberDefId } = entities;
  const totalCount = cardIds.length + relicIds.length + crafts.length + (memberDefId ? 1 : 0);
  if (totalCount === 0) return null;

  if (cardIds.length === 1 && totalCount === 1) {
    return buildCardOnlyTooltipPayload(cardIds[0]!);
  }
  if (relicIds.length === 1 && totalCount === 1) {
    const relic = RELIC_BY_ID.get(relicIds[0]!);
    return relic ? buildRelicTooltipPayload(relic) : null;
  }

  const entries: GlossaryEntry[] = [];
  for (const rid of relicIds) {
    const relic = RELIC_BY_ID.get(rid);
    if (relic) {
      entries.push({
        term: `${relic.icon ?? '🏅'} ${relic.name}（${RARITY_LABEL[relic.rarity] ?? relic.rarity}遗物）`,
        desc: relic.text,
      });
    }
  }
  for (const cid of cardIds) {
    const card = CARD_BY_ID.get(cid);
    if (card) {
      const cLabel = COLOR_LABEL[card.color] ?? card.color;
      const rLabel = RARITY_LABEL[card.rarity] ?? card.rarity;
      entries.push({
        term: `🃏 ${card.name}（${cLabel}/${rLabel}）`,
        desc: card.text,
      });
    }
  }
  for (const craft of crafts) {
    const meta = CARD_CRAFT_META[craft];
    if (meta) {
      entries.push({ term: `💎 工艺「${meta.badge}」`, desc: meta.desc });
    }
  }
  if (memberDefId) {
    const mDef = MEMBER_BY_ID.get(memberDefId);
    const mRun = state.members.find((m) => m.defId === memberDefId);
    if (mDef) {
      const star = mRun?.star ?? 1;
      const passive = getMemberPassive(mDef, star);
      const base = getMemberBaseScore(mDef, 1) + (mRun?.rehearsalScoreBonus ?? 0) + (mRun?.permBaseScoreBonus ?? 0);
      const sig = CARD_BY_ID.get(getMemberBoundCardId(mDef, star));
      if (totalCount === 1) {
        return {
          title: `${mDef.name} (${mDef.rarity} · ${renderMemberStarsText(star, mDef.rarity)})`,
          subtitle: `当前基础能力 ${base} · ${passive.title}`,
          body: passive.desc,
          entries: sig ? [{ term: `绑定牌《${sig.name}》`, desc: sig.text }] : undefined,
        };
      }
      entries.unshift({
        term: `🎸 ${mDef.name} (${mDef.rarity} · ${renderMemberStarsText(star, mDef.rarity)} · 基础 ${base})`,
        desc: `${passive.title}：${passive.desc}`,
      });
    }
  }

  return {
    title: choice.label,
    subtitle: '关联卡牌 / 遗物预览',
    body: choice.resultHint,
    entries,
  };
}

/** 绑定事件选项、行内【卡/遗物】标签、待选遗物及掉落芯片的悬停 Tooltip */
export function bindEventChoiceAndLootTooltips(
  mount: HTMLElement,
  def: EventDef,
  state: RunState,
  choices: readonly EventChoiceTipInput[],
): void {
  const tooltip = getSharedCardTooltip();
  const choiceTipMap = new Map<string, TooltipPayload>();
  for (const c of choices) {
    const tip = buildChoiceTooltipPayload(def, state, c);
    if (tip) choiceTipMap.set(c.id, tip);
  }

  const showChoiceTip = (btn: HTMLElement, x: number, y: number) => {
    const tip = choiceTipMap.get(btn.dataset.choiceId ?? '');
    if (tip) {
      tooltip.show(tip, x, y, { anchorEl: btn, preferSide: 'left', padAnchorX: 8 });
    }
  };

  mount.querySelectorAll<HTMLElement>('[data-choice-id]').forEach((btn) => {
    if (!choiceTipMap.has(btn.dataset.choiceId ?? '')) return;
    btn.addEventListener('pointerenter', (e) => showChoiceTip(btn, e.clientX, e.clientY));
    btn.addEventListener('pointerleave', () => tooltip.hide());
  });

  const bindEntityTip = (
    el: HTMLElement,
    getPayload: () => TooltipPayload | null,
    preferSide: 'top' | 'left',
  ) => {
    const tip = getPayload();
    if (!tip) return;
    el.addEventListener('pointerenter', (e) => {
      e.stopPropagation();
      tooltip.show(tip, e.clientX, e.clientY, { anchorEl: el, preferSide, padAnchorX: 6 });
    });
    el.addEventListener('pointerleave', (e) => {
      const parentChoice = el.closest<HTMLElement>('[data-choice-id]');
      const rel = e.relatedTarget;
      if (parentChoice && rel instanceof Node && parentChoice.contains(rel)) {
        showChoiceTip(parentChoice, e.clientX, e.clientY);
        return;
      }
      tooltip.hide();
    });
  };

  mount.querySelectorAll<HTMLElement>('[data-event-card-tip]').forEach((el) => {
    const side = el.classList.contains('event-inline-ref') ? 'top' : 'left';
    bindEntityTip(el, () => buildCardOnlyTooltipPayload(el.dataset.eventCardTip ?? ''), side);
  });

  mount.querySelectorAll<HTMLElement>('[data-event-relic-tip]').forEach((el) => {
    const side = el.classList.contains('event-inline-ref') ? 'top' : 'left';
    bindEntityTip(el, () => {
      const relic = RELIC_BY_ID.get(el.dataset.eventRelicTip ?? '');
      return relic ? buildRelicTooltipPayload(relic) : null;
    }, side);
  });

  mount.querySelectorAll<HTMLElement>('[data-choice-id], #btn-event-leave').forEach((btn) => {
    btn.addEventListener('click', () => hideSharedCardTooltip(), true);
  });
}
