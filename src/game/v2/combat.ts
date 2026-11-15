/**
 * V2 战斗核心（竖切片）。
 * 仅依赖规则与数据，不依赖 DOM；随机来源统一走 core/rng。
 */
import { createRng, type Rng } from '../../core/rng';
import { V2_CARDS, V2_STARTER_DECK, type V2CardDef, type V2Effect } from './combat-cards';
import { V2_ROSTER } from './roster';

export const V2_ROUNDS = 6;
export const V2_HAND_SIZE = 5;
export const V2_HAND_LIMIT = 10;
export const V2_BACKSTAGE_LIMIT = 6;

export type V2CombatStatus = 'playing' | 'won' | 'lost';

export interface V2MemberState {
  id: string;
  name: string;
  pos: number;
  base: number;
  mult: number;
  level: number;
}

export interface V2PlayResult {
  ok: boolean;
  error?: string;
  needsChoices?: number;
  score?: number;
}

export interface V2CombatSnapshot {
  round: number;
  rounds: number;
  target: number;
  total: number;
  preview: number;
  status: V2CombatStatus;
  hand: Array<{ uid: string; def: V2CardDef; buff: number }>;
  drawCount: number;
  discardCount: number;
  exhaustCount: number;
  backstage: Array<{ uid: string; def: V2CardDef }>;
  members: V2MemberState[];
  playsThisRound: number;
  roundFlat: number;
  roundMult: number;
  log: string[];
}

const MYGO_ORDER = ['v2-tomori', 'v2-anon', 'v2-soyo', 'v2-taki', 'v2-rana'];

function memberBase(price: number): number {
  return 7 + price;
}

export class V2Combat {
  readonly rng: Rng;
  round = 1;
  readonly rounds = V2_ROUNDS;
  target: number;
  total = 0;
  status: V2CombatStatus = 'playing';
  members: V2MemberState[];
  hand: string[] = [];
  draw: string[] = [];
  discard: string[] = [];
  exhaust: string[] = [];
  backstage: string[] = [];
  cards: Record<string, string> = {};
  buffs: Record<string, number> = {};
  private nextUid = 1;
  playsThisRound = 0;
  roundFlat = 0;
  roundMult = 1;
  nextRedToTop = false;
  log: string[] = [];

  constructor(seed: number | string = 1, target = 420) {
    this.rng = createRng(seed);
    this.target = target;
    this.members = MYGO_ORDER.map((id, pos) => {
      const entry = V2_ROSTER.find((item) => item.id === id);
      if (!entry) throw new Error(`缺少角色 ${id}`);
      return { id, name: entry.name, pos, base: memberBase(entry.price), mult: 1, level: 0 };
    });
    for (const cardId of V2_STARTER_DECK) this.addToDeck(cardId);
    this.draw = this.rng.shuffle(this.draw);
    this.drawCards(V2_HAND_SIZE);
    this.log.push('演出开始：6 回合内达到目标分。');
  }

  private addToDeck(cardId: string): void {
    const uid = `c${this.nextUid++}`;
    this.cards[uid] = cardId;
    this.draw.push(uid);
  }

  private makeToken(cardId: string): string {
    const uid = `t${this.nextUid++}`;
    this.cards[uid] = cardId;
    return uid;
  }

  private def(uid: string): V2CardDef {
    const cardId = this.cards[uid];
    const def = cardId ? V2_CARDS[cardId] : undefined;
    if (!def) throw new Error(`未知卡牌实例 ${uid}`);
    return def;
  }

  private reshuffle(): void {
    if (this.discard.length === 0) return;
    this.draw = this.rng.shuffle(this.discard);
    this.discard = [];
    this.log.push('弃牌堆洗回抽牌堆。');
  }

  private addToHand(uid: string): void {
    if (this.hand.length >= V2_HAND_LIMIT) {
      this.discard.push(uid);
      this.log.push(`手牌已满，${this.def(uid).name} 进入弃牌堆。`);
      return;
    }
    this.hand.push(uid);
  }

