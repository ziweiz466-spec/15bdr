/**
 * V2 战斗核心（竖切片）。
 * 仅依赖规则与数据，不依赖 DOM；随机来源统一走 core/rng。
 */
import { createRng, type Rng } from '../../core/rng';
import { V2_STARTER_DECK, type V2CardDef, type V2Effect } from './combat-cards';
import { V2_ALL_CARDS as V2_CARDS } from './cards';
import type { V2Enemy } from './enemies';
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
  morale: number;
  globalMult: number;
  backstageLimit: number;
  enemy?: { name: string; text: string };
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
  globalMult = 1;
  morale = 0;
  prevColor: string | null = null;
  colorsThisRound = new Set<string>();
  cardFlatBonus: Record<string, number> = {};
  toBackstage = false;
  nextRedToTop = false;
  log: string[] = [];
  private soyoBuried = false;
  private ampUid: string | null = null;
  private ampUsed = false;
  private tempoUid: string | null = null;
  private tomoriDiscardCount = 0;
  private ranaTriggers = 0;
  private anonSettled = false;
  private currentCardId = '';

  constructor(
    seed: number | string = 1,
    target = 420,
    deck: readonly string[] = V2_STARTER_DECK,
    readonly enemy?: V2Enemy,
    levels: Partial<Record<string, number>> = {},
    order: readonly string[] = MYGO_ORDER,
  ) {
    this.rng = createRng(seed);
    this.target = target;
    const lineup = order.length === 5 ? order : MYGO_ORDER;
    this.members = lineup.map((id, pos) => {
      const entry = V2_ROSTER.find((item) => item.id === id);
      if (!entry) throw new Error(`缺少角色 ${id}`);
      return { id, name: entry.name, pos, base: memberBase(entry.price), mult: 1, level: levels[id] ?? 0 };
    });
    for (const cardId of deck) this.addToDeck(cardId);
    this.draw = this.rng.shuffle(this.draw);
    this.drawCards(this.handSize());
    this.tomoriStart();
    this.log.push('演出开始：6 回合内达到目标分。');
  }

  memberLevel(id: string): number {
    return this.members.find((member) => member.id === id)?.level ?? 0;
  }

  /** 交换相邻站位；只允许在演出进行中调整。 */
  swapPositions(id: string, direction: -1 | 1): boolean {
    if (this.status !== 'playing') return false;
    const member = this.members.find((item) => item.id === id);
    if (!member) return false;
    const target = this.members.find((item) => item.pos === member.pos + direction);
    if (!target) return false;
    const from = member.pos;
    member.pos = target.pos;
    target.pos = from;
    this.log.push(`${member.name} 与 ${target.name} 交换站位。`);
    return true;
  }

  /** 高松灯 LV1/LV3：回合开始生成鹅卵石。 */
  private tomoriStart(): void {
    const level = this.memberLevel('v2-tomori');
    if (level < 1) return;
    if (level < 3 && this.hand.some((uid) => this.cards[uid] === 'v2-pebble')) return;
    this.addToHand(this.makeToken('v2-pebble'));
    this.log.push('灯的宝物箱：生成 1 张【鹅卵石】。');
  }

  /** 高松灯：每回合首次（LV3 前两次）弃牌后再生成鹅卵石。 */
  private tomoriAfterDiscard(): void {
    const level = this.memberLevel('v2-tomori');
    if (level < 1) return;
    const limit = level >= 3 ? 2 : 1;
    if (this.tomoriDiscardCount >= limit) return;
    this.tomoriDiscardCount += 1;
    this.addToHand(this.makeToken('v2-pebble'));
    this.log.push('灯的宝物箱：弃牌后生成 1 张【鹅卵石】。');
  }

  /** 长崎素世 LV1/LV3：首次埋入后台底部时抽 1，并强化素世或左邻。 */
  private soyoAfterBury(): void {
    if (this.memberLevel('v2-soyo') < 1 || this.soyoBuried) return;
    this.soyoBuried = true;
    this.drawCards(1);
    const soyo = this.members.find((member) => member.id === 'v2-soyo');
    if (this.memberLevel('v2-soyo') >= 3) {
      const left = this.members.find((member) => member.pos === (soyo?.pos ?? 0) - 1);
      if (left) left.base += 3;
      this.log.push('素世的幕后操纵：抽 1 张，左侧角色本战基础分 +3。');
      return;
    }
    if (soyo) soyo.base += 2;
    this.log.push('素世的表面温柔：抽 1 张，素世本战基础分 +2。');
  }

  /** 千早爱音 LV1：第一次结算时若在 3 号位，左右相邻基础分 +2，本次演奏倍率 +0.15。 */
  private anonSettlement(): void {
    if (this.memberLevel('v2-anon') < 1 || this.anonSettled) return;
    const anon = this.members.find((member) => member.id === 'v2-anon');
    if (anon?.pos !== 2) return;
    this.anonSettled = true;
    const level = this.memberLevel('v2-anon');
    const bonus = level >= 3 ? 4 : 2;
    for (const member of this.members) {
      if (Math.abs(member.pos - anon.pos) === 1) member.base += bonus;
    }
    this.roundMult += level >= 3 ? 0 : 0.15;
    if (level >= 3) this.globalMult *= 1.2;
    this.log.push(
      level >= 3
        ? '爱音的全队焦点：相邻角色本战基础分 +4，独立倍率 ×1.2。'
        : '爱音的 C 位：相邻角色本战基础分 +2，本次演奏倍率 +0.15。',
    );
  }

  /** LV3 顺位结算：素世/立希/乐奈的独立倍率。 */
  private lateSettlement(): void {
    if (this.memberLevel('v2-soyo') >= 3 && this.backstage.length >= 3) {
      this.globalMult *= 1.25;
      this.log.push('素世的幕后操纵：后台 ≥3，独立倍率 ×1.25。');
    }
    if (this.memberLevel('v2-taki') >= 3 && (this.playsThisRound === 3 || this.playsThisRound === 6)) {
      this.globalMult *= 1.45;
      this.log.push('立希的绝对拍点：出牌数恰好 3/6，独立倍率 ×1.45。');
    }
    if (this.memberLevel('v2-rana') >= 3 && this.ranaTriggers > 0) {
      this.globalMult *= 1.5;
      this.log.push('乐奈的野猫本色：触发牌堆顶突袭，独立倍率 ×1.5。');
    }
  }

  /** 要乐奈：每回合首次（LV3 前两次）红牌后，若牌堆顶红则免费打出。 */
  private ranaFollowUp(): void {
    const level = this.memberLevel('v2-rana');
    if (level < 1) return;
    const limit = level >= 3 ? 2 : 1;
    if (this.ranaTriggers >= limit) return;
    const top = this.draw[0];
    if (!top) return;
    const def = this.def(top);
    if (def.color !== 'red' || def.backstageCost || this.requiredChoices(top) > 0) return;
    if (this.hand.length >= V2_HAND_LIMIT) return;
    this.ranaTriggers += 1;
    this.draw.shift();
    this.hand.push(top);
    if (level >= 3) this.roundFlat += 10;
    this.log.push('乐奈的神出鬼没：免费打出牌堆顶的红牌。');
    this.play(top);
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

  private playCondition(
    when:
      | 'first'
      | 'notFirst'
      | 'even'
      | 'third'
      | 'thirdPlus'
      | 'thirdOrSixth'
      | 'pos3'
      | 'prevDifferent'
      | 'prevYellow'
      | 'allThreeColors',
    owner: string | undefined,
    cardColor: string,
  ): boolean {
    if (when === 'first') return this.currentPlayIndex() === 0;
    if (when === 'notFirst') return this.currentPlayIndex() !== 0;
    if (when === 'even') return this.currentPlayIndex() % 2 === 1;
    if (when === 'third') return this.currentPlayIndex() === 2;
    if (when === 'thirdPlus') return this.currentPlayIndex() >= 2;
    if (when === 'thirdOrSixth') return this.currentPlayIndex() === 2 || this.currentPlayIndex() === 5;
    if (when === 'prevDifferent') return this.prevColor !== null && this.prevColor !== cardColor;
    if (when === 'prevYellow') return this.prevColor === 'yellow';
    if (when === 'allThreeColors') return this.colorsThisRound.size >= 3;
    if (when === 'pos3') {
      const member = this.members.find((item) => item.id === owner);
      return member?.pos === 2;
    }
    return false;
  }

  private applyEffect(effect: V2Effect, owner: string | undefined, choices: string[], cardColor: string): void {
    switch (effect.kind) {
      case 'flat': {
        const moraleBonus = cardColor === 'red' ? this.morale * 2 * (effect.moraleScale ?? 1) : 0;
        this.roundFlat += effect.amount + moraleBonus;
        if (moraleBonus > 0) this.log.push(`气势加成 +${moraleBonus}。`);
        break;
      }
      case 'mult':
        this.roundMult += effect.amount;
        break;
      case 'globalMult':
        this.globalMult *= effect.amount;
        this.log.push(`独立倍率 ×${effect.amount}。`);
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
          this.tomoriAfterDiscard();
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
          this.bury(uid);
        }
        break;
      }
      case 'buryTop': {
        const looked = this.draw.splice(0, effect.amount);
        for (const uid of looked) this.bury(uid);
        break;
      }
      case 'retrieveTop': {
        const uid = this.backstage.shift();
        if (uid) {
          this.leaveBackstage(uid);
          this.addToHand(uid);
          this.log.push(`取回后台顶的${this.def(uid).name}。`);
        }
        break;
      }
      case 'consumeBackstage': {
        for (let i = 0; i < effect.amount; i += 1) {
          const uid = this.backstage.shift();
          if (uid) {
            this.leaveBackstage(uid);
            this.exhaust.push(uid);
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
        const target =
          effect.target === 'self'
            ? member
            : effect.target === 'left'
              ? this.members.find((item) => item.pos === member.pos - 1)
              : effect.target === 'right'
                ? this.members.find((item) => item.pos === member.pos + 1)
              : this.members.find(
                  (item) =>
                    item.pos ===
                    (effect.target === 'pos1'
                      ? 0
                      : effect.target === 'pos2'
                        ? 1
                        : effect.target === 'pos3'
                          ? 2
                          : effect.target === 'pos4'
                            ? 3
                            : 4),
                );
        if (!target) break;
        target.base += effect.amount;
        this.log.push(`${target.name} 本战基础分 +${effect.amount}。`);
        break;
      }
      case 'morale':
        this.morale += effect.amount;
        this.log.push(`获得 ${effect.amount} 层气势。`);
        break;
      case 'doubleMorale':
        this.morale *= 2;
        this.log.push(`气势翻倍到 ${this.morale} 层。`);
        break;
      case 'conditional':
        if (this.playCondition(effect.when, owner, cardColor)) this.applyEffect(effect.effect, owner, choices, cardColor);
        break;
      case 'returnNextRed':
        this.nextRedToTop = true;
        this.log.push('下一张红牌将放回抽牌堆顶。');
        break;
      case 'toBackstage':
        this.toBackstage = true;
        break;
      case 'buffTop': {
        const top = this.draw[0];
        if (top) {
          this.buffs[top] = (this.buffs[top] ?? 0) + effect.amount;
          this.log.push(`${this.def(top).name} 本战固定分 +${effect.amount}。`);
        }
        break;
      }
      case 'buffHandColor': {
        const target = this.hand.find((uid) => this.def(uid).color === effect.color);
        if (target) {
          this.buffs[target] = (this.buffs[target] ?? 0) + effect.amount;
          this.log.push(`${this.def(target).name} 本战固定分 +${effect.amount}。`);
        }
        break;
      }
      case 'buffAllCopies':
        this.cardFlatBonus[effect.cardId] = (this.cardFlatBonus[effect.cardId] ?? 0) + effect.amount;
        this.log.push(`所有【${V2_CARDS[effect.cardId]?.name ?? effect.cardId}】固定分 +${effect.amount}。`);
        break;
      case 'buffSelf':
        if (this.currentCardId) {
          this.buffs[this.currentCardId] = (this.buffs[this.currentCardId] ?? 0) + effect.amount;
          this.log.push(`此牌固定分 +${effect.amount}。`);
        }
        break;
      case 'flatPerRetained': {
        const retained = this.hand.filter((uid) => this.def(uid).retain).length;
        this.roundFlat += effect.base + retained * effect.per;
        break;
      }
      case 'flatPerBackstage':
        this.roundFlat += effect.base + this.backstage.length * effect.per;
        break;
      case 'flatPerPos3Base': {
        const center = this.members.find((member) => member.pos === 2);
        this.roundFlat += effect.base + (center?.base ?? 0) * effect.factor;
        break;
      }
      case 'shuffleDiscardDraw': {
        this.draw = this.rng.shuffle([...this.draw, ...this.discard]);
        this.discard = [];
        this.drawCards(effect.draw);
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

  private limit(): number {
    return this.enemy?.id === 'v2-e-tiger' ? 4 : V2_BACKSTAGE_LIMIT;
  }

  private handSize(): number {
    return this.enemy?.id === 'v2-e-ding' ? V2_HAND_SIZE - 1 : V2_HAND_SIZE;
  }

  private bury(uid: string): void {
    if (this.backstage.length >= this.limit()) {
      this.discard.push(uid);
      this.log.push('后台已满，埋入失败，牌进入弃牌堆。');
    } else {
      this.backstage.push(uid);
      this.log.push(`${this.def(uid).name} 埋入后台底部。`);
      this.soyoAfterBury();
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
    const cost = def.backstageCost ?? 0;
    if (this.backstage.length < cost) {
      return { ok: false, error: `需要后台至少 ${cost} 张牌` };
    }
    if (cost > 0) {
      const paid = this.backstage.splice(0, cost);
      for (const uid of paid) {
        this.leaveBackstage(uid);
        this.exhaust.push(uid);
      }
      this.log.push(`解放后台 ${paid.map((id) => this.def(id).name).join('、')}。`);
    }

    const returnTop = this.nextRedToTop && def.color === 'red';
    if (returnTop) this.nextRedToTop = false;

    this.hand.splice(index, 1);
    this.log.push(`打出【${def.name}】。`);

    const buff = (this.buffs[uid] ?? 0) + (this.cardFlatBonus[def.id] ?? 0);
    if (buff > 0) {
      this.roundFlat += buff;
      this.log.push(`战前增益 +${buff}。`);
      delete this.buffs[uid];
    }

    this.toBackstage = false;
    this.colorsThisRound.add(def.color);
    const queue = validChoices.slice();
    this.currentCardId = def.id;
    for (const effect of def.effects) this.applyEffect(effect, def.owner, queue, def.color);
    this.currentCardId = '';
    this.prevColor = def.color;
    this.playsThisRound += 1;

    if (returnTop) {
      this.draw.unshift(uid);
      this.log.push('红牌回到抽牌堆顶。');
    } else if (this.toBackstage) {
      if (this.backstage.length >= this.limit()) {
        this.discard.push(uid);
        this.log.push('后台已满，牌进入弃牌堆。');
      } else {
        this.backstage.push(uid);
        if (def.id === 'v2-g-amp') this.ampUid = uid;
        if (def.id === 'v2-g-tempo') {
          this.tempoUid = uid;
          this.morale += 3;
          this.log.push('节奏大师：获得 3 层气势。');
        }
        this.log.push(`${def.name} 投入后台顶。`);
      }
    } else if (def.exhaust) {
      this.exhaust.push(uid);
      this.log.push(`${def.name} 消耗。`);
    } else {
      this.discard.push(uid);
    }

    if (this.memberLevel('v2-taki') >= 1 && this.playsThisRound === 3) {
      this.roundFlat += 12;
      this.log.push('立希的严格节拍：第 3 张牌额外 +12 固定分。');
    }
    if (this.memberLevel('v2-taki') >= 3 && (this.playsThisRound === 3 || this.playsThisRound === 6)) {
      this.roundFlat += 20;
      this.log.push('立希的绝对拍点：第 3/6 张牌额外 +20 固定分。');
    }
    if (def.color === 'red') this.ranaFollowUp();

    const preview = this.previewScore();
    if (this.total + preview >= this.target) {
      this.total += preview;
      this.status = 'won';
    }
    return { ok: true, score: preview };
  }

  previewScore(): number {
    const memberScore = this.members.reduce((sum, member) => sum + Math.floor(member.base * member.mult), 0);
    return Math.floor(Math.max(0, memberScore + this.roundFlat) * this.roundMult * this.globalMult);
  }

  /** 后台支援离场结算：扩音器首次触发、节奏大师收回气势。 */
  private leaveBackstage(uid: string): void {
    if (this.ampUid && !this.ampUsed) {
      this.ampUsed = true;
      this.roundMult += 0.2;
      this.log.push('后台扩音器：首次解放后台牌，本次演奏倍率 +0.2。');
    }
    if (uid === this.ampUid) this.ampUid = null;
    if (uid === this.tempoUid) {
      this.tempoUid = null;
      this.morale = Math.max(0, this.morale - 3);
      this.log.push('节奏大师离开后台：失去 3 层气势。');
    }
  }

  endRound(): void {
    if (this.status !== 'playing') return;
    this.anonSettlement();
    this.lateSettlement();
    let score = this.previewScore();
    const enemy = this.enemy?.id;
    if (enemy === 'v2-e-capybara' && this.round === 1) {
      score = 0;
      this.log.push('卡皮巴拉慢半拍：第 1 回合不计分。');
    }
    if (enemy === 'v2-e-milk' && this.playsThisRound === 0) score = Math.max(0, score - 10);
    if (enemy === 'v2-e-thursday') score = Math.max(0, score - 10);
    if (enemy === 'v2-e-usagi' && this.hand.length > 5) score = Math.max(0, score - 5);
    if (enemy === 'v2-e-teio' && (this.round === 3 || this.round === 6)) {
      score = Math.floor(score / 2);
      this.log.push('东海帝王压制：本回合结算减半。');
    }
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
    if (enemy === 'v2-e-mambo' && this.round === 2 && this.hand.length > 0) {
      const index = this.rng.int(this.hand.length);
      const [lost] = this.hand.splice(index, 1);
      if (lost) this.discard.push(lost);
      this.log.push('曼波干扰：第 2 回合结束弃置 1 张手牌。');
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
    this.globalMult = 1;
    this.prevColor = null;
    this.colorsThisRound = new Set();
    this.nextRedToTop = false;
    this.tomoriDiscardCount = 0;
    this.soyoBuried = false;
    this.ranaTriggers = 0;
    this.ampUsed = false;
    this.drawCards(Math.max(0, this.handSize() - this.hand.length));
    this.tomoriStart();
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
      morale: this.morale,
      globalMult: this.globalMult,
      backstageLimit: this.limit(),
      enemy: this.enemy ? { name: this.enemy.name, text: this.enemy.text } : undefined,
      log: this.log.slice(-12),
    };
  }
}
