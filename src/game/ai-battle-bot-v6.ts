/**
 * V6.0 战斗 AI 启发式拓展模块（预知/连击/手牌消耗/镜像复制/14 通用卡/3 新任务）
 * 严禁依赖 DOM 或 Math.random。
 */
import type { BattleState, CardInstance } from './battle-types';
import type { ScryAction } from './battle-scry';
import { isColorChainMatch } from './card-encore';

export type KeepValueFn = (state: BattleState, card: CardInstance, skill: 'casual' | 'smart' | 'expert') => number;

/** 为【预知 N】生成每张检视牌的去向决策 */
export function chooseSmartScryActions(
  state: BattleState,
  lookedCards: readonly CardInstance[],
  skill: 'casual' | 'smart' | 'expert',
  estimateKeep: KeepValueFn,
  isForBlindbox = false,
): Record<string, ScryAction> {
  const actions: Record<string, ScryAction> = {};
  const keepList: { uid: string; score: number }[] = [];

  for (const c of lookedCards) {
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
      if (isColorChainMatch(state.turnCounters.lastCardColor, card.color)) return 158 + sameColorPenalty;
      const hasBlueStarter = state.hand.some(
        (c) => c.uid !== card.uid && (c.color === 'blue' || c.color === 'prism') && !c.costs?.length,
      );
      return (smart && hasBlueStarter ? 130 : 142) + sameColorPenalty;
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
      const weight = state.turnCounters.doubleCardPlayCount ? Math.max(2, card.playCountValue ?? 1) : (card.playCountValue ?? 1);
      if (state.turnCounters.cardsPlayed + weight >= 4) return 154 + sameColorPenalty;
      if (smart && state.hand.length >= 4) return 40 + sameColorPenalty;
      return 116 + sameColorPenalty;
    }
    case 'red_unplugged_reprise':
      if (smart && state.hand.some((c) => c.costs?.some((k) => k.type === 'discard_other_hand'))) return 36;
      return 92 + staticTie + sameColorPenalty;
    case 'red_distortion_fury':
      return 94 + staticTie + sameColorPenalty;
    case 'red_ash_fugue': {
      const ex = Number(state.battleCounters.extraFlags?.exhaustedCount ?? 0);
      if (ex === 0 && smart && state.hand.some((c) => c.uid !== card.uid && (c.exhaust || c.defId === 'blue_trim_setlist'))) {
        return 42 + sameColorPenalty;
      }
      return (ex > 0 ? 68 + Math.min(24, Math.ceil(ex / 3) * 6) : -15) + sameColorPenalty;
    }
    case 'yellow_human_wave': {
      if (bsFull) return -40;
      const units = Math.floor(state.drawPile.length / 4);
      return (units > 0 ? 98 : -20) + sameColorPenalty;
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
    default:
      return undefined;
  }
}