  drawCards(count: number): number {
    let drawn = 0;
    for (let i = 0; i < count; i += 1) {
      if (this.hand.length >= V2_HAND_LIMIT) break;
      if (this.draw.length === 0) this.reshuffle();
      const uid = this.draw.shift();
      if (!uid) break;
      this.hand.push(uid);
      drawn += 1;
    }
    return drawn;
  }

  requiredChoices(uid: string): number {
    const def = this.def(uid);
    let count = 0;
    const walk = (effects: V2Effect[]): void => {
      for (const effect of effects) {
        if (effect.kind === 'discardOther' || effect.kind === 'buryOther') count += effect.amount;
        if (effect.kind === 'conditional') walk([effect.effect]);
      }
    };
    walk(def.effects);
    return count;
  }

  private currentPlayIndex(): number {
    return this.playsThisRound;
  }

  private playCondition(when: 'first' | 'third' | 'pos3', owner?: string): boolean {
    if (when === 'first') return this.currentPlayIndex() === 0;
    if (when === 'third') return this.currentPlayIndex() === 2;
    if (when === 'pos3') {
      const member = this.members.find((item) => item.id === owner);
      return member?.pos === 2;
    }
    return false;
  }

  private applyEffect(effect: V2Effect, owner: string | undefined, choices: string[]): void {
    switch (effect.kind) {
      case 'flat':
        this.roundFlat += effect.amount;
        break;
      case 'mult':
        this.roundMult += effect.amount;
        break;
      case 'draw':
        this.drawCards(effect.amount);
        break;
      case 'discardOther': {
        for (let i = 0; i < effect.amount; i += 1) {
          const uid = choices.shift();
          if (!uid) break;
          const index = this.hand.indexOf(uid);
          if (index < 0) continue;
          this.hand.splice(index, 1);
          this.discard.push(uid);
          if (effect.bonusIfToken && this.cards[uid] === effect.bonusIfToken.cardId) {
            this.roundFlat += effect.bonusIfToken.amount;
            this.log.push(`弃置${this.def(uid).name}，额外 +${effect.bonusIfToken.amount}。`);
          }
        }
        break;
      }
      case 'buryOther': {
        for (let i = 0; i < effect.amount; i += 1) {
          const uid = choices.shift();
          if (!uid) break;
          const index = this.hand.indexOf(uid);
          if (index < 0) continue;
          this.hand.splice(index, 1);
          if (this.backstage.length >= V2_BACKSTAGE_LIMIT) {
            this.discard.push(uid);
            this.log.push('后台已满，埋入失败，牌进入弃牌堆。');
          } else {
            this.backstage.push(uid);
            this.log.push(`${this.def(uid).name} 埋入后台底部。`);
          }
        }
        break;
      }
      case 'generate': {
        for (let i = 0; i < effect.amount; i += 1) {
          this.addToHand(this.makeToken(effect.cardId));
        }
        this.log.push(`生成 ${effect.amount} 张${V2_CARDS[effect.cardId]?.name ?? effect.cardId}。`);
        break;
      }
      case 'base': {
        const member = this.members.find((item) => item.id === owner);
        if (!member) break;
        const target = effect.target === 'self' ? member : this.members.find((item) => item.pos === member.pos - 1);
        if (!target) break;
        target.base += effect.amount;
        this.log.push(`${target.name} 本战基础分 +${effect.amount}。`);
        break;
      }
      case 'conditional':
        if (this.playCondition(effect.when, owner)) this.applyEffect(effect.effect, owner, choices);
        break;
      case 'returnNextRed':
        this.nextRedToTop = true;
        this.log.push('下一张红牌将放回抽牌堆顶。');
        break;
      case 'buffTop': {
        const top = this.draw[0];
        if (top) {
          this.buffs[top] = (this.buffs[top] ?? 0) + effect.amount;
          this.log.push(`${this.def(top).name} 本战固定分 +${effect.amount}。`);
        }
        break;
      }
      case 'lookTopDiscardNonRed': {
        const looked = this.draw.splice(0, effect.count);
        const keep: string[] = [];
        for (const uid of looked) {
          if (this.def(uid).color === 'red') keep.push(uid);
          else {
            this.discard.push(uid);
            this.log.push(`弃置 ${this.def(uid).name}。`);
          }
        }
        this.draw.unshift(...keep);
        break;
      }
    }
  }

