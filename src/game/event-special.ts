/**
 * V5.0 / V6.2 特殊战斗事件入口构建与战斗流转纯逻辑（严守 350 行红线）
 */
import type { EventDef } from '../content/types';
import type { SpecialBattleAffixId } from './battle-affixes';
import { resolveNodeEnemyId } from './map-config';
import { recordHistoryEventChoice, recordHistoryNote } from './run-history';
import type { RunController } from './run-state';
import type {
  DynamicEventChoiceView,
  EventPayload,
  RunNodeKind,
  RunState,
  SpecialBattleRewardSpec,
} from './run-types';

interface SpecialBattleEventMeta {
  eventId: string;
  acceptChoiceId: string;
  payChoiceId?: string;
  payGold?: number;
  declineChoiceId: string;
  declineCurseId?: string;
  acceptLabel: string;
  acceptHint: string;
  payLabel?: string;
  payHint?: string;
  declineLabel: string;
  declineHint: string;
  affix: SpecialBattleAffixId;
  nodeKind: RunNodeKind;
  rewardSpec: SpecialBattleRewardSpec;
}

const SPECIAL_BATTLE_EVENTS: Readonly<Record<string, SpecialBattleEventMeta>> = {
  evt_act1_livehouse_duel: {
    eventId: 'evt_act1_livehouse_duel',
    acceptChoiceId: 'accept_livehouse_duel',
    payChoiceId: 'pay_livehouse_duel',
    payGold: 40,
    declineChoiceId: 'decline_livehouse_duel',
    declineCurseId: 'curse_anti_fan',
    acceptLabel: '⚔ 接战！（全员开局锁位 · 限 4 回合分胜负）',
    acceptHint: '高风险条件普通战：胜得双倍金币 + 随机遗物 ×1 + 1+3 开包',
    payLabel: '花钱摆平（-40 金）',
    payHint: '支付 40 金币和解离开',
    declineLabel: '掉头就走',
    declineHint: '高风险：无事离开，但名声受损收下黑牌【黑粉应援】',
    affix: 'livehouse_duel',
    nodeKind: 'battle_easy',
    rewardSpec: {
      eventId: 'evt_act1_livehouse_duel',
      goldMultiplier: 2,
      bonusRelicPool: 'common',
      bonusMixedPackTier: 'common',
    },
  },
  evt_act3_hell_audition: {
    eventId: 'evt_act3_hell_audition',
    acceptChoiceId: 'accept_hell_audition',
    declineChoiceId: 'decline_hell_audition',
    acceptLabel: '🔥 硬刚踢馆（地狱级精英战 · 每回合基本分 -20）',
    acceptHint: '加强版精英战：胜利直接掉落 2 件遗物 + 精选混搭包',
    declineLabel: '无视离开',
    declineHint: '无事发生（+0 金）',
    affix: 'hell_audition',
    nodeKind: 'elite',
    rewardSpec: {
      eventId: 'evt_act3_hell_audition',
      bonusRelicCount: 2,
      bonusMixedPackTier: 'select',
    },
  },
  evt_battle_record_shop: {
    eventId: 'evt_battle_record_shop',
    acceptChoiceId: 'accept_record_shop',
    declineChoiceId: 'decline_record_shop',
    acceptLabel: '⚔ 接下秘密擂台（特殊普通战 · 前 2 回合手牌上限 -2 / 首红 +6）',
    acceptHint: '胜必掉：精选混搭包 ×1 + 通用池遗物 ×1',
    declineLabel: '礼貌婉拒，离开音像店',
    declineHint: '安然返回巡演路线图',
    affix: 'record_shop_duel',
    nodeKind: 'battle_easy',
    rewardSpec: { eventId: 'evt_battle_record_shop', bonusMixedPackTier: 'select', bonusRelicPool: 'common' },
  },
  evt_battle_black_fest: {
    eventId: 'evt_battle_black_fest',
    acceptChoiceId: 'accept_black_fest',
    declineChoiceId: 'decline_black_fest',
    acceptLabel: '🔥 签下加演赌约（目标分 +20% 强化精英）',
    acceptHint: '胜必掉：精选混搭包（角色位保底 R+）×1 + 工艺稀有卡 ×1 + 35 金',
    declineLabel: '拒绝赌约，安全离开',
    declineHint: '安然返回巡演路线图',
    affix: 'black_fest_encore',
    nodeKind: 'elite',
    rewardSpec: {
      eventId: 'evt_battle_black_fest',
      bonusMixedPackTier: 'select',
      guaranteeRoleRarity: 'R_PLUS',
      bonusCraftedRareCard: true,
      bonusGold: 35,
    },
  },
  evt_battle_speedrun: {
    eventId: 'evt_battle_speedrun',
    acceptChoiceId: 'accept_speedrun',
    declineChoiceId: 'decline_speedrun',
    acceptLabel: '⚡ 接下三回合速通悬赏（3 回合目标 400 分 · 超时脱战不败）',
    acceptHint: '3 回合内达标额外得：65 金 + 普通混搭包 ×1（超时安全脱战）',
    declineLabel: '摇手婉拒，继续赶路',
    declineHint: '安然返回巡演路线图',
    affix: 'street_speedrun',
    nodeKind: 'battle_easy',
    rewardSpec: { eventId: 'evt_battle_speedrun', bonusGold: 65, bonusMixedPackTier: 'common' },
  },
};

