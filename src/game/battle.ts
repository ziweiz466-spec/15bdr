/**
 * V4.5 战斗核心状态机（纯逻辑，严禁依赖 DOM / 浏览器 API / Math.random）
 */
import type { CardDef, EnemyDef, MemberCraftKind, MemberDef, MemberStar } from '../content/types';
import type { ReplayRecorder } from '../core/replay';
import type { MultiStreamRng } from '../core/rng';
import { cardMatchesColor } from './backstage';
import { shouldRetreatOnTimeout, type SpecialBattleAffixId } from './battle-affixes';
import { getCardCraftTriggerBonus } from './crafts';
import {
  applyEnemyCardPlayedTrait,
  applyEnemyTurnStartTrait,
  type EnemyTraitHooks,
} from './enemy-traits';
import {
  applyPendingChoice,
  createCardInstance,
  createCardInstanceFromRun,
  type InteractiveHooks,
  type ResolveChoiceInput,
  tryBeginInteractiveEffect,
} from './battle-interactive';
import {
  applyInitialBattleBackstage,
  buildCardEffectContext,
  createInitialBattleState,
  createInteractiveHooks,
  createMemberPassiveHooks,
  executeCardPlayEffects,
  getCardPlayCountWeight,
  MAX_FREE_PLAY_DEPTH,
  resolveAutoTargetForFreePlay,
  runEndTurnCleanup,
  syncBattleHandLimit,
} from './battle-play';
import type { BattleState, CardInstance, CardPlayTarget, PerformResult } from './battle-types';
import { payCardCosts, validateCardPlayable } from './card-costs';
import { MOMENTUM_STATUS_ID } from './card-effects';
import {
  type MemberPassiveHooks,
  onMemberPassivesBattleStart,
  onMemberPassivesCardPlayed,
  onMemberPassivesTurnStart,
} from './member-passives';
import {
  applyRelicsBattleStart,
  applyRelicsTurnStart,
  getRelicRemainingTurnGoldBonus,
  getRelicTurnDrawBonus,
  onRelicsCardPlayed,
  onRelicsMembersSwapped,
} from './relics';
import type { RunCardInstance } from './run-types';
import { evaluatePerformance, type PerformHooks } from './scoring';

export { createCardInstance, createCardInstanceFromRun, MOMENTUM_STATUS_ID };
export const DEFAULT_HAND_SIZE = 5;
export const MAX_HAND_SIZE = 10;

export interface CreateBattleParams {
  enemy: EnemyDef;
  specialAffix?: SpecialBattleAffixId;
  members: readonly MemberDef[];
  memberLevels?: readonly (0 | 1 | 2 | 3)[];
  memberStars?: readonly MemberStar[];
  memberPermBonuses?: readonly number[];
  memberCrafts?: readonly (MemberCraftKind | undefined)[];
  relicIds?: readonly string[];
  relicCounters?: Readonly<Record<string, number>>;
  /** 来自事件等惩罚的开场后台「紧张」层数 */
  initialNervousStacks?: number;
  /** V5.1 F6+ 战斗开场自动投入后台的「空白筹备」张数 */
  initialBlankPrepCount?: number;
  deck?: readonly CardDef[];
  runDeck?: readonly RunCardInstance[];
  rng: MultiStreamRng;
  replay?: ReplayRecorder;
  handSize?: number;
}

export type ActionResult = { ok: true } | { ok: false; reason: string };

export class BattleSession {
  readonly state: BattleState;
  private readonly rng: MultiStreamRng;
  private readonly replay?: ReplayRecorder;
  private readonly handSize: number;

  constructor(params: CreateBattleParams) {
    this.rng = params.rng;
    this.replay = params.replay;
    this.handSize = params.handSize ?? DEFAULT_HAND_SIZE;
    this.state = createInitialBattleState(params);

    this.drawCards(this.getTurnDrawCount());
    const hooks = this.interactiveHooks();
    applyInitialBattleBackstage(this.state, params, hooks);
    applyRelicsBattleStart(this.state, {
      drawCards: hooks.drawCards,
      createStatusInstance: hooks.createStatusInstance,
      createCardById: hooks.createCardById,
      recordEnterBackstage: hooks.recordEnterBackstage,
      pickRandomIndex: hooks.pickRandomIndex,
      shuffleCardIntoDrawPile: (card) => {
        const pos = this.rng.stream('draw').int(0, this.state.drawPile.length);
        this.state.drawPile.splice(pos, 0, card);
      },
    });
    onMemberPassivesBattleStart(this.state, this.memberPassiveHooks());
    applyRelicsTurnStart(this.state);
    applyEnemyTurnStartTrait(this.state, this.enemyTraitHooks());
    onMemberPassivesTurnStart(this.state, this.memberPassiveHooks());
  }

  private enemyTraitHooks(): EnemyTraitHooks {
    const ih = this.interactiveHooks();
    const mph = this.memberPassiveHooks();
    return {
      createStatusInstance: ih.createStatusInstance,
      createCardById: ih.createCardById,
      pickRandomIndex: mph.pickRandomIndex,
      hasOverflowRelic: mph.hasOverflowRelic,
      onBackstageEvicted: mph.onBackstageEvicted,
      recordEnterBackstage: ih.recordEnterBackstage,
    };
  }

