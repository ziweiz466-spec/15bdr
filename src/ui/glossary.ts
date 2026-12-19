/**
 * 统一词条字典、卡面关键词加粗高亮与悬浮文案生成（含卡牌/角色工艺释义）
 */
import { CARD_BY_ID, getMemberBoundCardId, getMemberPassive } from '../content/catalog';
import type { MemberDef, MemberStar } from '../content/types';
import type { BattleState, CardInstance, MemberSlot } from '../game/battle-types';
import type { EvictionPreview, ModifierNote } from '../game/card-preview';
import { getCardCraftMeta } from '../game/crafts';
import { getMemberCurrentScore } from '../game/scoring';

export interface GlossaryEntry {
  term: string;
  desc: string;
}

export const KEYWORD_GLOSSARY: Record<string, string> = {
  投入: '将卡牌放到后台顶部；满 6 格时需先腾出空位。',
  驻场: '留在后台持续生效，演奏后不会离场。',
  后台演出: '演奏时从顶到底依次触发效果，演完后自动进入弃牌堆。',
  后台支援: '留在后台持续生效，演奏后不会离场。',
  解放: '将后台顶部的牌移入弃牌堆（状态牌与衍生牌直接销毁）。',
  消耗: '本场战斗移出牌局；状态牌与衍生牌直接销毁。',
  消耗后台: '将后台指定卡牌移出本场战斗（仍触发离场效果）。',
  取回: '将后台卡牌拿回手牌（受手牌上限限制，状态牌直接销毁）。',
  埋入: '将卡牌放到后台最底部。',
  顶出: '后台满格时挤出另一端的牌（普通牌进弃牌堆，状态牌销毁）。',
  保留: '回合结束时留在手牌中，不会被弃置。',
  锁位: '本回合锁定当前位置，无法换位；回合结束解除。',
  弃置: '将手牌移入弃牌堆。',
  弃置触发: '因其他牌的效果被弃置时，自动触发额外效果。',
  手牌演出: '留在手牌中，在演奏阶段触发效果。',
  独立倍率: '以乘算（×N）叠入总倍率，与其他倍率相乘生效。',
  免费打出: '直接自动打出目标牌并结算其效果。',
  离场销毁: '离开后台时直接销毁，不进入弃牌堆。',
  气势: '后台正面状态，同名自动叠层。每层使红牌加分额外 +2。',
  余韵: '后台正面状态，同名自动叠层。每层使演奏倍率 +0.15，演奏后消去 1 层。',
  和声: '后台正面状态，同名自动叠层。每层使演奏时全队基础分 +2。',
  灵感: '后台正面状态（上限 2 层）。每层使回合初多抽 1 牌，触发后消去。',
  紧张: '后台负面状态，默认入栈底且同名自动叠层。每层使演奏基本分 -8。',
  破音: '后台负面状态，默认入栈底且同名自动叠层。每层使全队基础倍率 -0.15（最低保留 0.2）。',
  走神: '后台负面状态，默认入栈底且同名自动叠层。每层回合初抽牌后选择弃 1 张手牌（至多减至 2 张）。',
  僵直: '后台负面状态，默认入栈底且同名自动叠层。回合初每层随机锁位 1 名角色，离场销毁。',
  复制: '复制指定目标牌，生成的临时牌默认自带【消耗】。',
  抽到自动打出: '抓入手牌瞬间自动触发效果并离场，不占出牌动作与手牌位。',
  状态: '同名状态在后台自动叠层不占新格，计数效果按层数统计，离场时直接销毁。',
  衍生: '战斗中生成的临时白色卡牌或后台状态牌，消耗或离开后台时直接销毁。',
  衍生物: '战斗中生成的临时白色卡牌（含小石头/星屑/小点心/草莓蛋糕/抹茶芭菲/节拍地雷等）与后台绿/紫状态牌的统称。',
  诅咒: '无法打出的黑色负面牌，留手触发惩罚，可通过删牌移除。',
  杂音: '无额外效果的白色废牌，可当后台燃料或通过删牌移除。',
  小石头: '后台衍生牌，可被高松灯招牌卡集中消耗，离场销毁。',
  星屑: '后台衍生牌，可作消耗或后台燃料，离场销毁。',
  抹茶芭菲: '消耗型衍生红牌，使要乐奈本回合能力值 +4。',
  小点心: '消耗型衍生白牌，使平泽唯本回合能力值 +4。',
  草莓蛋糕: '消耗型衍生白牌，使 1 名角色本回合能力值 +5，战后 +3 金。',
  空白筹备: '后台衍生牌，可作解放或消耗燃料，离场销毁。',
  限时: '投入后台、在场持续生效；回合末 -1，归 0 结算后离场，不被加速效果缩短。',
  倒计时: '投入后台，回合末 -1，归 0 爆发后离场（可被加速与条件推进，提前离场重置）。',
  酝酿: '满足条件即刻成长，本场战斗永久保留、不重置（单回合每卡触发上限 4 次）。',
  固有: '战斗第 1 回合必定抓入手牌。',
  连击: '本回合上一张打出的牌与本牌颜色相同（彩牌视作任意色，既可接在任何颜色后触发连击，也可为下一张任意颜色牌铺垫连击）。',
  预知: '查看牌库顶 N 张牌，任选任意张直接弃置（触发卡牌自身被弃效果及弃牌角色被动），其余按原序放回牌库顶。',
  节拍地雷: '抽到时自动打出的衍生红牌：随机 1 名角色本回合 +12 并消耗。',
  任务: '打出进入后台后占 1 格，仅在后台区时记录任务进度；达成瞬间自动消耗并永久生效，同类任务可多次完成叠加。',
  翻面: 'Ave Mujica 专属机制，满足条件后切换至里·假面形态并改变被动效果。',
  C位: '队伍中间的 3 号位，享受多种位置联动。',
  边路: '队伍两端的 1 号位与 5 号位。',
};

