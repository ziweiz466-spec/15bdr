/**
 * 三幕 45 敌人战初 / 回合初 / 演奏期 / 回合末生命周期处理器（纯逻辑，零 DOM 依赖）
 * 从 enemy-traits.ts 拆分，严守 350 行红线。
 */
import { countBackstageColorStacks, pushToBackstage, resetCardCountdown } from './backstage';
import type { BattleState, CardInstance, ScoreStep } from './battle-types';
import { getRelicBackstagePushOptions } from './relic-helpers';
import { onRelicCardExhausted, onRelicPurpleGenerated } from './relic-hooks-extra';
import {
  appendEnemyTraitLog, colorToZh, DISTRACTED_STATUS_ID, type EnemyTraitHooks,
  MIMIC_CHEST_CARD_ID, OFF_PITCH_STATUS_ID, type PrimaryColor, RICKROLL_TAPE_CARD_ID,
} from './enemy-trait-types';

const PRIMARY_COLORS: readonly PrimaryColor[] = ['red', 'yellow', 'blue'];

export function pushEnemyStatusToBackstage(
  state: BattleState, hooks: EnemyTraitHooks, statusId: string, statusName: string, stacks = 1,
): void {
  const inst = hooks.createStatusInstance(statusId, statusName, stacks);
  const pos = inst.color === 'purple' ? 'bottom' : 'top';
  const res = pushToBackstage(
    state.backstage, inst, pos, state.discardPile, state.backstageCapacity,
    getRelicBackstagePushOptions(state.relicIds, hooks.hasOverflowRelic()),
  );
  if (res.evicted) hooks.onBackstageEvicted(res.evicted);
  if (res.pushed) {
    if (inst.color === 'purple') {
      if (hooks.onPurpleGenerated) hooks.onPurpleGenerated(stacks);
      else onRelicPurpleGenerated(state);
    }
    hooks.recordEnterBackstage();
  }
}

export function shuffleCardIntoDrawPile(state: BattleState, card: CardInstance, hooks: EnemyTraitHooks): void {
  if (card.color === 'purple' && (card.rarity === 'status' || card.unplayable)) return;
  const pos = hooks.pickRandomIndex(state.drawPile.length + 1);
  state.drawPile.splice(Math.min(state.drawPile.length, Math.max(0, pos)), 0, card);
}

export function shuffleMembersPositions(state: BattleState, hooks: EnemyTraitHooks): void {
  const arr = state.members;
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.min(i, Math.max(0, hooks.pickRandomIndex(i + 1)));
    const tmp = arr[i]!; arr[i] = arr[j]!; arr[j] = tmp;
  }
  arr.forEach((m, idx) => { m.slotIndex = idx; });
}

function lockRandomMembers(state: BattleState, count: number, hooks: EnemyTraitHooks): void {
  const pool = state.members.filter((m) => !m.absent && !m.locked);
  for (let i = 0; i < count && pool.length > 0; i += 1) {
    const idx = Math.min(pool.length - 1, Math.max(0, hooks.pickRandomIndex(pool.length)));
    const [picked] = pool.splice(idx, 1);
    if (picked) picked.locked = true;
  }
}

export function applyEnemyGoldDelta(state: BattleState, delta: number, hooks: EnemyTraitHooks): boolean {
  const es = state.enemyState;
  if (!es) return false;
  if (delta < 0) {
    const cost = -delta;
    if (es.availableGold !== undefined && es.availableGold < cost) return false;
    if (es.availableGold !== undefined) es.availableGold -= cost;
  } else if (delta > 0 && es.availableGold !== undefined) {
    es.availableGold += delta;
  }
  es.battleGoldDelta += delta;
  hooks.onGoldDelta?.(delta);
  return true;
}

