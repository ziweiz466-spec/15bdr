/**
 * 敌方动态修正卡面数值变换与手牌颜色标识徽章（从 card-preview-text.ts 拆分，严守 350 行红线）
 * 纯逻辑模块，严禁依赖 DOM 或浏览器 API。
 */
import type { CardColor } from '../content/types';
import { cardMatchesColor, getStatusStacks } from './backstage';
import { getAffixFirstRedBonus } from './battle-affixes';
import type { BattleState, CardInstance } from './battle-types';
import { MOMENTUM_BONUS_PER_STACK, MOMENTUM_STATUS_ID } from './card-effects';
import { consumeSupportFirstRedBonus, getBrewedEffectValue } from './card-keywords';
import type { DynamicTextToken, EnemyCardBadge, ModifierNote } from './card-preview';
import {
  colorToZh,
  getCardFlatPerformScoreFactor,
  getCardMultGainFactor,
  getCardRedScoreModifier,
} from './enemy-traits';
import { resolveRelicMemberMultiplyFactor } from './relics';

export interface CardPreviewModifierCtx {
  scoreMult: number;
  scoreFlatAdd: number;
  multFactor: number;
  flatPerformFactor: number;
  momentum: number;
  momentumStacks: number;
  affixRedBonus: number;
  supportRedBonus: number;
  brewTempBonus: number;
  brewMultBonus: number;
  hasScoreGain: boolean;
  hasMultGain: boolean;
  hasFlatPerform: boolean;
  hasMemberMult: boolean;
  hasTeamIndepMult: boolean;
  isQuestCard: boolean;
  isPureSupportAura: boolean;
  isCountdownOnly: boolean;
  gojoZero: boolean;
  enemyBadge?: EnemyCardBadge;
}

const SCORE_PLAY_EFFECT_TYPES = new Set([
  'add_member_temp_score', 'add_member_perm_score', 'add_member_temp_score_if_locked',
  'add_member_temp_score_if_red_buffed', 'add_member_temp_score_center_and_self',
  'conditional_add_member_temp_score', 'add_member_temp_score_per_backstage_color',
  'add_member_temp_score_per_backstage_left', 'add_member_temp_score_per_exhaust_id',
  'add_member_score_per_missing_hand', 'unlock_all_members', 'spotlight_center',
  'combo_red', 'edge_or_score', 'duo_harmony',
]);

const MEMBER_MULT_TYPES = new Set(['multiply_member_score', 'conditional_multiply_member_score']);

function hasEffectType(card: CardInstance, types: ReadonlySet<string>): boolean {
  const all = [...(card.playEffects ?? []), ...(card.onDiscarded ?? [])];
  return all.some((e) => types.has(e.type));
}

function formatScaledNum(val: number, maxDecimals = 3): string {
  return String(Number(val.toFixed(maxDecimals)));
}

