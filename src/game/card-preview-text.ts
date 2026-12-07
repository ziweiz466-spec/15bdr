/**
 * 动态卡面文案 Token 变换与条件亮边判定（从 card-preview.ts 拆分，严守 350 行红线）
 * 纯逻辑模块，严禁依赖 DOM 或浏览器 API。
 */
import { cardMatchesColor, getStatusStacks } from './backstage';
import { getAffixFirstRedBonus } from './battle-affixes';
import type { BattleState, CardInstance } from './battle-types';
import { MOMENTUM_BONUS_PER_STACK, MOMENTUM_STATUS_ID } from './card-effects';
import { countCardsInExhaustById } from './card-effects-extra';
import type { DynamicTextToken, ModifierNote } from './card-preview';
import { PARFAIT_CARD_ID, PEBBLE_CARD_ID } from './member-passives';
import { isMemberInCenter } from './perform-members';
import { resolveRelicMemberMultiplyFactor } from './relics';

/** 匹配全量与简写形式的后台解放/消耗代价文本（如“解放后台 1 张牌”“解放后台 1 牌”“解放 1 牌”“解放 1 张紫牌”“消耗后台顶 2 张牌”） */
const BACKSTAGE_COST_TEXT_RE = /(解放|消耗)(后台(?:顶)?)?\s*(\d+)\s*(张?(?:[红蓝黄绿紫黑白灰彩])?牌)/g;

export function hasBackstagePaidCost(card: CardInstance): boolean {
  return Boolean(
    card.costs?.some(
      (c) =>
        c.type === 'liberate_backstage' ||
        c.type === 'consume_backstage' ||
        c.type === 'liberate_backstage_color',
    ),
  );
}

/** 构造动态卡面文案 Token 数组并同步补充修正明细 */
export function buildDynamicCardTokens(
  state: BattleState,
  card: CardInstance,
  skipYellow: boolean,
  costDelta: number,
  modifierNotes: ModifierNote[],
): DynamicTextToken[] {
  let dynamicTokens: DynamicTextToken[] = [{ text: card.text }];
  const isRed = cardMatchesColor(card.color, 'red');
  const momentumStacks = isRed ? getStatusStacks(state.backstage, MOMENTUM_STATUS_ID) : 0;
  const momentum = momentumStacks * MOMENTUM_BONUS_PER_STACK;
  const affixRedBonus = isRed ? getAffixFirstRedBonus(state.specialAffix, state.turnCounters.redPlayedThisTurn) : 0;
  const totalRedBonus = momentum + affixRedBonus;

  if (totalRedBonus > 0 && isRed) {
    const m = /\+(\d+)/.exec(card.text);
    if (m) {
      const baseVal = Number(m[1]);
      const totalVal = baseVal + totalRedBonus;
      if (momentum > 0) modifierNotes.push({ label: '气势加成', detail: `气势(${momentumStacks}层) +${momentum}` });
      if (affixRedBonus > 0) modifierNotes.push({ label: '秘密擂台', detail: `本回合首张红牌能力值额外 +${affixRedBonus}` });
      dynamicTokens = [];
      const before = card.text.slice(0, m.index);
      const after = card.text.slice(m.index + m[0].length);
      if (before) dynamicTokens.push({ text: before });
      dynamicTokens.push({ text: `+${totalVal}`, tone: 'buff' });
      if (after) dynamicTokens.push({ text: after });
    }
  }

  // 超频功放动态预览：本回合首次角色乘算倍率额外 +0.4
  const multEff = card.playEffects?.find((e) => e.type === 'multiply_member_score');
  if (multEff?.type === 'multiply_member_score') {
    const previewMult = resolveRelicMemberMultiplyFactor(state, multEff.factor, true);
    if (previewMult.overriddenBy && previewMult.factor !== multEff.factor) {
      modifierNotes.push({
        label: previewMult.overriddenBy.name,
        detail: `本回合首次角色乘算（×${multEff.factor}）强化为 ×${previewMult.factor}`,
      });
      const fromText = `×${multEff.factor}`;
      const toText = `×${previewMult.factor}`;
      const nextTokens: DynamicTextToken[] = [];
      for (const tok of dynamicTokens) {
        if (tok.tone || !tok.text.includes(fromText)) {
          nextTokens.push(tok);
          continue;
        }
        const [head, ...rest] = tok.text.split(fromText);
        if (head) nextTokens.push({ text: head });
        nextTokens.push({ text: toText, tone: 'buff' });
        const tail = rest.join(fromText);
        if (tail) nextTokens.push({ text: tail });
      }
      dynamicTokens = nextTokens;
    }
  }

  if (hasBackstagePaidCost(card)) {
    if (costDelta > 0 && !skipYellow) {
      const nextTokens: DynamicTextToken[] = [];
      for (const tok of dynamicTokens) {
        if (tok.tone) {
          nextTokens.push(tok);
          continue;
        }
        BACKSTAGE_COST_TEXT_RE.lastIndex = 0;
        let lastIdx = 0;
        let match: RegExpExecArray | null;
        while ((match = BACKSTAGE_COST_TEXT_RE.exec(tok.text)) !== null) {
          if (match.index > lastIdx) nextTokens.push({ text: tok.text.slice(lastIdx, match.index) });
          const totalNeed = Number(match[3]) + costDelta;
          const zone = match[2] ?? '';
          const suffix = match[4] ?? '张牌';
          nextTokens.push({ text: `${match[1]}${zone} ` });
          nextTokens.push({ text: `${totalNeed}`, tone: 'nerf' });
          nextTokens.push({ text: ` ${suffix}` });
          lastIdx = match.index + match[0].length;
        }
        if (lastIdx < tok.text.length) nextTokens.push({ text: tok.text.slice(lastIdx) });
      }
      dynamicTokens = nextTokens;
    } else if (skipYellow) {
      const skipRe = /(解放|消耗)(后台(?:顶)?)?\s*(\d+)\s*(张?(?:[红蓝黄绿紫黑白灰彩])?牌)[，、；,]?\s*/g;
      dynamicTokens = [
        { text: '免后台代价，', tone: 'buff' },
        ...dynamicTokens.map((tok) => (tok.tone ? tok : { text: tok.text.replace(skipRe, '') })),
      ];
    }
  }

  return dynamicTokens;
}