/** 战初敌人特质（东海帝王 / 芙莉莲 / 瑞克摇 / 砂金 / 芙兰朵露） */
export function applyEnemyBattleStartTrait(state: BattleState, hooks: EnemyTraitHooks): void {
  const trait = state.enemy.traitId;
  const es = state.enemyState;
  if (!trait || !es) return;

  if (trait === 'act1_teio' && !es.teioReduced) {
    es.teioReduced = true;
    state.targetScore = Math.max(1, Math.round(state.targetScore * 0.85));
  } else if (trait === 'act2_frieren') {
    const chest = hooks.createCardById(MIMIC_CHEST_CARD_ID);
    if (chest) state.hand.push(chest);
  } else if (trait === 'act2_aventurine') {
    es.aventurineBaseTarget = state.targetScore;
  } else if (trait === 'act3_rickroll') {
    for (let i = 0; i < 3; i += 1) {
      const tape = hooks.createCardById(RICKROLL_TAPE_CARD_ID);
      if (tape) shuffleCardIntoDrawPile(state, tape, hooks);
    }
  } else if (trait === 'act3_flandre') {
    es.flandreShieldCap = Math.max(1, Math.ceil(state.targetScore / 4));
  }
}

/** 每回合开始触发敌人特质（在回合初抽牌之后执行） */
export function applyEnemyTurnStartTrait(state: BattleState, hooks: EnemyTraitHooks): void {
  const trait = state.enemy.traitId;
  const es = state.enemyState;
  if (!trait || !es) return;

  es.lanlanluPenaltyThisTurn = 0;
  es.firstPlayedCardUid = undefined;
  es.movedMemberIdsThisTurn = [];
  es.tigerParriedThisTurn = false;
  es.kafkaForcedUid = undefined;
  es.kafkaResolvedThisTurn = false;
  es.noExtraDrawThisTurn = false;
  es.currentTurnRedBonus = es.nextTurnRedBonus;
  es.nextTurnRedBonus = 0;

  switch (trait) {
    case 'act1_bolange':
      if (state.turn % 2 === 0) pushEnemyStatusToBackstage(state, hooks, OFF_PITCH_STATUS_ID, '破音', 1);
      break;
    case 'act1_maodie':
      lockRandomMembers(state, 2, hooks);
      break;
    case 'act1_tiancan':
      if (state.members[0] && !state.members[0].absent) state.members[0].locked = true;
      if (state.members[4] && !state.members[4].absent) state.members[4].locked = true;
      break;
    case 'act1_sadaharu': {
      const paid = applyEnemyGoldDelta(state, -4, hooks);
      if (!paid) pushEnemyStatusToBackstage(state, hooks, 'status_nervous', '紧张', 1);
      appendEnemyTraitLog(es, paid ? '家族施压：扣除 4 金币' : '家族施压：金币不足，投入 1 层「紧张」');
      break;
    }
    case 'act1_viola':
      pushEnemyStatusToBackstage(state, hooks, 'status_nervous', '紧张', 1);
      appendEnemyTraitLog(es, '焦躁独奏：投入 1 层「紧张」');
      break;
    case 'act1_venti':
      shuffleMembersPositions(state, hooks);
      lockRandomMembers(state, 1, hooks);
      appendEnemyTraitLog(es, '高天狂风：随机打乱站位并锁位 1 人');
      break;
    case 'act1_mambo':
      if (state.turn >= 4 && !es.mamboScaled) {
        es.mamboScaled = true;
        state.targetScore = Math.round(state.targetScore * 1.2);
        appendEnemyTraitLog(es, `祭典加速：目标分 ×1.2 → ${state.targetScore}`);
      }
      break;
    case 'act2_laoba': {
      const purples = [{ id: 'status_nervous', name: '紧张' }, { id: OFF_PITCH_STATUS_ID, name: '破音' }, { id: DISTRACTED_STATUS_ID, name: '走神' }];
      const picked = purples[Math.min(2, Math.max(0, hooks.pickRandomIndex(3)))]!;
      pushEnemyStatusToBackstage(state, hooks, picked.id, picked.name, 1);
      appendEnemyTraitLog(es, `秘制小汉堡：投入 1 层「${picked.name}」`);
      break;
    }
    case 'act2_huaqiang':
      for (const m of state.members) {
        if (es.huaqiangPermLockedIds.includes(m.defId)) m.locked = true;
      }
      break;
    case 'act2_furina': {
      const idx = Math.min(2, Math.max(0, hooks.pickRandomIndex(3)));
      es.furinaBannedColor = PRIMARY_COLORS[idx]!;
      es.lastTraitLog = `众水审判：本回合禁令色【${colorToZh(es.furinaBannedColor)}】`;
      break;
    }
    case 'act2_aventurine': {
      const base = es.aventurineBaseTarget ?? state.targetScore;
      es.aventurineBaseTarget = base;
      const swings = [0.85, 0.95, 1.05, 1.15, 1.25];
      const factor = swings[Math.min(swings.length - 1, Math.max(0, hooks.pickRandomIndex(swings.length)))]!;
      state.targetScore = Math.max(state.totalScore + 100, Math.round(base * factor));
      break;
    }
    case 'act3_kafka': {
      const playable = state.hand.filter((c) => !c.unplayable && c.color !== 'black');
      if (playable.length > 0) {
        const pick = playable[Math.min(playable.length - 1, Math.max(0, hooks.pickRandomIndex(playable.length)))]!;
        es.kafkaForcedUid = pick.uid;
        es.lastTraitLog = `言灵指定优先打出：【${pick.name}】`;
      }
      break;
    }
    case 'act3_okabe':
      if (state.turn === 3) {
        const isLockedPurple = (c: CardInstance) => c.color === 'purple' && (c.rarity === 'status' || Boolean(c.unplayable));
        const fixedBs = state.backstage.filter(isLockedPurple);
        const movableBs = state.backstage.filter((c) => !isLockedPurple(c));
        const hCount = state.hand.length;
        const bCount = movableBs.length;
        const all = [...state.drawPile, ...state.hand, ...movableBs];
        for (let i = all.length - 1; i > 0; i -= 1) {
          const j = Math.min(i, Math.max(0, hooks.pickRandomIndex(i + 1)));
          [all[i], all[j]] = [all[j]!, all[i]!];
        }
        state.hand = all.slice(0, hCount);
        state.backstage = [...all.slice(hCount, hCount + bCount), ...fixedBs];
        state.drawPile = all.slice(hCount + bCount);
        es.lastTraitLog = '世界线变动：牌库、手牌与非紫后台全部随机重洗！';
      }
      break;
    case 'act3_wukong':
      if (state.turn >= 2) {
        const maxBase = Math.max(0, ...state.members.filter((m) => !m.absent).map((m) => m.baseScore + m.permBonus));
        if (maxBase > 0) state.targetScore += maxBase;
        lockRandomMembers(state, 2, hooks);
      }
      break;
    case 'act3_aha': {
      const dblIdx = Math.min(2, Math.max(0, hooks.pickRandomIndex(3)));
      const rest = PRIMARY_COLORS.filter((_, idx) => idx !== dblIdx);
      const zeroIdx = Math.min(1, Math.max(0, hooks.pickRandomIndex(2)));
      es.ahaDoubleColor = PRIMARY_COLORS[dblIdx]!;
      es.ahaZeroColor = rest[zeroIdx]!;
      es.lastTraitLog = `欢愉规则：${colorToZh(es.ahaDoubleColor)}牌分/倍×2，${colorToZh(es.ahaZeroColor)}牌分/倍×0（不影响抽牌与生成）`;
      break;
    }
    case 'act3_flandre':
      for (let i = 0; i < 2; i += 1) {
        const curse = hooks.createCardById('curse_high_pitch');
        if (curse) shuffleCardIntoDrawPile(state, curse, hooks);
      }
      break;
    default:
      break;
  }
}

