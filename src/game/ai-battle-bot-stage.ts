/**
 * 战斗 AI 站位优化与目标构建模块（从 ai-battle-bot.ts 拆分，严守 ≤350 行红线）
 * 覆盖 5 乐队 25 核心站位、三幕站位敌对策、双轨混音台、及全部交互目标填充。
 */
import { CARD_BY_ID } from '../content/catalog';
import type { BattleSession } from './battle';
import type { BattleState, CardInstance, CardPlayTarget, MemberSlot } from './battle-types';
import { chooseSmartScryActions, fillV61CardTarget, pickCopyHandUid, pickExhaustHandUids } from './ai-battle-bot-v6';
import { prepareScryCards } from './battle-scry';
import { isQuestCompleted } from './quest-engine';
import { evaluateCardStaticValue } from './value-baseline';

export type BattleBotSkill = 'casual' | 'smart' | 'expert';

const PURPLE_SYNERGY_MEMBERS = new Set(['member_bocchi', 'member_kikuri', 'member_nina', 'member_rupa']);

export function getMemberScore(m: MemberSlot): number {
  return Math.max(0, m.baseScore + m.permBonus + m.tempBonus);
}

/** 后台保护判定：驻场 / 演出黄牌 / 未完成任务 / 倒计时 / 酝酿 / 正面绿状态均避免被误解放 */
export function isValuableBackstageCard(c: CardInstance): boolean {
  return Boolean(
    c.backstageSupport ||
      c.backstagePerform ||
      c.questId ||
      (typeof c.countdown === 'number' && c.countdown > 0) ||
      c.brewSpec ||
      (c.color === 'green' && (c.stacks ?? 0) > 0),
  );
}

/** 当前阵容/遗物/任务是否属于紫牌收益流派 */
export function hasPurpleSynergy(state: BattleState): boolean {
  if (isQuestCompleted(state, 'quest_middle_finger')) return true;
  if (state.backstage.some((c) => c.questId === 'quest_middle_finger')) return true;
  if (state.relicIds.includes('relic_feedback_suppressor') || state.relicIds.includes('relic_soul_gem')) {
    return true;
  }
  return state.members.some(
    (m) =>
      !m.absent &&
      (PURPLE_SYNERGY_MEMBERS.has(m.defId) || (m.defId === 'member_uika' && Boolean(m.flipped))),
  );
}

function trySwap(session: BattleSession, a: number, b: number): boolean {
  if (a === b || a < 0 || b < 0) return false;
  const members = session.state.members;
  const ma = members[a];
  const mb = members[b];
  if (!ma || !mb || ma.locked || mb.locked || ma.absent || mb.absent) return false;
  return session.swapMembers(a, b).ok;
}

function moveMemberIntoSet(
  session: BattleSession,
  defId: string,
  targetSlots: readonly number[],
  protectedDefIds: ReadonlySet<string>,
): void {
  const members = session.state.members;
  const curIdx = members.findIndex((m) => m.defId === defId && !m.absent);
  if (curIdx < 0 || targetSlots.includes(curIdx) || members[curIdx]?.locked) return;

  const candidates = targetSlots
    .map((idx) => ({ idx, m: members[idx] }))
    .filter((x) => x.m && !x.m.absent && !x.m.locked)
    .sort((a, b) => {
      const aProt = protectedDefIds.has(a.m!.defId) ? 1 : 0;
      const bProt = protectedDefIds.has(b.m!.defId) ? 1 : 0;
      if (aProt !== bProt) return aProt - bProt;
      return getMemberScore(a.m!) - getMemberScore(b.m!);
    });
  if (candidates[0]) trySwap(session, curIdx, candidates[0].idx);
}

