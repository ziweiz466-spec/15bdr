/**
 * 统一词条字典与悬浮文案生成（V4.5 全透明规则，已废弃可试探隐藏共鸣）
 */
import { CARD_BY_ID, getMemberBoundCardId, getMemberPassive } from '../content/catalog';
import type { MemberDef, MemberStar } from '../content/types';
import type { BattleState, CardInstance, MemberSlot } from '../game/battle-types';
import type { EvictionPreview, ModifierNote } from '../game/card-preview';
import { getMemberCurrentScore } from '../game/scoring';

export interface GlossaryEntry {
  term: string;
  desc: string;
}

export const KEYWORD_GLOSSARY: Record<string, string> = {
  投入: '将卡牌放到后台堆栈的【顶部】（index 0）。后台默认 6 格硬上限，满格时无法直接入场（需先清理栈顶或靠黄牌 1 换 1 置换）。',
  埋入: '特化动词：将卡牌放到后台堆栈的【底部】。默认遵循后台硬上限；仅带「顶出/溢出」效果时才挤掉顶部。',
  顶出: '特化规则改写：打破后台 6 格硬上限，满格入场时挤掉另一端的卡牌（普通牌进弃牌堆，状态牌销毁）。',
  解放: '支付代价：从后台【顶部】移出卡牌进入弃牌堆（若为状态牌则直接销毁）。',
  消耗: '本场战斗永久移除出循环（放入消耗堆）；若为状态牌则直接销毁。',
  前置需求: '卡牌包含前置代价，场上无合法目标、数量不足或后台满格无腾格时禁止打出（不可空放）。',
  取回: '特化动词：从后台【顶部】拿回手牌（受 10 张手牌上限限制，状态牌离开后台直接销毁）。',
  保留: '回合结束时不进入弃牌堆，保留在手牌中。',
  锁位: '本回合锁定当前站位，不可拖动或与他人换位；回合结束自动解除。',
  弃置: '将手牌移入弃牌堆；部分强力爆发红牌需先支付弃牌代价。',
  弃置触发: '当本牌因其他牌的弃置代价进入弃牌堆时，自动触发额外效果。',
  离场销毁: '占 1 格后台的衍生资源牌，离开后台时直接销毁（不进弃牌堆），但仍计入离场触发。',
  后台支援: '在后台区持续生效；演奏阶段触发效果后【继续留驻后台】。',
  后台演出: '演奏阶段从后台顶→底触发效果，结算后【自动移入弃牌堆】。',
  手牌演出: '留在手牌中，在【演奏】阶段的手牌区块触发效果。',
  气势: '正面状态牌（后台占 1 格，同名自动叠层）：每层使红牌给角色加能力值时额外 +2；离场销毁。',
  紧张: '紫色负面状态牌（后台占 1 格，同名自动叠层）：演奏到后台区块时每层使本次基础分 -6（最低扣至 0），结算后自动 -1 层（归 0 销毁）；离场销毁。',
  状态: '状态牌在后台自动合并同名层数（不占新格、不受满格硬上限阻挡）；离开后台时直接销毁。',
  C位: '固定指【3 号位】角色，吃聚光灯和多种位置联动。',
  边路: '指队伍两端的【1 号位】与【5 号位】角色。',
};