export function evaluateConditionHighlight(
  state: BattleState,
  card: CardInstance,
  skipYellow: boolean,
): { conditionActive: boolean; conditionBadge?: string } {
  if (card.defId === 'yellow_deep_breath' && state.backstage.some((c) => c.color === 'purple')) {
    return { conditionActive: true, conditionBadge: '紫牌可解放 +1.2倍率' };
  }
  if (card.defId === 'sig_anon_1') {
    const anon = state.members.find((m) => m.defId === 'member_anon' && !m.absent);
    if (anon && isMemberInCenter(state, anon)) return { conditionActive: true, conditionBadge: '爱音C位 +0.6倍率' };
  }
  if (card.defId === 'sig_taki_3' && state.turnCounters.cardsPlayed + 2 >= 6) {
    return { conditionActive: true, conditionBadge: '打牌≥6 左侧×1.8' };
  }
  if (card.defId === 'red_eject_energy' && state.turnCounters.backstageLeftCount > 0) {
    const total = (state.turnCounters.backstageLeftCount + 1) * 6;
    return { conditionActive: true, conditionBadge: `预计 +${total}` };
  }
  if (card.playEffects?.some((e) => e.type === 'consume_all_backstage_by_id' && e.cardDefId === PEBBLE_CARD_ID)) {
    const pebbles = state.backstage.filter((c) => c.defId === PEBBLE_CARD_ID).length;
    if (pebbles > 0) return { conditionActive: true, conditionBadge: `可消耗 ${pebbles} 颗小石头` };
  }
  if (card.defId === 'sig_rana_3') {
    const exhausted = countCardsInExhaustById(state, PARFAIT_CARD_ID);
    if (exhausted > 0) return { conditionActive: true, conditionBadge: `已消耗 ${exhausted} 杯芭菲` };
  }
  const multPlayEff = card.playEffects?.find((e) => e.type === 'multiply_member_score');
  if (multPlayEff?.type === 'multiply_member_score') {
    const preview = resolveRelicMemberMultiplyFactor(state, multPlayEff.factor, true);
    if (preview.overriddenBy) return { conditionActive: true, conditionBadge: `${preview.overriddenBy.name} ×${preview.factor}` };
  }
  if (skipYellow && hasBackstagePaidCost(card)) {
    return { conditionActive: true, conditionBadge: '免后台代价' };
  }
  return { conditionActive: false };
}
