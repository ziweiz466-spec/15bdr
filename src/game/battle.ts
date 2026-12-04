/**
 * V4 战斗核心状态机（纯逻辑，严禁依赖 DOM / 浏览器 API / Math.random）
 */
import { CARD_BY_ID } from '../content/catalog';
import type { CardColor, CardDef, EnemyDef, MemberDef } from '../content/types';
import type { ReplayRecorder } from '../core/replay';
import type { MultiStreamRng } from '../core/rng';
import { cardMatchesColor, getCardBackstageBlockedReason, pushToBackstage } from './backstage';
import { applyPendingChoice, createCardInstance, type InteractiveHooks, type ResolveChoiceInput, tryBeginInteractiveEffect } from './battle-interactive';
import { type BattleState, type CardInstance, type CardPlayTarget, createEmptyTurnCounters, type MemberSlot, type PerformResult } from './battle-types';
import { applyCardPlayEffect, MOMENTUM_STATUS_ID, payCardCosts } from './card-effects';
import { canTargetMemberSlot, getBackstageCapacity, getBackstageCostDelta } from './enemy-traits';
import { onMemberPassivesBackstageEntered, onMemberPassivesCardPlayed } from './member-passives';
import { applyRelicsBattleStart, applyRelicsTurnStart, notifyBackstageLeave, onRelicsBackstageEntered, onRelicsCardPlayed } from './relics';
import { evaluatePerformance, NERVOUS_STATUS_ID, type PerformHooks } from './scoring';

export { createCardInstance, MOMENTUM_STATUS_ID };
export const DEFAULT_HAND_SIZE = 5;
export const MAX_HAND_SIZE = 10;

export interface CreateBattleParams {
  enemy: EnemyDef;
  members: readonly MemberDef[];
  memberLevels?: readonly (0 | 1 | 2 | 3)[];
  relicIds?: readonly string[];
  deck: readonly CardDef[];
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

    const memberSlots: MemberSlot[] = params.members.map((m, idx) => ({
      slotIndex: idx,
      defId: m.id,
      name: m.name,
      baseScore: m.baseScore,
      permBonus: 0,
      tempBonus: 0,
      level: params.memberLevels?.[idx] ?? 0,
      locked: false,
    }));

    const instances = params.deck.map((def) => createCardInstance(def));
    const shuffled = this.rng.stream('draw').shuffle(instances);

    this.state = {
      turn: 1,
      maxTurns: params.enemy.maxTurns,
      phase: 'setup',
      enemy: params.enemy,
      relicIds: [...(params.relicIds ?? [])],
      backstageCapacity: getBackstageCapacity(params.enemy),
      targetScore: params.enemy.targetScore,
      totalScore: 0,
      remainingTurnGold: 0,
      members: memberSlots,
      drawPile: shuffled,
      hand: [],
      discardPile: [],
      exhaustPile: [],
      backstage: [],
      teamBaseMult: 1.0,
      teamIndepMults: [],
      turnCounters: createEmptyTurnCounters(),
    };