  private getTurnDrawCount(): number {
    return this.handSize + getRelicTurnDrawBonus(this.state.relicIds);
  }

  /** 抽取指定数量卡牌；受手牌上限（默认 10 张，可被遗物/敌人修正）限制 */
  drawCards(count: number): CardInstance[] {
    const drawn: CardInstance[] = [];
    const limit = this.state.handLimit || MAX_HAND_SIZE;
    for (let i = 0; i < count; i += 1) {
      if (this.state.hand.length >= limit) break;
      if (this.state.drawPile.length === 0) {
        if (this.state.discardPile.length === 0) break;
        this.state.drawPile = this.rng.stream('draw').shuffle(this.state.discardPile);
        this.state.discardPile = [];
      }
      const top = this.state.drawPile.shift();
      if (!top) break;
      this.state.hand.push(top);
      drawn.push(top);
    }
    return drawn;
  }

  /** 操作阶段免费调整 1–5 号位站位（若任一目标处于「锁位」则拒绝换位） */
  swapMembers(slotA: number, slotB: number): ActionResult {
    if (this.state.phase !== 'setup') return { ok: false, reason: '只能在操作阶段调整站位' };
    if (this.state.pendingChoice) return { ok: false, reason: '请先完成当前卡牌选择' };
    const a = this.state.members[slotA];
    const b = this.state.members[slotB];
    if (!a || !b || slotA === slotB) return { ok: false, reason: '无效的角色站位索引' };
    if (a.locked || b.locked) {
      const lockedMember = a.locked ? a : b;
      return { ok: false, reason: `${lockedMember.name} 本回合已锁位，无法换位` };
    }
    this.state.members[slotA] = b;
    this.state.members[slotB] = a;
    b.slotIndex = slotA;
    a.slotIndex = slotB;
    onRelicsMembersSwapped(this.state, a, b);
    this.replay?.record('SWAP_MEMBERS', { slotA, slotB }, this.state.turn);
    return { ok: true };
  }

  /** 将指定站位角色施加本回合「锁位」 */
  lockMemberSlot(slotIndex: number): ActionResult {
    const member = this.state.members[slotIndex];
    if (!member || member.absent) return { ok: false, reason: '无效的角色站位索引' };
    member.locked = true;
    return { ok: true };
  }

  /** 校验卡牌是否满足前置代价与目标约束（禁止空放） */
  canPlayCard(cardUid: string, target?: CardPlayTarget): ActionResult {
    if (this.state.phase !== 'setup') return { ok: false, reason: '当前不在操作阶段' };
    if (this.state.pendingChoice) return { ok: false, reason: '请先完成当前卡牌选择' };
    const card = this.state.hand.find((c) => c.uid === cardUid);
    if (!card) return { ok: false, reason: '手牌中不存在该卡牌' };
    return validateCardPlayable(this.state, card, target);
  }

  private interactiveHooks(): InteractiveHooks {
    return createInteractiveHooks(this.state, this.rng, (n) => this.drawCards(n));
  }

  private memberPassiveHooks(): MemberPassiveHooks {
    return createMemberPassiveHooks(this.state, this.rng, this.interactiveHooks());
  }

  /** 免费打出牌库顶 1 张牌（跳过前置代价与选牌弹窗，自动选定合法随机目标；用于猫猫突袭/吉他怪物） */
  playTopDeckFree(depth = 0): CardInstance | null {
    if (depth > MAX_FREE_PLAY_DEPTH) return null;
    const hooks = this.interactiveHooks();
    hooks.reshuffleDrawPileIfEmpty();
    const topCard = this.state.drawPile.shift();
    if (!topCard) return null;

    const { autoTarget, skipEffects } = resolveAutoTargetForFreePlay(this.state, topCard, this.rng);
    const movedToBackstage = skipEffects
      ? false
      : executeCardPlayEffects(
          this.state,
          this.rng,
          hooks,
          topCard,
          autoTarget,
          [],
          (nextDepth) => this.playTopDeckFree(nextDepth),
          depth,
        );
    this.finalizePlayedCard(topCard, movedToBackstage, autoTarget);
    return topCard;
  }

