/**
 * 动态卡面文案 Token 变换与条件亮边判定（从 card-preview.ts 拆分，严守 350 行红线）
 * 纯逻辑模块，严禁依赖 DOM 或浏览器 API。
 */
import { countBackstageColorStacks, countBackstageDistinctColors } from './backstage';
import type { BattleState, CardInstance } from './battle-types';
import { countCardsInExhaustById } from './card-effects-extra';
import { hasCardBrewedOrAdvanced, isBrewOrCountdownCard } from './card-effects-v61';
import { hasPlayableBlackCardAura } from './card-auras-v61';
import { cardHasBackstagePaidCost, isColorChainMatch, resolveCardPlayEncoreCount } from './card-encore';
import type { DynamicTextToken, EnemyCardBadge, ModifierNote } from './card-preview';
import { buildCardDynamicPreviewSuffix } from './card-dynamic-preview';
import { buildModifiedCardTextTokens, resolveCardEnemyPreviewContext } from './card-preview-enemy';
import { getCardCraftMeta } from './crafts';
import { PARFAIT_CARD_ID, PEBBLE_CARD_ID } from './member-passives';
import { getBattleWhiteConsumedCount } from './member-passives-exp';
import { resolveRelicMemberMultiplyFactor } from './relics';

/** 匹配全量与简写形式的后台解放/消耗代价文本（含“解放 1”“解放后台 1 牌”“消耗后台 2 牌”等） */
const BACKSTAGE_COST_TEXT_RE = /(解放|消耗)(后台(?:顶)?)?\s*(\d+)\s*(张?(?:[红蓝黄绿紫黑白彩])?牌)?/g;

export function hasBackstagePaidCost(card: CardInstance): boolean {
  return Boolean(
    card.costs?.some(
      (c) =>
        c.type === 'liberate_backstage' ||
        c.type === 'liberate_backstage_bottom' ||
        c.type === 'consume_backstage' ||
        c.type === 'liberate_backstage_color' ||
        c.type === 'consume_backstage_color' ||
        c.type === 'consume_backstage_color_stack',
    ),
  );
}

/** 构造动态卡面文案 Token 数组、敌方徽章并同步补充修正明细 */
export function buildDynamicCardTokens(
  state: BattleState,
  card: CardInstance,
  skipYellow: boolean,
  costDelta: number,
  modifierNotes: ModifierNote[],
  overloadSkip = false,
): { tokens: DynamicTextToken[]; enemyBadge?: EnemyCardBadge } {
  const ctx = resolveCardEnemyPreviewContext(state, card, modifierNotes);
  let dynamicTokens = buildModifiedCardTextTokens(state, card, ctx, modifierNotes);
  const hasPaidCost = hasBackstagePaidCost(card);
  const skipPaidCost = skipYellow || overloadSkip;

  if (hasPaidCost) {
    if (costDelta > 0 && !skipPaidCost) {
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
          const suffix = match[4] ?? '';
          nextTokens.push({ text: `${match[1]}${zone} ` });
          nextTokens.push({ text: `${totalNeed}`, tone: 'nerf' });
          if (suffix) nextTokens.push({ text: ` ${suffix}` });
          lastIdx = match.index + match[0].length;
        }
        if (lastIdx < tok.text.length) nextTokens.push({ text: tok.text.slice(lastIdx) });
      }
      dynamicTokens = nextTokens;
    } else if (skipPaidCost) {
      const skipRe = /(解放|消耗)(后台(?:顶)?)?\s*(\d+)\s*(张?(?:[红蓝黄绿紫黑白彩])?牌)[，、；,]?\s*/g;
      dynamicTokens = [
        { text: '免后台代价，', tone: 'buff' },
        ...dynamicTokens.map((tok) => (tok.tone ? tok : { text: tok.text.replace(skipRe, '') })),
      ];
    }
  }

  const dynSuffix = buildCardDynamicPreviewSuffix(state, card);
  if (dynSuffix) {
    dynamicTokens = [...dynamicTokens, { text: dynSuffix, tone: 'buff' }];
  }

  return {
    tokens: applyInlineGrantedTraits(card, dynamicTokens, modifierNotes, overloadSkip && hasPaidCost),
    enemyBadge: ctx.enemyBadge,
  };
}