export function applyEnemyPreScoreTargetDelta(state: BattleState, backstageSnapshot: readonly CardInstance[], steps: ScoreStep[]): void {
  const trait = state.enemy.traitId;
  if (trait === 'act2_jinkela') {
    const greens = countBackstageColorStacks(backstageSnapshot, ['green']);
    if (greens > 0) {
      state.targetScore += greens * 35;
      steps.push({ block: 'enemy', sourceId: state.enemy.id, sourceName: state.enemy.name, note: `金坷垃吸收 ${greens} 层绿牌：目标分 +${greens * 35}` });
    }
  } else if (trait === 'act2_robin') {
    const emptySlots = Math.max(0, state.backstageCapacity - backstageSnapshot.length);
    if (emptySlots > 0) {
      state.targetScore += emptySlots * 80;
      steps.push({ block: 'enemy', sourceId: state.enemy.id, sourceName: state.enemy.name, note: `天籁余音（空 ${emptySlots} 格）：目标分 +${emptySlots * 80}` });
    }
  }
}

export function applyEnemyPostPerformTrait(state: BattleState, turnScore: number, hooks: EnemyTraitHooks): void {
  const trait = state.enemy.traitId;
  const es = state.enemyState;
  if (!trait || !es) return;
  if (trait === 'act2_huaqiang' && turnScore < 450) {
    const highest = state.members.filter((m) => !m.absent).sort((a, b) => (b.baseScore + b.permBonus + b.tempBonus) - (a.baseScore + a.permBonus + a.tempBonus))[0];
    if (highest && !es.huaqiangPermLockedIds.includes(highest.defId)) es.huaqiangPermLockedIds.push(highest.defId);
    applyEnemyGoldDelta(state, -8, hooks);
    appendEnemyTraitLog(es, `保熟吗：<450 分，${highest?.name ?? '主力'}永久锁位并扣 8 金`);
  } else if (trait === 'act2_aventurine' && turnScore >= 800) {
    applyEnemyGoldDelta(state, 25, hooks);
    appendEnemyTraitLog(es, '底注全押达标：额外掠夺 25 金！');
  } else if (trait === 'act3_madara' && turnScore < state.targetScore / 3) {
    state.targetScore += 600;
    appendEnemyTraitLog(es, '你也想起舞吗：单回不足 1/3，目标分 +600');
  } else if (trait === 'act3_treesentinel' && state.turn === 1 && turnScore < state.targetScore * 0.15) {
    state.targetScore += 1500;
    pushEnemyStatusToBackstage(state, hooks, 'status_nervous', '紧张', 1);
    appendEnemyTraitLog(es, '新手劝退官：首回不足 15%，目标分 +1500 并生 1「紧张」');
  } else if (trait === 'act3_bainan' && state.members.some((m) => !m.absent && Math.max(0, m.baseScore + m.permBonus + m.tempBonus) < 20)) {
    pushEnemyStatusToBackstage(state, hooks, OFF_PITCH_STATUS_ID, '破音', 1);
    appendEnemyTraitLog(es, '百万匹磁场：角色 <20 分，投入 1 层「破音」');
  } else if (trait === 'act3_flandre' && turnScore > 0) {
    const cap = es.flandreShieldCap ?? Math.max(1, Math.ceil(state.targetScore / 4));
    if (turnScore >= cap) es.flandreShieldsBroken = Math.min(4, es.flandreShieldsBroken + 1);
  }
}