/** 构造当前手牌受到的敌方修正上下文与颜色/数值徽章 */
export function resolveCardEnemyPreviewContext(
  state: BattleState,
  card: CardInstance,
  modifierNotes: ModifierNote[],
): CardPreviewModifierCtx {
  const isRed = cardMatchesColor(card.color, 'red');
  const momentumStacks = isRed ? getStatusStacks(state.backstage, MOMENTUM_STATUS_ID) : 0;
  const momentum = momentumStacks * MOMENTUM_BONUS_PER_STACK;
  const affixRedBonus = isRed ? getAffixFirstRedBonus(state.specialAffix, state.turnCounters.redPlayedThisTurn) : 0;
  const supportRedBonus = isRed ? consumeSupportFirstRedBonus(state, true) : 0;
  const brewTempBonus = card.brewSpec?.kind === 'temp_score' ? (card.brewBonus ?? 0) : 0;
  const brewMultBonus = card.brewSpec?.kind === 'perform_base_mult' ? (card.brewBonus ?? 0) : 0;

  const isQuestCard = Boolean(card.questId);
  const isPureSupportAura = Boolean(card.backstageSupport && card.supportAura && !(card.performEffects?.length));
  const isCountdownOnly = typeof card.initialCountdown === 'number' && (card.countdownEffects?.length ?? 0) > 0;

  const playEffs = card.playEffects ?? [];
  const perfEffs = card.performEffects ?? [];
  const hasMemberMult = !isQuestCard && (
    hasEffectType(card, MEMBER_MULT_TYPES) ||
    playEffs.some((e) =>
      (e.type === 'consume_all_backstage_by_colors' && e.perCardMode === 'member_multiply') ||
      (e.type === 'consume_all_backstage_by_id' && (e.perCardMode === 'member_multiply' || e.perCardMode === 'member_linear_multiply')),
    )
  );
  const hasScoreGain = !isQuestCard && !isPureSupportAura && (
    hasEffectType(card, SCORE_PLAY_EFFECT_TYPES) ||
    playEffs.some((e) =>
      (e.type === 'discard_all_hand_bonus' && Boolean(e.teamScorePerCard || e.selfScorePerCard)) ||
      (e.type === 'consume_all_backstage_by_colors' && e.perCardMode === 'member_temp_score') ||
      (e.type === 'consume_all_backstage_by_id' &&
        (e.perCardMode === 'member_temp_score' || e.perCardMode === 'team_and_owner_temp_score' || e.perCardMode === 'owner_linear_mult_and_team_score')),
    )
  );
  const hasTeamIndepMult = !isQuestCard && (
    perfEffs.some((e) => e.type === 'perform_team_indep_mult' || e.type === 'perform_encore_frenzy' || e.type === 'perform_per_backstage_pair_indep_mult' || e.type === 'perform_per_backstage_color_indep_mult') ||
    playEffs.some((e) => e.type === 'add_turn_indep_mult' || (e.type === 'consume_all_backstage_by_colors' && e.perCardMode === 'team_indep_mult') || (e.type === 'discard_all_hand_bonus' && Boolean(e.indepMult)))
  );
  const hasBaseMult = !isQuestCard && !isPureSupportAura && (
    perfEffs.some((e) => e.type === 'perform_team_base_mult' || e.type === 'perform_per_backstage_base_mult' || e.type === 'perform_per_distinct_color_base_mult' || e.type === 'perform_if_member_center_base_mult' || e.type === 'perform_per_cards_played_base_mult' || e.type === 'perform_per_backstage_card_base_mult') ||
    playEffs.some((e) => e.type === 'add_turn_base_mult' || (e.type === 'consume_all_backstage_by_colors' && e.perCardMode === 'team_base_mult'))
  );
  const hasMultGain = hasTeamIndepMult || hasBaseMult;
  const hasFlatPerform = perfEffs.some((e) => e.type === 'perform_flat_score');

  const gojoZero = state.enemy.traitId === 'act3_gojo' && state.turnCounters.actualCardsPlayed < 2 && !card.unplayable && card.color !== 'black';
  const previewCard = { color: card.color, zeroedByEnemy: Boolean(card.zeroedByEnemy) || gojoZero };
  const redMod = getCardRedScoreModifier(state, previewCard);
  const multFactor = getCardMultGainFactor(state, previewCard);
  const flatPerformFactor = getCardFlatPerformScoreFactor(state, previewCard);

  if (momentum > 0) modifierNotes.push({ label: '气势加成', detail: `气势(${momentumStacks}层) +${momentum}` });
  if (affixRedBonus > 0) modifierNotes.push({ label: '秘密擂台', detail: `本回合首张红牌能力值额外 +${affixRedBonus}` });
  if (supportRedBonus > 0) modifierNotes.push({ label: '驻场增幅', detail: `本回合首张红牌额外 +${supportRedBonus}` });
  if (brewTempBonus > 0) modifierNotes.push({ label: '酝酿成长', detail: `后台酝酿 ${card.brewTurns ?? 0} 回合：数值 +${brewTempBonus}` });
  if (brewMultBonus > 0) modifierNotes.push({ label: '酝酿成长', detail: `后台酝酿 ${card.brewTurns ?? 0} 回合：倍率 +${brewMultBonus}` });

  const enemyBadge = buildEnemyCardBadge(state, card, modifierNotes, {
    hasNumericGain: hasScoreGain || hasMemberMult || hasMultGain || hasFlatPerform,
    hasMultGain,
    gojoZero,
    flatAdd: redMod.flatAdd,
  });

  return {
    scoreMult: redMod.mult, scoreFlatAdd: redMod.flatAdd, multFactor, flatPerformFactor,
    momentum, momentumStacks, affixRedBonus, supportRedBonus, brewTempBonus, brewMultBonus,
    hasScoreGain, hasMultGain, hasFlatPerform, hasMemberMult, hasTeamIndepMult,
    isQuestCard, isPureSupportAura, isCountdownOnly, gojoZero, enemyBadge,
  };
}