  play(uid: string, choices: string[] = []): V2PlayResult {
    if (this.status !== 'playing') return { ok: false, error: '演出已结束' };
    const index = this.hand.indexOf(uid);
    if (index < 0) return { ok: false, error: '这张牌不在手中' };
    const def = this.def(uid);
    const needed = this.requiredChoices(uid);
    const validChoices = choices.filter((choice) => choice !== uid && this.hand.includes(choice));
    if (new Set(validChoices).size < needed) {
      return { ok: false, error: `需要选择 ${needed} 张其他手牌`, needsChoices: needed };
    }

    const returnTop = this.nextRedToTop && def.color === 'red';
    if (returnTop) this.nextRedToTop = false;

    this.hand.splice(index, 1);
    this.log.push(`打出【${def.name}】。`);

    const buff = this.buffs[uid] ?? 0;
    if (buff > 0) {
      this.roundFlat += buff;
      this.log.push(`战前增益 +${buff}。`);
      delete this.buffs[uid];
    }

    const queue = validChoices.slice();
    for (const effect of def.effects) this.applyEffect(effect, def.owner, queue);
    this.playsThisRound += 1;

    if (returnTop) {
      this.draw.unshift(uid);
      this.log.push('红牌回到抽牌堆顶。');
    } else if (def.exhaust) {
      this.exhaust.push(uid);
      this.log.push(`${def.name} 消耗。`);
    } else {
      this.discard.push(uid);
    }

    const preview = this.previewScore();
    if (this.total + preview >= this.target) {
      this.total += preview;
      this.status = 'won';
    }
    return { ok: true, score: preview };
  }

  previewScore(): number {
    const memberScore = this.members.reduce((sum, member) => sum + Math.floor(member.base * member.mult), 0);
    return Math.floor(Math.max(0, memberScore + this.roundFlat) * this.roundMult);
  }

  endRound(): void {
    if (this.status !== 'playing') return;
    const score = this.previewScore();
    this.total += score;
    this.log.push(`第 ${this.round} 回合结算 +${score}，累计 ${this.total}。`);
    if (this.total >= this.target) {
      this.status = 'won';
      return;
    }
    if (this.round >= this.rounds) {
      this.status = 'lost';
      return;
    }

    const keep: string[] = [];
    for (const uid of this.hand) {
      if (this.def(uid).retain) keep.push(uid);
      else this.discard.push(uid);
    }
    this.hand = keep;
    this.round += 1;
    this.playsThisRound = 0;
    this.roundFlat = 0;
    this.roundMult = 1;
    this.nextRedToTop = false;
    this.drawCards(Math.max(0, V2_HAND_SIZE - this.hand.length));
    this.log.push(`第 ${this.round} 回合开始。`);
  }

  snapshot(): V2CombatSnapshot {
    return {
      round: this.round,
      rounds: this.rounds,
      target: this.target,
      total: this.total,
      preview: this.previewScore(),
      status: this.status,
      hand: this.hand.map((uid) => ({ uid, def: this.def(uid), buff: this.buffs[uid] ?? 0 })),
      drawCount: this.draw.length,
      discardCount: this.discard.length,
      exhaustCount: this.exhaust.length,
      backstage: this.backstage.map((uid) => ({ uid, def: this.def(uid) })),
      members: this.members.map((member) => ({ ...member })),
      playsThisRound: this.playsThisRound,
      roundFlat: this.roundFlat,
      roundMult: this.roundMult,
      log: this.log.slice(-12),
    };
  }
}