/** 卡面正文自动加粗高亮的机制关键词表（按长度降序，避免短词抢先切分长词） */
const INLINE_HIGHLIGHT_TERMS: readonly string[] = [
  '抽到自动打出',
  '消耗后台',
  '离场销毁',
  '后台演出',
  '后台支援',
  '手牌演出',
  '弃置触发',
  '独立倍率',
  '免费打出',
  '无法打出',
  '抹茶芭菲',
  '草莓蛋糕',
  '空白筹备',
  '顺色连击',
  '节拍地雷',
  '倒计时',
  '限时',
  '小石头',
  '小点心',
  '被弃置时',
  '1/5 号位',
  '3 号位',
  'C位',
  'C 位',
  '边路',
  '驻场',
  '酝酿',
  '固有',
  '任务',
  '翻面',
  '预知',
  '连击',
  '投入',
  '埋入',
  '顶出',
  '解放',
  '消耗',
  '取回',
  '保留',
  '锁位',
  '弃置',
  '气势',
  '余韵',
  '和声',
  '灵感',
  '紧张',
  '破音',
  '走神',
  '僵直',
  '复制',
  '星屑',
  '衍生物',
  '衍生',
  '诅咒',
  '杂音',
];

const INLINE_HIGHLIGHT_RE = new RegExp(
  `(${INLINE_HIGHLIGHT_TERMS.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
  'g',
);

/** 对已做 HTML 转义的卡面正文片段执行关键词自动加粗引用高亮 */
export function highlightCardKeywordsHtml(escapedPlainText: string): string {
  if (!escapedPlainText) return '';
  return escapedPlainText.replace(INLINE_HIGHLIGHT_RE, '<strong class="kw-ref">$1</strong>');
}

/** 正文扫描别名 → KEYWORD_GLOSSARY 标准词条映射 */
const TEXT_SCAN_RULES: ReadonlyArray<{ pattern: RegExp; term: string }> = [
  { pattern: /消耗后台/, term: '消耗后台' },
  { pattern: /离场(?:时直接)?销毁/, term: '离场销毁' },
  { pattern: /后台演出/, term: '后台演出' },
  { pattern: /后台支援/, term: '后台支援' },
  { pattern: /手牌演出/, term: '手牌演出' },
  { pattern: /被弃置时|弃置触发/, term: '弃置触发' },
  { pattern: /独立倍率/, term: '独立倍率' },
  { pattern: /免费打/, term: '免费打出' },
  { pattern: /抽到(?:时)?自动打出/, term: '抽到自动打出' },
  { pattern: /无法打出/, term: '诅咒' },
  { pattern: /驻场/, term: '驻场' },
  { pattern: /投入/, term: '投入' },
  { pattern: /埋入/, term: '埋入' },
  { pattern: /顶出/, term: '顶出' },
  { pattern: /解放/, term: '解放' },
  { pattern: /消耗/, term: '消耗' },
  { pattern: /取回/, term: '取回' },
  { pattern: /保留/, term: '保留' },
  { pattern: /锁位/, term: '锁位' },
  { pattern: /弃置|随机弃|弃 \d/, term: '弃置' },
  { pattern: /气势/, term: '气势' },
  { pattern: /余韵/, term: '余韵' },
  { pattern: /和声/, term: '和声' },
  { pattern: /灵感/, term: '灵感' },
  { pattern: /紧张/, term: '紧张' },
  { pattern: /破音/, term: '破音' },
  { pattern: /走神/, term: '走神' },
  { pattern: /僵直/, term: '僵直' },
  { pattern: /复制/, term: '复制' },
  { pattern: /限时/, term: '限时' },
  { pattern: /倒计时/, term: '倒计时' },
  { pattern: /酝酿/, term: '酝酿' },
  { pattern: /固有/, term: '固有' },
  { pattern: /任务/, term: '任务' },
  { pattern: /翻面/, term: '翻面' },
  { pattern: /星屑/, term: '星屑' },
  { pattern: /草莓蛋糕/, term: '草莓蛋糕' },
  { pattern: /衍生物/, term: '衍生物' },
  { pattern: /衍生/, term: '衍生' },
  { pattern: /【?连击】?/, term: '连击' },
  { pattern: /预知/, term: '预知' },
  { pattern: /节拍地雷/, term: '节拍地雷' },
  { pattern: /小石头/, term: '小石头' },
  { pattern: /小点心/, term: '小点心' },
  { pattern: /抹茶芭菲|芭菲/, term: '抹茶芭菲' },
  { pattern: /空白筹备/, term: '空白筹备' },
  { pattern: /3\s*号位|C\s*位/, term: 'C位' },
  { pattern: /1\/5\s*号位|1\s*号位|5\s*号位|边路/, term: '边路' },
];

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
    red: '红牌 · 角色强化',
    blue: '蓝牌 · 过牌调度',
    yellow: '黄牌 · 后台倍率',
    green: `正面状态 · 当前 ${card.stacks} 层`,
    purple: `负面状态 · 当前 ${card.stacks} 层`,
    black: '黑牌 · 诅咒',
    white: '白牌 · 衍生/中立',
    prism: '彩牌 · 同时视作红/蓝/黄',
  };

  const entries: GlossaryEntry[] = [];
  const pushGlossary = (term: string): void => {
    const desc = KEYWORD_GLOSSARY[term];
    if (desc && !entries.some((e) => e.term === term)) {
      entries.push({ term, desc });
    }
  };

  for (const note of extra.modifierNotes ?? []) {
    entries.push({ term: note.label, desc: note.detail });
  }
  if (typeof card.countdown === 'number') {
    const isAura = card.cdType === 'aura';
    entries.push({
      term: isAura ? `⏳ 限时 ${card.countdown}` : card.countdown === 0 ? '⏳ 0T 激活态' : `⏳ 倒计时 ${card.countdown}`,
      desc: isAura
        ? `在场持续生效，回合末 -1，还剩 ${card.countdown} 次演奏后离场（不被加速缩短）。`
        : card.countdown === 0
          ? '已进入 0T 激活态，本回合演奏阶段结算完后离场。'
          : `停留在后台每回合末 -1，还剩 ${card.countdown} 回合后进入 0T 激活态。`,
    });
  }
  if ((card.brewSpec || card.handBrewPerTurn) && (card.brewBonus ?? 0) > 0) {
    entries.push({ term: `✨ 已酝酿 +${card.brewBonus}`, desc: `已${card.handBrewPerTurn ? '在手牌' : '在后台'}酝酿 ${card.brewTurns ?? 0} 回合，打出时数值自动叠加 +${card.brewBonus}。` });
  }
  if (extra.conditionBadge) entries.push({ term: '条件已激活', desc: extra.conditionBadge });
  if (extra.unplayableReason) entries.push({ term: '暂不可打出', desc: extra.unplayableReason });
  if (extra.eviction) {
    const dest = extra.eviction.destroysStatus ? '直接销毁' : '进入弃牌堆';
    const pos = extra.eviction.position === 'top' ? '顶部投入' : '底部埋入';
    entries.push({ term: '⚠ 满格顶出', desc: `${pos}将顶出「${extra.eviction.evicted.name}」（${dest}）` });
  }

  const craftMeta = getCardCraftMeta(card.craft);
  if (craftMeta) {
    entries.push({
      term: `工艺 · ${craftMeta.badge}`,
      desc: craftMeta.desc,
    });
  }

  for (const kw of card.keywords) {
    pushGlossary(kw);
  }
  if (card.backstagePerform) pushGlossary('后台演出');
  if (card.backstageSupport) pushGlossary('驻场');
  if (card.retain) pushGlossary('保留');
  if (card.exhaust) pushGlossary('消耗');
  if (card.destroyOnLeaveBackstage) pushGlossary('离场销毁');

  const scanText = `${card.text} ${dynamicText}`;
  for (const rule of TEXT_SCAN_RULES) {
    if (rule.pattern.test(scanText)) {
      pushGlossary(rule.term);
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
    const idx = Math.max(0, Math.min(2, star - 1));
    const isFlipped = Boolean(slot.flipped && def.maskPassives);
    const curPassive = isFlipped ? def.maskPassives![idx]! : getMemberPassive(def, star);
    entries.push({
      term: `${rarity === 'N' ? 'N 被动' : `${star}★ ${isFlipped ? '里·假面' : '被动'}`} · ${curPassive.title}`,
      desc: curPassive.desc,
    });
    if (def.maskAlias && def.maskPassives) {
      if (isFlipped) {
        entries.push({ term: `🎭 假面形态 · ${def.maskAlias}`, desc: '已翻面，里·假面被动持续生效。' });
      } else {
        const maskP = def.maskPassives[idx]!;
        entries.push({
          term: `🎭 翻面进度 ${slot.flipProgress ?? 0}/${slot.flipTarget ?? 3} → ${def.maskAlias}`,
          desc: `${def.flipConditionDesc ?? '满足条件后翻面'}；里形态：${maskP.desc}`,
        });
      }
    }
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