function buildEnemyCardBadge(
  state: BattleState,
  card: CardInstance,
  modifierNotes: ModifierNote[],
  opts: { hasNumericGain: boolean; hasMultGain: boolean; gojoZero: boolean; flatAdd: number },
): EnemyCardBadge | undefined {
  const trait = state.enemy.traitId;
  const es = state.enemyState;
  if (!trait) return undefined;

  if (trait === 'act1_phrolova') {
    if (state.turn % 2 === 1 && cardMatchesColor(card.color, 'red')) {
      modifierNotes.push({ label: '鸣潮·弗洛洛（奇回合）', detail: '奇数回合红牌对角色加分/乘算减半' });
      return { text: '奇回合 数值½', tone: 'nerf', colorTag: 'red' };
    }
    if (state.turn % 2 === 0 && cardMatchesColor(card.color, 'yellow') && (opts.hasMultGain || card.backstagePerform)) {
      modifierNotes.push({ label: '鸣潮·弗洛洛（偶回合）', detail: '偶数回合黄牌演奏倍率减半' });
      return { text: '偶回合 倍率½', tone: 'nerf', colorTag: 'yellow' };
    }
  }

  if (trait === 'act3_aha') {
    const zero = es?.ahaZeroColor;
    const dbl = es?.ahaDoubleColor;
    if (zero && cardMatchesColor(card.color, zero)) {
      const zh = colorToZh(zero);
      if (opts.hasNumericGain) {
        modifierNotes.push({ label: '星神阿哈 · 欢愉归零', detail: `本回合【${zh}】牌加分与倍率数值归 0（不含抽牌与代价）` });
        return { text: `${zh} 数值×0`, tone: 'ban', colorTag: zero };
      }
      modifierNotes.push({ label: '星神阿哈 · 欢愉归零', detail: `本回合【${zh}】牌加分/倍率归 0；本牌仅抽牌/调度，效果不受影响` });
      return { text: `${zh}×0 调度照常`, tone: 'warn', colorTag: zero };
    }
    if (dbl && cardMatchesColor(card.color, dbl)) {
      const zh = colorToZh(dbl);
      if (opts.hasNumericGain) {
        modifierNotes.push({ label: '星神阿哈 · 欢愉翻倍', detail: `本回合【${zh}】牌加分与倍率数值 ×2（不含抽牌与代价）` });
        return { text: `${zh} 数值×2`, tone: 'buff', colorTag: dbl };
      }
      modifierNotes.push({ label: '星神阿哈 · 欢愉翻倍', detail: `本回合【${zh}】牌加分/倍率 ×2；本牌仅抽牌/调度，无数值翻倍` });
      return { text: `${zh}×2 无加分`, tone: 'warn', colorTag: dbl };
    }
  }

  if (trait === 'act2_wangjingze' && cardMatchesColor(card.color, 'red')) {
    if (state.turn % 2 === 0) {
      return { text: '偶回合 禁红', tone: 'ban', colorTag: 'red' };
    }
    if (opts.flatAdd > 0) {
      modifierNotes.push({ label: '王境泽 · 真香红牌', detail: `上回合蓝/黄蓄力，本回合红牌额外 +${opts.flatAdd}` });
      return { text: `真香红 +${opts.flatAdd}`, tone: 'buff', colorTag: 'red' };
    }
  }

  if (trait === 'act2_robin' && card.color !== 'prism' && card.color !== 'green' && opts.hasMultGain) {
    modifierNotes.push({ label: '知更鸟 · 协奏世界', detail: '非彩/绿牌产生演奏倍率收益 -30%' });
    return { text: '倍率 -30%', tone: 'nerf', colorTag: card.color as CardColor };
  }

  if (opts.gojoZero) {
    const seq = state.turnCounters.actualCardsPlayed + 1;
    modifierNotes.push({ label: '五条悟 · 无下限', detail: `本回合前 2 张打出牌所有数值归 0（当前第 ${seq}/2 张）` });
    return { text: `无下限 ${seq}/2 归0`, tone: 'ban' };
  }

  if (trait === 'act2_furina' && es?.furinaBannedColor && cardMatchesColor(card.color, es.furinaBannedColor)) {
    const zh = colorToZh(es.furinaBannedColor);
    modifierNotes.push({ label: '芙宁娜 · 众水审判', detail: `打出禁令【${zh}】牌将塞入诅咒【催债传单】` });
    return { text: `违禁${zh} · 诅咒`, tone: 'warn', colorTag: es.furinaBannedColor };
  }

  if (trait === 'act2_tiger' && !es?.tigerParriedThisTurn && cardMatchesColor(card.color, 'red')) {
    modifierNotes.push({ label: '虎先锋 · 铜头铁臂', detail: '本回合首张红牌将被弹反无效并生 1 层「破音」' });
    return { text: '首红弹反!', tone: 'warn', colorTag: 'red' };
  }

  if (trait === 'act1_dingzhen' && !state.turnCounters.enemyYellowFeedbackTriggered && cardMatchesColor(card.color, 'yellow')) {
    return { text: '首黄生走神', tone: 'warn', colorTag: 'yellow' };
  }

  if (trait === 'act1_tiancan' && state.turnCounters.actualCardsPlayed === 0 && !cardMatchesColor(card.color, 'red') && !cardMatchesColor(card.color, 'blue')) {
    return { text: '首非红蓝破音', tone: 'warn', colorTag: card.color };
  }

  if (trait === 'act1_xuewang') {
    const last = state.turnCounters.lastCardColor;
    const same = Boolean(last && (last === card.color || (['red', 'blue', 'yellow'] as const).some((c) => cardMatchesColor(last, c) && cardMatchesColor(card.color, c))));
    if (same) return { text: '同色生空白', tone: 'warn', colorTag: card.color };
  }

  if (trait === 'act3_kafka' && es?.kafkaForcedUid) {
    if (es.kafkaForcedUid === card.uid) return { text: '言灵优先', tone: 'buff', colorTag: card.color };
    if (!card.unplayable && card.color !== 'black') return { text: '违言灵生啸叫', tone: 'warn' };
  }

  return undefined;
}

