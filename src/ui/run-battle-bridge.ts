/**
 * 局内战斗房间桥接器（P2-1h）
 * 将全局 RunState（站位/LV/卡组/遗物/当前节点敌人）注入 BattleApp，
 * 并在战斗胜负结算后推进至战后奖励（reward）或局末战绩结算（summary）。
 */
import { CARD_BY_ID, ENEMY_BY_ID, MEMBER_BY_ID, PHASE1_ENEMIES } from '../content/catalog';
import type { CardDef, EnemyDef, MemberDef } from '../content/types';
import { enterBattleReward } from '../game/reward';
import type { RunController } from '../game/run-state';
import { enterDefeatSummary } from '../game/summary';
import { BattleApp } from './battle-view';

export interface BattleRunConfig {
  enemy: EnemyDef;
  members: readonly MemberDef[];
  memberLevels: readonly (0 | 1 | 2 | 3)[];
  relicIds: readonly string[];
  deck: readonly CardDef[];
  onBattleWin: (turnsUsed: number, maxTurns: number, scoreEarned: number) => void;
  onBattleLose: (turnsUsed: number, scoreEarned: number) => void;
}

function resolveRunBattleEnemy(run: RunController): EnemyDef {
  const room = run.state.currentRoom;
  if (room?.enemyId && ENEMY_BY_ID.has(room.enemyId)) {
    return ENEMY_BY_ID.get(room.enemyId)!;
  }
  const kind = room?.nodeKind ?? 'battle_easy';
  const tier = kind === 'boss' ? 'boss' : kind === 'elite' || kind === 'elite_headliner' ? 'elite' : 'normal';
  return PHASE1_ENEMIES.find((e) => e.tier === tier) ?? PHASE1_ENEMIES[0]!;
}

export function mountRunBattleRoom(
  mount: HTMLElement,
  run: RunController,
  onRoomChange: (msg: string, clearRecovered?: boolean) => void,
): void {
  const s = run.state;
  const enemy = resolveRunBattleEnemy(run);
  const sortedMembers = [...s.members].sort((a, b) => a.slotIndex - b.slotIndex);
  const members: MemberDef[] = sortedMembers
    .map((m) => MEMBER_BY_ID.get(m.defId))
    .filter((m): m is MemberDef => Boolean(m));
  const memberLevels = sortedMembers.map((m) => m.level);
  const deck: CardDef[] = s.deckCardIds
    .map((id) => CARD_BY_ID.get(id))
    .filter((c): c is CardDef => Boolean(c));

  const devSkipBar = s.devMode
    ? `
      <div class="sandbox-return-bar" style="margin-bottom:8px;">
        <span>🛠 DEV 快捷通道（第 ${s.floor} 层 · ${enemy.name}）</span>
        <div style="display:flex;gap:8px;">
          <button type="button" class="shell-btn shell-btn-primary" id="btn-dev-win3">第3回合直接达标</button>
          <button type="button" class="shell-btn shell-btn-danger" id="btn-dev-lose">直接失败结算</button>
        </div>
      </div>
    `
    : '';

  mount.innerHTML = `${devSkipBar}<div id="run-battle-app-mount"></div>`;

  if (s.devMode) {
    mount.querySelector('#btn-dev-win3')?.addEventListener('click', () => {
      const reward = enterBattleReward(run, { turnsUsed: 3, maxTurns: enemy.maxTurns, scoreEarned: enemy.targetScore });
      onRoomChange(`演出胜利！用时 ${reward.turnsUsed} 回合，生成 +${reward.totalGold} 金币与三选一奖励`, true);
    });
    mount.querySelector('#btn-dev-lose')?.addEventListener('click', () => {
      enterDefeatSummary(run, { turnsUsed: 6, scoreEarned: 0 });
      onRoomChange('演出遗憾退场，已进入战绩结算', true);
    });
  }

  const target = mount.querySelector<HTMLElement>('#run-battle-app-mount');
  if (!target) return;

  const runConfig: BattleRunConfig = {
    enemy,
    members,
    memberLevels,
    relicIds: s.relicIds,
    deck,
    onBattleWin: (turnsUsed, maxTurns, scoreEarned) => {
      const reward = enterBattleReward(run, { turnsUsed, maxTurns, scoreEarned });
      onRoomChange(`演出胜利！用时 ${reward.turnsUsed} 回合，生成 +${reward.totalGold} 金币与三选一奖励`, true);
    },
    onBattleLose: (turnsUsed, scoreEarned) => {
      enterDefeatSummary(run, { turnsUsed, scoreEarned });
      onRoomChange('演出遗憾退场，已进入战绩结算', true);
    },
  };

  new BattleApp(target, `${s.seed}-F${s.floor}`, s.devMode, runConfig);
}