/** 根据 5 乐队 25 核心机制、敌方特质与双轨混音台优化 1–5 号位 */
export function optimizeStagePositions(session: BattleSession, skill: BattleBotSkill): void {
  if (skill === 'casual') return;
  const { state } = session;
  const members = state.members;
  const hasAnon = members.some((m) => !m.absent && m.defId === 'member_anon');
  const protectedMiddle = new Set(['member_anon', 'member_azusa', 'member_kita']);

  // 1. 爱音固定抢 3 号 C 位；梓喵抢 2/4 号位；波奇抢 1/5 边路
  if (hasAnon) moveMemberIntoSet(session, 'member_anon', [2], new Set());
  moveMemberIntoSet(session, 'member_azusa', [1, 3], new Set(['member_anon']));
  moveMemberIntoSet(session, 'member_bocchi', [0, 4], new Set(['member_anon', 'member_azusa']));

  // 2. 喜多 / RUPA / 翻面若麦抢 2/3/4 中段夹心位；立希避开 1 号位；萌新路人甩边路
  const midSlots = hasAnon ? [1, 3] : [1, 2, 3];
  moveMemberIntoSet(session, 'member_kita', midSlots, new Set(['member_anon', 'member_azusa']));
  moveMemberIntoSet(session, 'member_rupa', midSlots, protectedMiddle);
  const nyamu = members.find((m) => m.defId === 'member_nyamu' && m.flipped);
  if (nyamu) moveMemberIntoSet(session, 'member_nyamu', midSlots, protectedMiddle);

  const takiIdx = members.findIndex((m) => m.defId === 'member_taki' && !m.absent);
  if (takiIdx === 0) moveMemberIntoSet(session, 'member_taki', [1, 3, 4, 2], protectedMiddle);

  const cNewbieIdx = members.findIndex((m) => m.defId === 'npc_c_chord_newbie' && !m.absent);
  if (cNewbieIdx > 0 && cNewbieIdx < 4) {
    moveMemberIntoSet(session, 'npc_c_chord_newbie', [0, 4], new Set(['member_bocchi']));
  }

  // 3. 爱音左右邻位（2/4）填入高分队友；无爱音时把高分核或梓喵的 3 号搭档放 3 号位
  if (members[2]?.defId === 'member_anon') {
    for (const flankIdx of [1, 3]) {
      const flankMember = members[flankIdx];
      if (!flankMember || flankMember.locked || flankMember.defId === 'member_azusa') continue;
      let bestOut = -1;
      let bestScore = getMemberScore(flankMember);
      for (const idx of [0, 4]) {
        const cand = members[idx];
        if (!cand || cand.locked || cand.defId === 'member_anon' || cand.defId === 'member_bocchi' || cand.defId === 'npc_c_chord_newbie') {
          continue;
        }
        const val = getMemberScore(cand) + (cand.defId === 'member_rana' || cand.defId === 'member_tomori' ? 5 : 0);
        if (val > bestScore) { bestScore = val; bestOut = idx; }
      }
      if (bestOut >= 0) trySwap(session, flankIdx, bestOut);
    }
  }

  // 4. 安和昴：若本回合未相对上回合初位移过，则主动换位以在下回合初触发抽牌+全队加分
  const subaruIdx = members.findIndex((m) => m.defId === 'member_subaru' && !m.absent && !m.locked);
  if (subaruIdx >= 0) {
    const prevSlot = state.battleCounters.prevTurnMemberSlots['member_subaru'];
    const movedSet = new Set(state.enemyState?.movedMemberIdsThisTurn ?? []);
    if (!movedSet.has('member_subaru') && (prevSlot === undefined || prevSlot === subaruIdx)) {
      const swapCandidates = [0, 1, 3, 4, 2]
        .filter((i) => i !== subaruIdx && !members[i]?.locked && !members[i]?.absent)
        .filter((i) => !protectedMiddle.has(members[i]!.defId) && members[i]!.defId !== 'member_bocchi');
      if (swapCandidates[0] !== undefined) trySwap(session, subaruIdx, swapCandidates[0]);
    }
  }

  // 5. 敌方站位对抗（芙宁娜奇偶半场 / 耄耋避 C 位最高 / 庞麦郎防未移动扣分）
  if (state.enemy.traitId === 'act2_furina') {
    const safeSlots = state.turn % 2 === 1 ? [0, 1, 2] : [2, 3, 4];
    const badSlots = state.turn % 2 === 1 ? [3, 4] : [0, 1];
    for (const badIdx of badSlots) {
      if (members[badIdx]?.locked) continue;
      let swapIdx = -1;
      let lowest = getMemberScore(members[badIdx]!);
      for (const safeIdx of safeSlots) {
        const cand = members[safeIdx]!;
        if (!cand.locked && getMemberScore(cand) < lowest) { lowest = getMemberScore(cand); swapIdx = safeIdx; }
      }
      if (swapIdx >= 0) trySwap(session, badIdx, swapIdx);
    }
  } else if (state.enemy.traitId === 'act1_maodie') {
    const center = members[2]!;
    if (center && !center.locked) {
      const maxOther = Math.max(...members.filter((_, i) => i !== 2).map(getMemberScore));
      if (getMemberScore(center) >= maxOther) {
        const swapIdx = members.findIndex((m, idx) => idx !== 2 && !m.locked && getMemberScore(m) < getMemberScore(center));
        if (swapIdx >= 0) trySwap(session, 2, swapIdx);
      }
    }
  } else if (state.enemy.traitId === 'act2_pangmailang' && state.enemyState) {
    const unmoved = members
      .map((m, idx) => ({ m, idx }))
      .filter((x) => !x.m.absent && !x.m.locked && !state.enemyState!.movedMemberIdsThisTurn.includes(x.m.defId));
    for (let i = 0; i + 1 < unmoved.length; i += 2) {
      const a = unmoved[i]!.idx;
      const b = unmoved[i + 1]!.idx;
      if (trySwap(session, a, b)) trySwap(session, a, b);
    }
  }

  // 6. 双轨混音台：每回合白嫖 2 次换位各 +6（来回各换 1 次保持最优阵型）
  if (state.relicIds.includes('relic_dual_mixer') && state.turnCounters.dualMixerTriggers < 2) {
    const unlocked = members
      .map((m, idx) => ({ m, idx }))
      .filter((x) => !x.m.absent && !x.m.locked)
      .sort((a, b) => getMemberScore(b.m) - getMemberScore(a.m));
    if (unlocked.length >= 2) {
      const a = unlocked[0]!.idx;
      const b = unlocked[1]!.idx;
      if (trySwap(session, a, b) && state.turnCounters.dualMixerTriggers < 2) {
        trySwap(session, a, b);
      }
    }
  }
}

