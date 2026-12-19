/**
 * V6.0 战斗 AI 启发式拓展模块（预知/连击/手牌消耗/镜像复制/14 通用卡/3 新任务）
 * 严禁依赖 DOM 或 Math.random。
 */
import type { CardColor } from '../content/types';
import type { BattleState, CardInstance, CardPlayTarget } from './battle-types';
import type { ScryAction } from './battle-scry';
import { hasPlayableBlackCardAura } from './card-auras-v61';
import { isBrewOrCountdownCard, hasCardBrewedOrAdvanced, pickBestCountdownUid } from './card-effects-v61';
import { isColorChainMatch } from './card-encore';

export type KeepValueFn = (state: BattleState, card: CardInstance, skill: 'casual' | 'smart' | 'expert') => number;

/** 为【预知 N】生成每张检视牌的去向决策 */
export function chooseSmartScryActions(
  state: BattleState,
  lookedCards: readonly CardInstance[],
  skill: 'casual' | 'smart' | 'expert',
  estimateKeep: KeepValueFn,
  isForBlindbox = false,
  allowDestroyColors?: readonly CardColor[],
): Record<string, ScryAction> {
  const actions: Record<string, ScryAction> = {};
  const keepList: { uid: string; score: number }[] = [];

  for (const c of lookedCards) {
    if (allowDestroyColors?.includes(c.color)) {
      actions[c.uid] = 'destroy';
      continue;
    }
    if (c.onDiscarded && c.onDiscarded.length > 0) {
      actions[c.uid] = 'discard';
      continue;
    }
    if (
      c.unplayable ||
      c.color === 'black' ||
      c.defId === 'gray_scratched_disc' ||
      c.defId === 'token_rickroll_tape' ||
      c.defId === 'token_signal_crosstalk'
    ) {
      actions[c.uid] = 'discard';
      continue;
    }
    if (c.autoPlayOnDraw) {
      actions[c.uid] = 'top';
      continue;
    }
    const kv = estimateKeep(state, c, skill);
    if (isForBlindbox) {
      if (
        (c.defId === 'blue_tank_pressure' && kv < 40) ||
        (c.defId === 'token_mimic_chest' && state.handLimit <= 6) ||
        kv < 12
      ) {
        actions[c.uid] = 'bottom';
      } else {
        actions[c.uid] = 'top';
        keepList.push({ uid: c.uid, score: kv });
      }
    } else {
      actions[c.uid] = kv >= 20 ? 'top' : 'bottom';
    }
  }

  // 若盲盒抽卡前有多张留顶，保证分数最高者位于最顶（通过将次优者置底）
  if (isForBlindbox && keepList.length > 1) {
    const best = keepList.reduce((a, b) => (b.score > a.score ? b : a), keepList[0]!);
    const bestIdx = lookedCards.findIndex((c) => c.uid === best.uid);
    for (let i = 0; i < bestIdx; i += 1) {
      const c = lookedCards[i]!;
      if (actions[c.uid] === 'top' && !c.autoPlayOnDraw) {
        actions[c.uid] = 'bottom';
      }
    }
  }
  return actions;
}

/** 选择至多 maxCount 张适合【精简歌单】消耗的垃圾/废牌 */
export function pickExhaustHandUids(
  state: BattleState,
  excludeUid: string | undefined,
  maxCount: number,
  skill: 'casual' | 'smart' | 'expert',
  estimateKeep: KeepValueFn,
): string[] {
  const candidates = state.hand
    .filter((c) => c.uid !== excludeUid)
    .map((c) => ({ uid: c.uid, card: c, val: estimateKeep(state, c, skill) }))
    .filter((x) => {
      if (x.card.unplayable || x.card.color === 'black' || x.card.defId === 'gray_scratched_disc') return true;
      if (x.card.onDiscarded && x.card.onDiscarded.length > 0) return false;
      return x.val <= 14;
    })
    .sort((a, b) => a.val - b.val);
  return candidates.slice(0, maxCount).map((x) => x.uid);
}

/** 选择【镜像音轨】价值最高的手牌复制目标 */
export function pickCopyHandUid(
  state: BattleState,
  excludeUid: string | undefined,
  skill: 'casual' | 'smart' | 'expert',
  estimateKeep: KeepValueFn,
): string | undefined {
  const others = state.hand
    .filter((c) => c.uid !== excludeUid)
    .sort((a, b) => estimateKeep(state, b, skill) - estimateKeep(state, a, skill));
  return others[0]?.uid;
}

