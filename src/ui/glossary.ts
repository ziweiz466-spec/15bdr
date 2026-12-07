/**
 * 统一词条字典、卡面关键词加粗高亮与悬浮文案生成（含卡牌/角色工艺释义）
 */
import { CARD_BY_ID, getMemberBoundCardId, getMemberPassive } from '../content/catalog';
import type { MemberDef, MemberStar } from '../content/types';
import type { BattleState, CardInstance, MemberSlot } from '../game/battle-types';
import type { EvictionPreview, ModifierNote } from '../game/card-preview';
import { getCardCraftMeta, MEMBER_CRAFT_META } from '../game/crafts';
import { getMemberCurrentScore } from '../game/scoring';

export interface GlossaryEntry {
  term: string;
  desc: string;
}

export const KEYWORD_GLOSSARY: Record<string, string> = {
  投入: '将卡牌放到后台堆栈的【顶部】（index 0）。后台默认 6 格硬上限，满格时无法直接入场（需先清理栈顶或靠黄牌 1 换 1 置换）。',
  入场: '防逃课铁律①：必须通过正常打出并支付代价进入后台才触发的演出效果；被其他牌直接「置入」后台时绝不触发入场。',
  置入: '防逃课铁律②：不经打出直接塞入后台；普通调度卡仅能置入非驻场手牌，且不会触发入场效果。',
  驻场: '支付代价进入后台后持续占格生效的装备光环（不随演奏离场）。',
  埋入: '特化动词：将卡牌放到后台堆栈的【底部】。默认遵循后台硬上限；仅带「顶出/溢出」效果时才挤掉顶部。',
  顶出: '特化规则改写：打破后台 6 格硬上限，满格入场时挤掉另一端的卡牌（普通牌进弃牌堆，状态牌销毁）。',
  解放: '支付代价：从后台【顶部】移出卡牌进入弃牌堆（若为状态牌或离场销毁牌则直接销毁）。',
  消耗: '本场战斗永久移除出循环（放入消耗堆）；若为状态牌则直接销毁。',
  消耗后台: '将后台区指定卡牌移出本场战斗（放入消耗堆；状态牌或离场销毁牌则直接销毁，但仍计入离场触发）。',
  前置需求: '卡牌包含前置代价，场上无合法目标、数量不足或后台满格无腾格时禁止打出（不可空放）。',
  取回: '特化动词：从后台【顶部】拿回手牌（受 10 张手牌上限限制，状态牌离开后台直接销毁）。',
  保留: '回合结束时不进入弃牌堆，保留在手牌中。',
  锁位: '本回合锁定当前站位，不可拖动或与他人换位；回合结束自动解除。',
  弃置: '将手牌移入弃牌堆；部分强力爆发红牌需先支付弃牌代价。',
  弃置触发: '当本牌因其他牌的弃置代价进入弃牌堆时，自动触发额外效果。',
  抽取: '从抽牌堆顶抽取卡牌加入手牌（受手牌上限限制；牌库抽空时自动将弃牌堆洗入）。',
  生成: '本场战斗临时创造衍生牌或状态牌（不永久加入主牌组）。',
  免费打出: '无需支付手牌位置，直接自动打出目标卡牌并结算其效果。',
  离场销毁: '占 1 格后台的衍生资源牌，离开后台时直接销毁（不进弃牌堆），但仍计入离场触发。',
  后台支援: '在后台区持续生效；演奏阶段触发效果后【继续留驻后台】。',
  后台演出: '演奏阶段从后台顶→底触发效果，结算后【自动移入弃牌堆】。',
  手牌演出: '留在手牌中，在【演奏】阶段的手牌区块触发效果。',
  独立倍率: '以乘算（×N）叠入全队总倍率，与基础倍率及不同来源的独立倍率相乘，不设上限。',
  气势: '正面状态牌（后台占 1 格，同名自动叠层）：每层使红牌给角色加能力值时额外 +2；离场销毁。',
  紧张: '紫色负面状态牌（后台占 1 格，同名自动叠层）：演奏到后台区块时每层使本次基础分 -15（常驻占格，需主动解放/消耗/清除）；离场销毁。',
  状态: '状态牌在后台自动合并同名层数（不占新格、不受满格硬上限阻挡）；离开后台时直接销毁。',
  诅咒: '永久加入主牌组的黑色负面牌，无法打出；留手时在回合末触发惩罚，可在商店或事件中删牌移除。',
  杂音: '灰色占位废牌，投入后台无增益效果，可作为解放燃料或在商店/事件中删牌移除。',
  小石头: '衍生资源牌（白·离场销毁）：占 1 格后台，可被高松灯招牌卡集中消耗转化面板与倍率。',
  抹茶芭菲: '衍生红牌（消耗）：使要乐奈本回合能力值 +4；可触发乐奈 2★/3★ 被动与招牌卡联动。',
  空白筹备: '衍生垫脚牌（白·离场销毁）：占 1 格后台，可作为解放或消耗后台的廉价燃料。',
  C位: '固定指【3 号位】角色，吃聚光灯和多种位置联动。',
  边路: '指队伍两端的【1 号位】与【5 号位】角色。',
};

/** 卡面正文自动加粗高亮的机制关键词表（按长度降序，避免短词抢先切分长词） */
const INLINE_HIGHLIGHT_TERMS: readonly string[] = [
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
  '空白筹备',
  '小石头',
  '被弃置时',
  '1/5 号位',
  '3 号位',
  'C位',
  'C 位',
  '边路',
  '入场',
  '置入',
  '驻场',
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
  '紧张',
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
  { pattern: /无法打出/, term: '诅咒' },
  { pattern: /入场/, term: '入场' },
  { pattern: /置入/, term: '置入' },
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
  { pattern: /紧张/, term: '紧张' },
  { pattern: /小石头/, term: '小石头' },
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
  const pushGlossary = (term: string): void => {
    const desc = KEYWORD_GLOSSARY[term];
    if (desc && !entries.some((e) => e.term === term)) {
      entries.push({ term, desc });
    }
  };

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

  const craftMeta = getCardCraftMeta(card.craft);
  if (craftMeta) {
    const extraInfo =
      craftMeta.id === 'emboss' && card.nativeRetain
        ? `本牌已有原生「保留」，触发时转为基本分 +${craftMeta.alreadyRetainFlatScore ?? 8}`
        : craftMeta.desc;
    entries.push({
      term: `工艺 · ${craftMeta.badge}`,
      desc: extraInfo,
    });
  }

  for (const kw of card.keywords) {
    pushGlossary(kw);
  }
  if (card.backstagePerform) pushGlossary('后台演出');
  if (card.backstageSupport) pushGlossary('后台支援');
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
  if (slot.craft) {
    const craftMeta = MEMBER_CRAFT_META[slot.craft];
    entries.push({
      term: `角色工艺 · ${craftMeta.badge}（${craftMeta.name}）`,
      desc: craftMeta.desc,
    });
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
