/**
 * 局内战斗房间桥接器（P2-1h）
 * 将全局 RunState（站位/LV/卡组/遗物/当前节点敌人）注入 BattleApp，
 * 并在战斗胜负结算后推进至战后奖励（reward）或局末战绩结算（summary）。
 */
import { CARD_BY_ID, ENEMY_BY_ID, MEMBER_BY_ID, PHASE1_ENEMIES } from '../content/catalog';
import type { CardDef, EnemyDef, MemberDef } from '../content/types';
import { enterBattleReward } from '../game/reward';
import type { RunController } from '../game/run-state';
import type { RunCardInstance } from '../game/run-types';
import { enterDefeatSummary } from '../game/summary';
import { BattleApp } from './battle-view';

export interface BattleRunConfig {
  run: RunController;
  enemy: EnemyDef;
  members: readonly MemberDef[];
  memberLevels: readonly (0 | 1 | 2 | 3)[];
  relicIds: readonly string[];
  deck: readonly CardDef[];
  runDeck: readonly RunCardInstance[];
  onRunStateUpdated: () => void;
  onBattleWin: (turnsUsed: number, maxTurns: number, scoreEarned: number) => void;
  onBattleLose: (turnsUsed: number, scoreEarned: number) => void;
  onOpenDeck?: () => void;
  onOpenMap?: () => void;
  onReturnTitle?: () => void;
}

function resolveRunBattleEnemy(run: RunController): EnemyDef {
  const room = run.state.currentRoom;
  const kind = room?.nodeKind ?? 'battle_easy';
  const base =
    (room?.enemyId && ENEMY_BY_ID.get(room.enemyId)) ||
    PHASE1_ENEMIES.find(
      (e) => e.tier === (kind === 'boss' ? 'boss' : kind === 'elite' || kind === 'elite_headliner' ? 'elite' : 'normal'),
    ) ||
    PHASE1_ENEMIES[0]!;

  // V4.5 第一幕按层级与节点类型缩放目标分基线
  const floor = run.state.floor;
  let targetScore = base.targetScore;
  if (run.state.act === 1) {
    if (kind === 'battle_easy') targetScore = floor <= 1 ? 280 : floor === 2 ? 380 : 430;
    else if (kind === 'battle_hard') targetScore = floor <= 5 ? 600 : floor <= 7 ? 680 : 760;
    else if (kind === 'elite') targetScore = 750;
    else if (kind === 'elite_headliner') targetScore = 850;
    else if (kind === 'boss') targetScore = 1350;
  }
  return targetScore === base.targetScore ? base : { ...base, targetScore };
}

export function mountRunBattleRoom(
  mount: HTMLElement,
  run: RunController,
  onRoomChange: (msg: string, clearRecovered?: boolean) => void,
  onRunStateUpdated: () => void,
  uiCallbacks?: {
    onOpenDeck?: () => void;
    onOpenMap?: () => void;
    onReturnTitle?: () => void;
  },
): void {
  const s = run.state;
  const enemy = resolveRunBattleEnemy(run);
  const sortedMembers = [...s.members].sort((a, b) => a.slotIndex - b.slotIndex);
  const members: MemberDef[] = sortedMembers
    .map((m) => MEMBER_BY_ID.get(m.defId))
    .filter((m): m is MemberDef => Boolean(m));
  const memberLevels = sortedMembers.map((m) => m.level);
  const deck: CardDef[] = s.deck
    .map((rc) => CARD_BY_ID.get(rc.defId))
    .filter((c): c is CardDef => Boolean(c));

  mount.innerHTML = `<div id="run-battle-app-mount"></div>`;
  const target = mount.querySelector<HTMLElement>('#run-battle-app-mount');
  if (!target) return;

  const runConfig: BattleRunConfig = {
    run,
    enemy,
    members,
    memberLevels,
    relicIds: s.relicIds,
    deck,
    runDeck: s.deck,
    onRunStateUpdated,
    onBattleWin: (turnsUsed, maxTurns, scoreEarned) => {
      const reward = enterBattleReward(run, { turnsUsed, maxTurns, scoreEarned });
      onRoomChange(`演出胜利！用时 ${reward.turnsUsed} 回合，生成 +${reward.totalGold} 金币与三选一奖励`, true);
    },
    onBattleLose: (turnsUsed, scoreEarned) => {
      enterDefeatSummary(run, { turnsUsed, scoreEarned });
      onRoomChange('演出遗憾退场，已进入战绩结算', true);
    },
    onOpenDeck: uiCallbacks?.onOpenDeck,
    onOpenMap: uiCallbacks?.onOpenMap,
    onReturnTitle: uiCallbacks?.onReturnTitle,
  };

  new BattleApp(target, `${s.seed}-F${s.floor}`, s.devMode, runConfig);
}