/** V6.0 新通用卡与新任务卡优先级计算（未命中返回 undefined） */
export function scoreV6CardPriority(
  state: BattleState,
  card: CardInstance,
  skill: 'casual' | 'smart' | 'expert',
  ctx: {
    topFodder: number;
    bsNeed: { kind: string; need: number };
    sameColorPenalty: number;
    staticTie: number;
  },
  estimateKeep: KeepValueFn,
): number | undefined {
  const { topFodder, bsNeed, sameColorPenalty, staticTie } = ctx;
  const smart = skill !== 'casual';
  const bsFull = state.backstage.length >= state.backstageCapacity;

  switch (card.defId) {
    case 'blue_precise_rehearsal':
      return 147 + staticTie + sameColorPenalty;
    case 'blue_plant_mines':
      return (bsFull ? -40 : 134) + sameColorPenalty;
    case 'quest_card_minimalism':
      if (bsNeed.need > 0 && topFodder < bsNeed.need) return -60;
      if (bsFull) return -60;
      return (state.hand.some((c) => c.uid !== card.uid && (c.defId === 'blue_trim_setlist' || c.exhaust)) ? 154 : 130) + sameColorPenalty;
    case 'blue_trim_setlist': {
      const hasTrash = pickExhaustHandUids(state, card.uid, 2, skill, estimateKeep).length > 0;
      return (hasTrash ? 149 : 132) + sameColorPenalty;
    }
    case 'blue_backstage_resonance': {
      if (bsNeed.need > 0 && topFodder < bsNeed.need) return -60;
      const hasBurstCd = state.backstage.some((c) => typeof c.countdown === 'number' && c.countdown > 0 && c.cdType !== 'aura' && c.color !== 'purple');
      if (hasBurstCd && isColorChainMatch(state.turnCounters.lastCardColor, card.color)) return 158 + sameColorPenalty;
      return (hasBurstCd ? 142 : 95) + sameColorPenalty;
    }
    case 'blue_mirror_track': {
      const bestUid = pickCopyHandUid(state, card.uid, skill, estimateKeep);
      const bestCard = bestUid ? state.hand.find((c) => c.uid === bestUid) : undefined;
      if (!bestCard) return -100;
      const bestVal = estimateKeep(state, bestCard, skill);
      return (bestVal < 22 ? -20 : 152) + sameColorPenalty;
    }
    case 'prism_chord_variation':
      return 146 + sameColorPenalty;
    case 'prism_blindbox_draw': {
      if (isColorChainMatch(state.turnCounters.lastCardColor, card.color)) return 154 + sameColorPenalty;
      if (smart && state.hand.length >= 4) return 40 + sameColorPenalty;
      return 116 + sameColorPenalty;
    }
    case 'red_unplugged_reprise':
      if (smart && state.hand.some((c) => c.costs?.some((k) => k.type === 'discard_other_hand'))) return 36;
      return 92 + staticTie + sameColorPenalty;
    case 'red_distortion_fury':
      return 94 + staticTie + sameColorPenalty;
    case 'red_ash_fugue': {
      const ex = state.exhaustPile.length;
      if (ex < 2 && smart && state.hand.some((c) => c.uid !== card.uid && (c.exhaust || c.defId === 'blue_trim_setlist'))) {
        return 42 + sameColorPenalty;
      }
      return (ex >= 2 ? 68 + Math.min(24, Math.floor(ex / 2) * 8) : -15) + sameColorPenalty;
    }
    case 'red_underground_demo':
    case 'red_trump_solo':
    case 'yellow_rare_master_tape': {
      if (bsFull) return -45;
      if (bsNeed.need > 0 && topFodder < bsNeed.need) return -60;
      return ((card.brewTurns ?? 0) === 0 ? 128 : 98) + sameColorPenalty;
    }
    case 'yellow_human_wave': {
      if (bsFull) return -40;
      const units = Math.floor(state.drawPile.length / 5);
      return (units > 0 ? 94 : -20) + sameColorPenalty;
    }
    case 'yellow_freeze_note': {
      const otherRetain = state.hand.filter((c) => Boolean(c.retain) && c.uid !== card.uid).length;
      if (otherRetain === 0) return -40;
      return 96 + Math.min(20, otherRetain * 6) + sameColorPenalty;
    }
    case 'yellow_old_dreams': {
      if (bsFull) return -40;
      const units = Math.floor(state.discardPile.length / 4);
      return (units > 0 ? 54 + Math.min(18, units * 5) : 44) + sameColorPenalty;
    }
    case 'yellow_encore_reprise':
      if (bsNeed.need > 0 && topFodder < bsNeed.need) return -60;
      return 58 + sameColorPenalty;
    case 'yellow_dual_deck_dub':
    case 'yellow_merch_reprint':
    case 'yellow_reverb_amp':
    case 'blue_sustain_pedal':
    case 'yellow_fixed_camera':
    case 'blue_score_bookmark':
    case 'yellow_scandal_traffic': {
      if (bsFull) return -50;
      const needsFodderTop =
        bsNeed.need === 0 &&
        topFodder > 0 &&
        state.hand.some((c) => {
          if (c.uid === card.uid) return false;
          const libCost = c.costs?.find((k) => k.type === 'liberate_backstage' || k.type === 'consume_backstage');
          return Boolean(libCost && libCost.count <= topFodder);
        });
      return (needsFodderTop ? 46 : 124) + sameColorPenalty;
    }
    case 'blue_master_remaster': {
      const eligible = state.backstage.filter(isBrewOrCountdownCard);
      if (eligible.length === 0) return -65;
      const adv = eligible.some(hasCardBrewedOrAdvanced);
      return (adv ? 156 : -35) + sameColorPenalty;
    }
    case 'yellow_lightstick_sea': {
      const units = Math.floor((state.turnCounters.derivativesTriggeredThisTurn ?? 0) / 2);
      return (units > 0 ? 78 + units * 12 : -20) + sameColorPenalty;
    }
    case 'blue_soundfield_filter':
      return (state.backstage.some((c) => c.color === 'purple') ? 148 : 118) + sameColorPenalty;
    case 'red_pickup_cutin':
      return (state.backstage.some((c) => typeof c.countdown === 'number' && c.countdown > 0 && c.cdType !== 'aura' && c.color !== 'purple') ? 132 : 86) + sameColorPenalty;
    case 'blue_stage_sprint': {
      const locked = state.members.filter((m) => !m.absent && m.locked).length;
      if (locked === 0) return -15 + sameColorPenalty;
      const hasPendingLock =
        locked < 2 &&
        state.hand.some((c) => c.uid !== card.uid && (c.defId === 'red_mic_grab' || c.defId.startsWith('sig_bocchi_')));
      return (hasPendingLock ? 42 : 150) + sameColorPenalty;
    }
    case 'prism_breath_rest':
      return (state.backstage.some((c) => c.color === 'purple') ? 150 : 128) + sameColorPenalty;
    case 'blue_pr_delete_post':
      return 146 + sameColorPenalty;
    default:
      if (card.color === 'black' && hasPlayableBlackCardAura(state)) {
        return 145;
      }
      return undefined;
  }
}