export function pickBestRedTargetSlot(state: BattleState, card: CardInstance, skill: BattleBotSkill): number {
  const candidates = state.members.map((m, idx) => ({ m, idx })).filter(({ m }) => !m.absent);
  if (candidates.length === 0) return 0;
  if (skill === 'casual') return candidates[0]!.idx;

  const hasParfait = state.hand.some((c) => c.defId === 'token_matcha_parfait');
  const anonCenterStar = state.members[2]?.defId === 'member_anon' ? (state.members[2].star ?? 1) : 0;
  const hasAzusaFlank = state.members.some((m) => !m.absent && m.defId === 'member_azusa' && (m.slotIndex === 1 || m.slotIndex === 3));
  const isMult = Boolean(card.playEffects?.some((e) => e.type === 'multiply_member_score'));
  const hasMultInHand = state.hand.some((c) => c.uid !== card.uid && c.playEffects?.some((e) => e.type === 'multiply_member_score'));
  const hasScouter = state.relicIds.includes('relic_scouter');
  const furinaActive = state.enemy.traitId === 'act2_furina';

  let best = candidates[0]!;
  let bestVal = -Infinity;
  for (const item of candidates) {
    const cur = getMemberScore(item.m);
    let val = cur * (isMult ? 2.2 : 1.0);
    if (furinaActive && ((state.turn % 2 === 1 && item.idx >= 3) || (state.turn % 2 === 0 && item.idx <= 1))) val -= 40;
    if (state.enemy.traitId === 'act1_maodie' && item.idx === 2) val -= 20;
    if (!isMult && hasParfait && item.m.defId === 'member_rana') val += 14;
    if (!isMult && hasAzusaFlank && item.idx === 2) val += 16;
    if (hasMultInHand && !isMult) val += cur * 0.6;
    if (hasScouter && !isMult && cur >= 16 && cur < 30) val += 14;
    if (state.enemy.traitId === 'act3_bainan' && !isMult && cur < 30) val += cur < 12 ? 24 : 14;
    if (state.enemy.traitId === 'act3_madara' && cur >= 90) val -= 120;
    if (anonCenterStar >= 1 && (item.idx === 1 || item.idx === 3)) {
      if (anonCenterStar === 1) {
        const other = state.members[item.idx === 1 ? 3 : 1];
        if (other && cur <= getMemberScore(other)) val += 14;
      } else {
        val += anonCenterStar >= 3 ? 22 : 14;
      }
    }
    if (item.m.defId === 'member_tomori' && state.hand.some((c) => c.defId.startsWith('sig_tomori_'))) val += 10;
    if (item.m.defId === 'member_yui' && state.hand.some((c) => c.defId.startsWith('sig_yui_'))) val += 14;
    if (val > bestVal) { bestVal = val; best = item; }
  }
  return best.idx;
}