/** 回合末清场前触发的敌人特质（东海帝王 / 面筋哥 / 薇欧拉 / 神曼波 / 大司马 / 大张伟 / 诸葛亮 / 康娜） */
export function applyEnemyTurnEndTrait(state: BattleState, hooks: EnemyTraitHooks): void {
  const trait = state.enemy.traitId;
  const es = state.enemyState;
  if (!trait || !es) return;

  switch (trait) {
    case 'act1_teio':
      if (state.turn >= 3) { state.targetScore += 100; appendEnemyTraitLog(es, '帝王舞步：目标分 +100'); }
      break;
    case 'act1_mianjin':
      if (state.backstage.length > 0) {
        const bottom = state.backstage.pop();
        if (bottom) {
          resetCardCountdown(bottom);
          if (bottom.color !== 'green' && bottom.color !== 'purple' && !bottom.destroyOnLeaveBackstage) state.exhaustPile.push(bottom);
          if (hooks.onBackstageConsumed) hooks.onBackstageConsumed(bottom); else onRelicCardExhausted(state, 1);
        }
        state.targetScore += 40;
        appendEnemyTraitLog(es, '烤面筋吞带：消耗底牌，目标分 +40');
      }
      break;
    case 'act1_viola': {
      const retained = state.hand.filter((c) => c.retain);
      if (retained.length > 0) {
        const target = retained[Math.min(retained.length - 1, Math.max(0, hooks.pickRandomIndex(retained.length)))]!;
        const idx = state.hand.findIndex((c) => c.uid === target.uid);
        if (idx >= 0) { const [disc] = state.hand.splice(idx, 1); if (disc) { state.discardPile.push(disc); appendEnemyTraitLog(es, `焦躁独奏：弃置保留牌【${disc.name}】`); } }
      }
      break;
    }
    case 'act1_mambo':
      pushEnemyStatusToBackstage(state, hooks, 'status_nervous', '紧张', 1);
      break;
    case 'act2_dashima':
      if (es.firstPlayedCardUid) {
        const dIdx = state.discardPile.findIndex((c) => c.uid === es.firstPlayedCardUid);
        if (dIdx >= 0) { const [card] = state.discardPile.splice(dIdx, 1); if (card) state.drawPile.push(card); }
      }
      if (state.hand.length > 0) {
        const idx = Math.min(state.hand.length - 1, Math.max(0, hooks.pickRandomIndex(state.hand.length)));
        const [disc] = state.hand.splice(idx, 1);
        if (disc) state.discardPile.push(disc);
      }
      break;
    case 'act2_dazhangwei':
      if (state.hand.length >= 2) {
        let dupes = 0;
        for (let i = 1; i < state.hand.length; i += 1) if (state.hand[i]!.color === state.hand[i - 1]!.color) dupes += 1;
        if (dupes > 0) { state.targetScore += dupes * 40; appendEnemyTraitLog(es, `同色相邻：目标分 +${dupes * 40}`); }
      }
      break;
    case 'act2_zhuge': {
      const isOdd = state.turn % 2 === 1;
      const matcher = (c: CardInstance) => isOdd ? c.rarity === 'rare' || c.rarity === 'uncommon' || c.rarity === 'signature' : c.rarity === 'common' || c.rarity === 'starter' || c.rarity === 'npc_tool';
      const idx = state.hand.findIndex(matcher);
      if (idx >= 0) { const [disc] = state.hand.splice(idx, 1); if (disc) { state.discardPile.push(disc); appendEnemyTraitLog(es, `阵前骂战：强制弃置【${disc.name}】`); } }
      else { const curse = hooks.createCardById('curse_high_pitch'); if (curse) state.discardPile.push(curse); appendEnemyTraitLog(es, '阵前骂战：无牌可弃，生 1「高音啸叫」'); }
      break;
    }
    case 'act3_kanna': {
      let eaten = 0;
      for (let i = state.backstage.length - 1; i >= 0 && eaten < 2; i -= 1) {
        if (state.backstage[i]!.color === 'green') {
          const [card] = state.backstage.splice(i, 1);
          eaten += 1;
          if (card) hooks.onBackstageConsumed?.(card);
        }
      }
      if (eaten > 0) { state.targetScore += eaten * 180; appendEnemyTraitLog(es, `大胃王龙娘：吞噬 ${eaten} 绿牌，目标分 +${eaten * 180}`); }
      break;
    }
    default: break;
  }
}