    this.drawCards(this.handSize);
    const hooks = this.interactiveHooks();
    applyRelicsBattleStart(this.state, {
      drawCards: hooks.drawCards,
      createStatusInstance: hooks.createStatusInstance,
      recordEnterBackstage: hooks.recordEnterBackstage,
    });
    applyRelicsTurnStart(this.state);
  }

  /** 抽取指定数量卡牌；受手牌上限 10 张限制 */
  drawCards(count: number): CardInstance[] {
    const drawn: CardInstance[] = [];
    for (let i = 0; i < count; i += 1) {
      if (this.state.hand.length >= MAX_HAND_SIZE) break;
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

    const skipBackstageCost = cardMatchesColor(card.color, 'yellow') && this.state.turnCounters.nextYellowSkipBackstageCost;
    const costDelta = getBackstageCostDelta(this.state.enemy);

    for (const cost of card.costs ?? []) {
      if (cost.type === 'discard_other_hand') {
        if (this.state.hand.length - 1 < cost.count) return { ok: false, reason: '其他手牌数量不足，无法支付弃置代价' };
        if (target?.discardHandUid && !this.state.hand.some((c) => c.uid === target.discardHandUid && c.uid !== cardUid)) {
          return { ok: false, reason: '指定的弃置手牌无效' };
        }
      } else if (cost.type === 'liberate_backstage' || cost.type === 'consume_backstage') {
        if (!skipBackstageCost && this.state.backstage.length < cost.count + costDelta) {
          return { ok: false, reason: `需要后台至少 ${cost.count + costDelta} 张牌` };
        }
      } else if (cost.type === 'retrieve_backstage_top') {
        if (this.state.backstage.length < cost.count) return { ok: false, reason: '后台区为空，无法取回' };
      } else if (cost.type === 'require_backstage_full') {
        if (this.state.backstage.length < this.state.backstageCapacity) {
          return { ok: false, reason: `后台区未满 ${this.state.backstageCapacity} 格` };
        }
      }
    }

    const backstageBlocked = getCardBackstageBlockedReason(this.state, card, skipBackstageCost, costDelta);
    if (backstageBlocked) return { ok: false, reason: backstageBlocked };

    const needsMember = Boolean(card.requiresTarget) || Boolean(card.playEffects?.some((e) => 'target' in e && e.target === 'selected'));
    if (needsMember) {
      const idx = target?.memberSlot;
      const member = idx !== undefined ? this.state.members[idx] : undefined;
      if (!member || member.absent) return { ok: false, reason: '需要指定一位在场角色作为目标' };
      if (!canTargetMemberSlot(this.state.enemy, card, member.slotIndex)) {
        return { ok: false, reason: `${this.state.enemy.name}：3 号位无法被指定为红牌目标` };
      }
    }
    return { ok: true };
  }

  private interactiveHooks(): InteractiveHooks {
    return {
      drawCards: (n) => this.drawCards(n),
      reshuffleDrawPileIfEmpty: () => {
        if (this.state.drawPile.length === 0 && this.state.discardPile.length > 0) {
          this.state.drawPile = this.rng.stream('draw').shuffle(this.state.discardPile);
          this.state.discardPile = [];
        }
      },
      createStatusInstance: (id, name, stacks) => {
        const def = CARD_BY_ID.get(id);
        if (def) return createCardInstance(def, stacks);
        const color: CardColor = id === NERVOUS_STATUS_ID ? 'purple' : 'green';
        return createCardInstance({ id, name, color, rarity: 'status', text: `状态牌（层数：${stacks}）` }, stacks);
      },
      recordEnterBackstage: () => {
        this.state.turnCounters.backstageEnteredThisTurn += 1;
        onMemberPassivesBackstageEntered(this.state);
        onRelicsBackstageEntered(this.state);
      },
    };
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
    this.state.turnCounters.cardsPlayed += 1;
    this.state.turnCounters.lastCardColor = card.color;
    onMemberPassivesCardPlayed(this.state, card, target, (n) => this.drawCards(n));
    onRelicsCardPlayed(this.state);
    this.replay?.record('PLAY_CARD', { cardId: card.defId, target }, this.state.turn);
  }

  /** 打出指定手牌（支持交互式分步选牌；若 target 已完整则直接一步结算） */
  playCard(cardUid: string, target?: CardPlayTarget, interactive = false): ActionResult {
    const check = this.canPlayCard(cardUid, target);
    if (!check.ok) return check;

    const handIdx = this.state.hand.findIndex((c) => c.uid === cardUid);
    const [card] = this.state.hand.splice(handIdx, 1);
    if (!card) return { ok: false, reason: '手牌移除失败' };

    const consumedCards = payCardCosts(this.state, card, target);
    const hooks = this.interactiveHooks();

    if (interactive) {
      const pending = tryBeginInteractiveEffect(this.state, card, target, hooks);
      if (pending) {
        this.state.pendingChoice = pending;
        return { ok: true };
      }
    }

    let movedToBackstage = false;
    for (const eff of card.playEffects ?? []) {
      if (eff.type === 'put_self_backstage') {
        const res = pushToBackstage(this.state.backstage, card, eff.position, this.state.discardPile, this.state.backstageCapacity, {
          allowOverflow: eff.allowOverflow,
        });
        if (res.evicted) notifyBackstageLeave(this.state, res.evicted, 'evict');
        if (res.pushed) {
          hooks.recordEnterBackstage();
          movedToBackstage = true;
        }
      } else if (eff.type === 'steal_spotlight_pose') {
        this.drawCards(1);
        const center = this.state.members[2];
        const centerCap = center ? Math.max(0, center.baseScore + center.permBonus + center.tempBonus) : 0;
        if (centerCap <= eff.centerCap) {
          this.drawCards(1);
        } else {
          const res = pushToBackstage(this.state.backstage, card, 'top', this.state.discardPile, this.state.backstageCapacity);
          if (res.evicted) notifyBackstageLeave(this.state, res.evicted, 'evict');
          if (res.pushed) {
            hooks.recordEnterBackstage();
            movedToBackstage = true;
          }
        }
      } else {
        applyCardPlayEffect(
          this.state,
          card,
          eff,
          {
            drawCards: hooks.drawCards,
            reshuffleDrawPileIfEmpty: hooks.reshuffleDrawPileIfEmpty,
            createInstance: hooks.createStatusInstance,
            pickRandomIndex: (len) => this.rng.stream('battle').int(0, Math.max(0, len - 1)),
            onEnterBackstage: hooks.recordEnterBackstage,
            consumedCards,
          },
          target,
        );
      }
    }

    this.finalizePlayedCard(card, movedToBackstage, target);
    return { ok: true };
  }

  /** 结算交互式出牌后的抽牌选择 */
  resolvePendingChoice(input: ResolveChoiceInput): ActionResult {
    const pending = this.state.pendingChoice;
    if (!pending) return { ok: false, reason: '当前没有待处理的选牌操作' };
    const res = applyPendingChoice(this.state, pending, input, this.interactiveHooks());
    if (!res.ok) return res;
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
      this.state.remainingTurnGold = this.state.enemy.tier === 'boss' ? 0 : Math.max(0, this.state.maxTurns - this.state.turn) * 15;
      return result;
    }

    this.endTurnCleanup();
    if (this.state.turn >= this.state.maxTurns) {
      this.state.phase = 'defeat';
      return result;
    }

    this.state.turn += 1;
    this.state.phase = 'setup';
    this.drawCards(this.handSize);
    applyRelicsTurnStart(this.state);
    return result;
  }

  private endTurnCleanup(): void {
    const retained: CardInstance[] = [];
    for (const c of this.state.hand) {
      if (c.retain) retained.push(c);
      else this.state.discardPile.push(c);
    }
    this.state.hand = retained;
    for (const m of this.state.members) {
      m.tempBonus = 0;
      m.locked = false;
    }
    this.state.teamBaseMult = 1.0;
    this.state.teamIndepMults = [];
    this.state.turnCounters = createEmptyTurnCounters();
  }
}
