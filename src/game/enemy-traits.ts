/**
 * 三幕 45 敌人机制特质主入口（出牌拦截 / 出牌响应 / 主动抽牌 / 离场与弃消响应）
 * 类型定义见 ./enemy-trait-types.ts，只读查询见 ./enemy-traits-query.ts，回合周期见 ./enemy-traits-turns.ts。
 */
import { cardMatchesColor, pushToBackstage } from './backstage';
import type { BackstageLeaveReason, BattleState, CardInstance } from './battle-types';
import { getRelicBackstagePushOptions } from './relic-helpers';
import {
  appendEnemyTraitLog,
  DISTRACTED_STATUS_ID,
  type EnemyTraitHooks,
  OFF_PITCH_STATUS_ID,
} from './enemy-trait-types';
import {
  pushEnemyStatusToBackstage,
  shuffleMembersPositions,
} from './enemy-traits-turns';

export {
  colorToZh,
  createEmptyEnemyRuntimeState,
  DISTRACTED_STATUS_ID,
  MIMIC_CHEST_CARD_ID,
  OFF_PITCH_MULT_PENALTY,
  OFF_PITCH_STATUS_ID,
  RICKROLL_TAPE_CARD_ID,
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
  getBackstageCapacity,
  getBackstageCostDelta,
  getCardFlatPerformScoreFactor,
  getCardMultGainFactor,
  getCardRedScoreModifier,
  getEnemyBaseHandLimit,
  getEnemyMaxPlaysPerTurn,
  getEnemyPerformFlatPenalty,
  getEnemyPerformMemberFactor,
  getPerformMultCap,
  isBackstageTimeStopped,
  isMikuExhaustingUnplayedHand,
  isPerformMultLocked,
} from './enemy-traits-query';
export {
  applyEnemyBattleStartTrait,
  applyEnemyGoldDelta,
  applyEnemyPostPerformTrait,
  applyEnemyPreScoreTargetDelta,
  applyEnemyTurnEndTrait,
  applyEnemyTurnStartTrait,
} from './enemy-traits-turns';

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

  if (trait === 'act3_gojo' && state.turnCounters.actualCardsPlayed < 2) {
    card.zeroedByEnemy = true;
    es.lastTraitLog = `无下限：第 ${state.turnCounters.actualCardsPlayed + 1} 张牌数值归 0`;
    return { cancelEffects: false, zeroed: true };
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
        pushEnemyStatusToBackstage(state, hooks, DISTRACTED_STATUS_ID, '走神', 1);
        appendEnemyTraitLog(es, '纯真烟雾：首张黄牌触发，投入 1 层「走神」');
      }
      break;
    case 'act1_lanlanlu':
      if (state.turnCounters.actualCardsPlayed >= 4) {
        es.lanlanluPenaltyThisTurn += 20;
        appendEnemyTraitLog(es, `鬼畜连打税：第 ${state.turnCounters.actualCardsPlayed} 张牌使演奏总分 -20`);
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
      es.mamboPlayCount += 1;
      if (es.mamboPlayCount > 0 && es.mamboPlayCount % 6 === 0) {
        es.forceEndTurnPending = true;
        es.lastTraitLog = '曼波节拍 6/6：强制结束回合进入演奏！';
      }
      break;
    case 'act2_dashima':
      if (state.turnCounters.actualCardsPlayed === 1) es.firstPlayedCardUid = card.uid;
      break;
    case 'act2_wangjingze':
      if (cardMatchesColor(card.color, 'blue') || cardMatchesColor(card.color, 'yellow')) es.nextTurnRedBonus += 3;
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
    case 'act3_malenia':
      if (state.turnCounters.actualCardsPlayed === 4 || state.turnCounters.actualCardsPlayed === 5) {
        pushEnemyStatusToBackstage(state, hooks, 'status_nervous', '紧张', 2);
        const curse = hooks.createCardById('curse_high_pitch');
        if (curse) state.discardPile.push(curse);
        appendEnemyTraitLog(es, '水鸟乱舞：强塞 2 层「紧张」与 1 张「高音啸叫」');
      }
      break;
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