export function estimateHandKeepValue(state: BattleState, card: CardInstance, skill: BattleBotSkill): number {
  if (skill === 'casual') return card.rarity === 'rare' ? 30 : 10;
  if (card.unplayable || card.color === 'black' || card.defId === 'gray_scratched_disc') return -100;
  if (card.onDiscarded && card.onDiscarded.length > 0) return -60;
  if (card.defId === 'yellow_deep_breath' && !state.backstage.some((b) => b.color === 'purple')) return -25;
  if (card.defId === 'blue_tank_pressure') return hasPurpleSynergy(state) ? 55 : -10;
  if (card.defId === 'npc_tool_prop_box') return -5;
  if (card.defId === 'starter_full_play' || card.defId === 'npc_tool_strum_c') return 6;
  if (card.defId === 'starter_backstage_prep' && state.backstage.length >= 4) return 10;
  if (card.defId === 'starter_backstage_organize' && state.backstage.length < 2) return 12;
  if (card.defId === 'token_matcha_parfait') return 55;
  if (card.questId) return 96;
  if (card.playEffects?.some((e) => e.type === 'multiply_member_score' || e.type === 'multiply_member_score_per_exhaust')) return 92;
  if (card.performEffects?.some((e) => e.type === 'perform_team_indep_mult')) return 88;
  if (card.backstageSupport) return 85;
  if (card.backstagePerform) return 62;
  if (card.color === 'blue') return 36;
  const def = CARD_BY_ID.get(card.defId);
  const staticTie = def ? Math.max(-6, Math.min(12, Math.round(evaluateCardStaticValue(def, 1).netValue * 0.5))) : 0;
  return 26 + staticTie;
}

/** 筛选后台值得【取回】的卡牌 UID（优先已酝酿 / 澪3★招牌 / 常规功能牌，绝不误取驻场/任务/未完倒计时） */
export function pickRetrievableBackstageUids(state: BattleState, maxCount: number): string[] {
  const scored: { uid: string; score: number }[] = [];
  for (const c of state.backstage) {
    if (c.questId || c.backstageSupport) continue;
    if (typeof c.countdown === 'number' && c.countdown > 0) continue;
    if (c.color === 'green' || c.color === 'purple' || c.destroyOnLeaveBackstage) continue;
    let s = 20;
    if (c.defId === 'sig_mio_3') s = 140;
    else if (c.brewSpec) s = (c.brewTurns ?? 0) >= 1 ? 110 + (c.brewTurns ?? 0) * 15 : 5;
    else if (c.backstagePerform) s = 40;
    else s = 60;
    scored.push({ uid: c.uid, score: s });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, maxCount)
    .map((x) => x.uid);
}

