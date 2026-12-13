/**
 * 局内战斗房间桥接器（V5.0：同步星级 memberStars、特殊战词缀 specialAffix 与限时脱战 retreat）
 */
import { CARD_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import type { CardDef, EnemyDef, MemberDef, MemberStar } from '../content/types';
import type { SpecialBattleAffixId } from '../game/battle-affixes';
import { getInitialBlankPrepForFloor, resolveRunBattleEnemy } from '../game/battle-scaling';
import { getMemberRunPermScoreBonus } from '../game/member-roster';
import { enterBattleReward } from '../game/reward';
import { recordHistoryNote, syncHistorySnapshot } from '../game/run-history';
import type { RunController } from '../game/run-state';
import type { BattleMvpSummary, RunCardInstance } from '../game/run-types';
import { enterDefeatSummary } from '../game/summary';
import { BattleApp } from './battle-view';

export interface BattleRunConfig {
  run: RunController;
  enemy: EnemyDef;
  runFloor?: number;
  specialAffix?: SpecialBattleAffixId;
  members: readonly MemberDef[];
  memberLevels: readonly (0 | 1 | 2 | 3)[];
  memberStars?: readonly MemberStar[];
  memberPermBonuses?: readonly number[];
  relicIds: readonly string[];
  blessingId?: string | null;
  relicCounters?: Readonly<Record<string, number>>;
  initialNervousStacks?: number;
  initialLockedMemberIds?: readonly string[];
  initialBackstageCardIds?: readonly string[];
  initialBlankPrepCount?: number;
  initialGold?: number;
  onGoldDelta?: (delta: number) => void;
  initialStamina?: number;
  onConsumeStamina?: () => boolean;
  onRestoreStamina?: (amount: number) => number;
  onConsumeRelic?: (relicId: string) => void;
  deck: readonly CardDef[];
  runDeck: readonly RunCardInstance[];
  onRunStateUpdated: () => void;
  onBattleWin: (
    turnsUsed: number,
    maxTurns: number,
    scoreEarned: number,
    memberOrder?: readonly string[],
    mvp?: BattleMvpSummary,
  ) => void;
  onBattleLose: (turnsUsed: number, scoreEarned: number, memberOrder?: readonly string[]) => void;
  onBattleRetreat?: (turnsUsed: number, scoreEarned: number, memberOrder?: readonly string[]) => void;
  initialToast?: string;
  onOpenDeck?: () => void;
  onOpenMap?: () => void;
  onReturnTitle?: () => void;
}

export function mountRunBattleRoom(
  mount: HTMLElement,
  run: RunController,
  onRoomChange: (msg: string, clearRecovered?: boolean) => void,
  onRunStateUpdated: () => void,
  uiCallbacks?: {
    initialToast?: string;
    onOpenDeck?: () => void;
    onOpenMap?: () => void;
    onReturnTitle?: () => void;
  },
): void {
  const s = run.state;
  const enemy = resolveRunBattleEnemy(s);
  const sortedMembers = [...s.members].sort((a, b) => a.slotIndex - b.slotIndex);
  const members: MemberDef[] = sortedMembers
    .map((m) => MEMBER_BY_ID.get(m.defId))
    .filter((m): m is MemberDef => Boolean(m));
  const memberLevels = sortedMembers.map((m) => m.level);
  const memberStars = sortedMembers.map((m) => m.star ?? 1);
  const memberPermBonuses = sortedMembers.map((m) => getMemberRunPermScoreBonus(m));
  const deck: CardDef[] = s.deck
    .map((rc) => CARD_BY_ID.get(rc.defId))
    .filter((c): c is CardDef => Boolean(c));

  mount.innerHTML = `<div id="run-battle-app-mount"></div>`;
  const target = mount.querySelector<HTMLElement>('#run-battle-app-mount');
  if (!target) return;

  const initialNervousStacks = Number(s.eventFlags?.nextBattleNervous ?? 0);
  const rawLocked = typeof s.eventFlags?.nextBattleLockedMemberIds === 'string' ? s.eventFlags.nextBattleLockedMemberIds : '';
  const initialLockedMemberIds = rawLocked ? rawLocked.split(',').filter(Boolean) : [];
  const rawBsCards = typeof s.eventFlags?.nextBattleBackstageCardIds === 'string' ? s.eventFlags.nextBattleBackstageCardIds : '';
  const initialBackstageCardIds = rawBsCards ? rawBsCards.split(',').filter(Boolean) : [];
  if (s.eventFlags) {
    if (initialNervousStacks > 0) s.eventFlags.nextBattleNervous = 0;
    if (rawLocked) s.eventFlags.nextBattleLockedMemberIds = '';
    if (rawBsCards) s.eventFlags.nextBattleBackstageCardIds = '';
  }

  const runConfig: BattleRunConfig = {
    run,
    enemy,
    runFloor: (s.act - 1) * 10 + s.floor,
    specialAffix: s.currentRoom?.specialAffix,
    members,
    memberLevels,
    memberStars,
    memberPermBonuses,
    relicIds: s.relicIds,
    blessingId: s.blessingId ?? null,
    relicCounters: s.relicCounters,
    initialNervousStacks,
    initialLockedMemberIds,
    initialBackstageCardIds,
    initialBlankPrepCount: getInitialBlankPrepForFloor(s.floor, s.act),
    initialGold: s.gold,
    onGoldDelta: (delta) => {
      if (delta > 0) run.addGold(delta);
      else if (delta < 0) run.spendGold(-delta);
      onRunStateUpdated();
    },
    initialStamina: s.stamina,
    onConsumeStamina: () => {
      const ok = run.consumeStamina(1);
      if (ok) {
        recordHistoryNote(
          run.state,
          `体力续命：消耗 1 点体力追加回合（剩余 ${run.state.stamina}/${run.state.maxStamina}）`,
        );
        onRunStateUpdated();
      }
      return ok;
    },
    onRestoreStamina: (amount) => {
      const gained = run.restoreStamina(amount);
      onRunStateUpdated();
      return gained;
    },
    onConsumeRelic: (relicId) => {
      run.removeRelic(relicId);
      recordHistoryNote(run.state, '【奇迹安可券】触发并消耗：恢复体力，追加回合独立倍率 ×1.5');
      onRunStateUpdated();
    },
    deck,
    runDeck: s.deck,
    onRunStateUpdated,
    initialToast: uiCallbacks?.initialToast,
    onBattleWin: (turnsUsed, maxTurns, scoreEarned, memberOrder, mvp) => {
      if (memberOrder) run.syncMemberOrder(memberOrder);
      enterBattleReward(run, { turnsUsed, maxTurns, scoreEarned, mvp });
      onRoomChange('', true);
    },
    onBattleLose: (turnsUsed, scoreEarned, memberOrder) => {
      if (memberOrder) run.syncMemberOrder(memberOrder);
      enterDefeatSummary(run, { turnsUsed, scoreEarned });
      onRoomChange('', true);
    },
    onBattleRetreat: (turnsUsed, scoreEarned, memberOrder) => {
      if (memberOrder) run.syncMemberOrder(memberOrder);
      run.transitionTo('map', {
        room: null,
        mutate: (st) => {
          recordHistoryNote(st, `三回合速通悬赏超时脱战（得分 ${scoreEarned}，用时 ${turnsUsed} 回合），安全返回地图`);
          syncHistorySnapshot(st);
        },
      });
      onRoomChange('速通悬赏超时安全脱战，未判失败！', true);
    },
    onOpenDeck: uiCallbacks?.onOpenDeck,
    onOpenMap: uiCallbacks?.onOpenMap,
    onReturnTitle: uiCallbacks?.onReturnTitle,
  };

  new BattleApp(target, `${s.seed}-F${s.floor}`, s.devMode, runConfig);
}
