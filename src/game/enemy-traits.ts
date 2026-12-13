/**
 * 三幕 45 敌人机制特质主入口（出牌拦截 / 出牌响应 / 主动抽牌 / 离场与弃消响应）
 * 类型定义见 ./enemy-trait-types.ts，只读查询见 ./enemy-traits-query.ts，回合周期见 ./enemy-traits-turns.ts。
 */
import { cardMatchesColor, pushToBackstage } from './backstage';
import type { BackstageLeaveReason, BattleState, CardInstance, ScoreStep } from './battle-types';
import { getRelicBackstagePushOptions } from './relic-helpers';
import {
  appendEnemyTraitLog,
  AUDIO_FEEDBACK_CARD_ID,
  type EnemyTraitHooks,
  OFF_PITCH_STATUS_ID,
  STIFF_STATUS_ID,
} from './enemy-trait-types';
import { countJinkelaBackstageDerivatives, isDazhangweiColorLockViolation } from './enemy-traits-query';
import {
  applyEnemyGoldDelta,
  pushEnemyStatusToBackstage,
  shuffleMembersPositions,
} from './enemy-traits-turns';
import { getMemberRawScore } from './perform-members';

export {
  AUDIO_FEEDBACK_CARD_ID,
  colorToZh,
  createEmptyEnemyRuntimeState,
  DISTRACTED_STATUS_ID,
  MADARA_MEMBER_SCORE_CAP,
  MIMIC_CHEST_CARD_ID,
  OFF_PITCH_MULT_PENALTY,
  OFF_PITCH_STATUS_ID,
  RICKROLL_TAPE_CARD_ID,
  SIGNAL_CROSSTALK_CARD_ID,
  STAGE_FRIGHT_CARD_ID,
  STIFF_STATUS_ID,
  type EnemyBattleRuntimeState,
  type EnemyTraitHooks,
  type PrimaryColor,
} from './enemy-trait-types';
export {
  adjustMemberPerformScoresByEnemy,
  canPlayCardByEnemyTrait,
  canTargetMemberSlot,
  capTurnScoreByEnemyTrait,
  CENTER_SLOT_INDEX,
  countJinkelaBackstageDerivatives,
  getBackstageCapacity,
  getBackstageCostDelta,
  getCardFlatPerformScoreFactor,
  getCardMultGainFactor,
  getCardRedScoreModifier,
  getEnemyBaseHandLimit,
  getEnemyMaxPlaysPerTurn,
  getEnemyPerformBonusBaseMult,
  getEnemyPerformFlatBonus,
  getEnemyPerformFlatPenalty,
  getEnemyPerformFlatPenaltyNote,
  getEnemyPerformMemberFactor,
  getPerformBaseMultCap,
  getPerformMultCap,
  isBackstageTimeStopped,
  isDazhangweiColorLockViolation,
  isMikuExhaustingUnplayedHand,
  isPerformMultLocked,
} from './enemy-traits-query';
export {
  applyEnemyBattleStartTrait,
  applyEnemyGoldDelta,
  applyEnemyTurnEndTrait,
  applyEnemyTurnStartTrait,
} from './enemy-traits-turns';

