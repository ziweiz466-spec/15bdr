/**
 * 三幕 45 敌人战初 / 回合初 / 演奏期 / 回合末生命周期处理器（纯逻辑，零 DOM 依赖）
 * 从 enemy-traits.ts 拆分，严守 350 行红线。
 */
import { pushToBackstage, resetCardCountdown } from './backstage';
import type { BattleState, CardInstance } from './battle-types';
import { getRelicBackstagePushOptions } from './relic-helpers';
import { onRelicCardExhausted, onRelicPurpleGenerated } from './relic-hooks-extra';
import {
  appendEnemyTraitLog, AUDIO_FEEDBACK_CARD_ID, colorToZh, type EnemyTraitHooks,
  MIMIC_CHEST_CARD_ID, OFF_PITCH_STATUS_ID, type PrimaryColor, RICKROLL_TAPE_CARD_ID,
  SIGNAL_CROSSTALK_CARD_ID, STAGE_FRIGHT_CARD_ID,
} from './enemy-trait-types';

const PRIMARY_COLORS: readonly PrimaryColor[] = ['red', 'yellow', 'blue'];

function consumeEnemyBackstageCard(state: BattleState, card: CardInstance, hooks: EnemyTraitHooks): void {
  resetCardCountdown(card);
  if (card.color !== 'green' && card.color !== 'purple' && !card.destroyOnLeaveBackstage) {
    state.exhaustPile.push(card);
  }
  if (hooks.onBackstageConsumed) hooks.onBackstageConsumed(card);
  else onRelicCardExhausted(state, 1);
}

export function pushEnemyStatusToBackstage(
  state: BattleState, hooks: EnemyTraitHooks, statusId: string, statusName: string, stacks = 1,
  positionOverride?: 'top' | 'bottom',
): void {
  const inst = hooks.createStatusInstance(statusId, statusName, stacks);
  const pos = positionOverride ?? (inst.color === 'purple' ? 'bottom' : 'top');
  const baseOpts = getRelicBackstagePushOptions(state.relicIds, hooks.hasOverflowRelic());
  const res = pushToBackstage(
    state.backstage, inst, pos, state.discardPile, state.backstageCapacity,
    positionOverride === 'top' ? { ...baseOpts, forcePosition: true } : baseOpts,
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
  es.currentTurnBaseMultBonus = es.nextTurnBaseMultBonus;
  es.nextTurnBaseMultBonus = 0;

  switch (trait) {
    case 'act1_bolange':
      if (state.turn === 2 || state.turn === 4) {
        pushEnemyStatusToBackstage(state, hooks, AUDIO_FEEDBACK_CARD_ID, '音频啸叫', 1, 'top');
        appendEnemyTraitLog(es, '掀翻波澜：向后台栈顶投入 1 张「音频啸叫」');
      }
      break;
    case 'act1_maodie':
      lockRandomMembers(state, 2, hooks);
      break;
    case 'act1_tiancan':
      if (state.members[0] && !state.members[0].absent) state.members[0].locked = true;
      if (state.members[4] && !state.members[4].absent) state.members[4].locked = true;
      break;
    case 'act1_sadaharu':
      if (state.turn === 1) appendEnemyTraitLog(es, '家族施压：后台上限 4 格，演奏基本分 -18（红牌可减免）');
      break;
    case 'act1_viola':
      if (state.turn === 1) {
        pushEnemyStatusToBackstage(state, hooks, STAGE_FRIGHT_CARD_ID, '怯场诅咒', 1, 'bottom');
        appendEnemyTraitLog(es, '焦躁独奏：向后台投入 1 张「怯场诅咒」');
      }
      break;
    case 'act1_venti':
      shuffleMembersPositions(state, hooks);
      lockRandomMembers(state, 1, hooks);
      appendEnemyTraitLog(es, '高天狂风：随机打乱站位并锁位 1 人');
      break;
    case 'act1_mambo':
      es.mamboPlayCount = 0;
      if (state.turn >= 4 && !es.mamboScaled) {
        es.mamboScaled = true;
        state.targetScore = Math.round(state.targetScore * 1.2);
        appendEnemyTraitLog(es, `祭典加速：目标分 ×1.2 → ${state.targetScore}`);
      }
      break;
    case 'act2_laoba': {
      if (state.turn % 2 === 1) {
        const crosstalk = hooks.createCardById(SIGNAL_CROSSTALK_CARD_ID);
        if (crosstalk) {
          shuffleCardIntoDrawPile(state, crosstalk, hooks);
          appendEnemyTraitLog(es, '秘制小汉堡：向牌库洗入 1 张「信号串扰」');
        }
      }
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
      const swings = [0.8, 0.9, 1.0, 1.1, 1.2];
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

/** 回合末清场前触发的敌人特质（东海帝王 / 面筋哥 / 薇欧拉 / 神曼波 / 大司马 / 诸葛亮 / 康娜） */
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
        if (bottom) consumeEnemyBackstageCard(state, bottom, hooks);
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
      if (es.mamboPlayCount > 0) {
        pushEnemyStatusToBackstage(state, hooks, 'status_nervous', '紧张', es.mamboPlayCount, 'bottom');
        appendEnemyTraitLog(es, `曼波节拍：超额打出 ${es.mamboPlayCount} 牌，底部生成 ${es.mamboPlayCount} 层「紧张」`);
        es.mamboPlayCount = 0;
      }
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
      const tryEat = (pred: (c: CardInstance) => boolean) => {
        for (let i = state.backstage.length - 1; i >= 0 && eaten < 2; i -= 1) {
          const cur = state.backstage[i];
          if (!cur || !pred(cur)) continue;
          const [card] = state.backstage.splice(i, 1);
          eaten += 1;
          if (card) consumeEnemyBackstageCard(state, card, hooks);
        }
      };
      tryEat((c) => c.color === 'white' && c.rarity !== 'status');
      tryEat((c) => c.color === 'white');
      tryEat((c) => c.color === 'green');
      if (eaten > 0) { state.targetScore += eaten * 150; appendEnemyTraitLog(es, `大胃王龙娘：吞噬 ${eaten} 牌，目标分 +${eaten * 150}`); }
      break;
    }
    default: break;
  }
}