/** 将卡牌/遗物/工艺动态赋予的保留、持久加分、数值翻倍、安可与工艺效果直接拼入卡面正文 Token */
export function applyInlineGrantedTraits(
  card: CardInstance,
  baseTokens: DynamicTextToken[],
  modifierNotes?: ModifierNote[],
  forcedExhaustByRelic = false,
): DynamicTextToken[] {
  const prefix: DynamicTextToken[] = [];
  const suffix: DynamicTextToken[] = [];
  const craftMeta = getCardCraftMeta(card.craft);
  const hasRetainInText = card.text.includes('保留');
  const hasDynamicRetain = Boolean(card.retain || craftMeta?.grantsRetain) && !hasRetainInText;

  if (hasDynamicRetain) {
    prefix.push({ text: '保留', tone: 'granted' }, { text: '。' });
    modifierNotes?.push({
      label: '动态保留',
      detail: craftMeta?.grantsRetain ? '浮雕工艺赋予：回合末留在手牌中' : '已获得「保留」，回合末不会被弃置',
    });
  }

  if ((card.exhaust || forcedExhaustByRelic) && !card.text.includes('消耗')) {
    prefix.push({ text: '消耗', tone: forcedExhaustByRelic ? 'nerf' : 'granted' }, { text: '。' });
  }

  const hasPermScore = typeof card.permBonusScore === 'number' && card.permBonusScore !== 0;
  if (hasPermScore) {
    const val = card.permBonusScore!;
    const sign = val > 0 ? `+${val}` : `${val}`;
    suffix.push({ text: ' ' }, { text: `基本分 ${sign}`, tone: val > 0 ? 'granted' : 'nerf' }, { text: '。' });
    modifierNotes?.push({
      label: '持久加分',
      detail: `本牌附带基本分 ${sign}（打出或留手演奏时生效）`,
    });
  }

  if (craftMeta) {
    if (craftMeta.id === 'foil') {
      const label = hasPermScore ? `闪膜 +${craftMeta.flatScore}` : `基本分 +${craftMeta.flatScore}`;
      suffix.push({ text: ' ' }, { text: label, tone: 'granted' }, { text: '。' });
    } else if (craftMeta.id === 'holo') {
      const hasNativeBackstage = Boolean(card.exhaust) || Boolean(card.playEffects?.some((e) => e.type === 'put_self_backstage'));
      if (!hasNativeBackstage) {
        suffix.push({ text: ' ' }, { text: '投入后台', tone: 'granted' }, { text: '。' });
      }
    } else if (craftMeta.id === 'full_art') {
      suffix.push({ text: ' ' }, { text: `倍率 +${craftMeta.baseMult}`, tone: 'granted' }, { text: '。' });
    }
  }

  if (typeof card.valueMultiplier === 'number' && card.valueMultiplier > 1) {
    suffix.push({ text: ' ' }, { text: `数值 ×${card.valueMultiplier}`, tone: 'granted' }, { text: '。' });
    modifierNotes?.push({
      label: '数值增幅',
      detail: `本战卡牌数值放大至 ×${card.valueMultiplier}`,
    });
  }

  if (typeof card.encoreBonus === 'number' && card.encoreBonus > 0) {
    suffix.push({ text: ' ' }, { text: `【安可 ${card.encoreBonus}】`, tone: 'granted' }, { text: '。' });
    modifierNotes?.push({
      label: '安可强化',
      detail: `本战打出时额外重放 ${card.encoreBonus} 次效果（不重复扣费）`,
    });
  }

  if (card.zeroedByEnemy) {
    suffix.push({ text: ' ' }, { text: '数值归 0', tone: 'nerf' }, { text: '。' });
  }

  if (prefix.length === 0 && suffix.length === 0) return baseTokens;
  return [...prefix, ...baseTokens, ...suffix];
}

/** 非战斗展示态（卡组/开包/商店/牌堆）的动态正文 Token 构造 */
export function buildStaticCardTokens(card: CardInstance): DynamicTextToken[] {
  return applyInlineGrantedTraits(card, [{ text: card.text }]);
}