export function applyEnemyPreScoreTargetDelta(state: BattleState, backstageSnapshot: readonly CardInstance[], steps: ScoreStep[]): void {
  const trait = state.enemy.traitId;
  if (trait === 'act2_jinkela') {
    const derivs = countJinkelaBackstageDerivatives(backstageSnapshot);
    if (derivs > 0) {
      state.targetScore += derivs * 25;
      steps.push({ block: 'enemy', sourceId: state.enemy.id, sourceName: state.enemy.name, note: `金坷垃吸收 ${derivs} 张衍生物：目标分 +${derivs * 25}` });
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
  if (trait === 'act2_huaqiang' && turnScore < 180) {
    const highest = state.members.filter((m) => !m.absent).sort((a, b) => getMemberRawScore(b) - getMemberRawScore(a))[0];
    if (highest && !es.huaqiangPermLockedIds.includes(highest.defId)) es.huaqiangPermLockedIds.push(highest.defId);
    applyEnemyGoldDelta(state, -8, hooks);
    appendEnemyTraitLog(es, `保熟吗：<180 分，${highest?.name ?? '主力'}永久锁位并扣 8 金`);
  } else if (trait === 'act2_aventurine') {
    if (turnScore >= 350) {
      applyEnemyGoldDelta(state, 15, hooks);
      appendEnemyTraitLog(es, '底注全押达标：掠夺砂金 +15 金！');
    } else {
      const loss = es.availableGold !== undefined ? Math.min(10, Math.max(0, es.availableGold)) : 10;
      if (loss > 0) applyEnemyGoldDelta(state, -loss, hooks);
      appendEnemyTraitLog(es, '底注全押失利：被砂金扣除 10 金！');
    }
  } else if (trait === 'act3_treesentinel' && state.turn === 1 && turnScore < state.targetScore * 0.15) {
    state.targetScore += 450;
    pushEnemyStatusToBackstage(state, hooks, AUDIO_FEEDBACK_CARD_ID, '音频啸叫', 1, 'top');
    appendEnemyTraitLog(es, '新手劝退官：首回不足 15%，目标分 +450 并向栈顶投入 1「音频啸叫」');
  } else if (trait === 'act3_bainan') {
    const scores = state.members.filter((m) => !m.absent).map((m) => getMemberRawScore(m));
    const hasLow = scores.some((s) => s < 12);
    const highCount = scores.filter((s) => s >= 30).length;
    if (hasLow || highCount < 2) {
      pushEnemyStatusToBackstage(state, hooks, OFF_PITCH_STATUS_ID, '破音', 1);
      appendEnemyTraitLog(es, '百万匹磁场：未满足最低≥12且双核≥30，投入 1 层「破音」');
    }
  } else if (trait === 'act3_flandre' && turnScore > 0) {
    const cap = es.flandreShieldCap ?? Math.max(1, Math.ceil(state.targetScore / 4));
    if (turnScore >= cap) es.flandreShieldsBroken = Math.min(4, es.flandreShieldsBroken + 1);
  }
}

/** 出牌前拦截（虎先锋首红弹反 / 五条悟前 2 张数值归 0 / 卡芙卡言灵） */
export function applyEnemyPrePlayIntercept(
  state: BattleState,
  card: CardInstance,
  hooks: EnemyTraitHooks,
): { cancelEffects: boolean; zeroed: boolean } {
  const trait = state.enemy.traitId;
  const es = state.enemyState;
  if (!trait || !es) return { cancelEffects: false, zeroed: false };

  if (trait === 'act2_tiger' && !es.tigerParriedThisTurn && cardMatchesColor(card.color, 'red')) {
    es.tigerParriedThisTurn = true;
    pushEnemyStatusToBackstage(state, hooks, OFF_PITCH_STATUS_ID, '破音', 1);
    es.lastTraitLog = '铜头铁臂：首张红牌被弹反，生 1 张「破音」！';
    return { cancelEffects: true, zeroed: false };
  }

  if (trait === 'act3_kafka' && es.kafkaForcedUid && !es.kafkaResolvedThisTurn) {
    es.kafkaResolvedThisTurn = true;
    if (card.uid !== es.kafkaForcedUid) {
      const curse = hooks.createCardById('curse_high_pitch');
      if (curse) state.discardPile.push(curse);
      es.lastTraitLog = '违背言灵：生成 1 张黑牌「高音啸叫」！';
    }
    es.kafkaForcedUid = undefined;
  }

  if (trait === 'act3_gojo' && state.turnCounters.actualCardsPlayed < 1) {
    card.zeroedByEnemy = true;
    es.lastTraitLog = `无下限：第 ${state.turnCounters.actualCardsPlayed + 1} 张牌数值与效果归 0（禁安可/连击）`;
    return { cancelEffects: true, zeroed: true };
  }

  return { cancelEffects: false, zeroed: false };
}

/** 每次出牌结算后触发敌人特质 */
export function applyEnemyCardPlayedTrait(
  state: BattleState,
  card: CardInstance,
  prevLastColor: CardInstance['color'] | undefined,
  hooks: EnemyTraitHooks,
): void {
  const trait = state.enemy.traitId;
  const es = state.enemyState;
  if (!trait || !es) return;

  switch (trait) {
    case 'act1_dingzhen':
      if (cardMatchesColor(card.color, 'yellow') && !state.turnCounters.enemyYellowFeedbackTriggered) {
        state.turnCounters.enemyYellowFeedbackTriggered = true;
        pushEnemyStatusToBackstage(state, hooks, STIFF_STATUS_ID, '僵直', 1);
        appendEnemyTraitLog(es, '纯真烟雾：首张黄牌触发，投入 1 层「僵直」');
      }
      break;
    case 'act1_lanlanlu':
      if (state.turnCounters.actualCardsPlayed >= 5) {
        state.targetScore += 12;
        appendEnemyTraitLog(es, `鬼畜连打税：第 ${state.turnCounters.actualCardsPlayed} 张牌使敌方目标分 +12`);
      }
      break;
    case 'act1_xuewang': {
      const sameColor =
        prevLastColor !== undefined &&
        (prevLastColor === card.color ||
          (cardMatchesColor(prevLastColor, 'red') && cardMatchesColor(card.color, 'red')) ||
          (cardMatchesColor(prevLastColor, 'blue') && cardMatchesColor(card.color, 'blue')) ||
          (cardMatchesColor(prevLastColor, 'yellow') && cardMatchesColor(card.color, 'yellow')));
      if (sameColor) {
        const blank = hooks.createCardById('token_blank_prep');
        if (blank) state.drawPile.unshift(blank);
        appendEnemyTraitLog(es, '洗脑主题曲：同色连打，洗入 1 张「空白筹备」至牌库顶');
      }
      break;
    }
    case 'act1_tiancan':
      if (state.turnCounters.actualCardsPlayed === 1 && !cardMatchesColor(card.color, 'red') && !cardMatchesColor(card.color, 'blue')) {
        pushEnemyStatusToBackstage(state, hooks, OFF_PITCH_STATUS_ID, '破音', 1);
        appendEnemyTraitLog(es, '琴魔断弦：首牌非红/蓝，投入 1 层「破音」');
      }
      break;
    case 'act1_venti':
      if (state.turnCounters.actualCardsPlayed >= 3 && state.hand.length > 0) {
        const idx = Math.min(state.hand.length - 1, Math.max(0, hooks.pickRandomIndex(state.hand.length)));
        const [picked] = state.hand.splice(idx, 1);
        if (picked) {
          const res = pushToBackstage(
            state.backstage,
            picked,
            'top',
            state.discardPile,
            state.backstageCapacity,
            getRelicBackstagePushOptions(state.relicIds, hooks.hasOverflowRelic()),
          );
          if (res.evicted) hooks.onBackstageEvicted(res.evicted);
          if (res.pushed) hooks.recordEnterBackstage();
          else state.discardPile.push(picked);
          appendEnemyTraitLog(es, `高天狂风：将【${picked.name}】${res.pushed ? '卷入后台' : '卷入弃牌堆'}`);
        }
      }
      break;
    case 'act1_mambo':
      if (state.turnCounters.actualCardsPlayed >= 5) {
        es.mamboPlayCount += 1;
        appendEnemyTraitLog(es, `曼波节拍：本回合超额第 ${es.mamboPlayCount} 张，回合末追加「紧张」入底`);
      }
      break;
    case 'act2_dazhangwei':
      if (card.color !== 'prism' && card.color !== 'white' && prevLastColor && prevLastColor === card.color) {
        pushEnemyStatusToBackstage(state, hooks, 'status_nervous', '紧张', 1, 'bottom');
        appendEnemyTraitLog(es, '阳光彩虹小白马：连续打出同色牌，底部生成 1 层「紧张」');
      }
      break;
    case 'act2_dashima':
      if (state.turnCounters.actualCardsPlayed === 1) es.firstPlayedCardUid = card.uid;
      break;
    case 'act2_wangjingze':
      if (cardMatchesColor(card.color, 'blue') || cardMatchesColor(card.color, 'yellow')) {
        es.nextTurnBaseMultBonus = Number(((es.nextTurnBaseMultBonus ?? 0) + 0.15).toFixed(4));
      }
      break;
    case 'act2_zhiyin':
      if (state.turnCounters.actualCardsPlayed % 2 === 0 && state.members.length >= 4) {
        const neighbor = hooks.pickRandomIndex(2) === 0 ? 1 : 3;
        const c = state.members[2]!;
        const n = state.members[neighbor]!;
        state.members[2] = n;
        state.members[neighbor] = c;
        n.slotIndex = 2;
        c.slotIndex = neighbor;
        appendEnemyTraitLog(es, `铁山靠：3 号位与 ${neighbor + 1} 号位强制互换`);
      }
      break;
    case 'act2_furina':
      if (es.furinaBannedColor && cardMatchesColor(card.color, es.furinaBannedColor)) {
        const debt = hooks.createCardById('curse_debt_flyer');
        if (debt) {
          if (state.hand.length < state.handLimit) state.hand.push(debt);
          else state.discardPile.push(debt);
          appendEnemyTraitLog(es, '众水审判：打出违禁色，塞入诅咒【催债传单】');
        }
      }
      break;
    case 'act2_aventurine':
      if (state.turnCounters.actualCardsPlayed >= 3 && state.hand.length > 0) {
        const idx = Math.min(state.hand.length - 1, Math.max(0, hooks.pickRandomIndex(state.hand.length)));
        const [disc] = state.hand.splice(idx, 1);
        if (disc) {
          state.discardPile.push(disc);
          appendEnemyTraitLog(es, `十倍筹码：随机弃置了【${disc.name}】`);
        }
      }
      break;
    case 'act3_malenia': {
      const played = state.turnCounters.actualCardsPlayed;
      if (played >= 6) {
        pushEnemyStatusToBackstage(state, hooks, OFF_PITCH_STATUS_ID, '破音', 1, 'bottom');
        if (played >= 8) {
          const curse = hooks.createCardById('curse_high_pitch');
          if (curse) state.discardPile.push(curse);
          appendEnemyTraitLog(es, '水鸟乱舞：底部生成 1 层「破音」并塞入 1 张「高音啸叫」');
        } else {
          appendEnemyTraitLog(es, '水鸟乱舞：底部生成 1 层「破音」');
        }
      }
      break;
    }
    default:
      break;
  }
}

/** 雷军：每回合主动抽牌（除回合初抽牌外）时，随机弃 1 张手牌 */
export function applyEnemyActiveDrawTrait(
  state: BattleState,
  drawnCount: number,
  hooks: EnemyTraitHooks,
): void {
  if (drawnCount <= 0) return;
  if (state.enemy.traitId === 'act1_leijun' && state.hand.length > 0) {
    const idx = Math.min(state.hand.length - 1, Math.max(0, hooks.pickRandomIndex(state.hand.length)));
    const [disc] = state.hand.splice(idx, 1);
    if (disc) {
      state.discardPile.push(disc);
      appendEnemyTraitLog(state.enemyState, `Are You OK：主动抽牌随机弃置了【${disc.name}】`);
    }
  }
}

/** 弗洛洛：每解放或消耗 1 张后台牌，目标分 +20 */
export function applyEnemyBackstageLeftTrait(state: BattleState, reason: BackstageLeaveReason): void {
  if (state.enemy.traitId === 'act1_phrolova' && (reason === 'liberate' || reason === 'consume')) {
    state.targetScore += 20;
    if (state.enemyState) {
      state.enemyState.phrolovaTargetAdded += 20;
      appendEnemyTraitLog(state.enemyState, `残象调律：后台离场使目标分 +20（已累计 +${state.enemyState.phrolovaTargetAdded}）`);
    }
  }
}

/** 星神阿哈：每次触发弃置或消耗时，随机改变全队站位 */
export function applyEnemyDiscardOrExhaustTrait(state: BattleState, hooks: EnemyTraitHooks): void {
  if (state.enemy.traitId === 'act3_aha') {
    shuffleMembersPositions(state, hooks);
    appendEnemyTraitLog(state.enemyState, '欢愉大笑：弃置/消耗触发全队随机换位！');
  }
}