const NUMERIC_TOKEN_RE = /(×\d+(?:\.\d+)?|\+\d+\.\d+|\+\d+(?!\s*金))/g;

/** 按敌方动态修正与手牌/气势/酝酿/超频加成替换卡面数值 Token */
export function buildModifiedCardTextTokens(
  state: BattleState,
  card: CardInstance,
  ctx: CardPreviewModifierCtx,
  modifierNotes: ModifierNote[],
): DynamicTextToken[] {
  if (ctx.isQuestCard || ctx.isPureSupportAura) {
    return [{ text: card.text }];
  }

  // 带「；酝酿」的卡牌仅前段为即时/打出数值，后段酝酿速率文本保持原样
  const brewSplitIdx = card.text.indexOf('；酝酿');
  const headText = brewSplitIdx >= 0 ? card.text.slice(0, brewSplitIdx) : card.text;
  const tailText = brewSplitIdx >= 0 ? card.text.slice(brewSplitIdx) : '';
  const discardSplitIdx = headText.indexOf('；被弃置时');

  const out: DynamicTextToken[] = [];
  let firstScoreReplaced = false;
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  NUMERIC_TOKEN_RE.lastIndex = 0;

  while ((m = NUMERIC_TOKEN_RE.exec(headText)) !== null) {
    if (m.index > lastIdx) out.push({ text: headText.slice(lastIdx, m.index) });
    const rawTok = m[0];
    const inDiscardClause = discardSplitIdx >= 0 && m.index >= discardSplitIdx;

    if (rawTok.startsWith('×')) {
      const baseFactor = Number(rawTok.slice(1));
      if (ctx.hasMemberMult) {
        const brewed = getBrewedEffectValue(card, 'member_mult', baseFactor);
        const relicRes = resolveRelicMemberMultiplyFactor(state, brewed, true);
        if (brewed !== baseFactor && card.brewSpec?.kind === 'member_mult') {
          modifierNotes.push({ label: '酝酿成长', detail: `后台酝酿 ${card.brewTurns ?? 0} 回合：倍率升至 ×${brewed}` });
        }
        if (relicRes.overriddenBy && relicRes.factor !== brewed) {
          modifierNotes.push({ label: relicRes.overriddenBy.name, detail: `本回合首次角色乘算（×${brewed}）强化为 ×${relicRes.factor}` });
        }
        const effective = ctx.scoreMult === 0 ? 1 : Number((1 + (relicRes.factor - 1) * ctx.scoreMult).toFixed(3));
        const tone = effective > baseFactor ? 'buff' : effective < baseFactor ? 'nerf' : undefined;
        out.push({ text: `×${formatScaledNum(effective)}`, tone });
      } else if (ctx.hasTeamIndepMult && !ctx.isCountdownOnly) {
        const effective = ctx.multFactor === 0 ? 1 : Number((1 + (baseFactor - 1) * ctx.multFactor).toFixed(3));
        const tone = effective > baseFactor ? 'buff' : effective < baseFactor ? 'nerf' : undefined;
        out.push({ text: `×${formatScaledNum(effective)}`, tone });
      } else {
        out.push({ text: rawTok });
      }
    } else if (rawTok.includes('.')) {
      const baseVal = Number(rawTok.slice(1));
      if (card.defId === 'sig_tomori_3') {
        const effective = Number((baseVal * ctx.scoreMult).toFixed(3));
        const tone = effective > baseVal ? 'buff' : effective < baseVal ? 'nerf' : undefined;
        out.push({ text: `+${formatScaledNum(effective)}`, tone });
      } else if (ctx.hasMultGain && !ctx.isCountdownOnly) {
        const withBrew = baseVal + ctx.brewMultBonus;
        const effective = Number((withBrew * ctx.multFactor).toFixed(3));
        const tone = effective > baseVal ? 'buff' : effective < baseVal ? 'nerf' : undefined;
        out.push({ text: `+${formatScaledNum(effective)}`, tone });
      } else {
        out.push({ text: rawTok });
      }
    } else {
      const baseVal = Number(rawTok.slice(1));
      if (ctx.hasFlatPerform) {
        const effective = Math.floor(baseVal * ctx.flatPerformFactor);
        const tone = effective > baseVal ? 'buff' : effective < baseVal ? 'nerf' : undefined;
        out.push({ text: `+${effective}`, tone });
      } else if (ctx.hasScoreGain && !(ctx.isCountdownOnly && card.defId !== 'sig_tomo_3')) {
        const playBonuses = !inDiscardClause && !firstScoreReplaced
          ? ctx.momentum + ctx.affixRedBonus + ctx.supportRedBonus + ctx.brewTempBonus + ctx.scoreFlatAdd
          : inDiscardClause
            ? ctx.momentum
            : ctx.momentum + ctx.affixRedBonus + ctx.scoreFlatAdd;
        if (!inDiscardClause) firstScoreReplaced = true;
        const effective = Math.floor((baseVal + playBonuses) * ctx.scoreMult);
        const tone = effective > baseVal ? 'buff' : effective < baseVal ? 'nerf' : undefined;
        out.push({ text: `+${effective}`, tone });
      } else {
        out.push({ text: rawTok });
      }
    }
    lastIdx = m.index + rawTok.length;
  }

  if (lastIdx < headText.length) out.push({ text: headText.slice(lastIdx) });
  if (tailText) out.push({ text: tailText });
  return out;
}