  private finalizePlayedCard(card: CardInstance, movedToBackstage: boolean, target?: CardPlayTarget): void {
    if (!movedToBackstage) {
      if (card.exhaust) this.state.exhaustPile.push(card);
      else this.state.discardPile.push(card);
    }
    if (cardMatchesColor(card.color, 'red') && target?.memberSlot !== undefined) {
      const m = this.state.members[target.memberSlot];
      if (m) this.state.turnCounters.redTargetMemberIds.push(m.defId);
    }
    if (card.permBonusScore && card.permBonusScore !== 0) {
      this.state.turnFlatBonus += card.permBonusScore;
    }
    if (!movedToBackstage) {
      const craftBonus = getCardCraftTriggerBonus(card);
      if (craftBonus) {
        if (craftBonus.flatScore > 0) this.state.turnFlatBonus += craftBonus.flatScore;
        if (craftBonus.baseMult > 0) {
          this.state.teamBaseMult = Number((this.state.teamBaseMult + craftBonus.baseMult).toFixed(4));
        }
      }
    }
    if (card.craft === 'full_art' && !this.state.turnCounters.fullArtCraftDrawnUids.includes(card.uid)) {
      this.state.turnCounters.fullArtCraftDrawnUids.push(card.uid);
      this.drawCards(1);
    }
    const playWeight = getCardPlayCountWeight(this.state, card);
    this.state.turnCounters.cardsPlayed += playWeight;
    this.state.turnCounters.actualCardsPlayed += 1;
    this.state.turnCounters.lastCardColor = card.color;
    const hooks = this.interactiveHooks();
    applyEnemyCardPlayedTrait(this.state, card, this.enemyTraitHooks());
    onMemberPassivesCardPlayed(this.state, card, playWeight, this.memberPassiveHooks());
    onRelicsCardPlayed(this.state, card, hooks);
    this.replay?.record('PLAY_CARD', { cardId: card.defId, target }, this.state.turn);
  }

  /** 打出指定手牌（支持交互式分步选牌；若 target 已完整则直接一步结算） */
  playCard(cardUid: string, target?: CardPlayTarget, interactive = false): ActionResult {
    const check = this.canPlayCard(cardUid, target);
    if (!check.ok) return check;

    const handIdx = this.state.hand.findIndex((c) => c.uid === cardUid);
    const [card] = this.state.hand.splice(handIdx, 1);
    if (!card) return { ok: false, reason: '手牌移除失败' };

    const hooks = this.interactiveHooks();
    const costCtx = buildCardEffectContext(
      this.state,
      this.rng,
      hooks,
      card,
      (nextDepth) => this.playTopDeckFree(nextDepth),
    );
    const consumedCards = payCardCosts(this.state, card, target, costCtx);

    if (interactive) {
      const pending = tryBeginInteractiveEffect(this.state, card, target, hooks);
      if (pending) {
        this.state.pendingChoice = pending;
        return { ok: true };
      }
    }

    const movedToBackstage = executeCardPlayEffects(
      this.state,
      this.rng,
      hooks,
      card,
      target,
      consumedCards,
      (nextDepth) => this.playTopDeckFree(nextDepth),
      0,
    );
    this.finalizePlayedCard(card, movedToBackstage, target);
    return { ok: true };
  }

  /** 结算交互式出牌后的抽牌/手牌/后台选择（支持多步连锁 nextPending） */
  resolvePendingChoice(input: ResolveChoiceInput): ActionResult {
    const pending = this.state.pendingChoice;
    if (!pending) return { ok: false, reason: '当前没有待处理的选牌操作' };
    const res = applyPendingChoice(this.state, pending, input, this.interactiveHooks());
    if (!res.ok) return res;
    if (res.nextPending) {
      this.state.pendingChoice = res.nextPending;
      return { ok: true };
    }
    this.state.pendingChoice = undefined;
    this.finalizePlayedCard(pending.card, false, res.fullTarget);
    return { ok: true };
  }

  /** 按下【演奏】按钮，执行 6 区块跳字结算并推进回合 */
  perform(hooks?: PerformHooks): PerformResult {
    if (this.state.phase !== 'setup') throw new Error(`Cannot perform in phase: ${this.state.phase}`);
    if (this.state.pendingChoice) throw new Error('Cannot perform while pendingChoice is active');
    this.state.phase = 'perform';
    const result = evaluatePerformance(this.state, hooks);
    this.state.totalScore = result.newTotalScore;
    this.state.lastPerform = result;
    this.replay?.record('PERFORM', { turnScore: result.turnScore, totalScore: result.newTotalScore }, this.state.turn);

    if (result.victory) {
      this.state.phase = 'victory';
      const remaining = Math.max(0, this.state.maxTurns - this.state.turn);
      const baseTurnGold = Math.min(remaining * 5, 10);
      const relicTurnGold = remaining * getRelicRemainingTurnGoldBonus(this.state.relicIds);
      this.state.remainingTurnGold = this.state.enemy.tier === 'boss' ? 0 : baseTurnGold + relicTurnGold;
      return result;
    }

    runEndTurnCleanup(this.state, this.memberPassiveHooks(), this.interactiveHooks());
    if (this.state.turn >= this.state.maxTurns) {
      this.state.phase = shouldRetreatOnTimeout(this.state.specialAffix) ? 'retreat' : 'defeat';
      return result;
    }

    this.state.turn += 1;
    this.state.phase = 'setup';
    syncBattleHandLimit(this.state);
    this.drawCards(this.getTurnDrawCount());
    applyRelicsTurnStart(this.state);
    applyEnemyTurnStartTrait(this.state, this.enemyTraitHooks());
    onMemberPassivesTurnStart(this.state, this.memberPassiveHooks());
    return result;
  }
}