export function buildCardTooltipData(
  _state: BattleState | null,
  card: CardInstance,
  dynamicText: string,
  extra: {
    unplayableReason?: string;
    conditionBadge?: string;
    eviction?: EvictionPreview | null;
    modifierNotes?: ModifierNote[];
    originLabel?: string;
  },
): { title: string; subtitle: string; body: string; entries: GlossaryEntry[] } {
  const colorLabel: Record<string, string> = {
    red: '红牌 · 角色输出/爆发',
    blue: '蓝牌 · 调度/跨回合存费',
    yellow: '黄牌 · 全队倍率/后台装备',
    green: `绿色正面状态 · 当前 ${card.stacks} 层`,
    purple: `紫色负面状态 · 当前 ${card.stacks} 层`,
    black: '黑牌 · 永久诅咒',
    gray: '灰牌 · 杂音废牌',
    white: '白牌 · 无色中立',
    prism: '彩牌 · 全色（视作红/蓝/黄）',
  };

  const entries: GlossaryEntry[] = [];
  for (const note of extra.modifierNotes ?? []) {
    entries.push({ term: note.label, desc: note.detail });
  }
  if (extra.conditionBadge) entries.push({ term: '条件已激活', desc: extra.conditionBadge });
  if (extra.unplayableReason) entries.push({ term: '暂不可打出', desc: extra.unplayableReason });
  if (extra.eviction) {
    const dest = extra.eviction.destroysStatus ? '直接销毁' : '进入弃牌堆';
    const pos = extra.eviction.position === 'top' ? '顶部投入' : '底部埋入';
    entries.push({ term: '⚠ 特化溢出顶出', desc: `${pos}将顶出「${extra.eviction.evicted.name}」（${dest}）` });
  }

  for (const kw of card.keywords) {
    const desc = KEYWORD_GLOSSARY[kw];
    if (desc && !entries.some((e) => e.term === kw)) entries.push({ term: kw, desc });
  }
  for (const term of ['C位', '边路', '气势', '紧张', '锁位']) {
    if (
      (card.text.includes(term) || card.text.includes('3 号位') || card.text.includes('1 号位')) &&
      !entries.some((e) => e.term === term)
    ) {
      if (term === 'C位' && !card.text.includes('3 号位') && !card.text.includes('C 位')) continue;
      if (term === '边路' && !card.text.includes('1 号位') && !card.text.includes('5 号位')) continue;
      if (term === '锁位' && !card.text.includes('锁位')) continue;
      const desc = KEYWORD_GLOSSARY[term];
      if (desc) entries.push({ term, desc });
    }
  }

  return {
    title: card.name,
    subtitle: colorLabel[card.color] ?? card.color,
    body: dynamicText,
    entries,
  };
}

export function buildMemberTooltipData(
  slot: MemberSlot,
  def: MemberDef | undefined,
): { title: string; subtitle: string; body: string; entries: GlossaryEntry[] } {
  const posTag =
    slot.slotIndex === 2
      ? '3 号位（C 位）'
      : slot.slotIndex === 0 || slot.slotIndex === 4
        ? `${slot.slotIndex + 1} 号位（边路）`
        : `${slot.slotIndex + 1} 号位`;
  const current = getMemberCurrentScore(slot);
  const entries: GlossaryEntry[] = [];
  if (slot.locked) {
    entries.push({ term: '🔒 锁位', desc: KEYWORD_GLOSSARY['锁位']! });
  }
  const star: MemberStar = (slot.star ?? (slot.level >= 1 ? slot.level : 1)) as MemberStar;
  const rarity = slot.rarity ?? def?.rarity ?? 'R';
  if (def) {
    const curPassive = getMemberPassive(def, star);
    entries.push({
      term: `${rarity === 'N' ? 'N 被动' : `${star}★ 被动`} · ${curPassive.title}`,
      desc: curPassive.desc,
    });
    const boundCard = CARD_BY_ID.get(getMemberBoundCardId(def, star));
    if (boundCard) {
      entries.push({
        term: `${rarity === 'N' ? '随行工具牌' : `${star}★ 绑定招牌卡`} · 《${boundCard.name}》`,
        desc: boundCard.text,
      });
    }
    if (rarity !== 'N' && star < 3) {
      const nextStar = (star + 1) as MemberStar;
      const nextPassive = getMemberPassive(def, nextStar);
      entries.push({
        term: `下一档 ${nextStar}★ · ${nextPassive.title}`,
        desc: nextPassive.desc,
      });
    }
  }
  return {
    title: `${slot.name}（${rarity}${rarity === 'N' ? '' : ` · ${'★'.repeat(star)}`}）`,
    subtitle: `${posTag} · ${rarity === 'N' ? 'N 卡路人（不可升星）' : `${star}★ 核心乐手`}`,
    body: `当前能力值 ${current}（基础 ${slot.baseScore} + 永久 ${slot.permBonus} + 临时 ${slot.tempBonus}）`,
    entries,
  };
}
