/**
 * V5.0 特殊战斗事件（3 个）入口构建与战斗流转纯逻辑（从 event.ts 拆分，严守 350 行红线）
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
  SpecialBattleRewardSpec,
} from './run-types';

interface SpecialBattleEventMeta {
  eventId: string;
  acceptChoiceId: string;
  declineChoiceId: string;
  acceptLabel: string;
  acceptHint: string;
  declineLabel: string;
  declineHint: string;
  affix: SpecialBattleAffixId;
  nodeKind: RunNodeKind;
  rewardSpec: SpecialBattleRewardSpec;
}

const SPECIAL_BATTLE_EVENTS: Readonly<Record<string, SpecialBattleEventMeta>> = {
  evt_battle_record_shop: {
    eventId: 'evt_battle_record_shop',
    acceptChoiceId: 'accept_record_shop',
    declineChoiceId: 'decline_record_shop',
    acceptLabel: '⚔ 接下秘密擂台（困难战 · 前 2 回合手牌上限 -2 / 首红 +6）',
    acceptHint: '胜必掉：精选混搭包 ×1 + 通用池遗物 ×1',
    declineLabel: '礼貌婉拒，离开音像店',
    declineHint: '安然返回巡演路线图',
    affix: 'record_shop_duel',
    nodeKind: 'battle_hard',
    rewardSpec: {
      eventId: 'evt_battle_record_shop',
      bonusMixedPackTier: 'select',
      bonusRelicPool: 'common',
    },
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
    nodeKind: 'battle_hard',
    rewardSpec: {
      eventId: 'evt_battle_speedrun',
      bonusGold: 65,
      bonusMixedPackTier: 'common',
    },
  },
};

export function buildSpecialBattleEventChoices(def: EventDef): DynamicEventChoiceView[] | undefined {
  const meta = SPECIAL_BATTLE_EVENTS[def.id];
  if (!meta) return undefined;
  return [
    { id: meta.acceptChoiceId, label: meta.acceptLabel, resultHint: meta.acceptHint },
    { id: meta.declineChoiceId, label: meta.declineLabel, resultHint: meta.declineHint },
  ];
}

/** 尝试处理特殊战斗事件的接受（直接切入特殊战斗）或拒绝 */
export function tryResolveSpecialBattleChoice(
  run: RunController,
  def: EventDef,
  payload: EventPayload,
  choiceId: string,
): { handled: boolean; enteredBattle?: boolean } {
  const meta = SPECIAL_BATTLE_EVENTS[def.id];
  if (!meta) return { handled: false };

  if (choiceId === meta.declineChoiceId) {
    payload.chosenId = choiceId;
    payload.resultLines.push('谨慎婉拒了特殊挑战，全身而退。');
    payload.resolved = true;
    recordHistoryEventChoice(run.state, {
      eventId: def.id,
      eventTitle: def.title,
      choiceId,
      choiceLabel: meta.declineLabel,
    });
    recordHistoryNote(run.state, `拒绝特殊战【${def.title}】`, 'event');
    run.saveCheckpoint('EVENT_SPECIAL_BATTLE_DECLINE');
    return { handled: true, enteredBattle: false };
  }

  if (choiceId === meta.acceptChoiceId) {
    const enemyId =
      (run.state.map
        ? resolveNodeEnemyId(
            meta.nodeKind,
            run.state.map,
            run.state.floor || 4,
            run.rng.stream('event'),
            run.state.seenEnemyIds,
          )
        : undefined) ??
      (meta.nodeKind === 'elite' ? 'enemy_strict_scout' : 'enemy_front_row_scalper');

    recordHistoryEventChoice(run.state, {
      eventId: def.id,
      eventTitle: def.title,
      choiceId,
      choiceLabel: meta.acceptLabel,
    });
    recordHistoryNote(run.state, `迎战特殊事件【${def.title}】`, 'event');
    const prevRoom = run.state.currentRoom;
    run.transitionTo('battle', {
      floor: run.state.floor,
      room: {
        nodeId: prevRoom?.nodeId,
        nodeKind: meta.nodeKind,
        fromQuestionMark: true,
        enemyId,
        specialAffix: meta.affix,
        specialReward: meta.rewardSpec,
      },
      mutate: (state) => {
        state.seenEnemyIds = [...(state.seenEnemyIds ?? []).filter((id) => id !== enemyId), enemyId];
      },
    });
    return { handled: true, enteredBattle: true };
  }

  return { handled: false };
}