export function evaluateConditionHighlight(
  state: BattleState,
  card: CardInstance,
  skipYellow: boolean,
): { conditionActive: boolean; conditionBadge?: string } {
  if (card.defId === 'blue_bottom_draw' && state.backstage[state.backstage.length - 1]?.color === 'purple') {
    return { conditionActive: true, conditionBadge: '底部为紫牌：额外再抽 1 张' };
  }
  if (card.defId === 'blue_beat_fast_forward') {
    const cdCards = state.backstage.filter((c) => typeof c.countdown === 'number' && c.countdown > 0);
    if (cdCards.length > 0) {
      const bursting = cdCards.filter((c) => c.countdown === 1).length;
      return {
        conditionActive: true,
        conditionBadge: bursting > 0 ? `推进 ${cdCards.length} 倒计时（${bursting} 张立即爆发）` : `推进 ${cdCards.length} 张倒计时`,
      };
    }
  }
  if (card.defId === 'blue_deep_tidy') {
    const bottomSlice = state.backstage.slice(-2);
    if (bottomSlice.some((c) => c.color === 'purple')) {
      return { conditionActive: true, conditionBadge: `底部含紫牌 · 消耗抽 ${bottomSlice.length} 牌` };
    }
  }
  if (card.defId === 'yellow_deep_breath' && state.backstage.some((c) => c.color === 'purple')) {
    return { conditionActive: true, conditionBadge: '紫牌可消耗 +0.8倍率' };
  }
  if (card.defId === 'red_eject_energy' && state.turnCounters.backstageLeftCount > 0) {
    const total = (state.turnCounters.backstageLeftCount + 1) * 5;
    return { conditionActive: true, conditionBadge: `预计 +${total}` };
  }
  if (card.defId === 'red_louder_fight') {
    const purples = countBackstageColorStacks(state.backstage, ['purple']);
    if (purples > 0) return { conditionActive: true, conditionBadge: `后台 ${purples} 层紫牌：全队各 +${purples * 4}` };
  }
  if (card.defId === 'red_burnout_encore') {
    const fuels = countBackstageColorStacks(state.backstage, ['green', 'white']);
    if (fuels > 0) return { conditionActive: true, conditionBadge: `可消耗 ${fuels} 张/层：全队实时 ×${Number(Math.pow(1.15, fuels).toFixed(2))}` };
  }
  if (card.defId === 'yellow_rainbow_lights') {
    const colors = countBackstageDistinctColors(state.backstage);
    if (colors > 0) return { conditionActive: true, conditionBadge: `后台 ${colors} 色：+${Number((colors * 0.3).toFixed(2))} 倍率` };
  }
  if (card.defId === 'yellow_dense_arrange') {
    const groups = Math.floor(state.turnCounters.cardsPlayed / 3);
    if (groups > 0) return { conditionActive: true, conditionBadge: `已打 ${state.turnCounters.cardsPlayed} 牌：+${Number((groups * 0.4).toFixed(2))} 倍率` };
  }
  if (card.defId === 'yellow_vinyl_collector') {
    const crafted = state.backstage.filter((c) => Boolean(c.craft)).length;
    if (crafted > 0) return { conditionActive: true, conditionBadge: `后台 ${crafted} 张工艺牌：独立 ×${Number(Math.pow(1.15, crafted).toFixed(2))}` };
  }
  if (card.defId === 'red_ash_fugue') {
    const ex = state.exhaustPile.length;
    const units = Math.floor(ex / 2);
    if (units > 0) return { conditionActive: true, conditionBadge: `已消耗 ${ex} 张：全队实时 ×${Number(Math.pow(1.12, units).toFixed(2))}` };
  }
  const gojoZero = state.enemy.traitId === 'act3_gojo' && state.turnCounters.actualCardsPlayed < 1;
  if (!gojoZero && card.defId === 'blue_backstage_resonance' && isColorChainMatch(state.turnCounters.lastCardColor, card.color)) {
    return { conditionActive: true, conditionBadge: '连击：生成 2 层共振' };
  }
  if (card.defId === 'yellow_old_dreams') {
    const units = Math.floor(state.discardPile.length / 4);
    if (units > 0) return { conditionActive: true, conditionBadge: `弃牌堆 ${state.discardPile.length} 张：倍率 +${Number((units * 0.25).toFixed(2))}` };
  }
  if (card.defId === 'yellow_human_wave') {
    const units = Math.floor(state.drawPile.length / 4);
    if (units > 0) return { conditionActive: true, conditionBadge: `牌库 ${state.drawPile.length} 张：全队 +${units * 4}` };
  }
  if (card.defId === 'yellow_freeze_note') {
    const retained = state.hand.filter((c) => Boolean(c.retain) && c.uid !== card.uid).length;
    if (retained > 0) return { conditionActive: true, conditionBadge: `其他保留 ${retained} 张：全队 +${retained * 5}` };
  }
  if (!gojoZero && card.defId === 'prism_blindbox_draw') {
    if (isColorChainMatch(state.turnCounters.lastCardColor, card.color)) {
      return { conditionActive: true, conditionBadge: '连击：打出前先预知 2' };
    }
  }
  if (card.defId === 'yellow_lightstick_sea') {
    const derivs = state.turnCounters.derivativesTriggeredThisTurn ?? 0;
    const units = Math.floor(derivs / 2);
    if (units > 0) {
      return { conditionActive: true, conditionBadge: `本回合已触发 ${derivs} 张衍生物：独立 ×${Number(Math.pow(1.12, units).toFixed(2))}` };
    }
  }
  if (card.defId === 'blue_master_remaster') {
    const eligible = state.backstage.filter(isBrewOrCountdownCard);
    if (eligible.some(hasCardBrewedOrAdvanced)) {
      return { conditionActive: true, conditionBadge: '已成长/推进：取回并抽 2 牌' };
    }
  }
  if (card.defId === 'red_pickup_cutin') {
    if (state.backstage.some((c) => typeof c.countdown === 'number' && c.countdown > 0)) {
      return { conditionActive: true, conditionBadge: '推进后台 1 张倒计时 1 回合' };
    }
  }
  if (card.defId === 'blue_stage_sprint') {
    const lockedCount = state.members.filter((m) => !m.absent && m.locked).length;
    if (lockedCount > 0) {
      return { conditionActive: true, conditionBadge: `解除 ${lockedCount} 人锁位并抽 ${lockedCount} 牌` };
    }
  }
  if (card.defId === 'yellow_scandal_traffic') {
    const blackCnt = state.hand.filter((c) => c.color === 'black').length + state.drawPile.filter((c) => c.color === 'black').length;
    if (blackCnt > 0) {
      return { conditionActive: true, conditionBadge: `${blackCnt} 张黑牌：独立 ×${Number(Math.pow(1.15, blackCnt).toFixed(2))}` };
    }
  }
  if (card.color === 'black' && hasPlayableBlackCardAura(state)) {
    return { conditionActive: true, conditionBadge: '黑料变流量：可打出并消耗' };
  }
  if (card.defId === 'sig_soyo_3' && state.backstage.length > 0) {
    const drawCount = state.backstage.filter((c) => ['red', 'blue', 'yellow', 'prism'].includes(c.color)).length;
    return {
      conditionActive: true,
      conditionBadge: drawCount > 0 ? `可解放 ${state.backstage.length} 张抽 ${drawCount} 牌` : `可解放 ${state.backstage.length} 张`,
    };
  }
  if (card.defId === 'sig_bocchi_1' || card.defId === 'sig_bocchi_2' || card.defId === 'sig_bocchi_3') {
    const purples = countBackstageColorStacks(state.backstage, ['purple']);
    if (purples > 0) return { conditionActive: true, conditionBadge: `后台 ${purples} 层紫牌联动` };
  }
  if (card.defId === 'sig_nina_1' || card.defId === 'sig_nina_2' || card.defId === 'sig_nina_3') {
    const purples = countBackstageColorStacks(state.backstage, ['purple']);
    if (purples > 0) return { conditionActive: true, conditionBadge: `可消耗 ${purples} 层紫牌` };
  }
  if (card.defId === 'sig_yui_1' || card.defId === 'sig_yui_2' || card.defId === 'sig_yui_3') {
    const consumed = getBattleWhiteConsumedCount(state);
    const units = Math.max(1, Math.ceil(consumed / 2));
    const factor = card.defId === 'sig_yui_3' ? 1.55 : card.defId === 'sig_yui_2' ? 1.4 : 1.3;
    return {
      conditionActive: consumed > 0,
      conditionBadge: `已消 ${consumed} 白牌：×${Number(Math.pow(factor, units).toFixed(2))}`,
    };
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
  const previewEncore = !gojoZero && !card.unplayable && card.color !== 'black' ? resolveCardPlayEncoreCount(state, card, false) : 0;
  if (previewEncore > 0) {
    return { conditionActive: true, conditionBadge: `安可 ${previewEncore}` };
  }
  if (skipYellow && hasBackstagePaidCost(card)) {
    return { conditionActive: true, conditionBadge: '免后台代价' };
  }
  return { conditionActive: false };
}