export function buildSpecialBattleEventChoices(def: EventDef, state?: RunState): DynamicEventChoiceView[] | undefined {
  const meta = SPECIAL_BATTLE_EVENTS[def.id];
  if (!meta) return undefined;
  const list: DynamicEventChoiceView[] = [
    { id: meta.acceptChoiceId, label: meta.acceptLabel, resultHint: meta.acceptHint },
  ];
  if (meta.payChoiceId && meta.payLabel && meta.payGold !== undefined) {
    const canPay = !state || state.gold >= meta.payGold;
    list.push({
      id: meta.payChoiceId,
      label: meta.payLabel,
      resultHint: meta.payHint ?? '',
      disabled: !canPay,
      disabledReason: canPay ? undefined : `金币不足（需要 ${meta.payGold} 金币）`,
    });
  }
  list.push({ id: meta.declineChoiceId, label: meta.declineLabel, resultHint: meta.declineHint });
  return list;
}

function enterAffixBattle(
  run: RunController,
  def: EventDef,
  choiceId: string,
  choiceLabel: string,
  affix: SpecialBattleAffixId,
  nodeKind: RunNodeKind,
  rewardSpec: SpecialBattleRewardSpec,
): void {
  const enemyId =
    (run.state.map
      ? resolveNodeEnemyId(nodeKind, run.state.map, run.state.floor || 4, run.rng.stream('event'), run.state.seenEnemyIds)
      : undefined) ?? (nodeKind === 'elite' ? 'enemy_act1_tiancan' : 'enemy_act1_maodie');

  recordHistoryEventChoice(run.state, { eventId: def.id, eventTitle: def.title, choiceId, choiceLabel });
  recordHistoryNote(run.state, `迎战特殊事件【${def.title}】`, 'event');
  const prevRoom = run.state.currentRoom;
  run.transitionTo('battle', {
    floor: run.state.floor,
    room: {
      nodeId: prevRoom?.nodeId,
      nodeKind,
      fromQuestionMark: true,
      enemyId,
      specialAffix: affix,
      specialReward: rewardSpec,
    },
    mutate: (state) => {
      state.seenEnemyIds = [...(state.seenEnemyIds ?? []).filter((id) => id !== enemyId), enemyId];
    },
  });
}

export function enterQuarrelTryoutBattle(run: RunController, def: EventDef): void {
  enterAffixBattle(
    run,
    def,
    'crisis_tryout',
    '打一场磨合试音（限 4 回合）',
    'rehearsal_tryout',
    'battle_easy',
    { eventId: def.id },
  );
}

/** 尝试处理特殊战斗事件的接受（直接切入特殊战斗）、花钱摆平或拒绝 */
export function tryResolveSpecialBattleChoice(
  run: RunController,
  def: EventDef,
  payload: EventPayload,
  choiceId: string,
): { handled: boolean; enteredBattle?: boolean } {
  const meta = SPECIAL_BATTLE_EVENTS[def.id];
  if (!meta) return { handled: false };

  if (meta.payChoiceId && choiceId === meta.payChoiceId && meta.payGold !== undefined) {
    if (!run.spendGold(meta.payGold)) return { handled: true, enteredBattle: false };
    payload.chosenId = choiceId;
    payload.goldDelta -= meta.payGold;
    payload.resultLines.push(`支付 ${meta.payGold} 金币和解离开`);
    payload.resolved = true;
    recordHistoryEventChoice(run.state, { eventId: def.id, eventTitle: def.title, choiceId, choiceLabel: meta.payLabel ?? choiceId });
    recordHistoryNote(run.state, `花钱摆平【${def.title}】（-${meta.payGold} 金）`, 'event');
    run.saveCheckpoint('EVENT_SPECIAL_BATTLE_PAY');
    return { handled: true, enteredBattle: false };
  }

  if (choiceId === meta.declineChoiceId) {
    payload.chosenId = choiceId;
    if (meta.declineCurseId) {
      run.addCardToDeck(meta.declineCurseId, { origin: 'event', acquiredFloor: run.state.floor });
      payload.addedCardIds.push(meta.declineCurseId);
      payload.resultLines.push('掉头离开，名声受损收下黑牌【黑粉应援】');
    } else {
      payload.resultLines.push('无视离开，无事发生。');
    }
    payload.resolved = true;
    recordHistoryEventChoice(run.state, { eventId: def.id, eventTitle: def.title, choiceId, choiceLabel: meta.declineLabel });
    recordHistoryNote(run.state, `跳过特殊战【${def.title}】`, 'event');
    run.saveCheckpoint('EVENT_SPECIAL_BATTLE_DECLINE');
    return { handled: true, enteredBattle: false };
  }

  if (choiceId === meta.acceptChoiceId) {
    enterAffixBattle(run, def, choiceId, meta.acceptLabel, meta.affix, meta.nodeKind, meta.rewardSpec);
    return { handled: true, enteredBattle: true };
  }
  return { handled: false };
}
