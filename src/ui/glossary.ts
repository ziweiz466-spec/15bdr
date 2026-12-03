/**
 * 统一词条字典 & 可试探隐藏机制悬浮文案生成
 */
import type { MemberDef } from '../content/types';
import type { BattleState, CardInstance, MemberSlot } from '../game/battle-types';
import type { EvictionPreview, ModifierNote } from '../game/card-preview';

export interface GlossaryEntry {
  term: string;
  desc: string;
}

export const KEYWORD_GLOSSARY: Record<string, string> = {
  投入: '将卡牌放到后台堆栈的【顶部】（index 0）。后台满格时，顶部投入会顶出最底部的卡牌。',
  埋入: '将卡牌放到后台堆栈的【底部】。后台满格时，底部埋入会顶出最顶部的卡牌。',
  解放: '支付代价：从后台【顶部】移出卡牌进入弃牌堆（若为状态牌则直接销毁）。',
  消耗: '本场战斗永久移除出循环（放入消耗堆）；若为状态牌则直接销毁。',
  前置需求: '卡牌包含前置代价，场上无合法目标或数量不足时禁止打出（不可空放）。',
  取回: '从后台【顶部】拿回手牌（受 10 张手牌上限限制，状态牌离开后台直接销毁）。',
  保留: '回合结束时不进入弃牌堆，保留在手牌中。',
  后台支援: '在后台区持续生效；演奏阶段触发效果后【继续留驻后台】。',
  后台演出: '演奏阶段从后台顶→底触发效果，结算后【自动移入弃牌堆】。',
  手牌演出: '留在手牌中，在【演奏】阶段的手牌区块触发效果。',
  气势: '正面状态牌（后台占 1 格，同名自动叠层）：每层使红牌给角色加能力值时额外 +2；离场销毁。',
  紧张: '紫色负面状态牌（后台占 1 格，同名自动叠层）：演奏到后台区块时每层使本次基础分 -6（最低扣至 0），结算后自动 -1 层（归 0 销毁）；离场销毁。',
  状态: '状态牌在后台自动合并同名层数（不触发满格顶出）；离开后台时直接销毁。',
  C位: '固定指【3 号位】角色，吃聚光灯和多种位置联动。',
  边路: '指队伍两端的【1 号位】与【5 号位】角色。',
};

const SECRET_TUNING_BRANCHES: { key: string; label: string; desc: string }[] = [
  { key: 'secret_tuning:red', label: '红牌', desc: '随机 1 名角色永久能力值 +2' },
  { key: 'secret_tuning:blue', label: '蓝牌', desc: '抽 2 张牌' },
  { key: 'secret_tuning:yellow', label: '黄牌', desc: '全体角色本回合能力倍率 +0.15' },
  { key: 'secret_tuning:status', label: '状态牌', desc: '3 号位角色本回合能力值 +6' },
];

const ECHO_BLANK_BRANCHES: { key: string; label: string; desc: string }[] = [
  { key: 'echo_blank:liberate', label: '被解放', desc: '3 号位角色本回合能力值 +8' },
  { key: 'echo_blank:consume', label: '被消耗', desc: '全体角色本回合能力倍率 +0.15' },
  { key: 'echo_blank:evict', label: '被挤出', desc: '抽 1 张牌' },
];

export function formatHiddenMechanicRows(
  hiddenId: 'secret_tuning' | 'echo_blank',
  discovered: readonly string[],
): GlossaryEntry[] {
  const branches = hiddenId === 'secret_tuning' ? SECRET_TUNING_BRANCHES : ECHO_BLANK_BRANCHES;
  const anyDiscovered = branches.some((b) => discovered.includes(b.key));
  if (!anyDiscovered) {
    return [{ term: '✨ 尚待发掘的共鸣…', desc: '通过实际触发不同交互方式，永久解锁此牌的隐藏共鸣分支说明。' }];
  }
  return branches.map((b) => ({
    term: discovered.includes(b.key) ? `✓ ${b.label}` : `? ${b.label}`,
    desc: discovered.includes(b.key) ? b.desc : '尚待发掘…',
  }));
}

export function buildCardTooltipData(
  state: BattleState,
  card: CardInstance,
  dynamicText: string,
  extra: {
    unplayableReason?: string;
    conditionBadge?: string;
    eviction?: EvictionPreview | null;
    modifierNotes?: ModifierNote[];
  },
): { title: string; subtitle: string; body: string; entries: GlossaryEntry[] } {
  const colorLabel: Record<string, string> = {
    red: '红牌 · 角色加分/倍率',
    blue: '蓝牌 · 调度/后台空间',
    yellow: '黄牌 · 演奏倍率/支援',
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
    entries.push({ term: '⚠ 满格顶出预警', desc: `${pos}将顶出「${extra.eviction.evicted.name}」（${dest}）` });
  }

  if (card.hiddenMechanicId) {
    entries.push(...formatHiddenMechanicRows(card.hiddenMechanicId, state.discoveredMechanics));
  }

  for (const kw of card.keywords) {
    const desc = KEYWORD_GLOSSARY[kw];
    if (desc && !entries.some((e) => e.term === kw)) entries.push({ term: kw, desc });
  }
  for (const term of ['C位', '边路', '气势', '紧张']) {
    if ((card.text.includes(term) || card.text.includes('3 号位') || card.text.includes('1 号位')) && !entries.some((e) => e.term === term)) {
      if (term === 'C位' && !card.text.includes('3 号位') && !card.text.includes('C 位')) continue;
      if (term === '边路' && !card.text.includes('1 号位') && !card.text.includes('5 号位')) continue;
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
  const posTag = slot.slotIndex === 2 ? '3 号位（C 位）' : slot.slotIndex === 0 || slot.slotIndex === 4 ? `${slot.slotIndex + 1} 号位（边路）` : `${slot.slotIndex + 1} 号位`;
  const entries: GlossaryEntry[] = [];
  if (def) {
    entries.push({
      term: `LV1 · ${def.lv1Title ?? '基础被动'}${slot.level >= 1 ? ' [已激活]' : ' [未解锁]'}`,
      desc: def.lv1Desc,
    });
    entries.push({
      term: `LV3 · ${def.lv3Title ?? '觉醒被动'}${slot.level >= 3 ? ' [已激活]' : ' [需LV3]'}`,
      desc: def.lv3Desc,
    });
  }
  return {
    title: `${slot.name}（LV${slot.level}）`,
    subtitle: `${posTag} · 费用 ${def?.cost ?? '-'} 块`,
    body: `基础 ${slot.baseScore} + 永久 ${slot.permBonus} + 临时 ${slot.tempBonus}，个人倍率 ×${slot.personalMult.toFixed(2)}`,
    entries,
  };
}