export function buildTargetForCard(state: BattleState, card: CardInstance, skill: BattleBotSkill): CardPlayTarget | undefined {
  const target: CardPlayTarget = {};
  let hasAny = false;
  if (card.requiresTarget) { target.memberSlot = pickBestRedTargetSlot(state, card, skill); hasAny = true; }

  const discardCost = card.costs?.find((c) => c.type === 'discard_other_hand');
  if (discardCost && discardCost.count > 0) {
    const others = state.hand
      .filter((c) => c.uid !== card.uid)
      .sort((a, b) => estimateHandKeepValue(state, a, skill) - estimateHandKeepValue(state, b, skill));
    if (others.length < discardCost.count) return undefined;
    if (discardCost.count === 1) target.discardHandUid = others[0]!.uid;
    else target.preCostDiscardUids = others.slice(0, discardCost.count).map((c) => c.uid);
    hasAny = true;
  }

  const retrieveEff = card.playEffects?.find((e) => e.type === 'retrieve_backstage_up_to');
  if (retrieveEff?.type === 'retrieve_backstage_up_to') {
    target.retrieveBackstageUids = pickRetrievableBackstageUids(state, retrieveEff.maxCount);
    hasAny = true;
  }

  const putHandEff = card.playEffects?.find((e) => e.type === 'put_hand_card_backstage');
  if (putHandEff?.type === 'put_hand_card_backstage') {
    const excludeUids = new Set([card.uid, target.discardHandUid, ...(target.preCostDiscardUids ?? [])]);
    const isSmuggle = Boolean(putHandEff.triggerPerformOnce);
    const scorePut = (c: CardInstance): number => {
      if (isSmuggle) {
        if (c.backstagePerform || c.backstageSupport) return -400 - (c.costs?.length ?? 0) * 30;
        return c.brewSpec ? -250 : estimateHandKeepValue(state, c, skill);
      }
      if (c.brewSpec && (c.brewTurns ?? 0) === 0) return -360;
      const hasCost = Boolean(c.costs && c.costs.length > 0);
      if (c.backstageSupport) return hasCost ? -300 : -200;
      if (c.backstagePerform) return hasCost ? -250 : -120;
      return estimateHandKeepValue(state, c, skill);
    };
    const others = state.hand.filter((c) => !excludeUids.has(c.uid)).sort((a, b) => scorePut(a) - scorePut(b));
    if (others.length === 0) return undefined;
    target.putBackstageHandUid = others[0]!.uid;
    hasAny = true;
  }
  const retainEff = card.playEffects?.find((e) => e.type === 'grant_retain_hand');
  if (retainEff) {
    const others = state.hand
      .filter((c) => c.uid !== card.uid && !c.retain)
      .sort((a, b) => estimateHandKeepValue(state, b, skill) - estimateHandKeepValue(state, a, skill));
    if (others.length > 0) { target.retainHandUid = others[0]!.uid; hasAny = true; }
  }
  const v61Res = fillV61CardTarget(state, card, skill, target, estimateHandKeepValue);
  if (v61Res.invalid) return undefined;
  if (v61Res.hasAny) hasAny = true;
  const scryEff = card.playEffects?.find((e) => e.type === 'scry_deck');
  if (scryEff?.type === 'scry_deck') {
    target.scryActions = chooseSmartScryActions(state, prepareScryCards(state, scryEff.count, () => {}), skill, estimateHandKeepValue, false, scryEff.allowDestroyColors);
    hasAny = true;
  }
  const blindEff = card.playEffects?.find((e) => e.type === 'blindbox_draw');
  if (blindEff?.type === 'blindbox_draw') {
    const prev = state.turnCounters.lastCardColor;
    const triggerScry = blindEff.useColorChain
      ? Boolean(prev && (card.color === prev || card.color === 'prism' || prev === 'prism'))
      : state.turnCounters.cardsPlayed + (card.playCountValue ?? 1) >= (blindEff.comboThreshold ?? 999);
    if (triggerScry) {
      target.scryActions = chooseSmartScryActions(state, prepareScryCards(state, blindEff.scryCount, () => {}), skill, estimateHandKeepValue, true);
      hasAny = true;
    }
  }
  const exhaustEff = card.playEffects?.find((e) => e.type === 'exhaust_hand_up_to');
  if (exhaustEff?.type === 'exhaust_hand_up_to') { target.exhaustHandUids = pickExhaustHandUids(state, card.uid, exhaustEff.maxCount, skill, estimateHandKeepValue); hasAny = true; }
  if (card.playEffects?.some((e) => e.type === 'copy_hand_card')) {
    const copyUid = pickCopyHandUid(state, card.uid, skill, estimateHandKeepValue);
    if (!copyUid) return undefined;
    target.copyHandUid = copyUid; hasAny = true;
  }
  return hasAny ? target : undefined;
}