/** V6.1 卡牌专属选牌目标补全（保留弃牌 / 母带重制 / 抢拍切入） */
export function fillV61CardTarget(
  state: BattleState,
  card: CardInstance,
  skill: 'casual' | 'smart' | 'expert',
  target: CardPlayTarget,
  estimateKeep: KeepValueFn,
): { matched: boolean; invalid?: boolean; hasAny: boolean } {
  let hasAny = false;
  let matched = false;
  const retainCost = card.costs?.find((c) => c.type === 'discard_other_hand_retain');
  if (retainCost && retainCost.count > 0) {
    matched = true;
    const retainOthers = state.hand
      .filter((c) => c.uid !== card.uid && Boolean(c.retain))
      .sort((a, b) => estimateKeep(state, a, skill) - estimateKeep(state, b, skill));
    if (retainOthers.length < retainCost.count) return { matched: true, invalid: true, hasAny: false };
    if (retainCost.count === 1) target.discardHandUid = retainOthers[0]!.uid;
    else target.preCostDiscardUids = retainOthers.slice(0, retainCost.count).map((c) => c.uid);
    hasAny = true;
  }
  if (card.playEffects?.some((e) => e.type === 'retrieve_brew_or_countdown_and_draw')) {
    matched = true;
    const eligible = state.backstage.filter(isBrewOrCountdownCard);
    const pick = eligible.find(hasCardBrewedOrAdvanced) ?? eligible[0];
    if (pick) {
      target.retrieveBackstageUids = [pick.uid];
      hasAny = true;
    }
  }
  if (card.playEffects?.some((e) => e.type === 'advance_one_countdown')) {
    matched = true;
    const cdUid = pickBestCountdownUid(state);
    if (cdUid) {
      target.advanceCountdownUid = cdUid;
      hasAny = true;
    }
  }
  return { matched, hasAny };
}
