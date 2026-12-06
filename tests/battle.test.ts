import { describe, expect, it } from 'vitest';
import type { CardDef, EnemyDef, MemberDef } from '../src/content/types';
import { ReplayRecorder } from '../src/core/replay';
import { MultiStreamRng } from '../src/core/rng';
import {
  BACKSTAGE_CAPACITY,
  canPushToBackstage,
  popBackstageTop,
  previewBackstageEviction,
  pushToBackstage,
} from '../src/game/backstage';
import { BattleSession, createCardInstance, MOMENTUM_STATUS_ID } from '../src/game/battle';
import type { CardInstance } from '../src/game/battle-types';
import { relocateAndLockMember } from '../src/game/member-passives';
import { getMemberCurrentScore, multiplyMemberScore } from '../src/game/scoring';

function makeMember(id: string, name: string, cost: number, starterCardId: string): MemberDef {
  return {
    id,
    name,
    bandId: 'mygo',
    rarity: 'SR',
    cost,
    baseScore: 10,
    starScores: [10, 12, 15],
    passiveTitle: '测试被动',
    starPassives: [
      { title: '测试被动', desc: '1★' },
      { title: '测试被动', desc: '2★' },
      { title: '测试被动', desc: '3★' },
    ],
    signatureCardIds: [starterCardId, `${starterCardId}_2`, `${starterCardId}_3`],
    starterCardId,
    lv1Desc: '',
    lv3Desc: '',
  };
}

function makeMembers(): MemberDef[] {
  return [
    makeMember('m1', '高松灯', 3, 'c_m1'),
    makeMember('m2', '千早爱音', 2, 'c_m2'),
    makeMember('m3', '要乐奈', 3, 'c_m3'),
    makeMember('m4', '长崎素世', 3, 'c_m4'),
    makeMember('m5', '椎名立希', 4, 'c_m5'),
  ];
}

function makeEnemy(overrides?: Partial<EnemyDef>): EnemyDef {
  return {
    id: 'e_test',
    name: 'Livehouse 初演',
    tier: 'normal',
    act: 1,
    targetScore: 200,
    maxTurns: 6,
    traitText: '无',
    ...overrides,
  };
}

const CARD_RED_ADD: CardDef = {
  id: 'c_red_add',
  name: '情绪铺垫',
  color: 'red',
  rarity: 'common',
  text: '使目标角色本回合能力值 +10。',
  requiresTarget: true,
  playEffects: [{ type: 'add_member_temp_score', amount: 10, target: 'selected' }],
};

const CARD_RED_MUL: CardDef = {
  id: 'c_red_mul',
  name: '瞬间翻倍',
  color: 'red',
  rarity: 'common',
  text: '使目标角色本回合能力值 ×1.5。',
  requiresTarget: true,
  playEffects: [{ type: 'multiply_member_score', factor: 1.5, target: 'selected' }],
};

const CARD_RED_BOOST: CardDef = {
  id: 'c_red_boost',
  name: '情绪爆发',
  color: 'red',
  rarity: 'common',
  text: '使目标角色本回合能力值先 +10 再 ×1.5。',
  requiresTarget: true,
  playEffects: [
    { type: 'add_member_temp_score', amount: 10, target: 'selected' },
    { type: 'multiply_member_score', factor: 1.5, target: 'selected' },
  ],
};

const CARD_BLUE_SUPPORT: CardDef = {
  id: 'c_blue_support',
  name: '和弦铺垫',
  color: 'blue',
  rarity: 'common',
  text: '投入后台。后台支援：全队基础倍率 +0.5。',
  backstageSupport: true,
  playEffects: [{ type: 'put_self_backstage', position: 'top' }],
  performEffects: [{ type: 'perform_team_base_mult', amount: 0.5 }],
};

const CARD_YELLOW_PERFORM: CardDef = {
  id: 'c_yellow_perform',
  name: '后台打光',
  color: 'yellow',
  rarity: 'common',
  text: '解放后台 1 张牌，投入后台。后台演出：全队基础倍率 +0.4。',
  backstagePerform: true,
  costs: [{ type: 'liberate_backstage', count: 1 }],
  playEffects: [{ type: 'put_self_backstage', position: 'top' }],
  performEffects: [{ type: 'perform_team_base_mult', amount: 0.4 }],
};

const CARD_YELLOW_RETAIN: CardDef = {
  id: 'c_yellow_retain',
  name: '压轴安可',
  color: 'yellow',
  rarity: 'rare',
  text: '保留。演奏时：全队独立倍率 ×1.5。',
  retain: true,
  performEffects: [{ type: 'perform_team_indep_mult', amount: 1.5 }],
};

const CARD_MOMENTUM: CardDef = {
  id: 'c_momentum',
  name: '鼓点升温',
  color: 'red',
  rarity: 'common',
  text: '获得 2 层「气势」投入后台。',
  playEffects: [
    { type: 'add_status_backstage', statusId: MOMENTUM_STATUS_ID, statusName: '气势', stacks: 2, position: 'top' },
  ],
};

const CARD_LOCK_POS: CardDef = {
  id: 'c_lock_pos',
  name: '定格舞台',
  color: 'blue',
  rarity: 'common',
  text: '锁定 1 名角色本回合站位。',
  requiresTarget: true,
  playEffects: [{ type: 'lock_member_position', target: 'selected' }],
};

const CARD_NEEDS_LIBERATE: CardDef = {
  id: 'c_need_lib',
  name: '换场切入',
  color: 'blue',
  rarity: 'common',
  text: '解放后台 1 张牌，抽 1 张牌。',
  costs: [{ type: 'liberate_backstage', count: 1 }],
  playEffects: [{ type: 'draw_cards', count: 1 }],
};

const CARD_NEEDS_DISCARD: CardDef = {
  id: 'c_need_dis',
  name: '舍弃杂念',
  color: 'red',
  rarity: 'common',
  text: '弃置 1 张其他手牌，最左侧角色永久基础分 +8。',
  costs: [{ type: 'discard_other_hand', count: 1 }],
  playEffects: [{ type: 'add_member_perm_score', amount: 8, target: 'leftmost' }],
};

describe('V4.5 Backstage 6-slot Hard Cap & Specialized Overflow', () => {
  it('blocks default push at 6/6, allows same-name status merge, and supports specialized overflow', () => {
    const backstage: CardInstance[] = [];
    const discard: CardInstance[] = [];

    const statusBottom = createCardInstance(
      { id: MOMENTUM_STATUS_ID, name: '气势', color: 'green', rarity: 'status', text: '状态牌' },
      3,
    );
    expect(pushToBackstage(backstage, statusBottom, 'top', discard).pushed).toBe(true);

    for (let i = 1; i <= 5; i += 1) {
      expect(
        pushToBackstage(backstage, createCardInstance({ ...CARD_BLUE_SUPPORT, id: `b_${i}`, name: `B${i}` }), 'top', discard).pushed,
      ).toBe(true);
    }
    expect(backstage).toHaveLength(BACKSTAGE_CAPACITY);
    expect(backstage[backstage.length - 1]?.defId).toBe(MOMENTUM_STATUS_ID);

    // Same-name status card merges stacks even at 6/6 hard cap
    const incomingStatus = createCardInstance(
      { id: MOMENTUM_STATUS_ID, name: '气势', color: 'green', rarity: 'status', text: '状态牌' },
      2,
    );
    expect(canPushToBackstage(backstage, incomingStatus)).toBe(true);
    const mergeRes = pushToBackstage(backstage, incomingStatus, 'top', discard);
    expect(mergeRes).toEqual({ pushed: true, merged: true, blocked: false, evicted: null });
    expect(backstage[backstage.length - 1]?.stacks).toBe(5);

    // Default push at 6/6 is BLOCKED (hard cap, no eviction!)
    const incomingTop = createCardInstance({ ...CARD_BLUE_SUPPORT, id: 'b_new', name: 'NewTop' });
    expect(canPushToBackstage(backstage, incomingTop)).toBe(false);
    expect(previewBackstageEviction(backstage, incomingTop, 'top')).toBeNull();
    const blockedRes = pushToBackstage(backstage, incomingTop, 'top', discard);
    expect(blockedRes).toEqual({ pushed: false, merged: false, blocked: true, evicted: null });
    expect(backstage).toHaveLength(BACKSTAGE_CAPACITY);
    expect(backstage[backstage.length - 1]?.defId).toBe(MOMENTUM_STATUS_ID);

    // Specialized overflow verb (allowOverflow: true) evicts opposite end
    expect(previewBackstageEviction(backstage, incomingTop, 'top', BACKSTAGE_CAPACITY, true)?.defId).toBe(MOMENTUM_STATUS_ID);
    const res1 = pushToBackstage(backstage, incomingTop, 'top', discard, BACKSTAGE_CAPACITY, { allowOverflow: true });
    expect(res1.pushed).toBe(true);
    expect(res1.evicted?.defId).toBe(MOMENTUM_STATUS_ID);
    expect(discard).toHaveLength(0); // status card destroyed

    const incomingBot = createCardInstance({ ...CARD_BLUE_SUPPORT, id: 'b_bot', name: 'NewBot' });
    expect(previewBackstageEviction(backstage, incomingBot, 'bottom', BACKSTAGE_CAPACITY, true)?.defId).toBe('b_new');
    const res2 = pushToBackstage(backstage, incomingBot, 'bottom', discard, BACKSTAGE_CAPACITY, { allowOverflow: true });
    expect(res2.evicted?.defId).toBe('b_new');
    expect(discard.map((c) => c.defId)).toEqual(['b_new']);
  });

  it('forbids direct play into full 6/6 backstage, but allows 1-for-1 yellow replacement', () => {
    const session = new BattleSession({
      enemy: makeEnemy(),
      members: makeMembers(),
      deck: [CARD_BLUE_SUPPORT, CARD_YELLOW_PERFORM],
      rng: new MultiStreamRng('HARD-CAP-PLAY'),
      handSize: 2,
    });

    for (let i = 0; i < BACKSTAGE_CAPACITY; i += 1) {
      pushToBackstage(session.state.backstage, createCardInstance(CARD_BLUE_SUPPORT), 'top', session.state.discardPile);
    }

    const blueCard = session.state.hand.find((c) => c.defId === CARD_BLUE_SUPPORT.id)!;
    const yellowCard = session.state.hand.find((c) => c.defId === CARD_YELLOW_PERFORM.id)!;

    // Direct entry at 6/6 is forbidden
    expect(session.canPlayCard(blueCard.uid).ok).toBe(false);
    // Yellow card liberates 1 first -> frees a slot -> 1-for-1 replacement succeeds!
    expect(session.canPlayCard(yellowCard.uid).ok).toBe(true);
    expect(session.playCard(yellowCard.uid).ok).toBe(true);
    expect(session.state.backstage).toHaveLength(BACKSTAGE_CAPACITY);
    expect(session.state.backstage[0]?.defId).toBe(CARD_YELLOW_PERFORM.id);
    expect(session.state.turnCounters.backstageLeftCount).toBe(1);

    // After perform: backstagePerform card leaves to discard cycle (reshuffled into hand/draw/discard), backstageSupport stays
    session.perform();
    expect(session.state.backstage).toHaveLength(BACKSTAGE_CAPACITY - 1);
    expect(session.state.exhaustPile.some((c) => c.defId === CARD_YELLOW_PERFORM.id)).toBe(false);
    expect(
      [...session.state.discardPile, ...session.state.drawPile, ...session.state.hand].some(
        (c) => c.defId === CARD_YELLOW_PERFORM.id,
      ),
    ).toBe(true);
  });

  it('destroys status cards when liberated from top', () => {
    const backstage = [
      createCardInstance({ id: MOMENTUM_STATUS_ID, name: '气势', color: 'green', rarity: 'status', text: '状态牌' }, 2),
    ];
    const discard: CardInstance[] = [];
    const hand: CardInstance[] = [];
    const exhaust: CardInstance[] = [];

    const popped = popBackstageTop(backstage, 'discard', discard, hand, exhaust);
    expect(popped?.defId).toBe(MOMENTUM_STATUS_ID);
    expect(backstage).toHaveLength(0);
    expect(discard).toHaveLength(0);
    expect(exhaust).toHaveLength(0);
  });
});

describe('V4.5 Immediate Calculation (Add-before-Multiply) & Position Lock', () => {
  it('computes member ability score immediately so play order matters (add->mul > mul->add)', () => {
    const session = new BattleSession({
      enemy: makeEnemy(),
      members: makeMembers(),
      deck: [CARD_RED_ADD, CARD_RED_MUL, CARD_RED_ADD, CARD_RED_MUL],
      rng: new MultiStreamRng('IMMEDIATE-ORDER'),
      handSize: 4,
    });

    const [add1, add2] = session.state.hand.filter((c) => c.defId === CARD_RED_ADD.id);
    const [mul1, mul2] = session.state.hand.filter((c) => c.defId === CARD_RED_MUL.id);

    // Slot 0: base 10 -> +10 = 20 -> x1.5 = 30
    expect(session.playCard(add1!.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[0]!)).toBe(20);
    expect(session.playCard(mul1!.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[0]!)).toBe(30);

    // Slot 1: base 10 -> x1.5 = 15 -> +10 = 25
    expect(session.playCard(mul2!.uid, { memberSlot: 1 }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[1]!)).toBe(15);
    expect(session.playCard(add2!.uid, { memberSlot: 1 }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[1]!)).toBe(25);

    // Chained x1.5 with floor: 20 -> 30 -> 45 -> 67 -> 100
    const m2 = session.state.members[2]!;
    m2.tempBonus = 10; // current = 20
    expect(multiplyMemberScore(m2, 1.5)).toBe(30);
    expect(multiplyMemberScore(m2, 1.5)).toBe(45);
    expect(multiplyMemberScore(m2, 1.5)).toBe(67);
    expect(multiplyMemberScore(m2, 1.5)).toBe(100);
  });

  it('enforces position lock during setup and resets lock on turn end', () => {
    const session = new BattleSession({
      enemy: makeEnemy({ targetScore: 9999 }),
      members: makeMembers(),
      deck: [CARD_LOCK_POS],
      rng: new MultiStreamRng('LOCK-POS'),
      handSize: 1,
    });

    // Card locks slot 2
    expect(session.playCard(session.state.hand[0]!.uid, { memberSlot: 2 }).ok).toBe(true);
    expect(session.state.members[2]?.locked).toBe(true);
    expect(session.swapMembers(2, 0).ok).toBe(false);
    expect(session.swapMembers(0, 2).ok).toBe(false);
    // Unlocked members can still swap freely
    expect(session.swapMembers(0, 1).ok).toBe(true);

    // System relocateAndLockMember can move m1 into slot 4 and lock it
    expect(relocateAndLockMember(session.state, 'm1', 4)).toBe(true);
    expect(session.state.members[4]?.defId).toBe('m1');
    expect(session.state.members[4]?.locked).toBe(true);
    expect(session.swapMembers(4, 3).ok).toBe(false);

    // End turn clears all locks
    session.perform();
    expect(session.state.members.every((m) => !m.locked)).toBe(true);
    expect(session.swapMembers(2, 4).ok).toBe(true);
  });
});

describe('V4.5 Battle Core Engine', () => {
  it('forbids playing cards without legal cost targets', () => {
    const rng = new MultiStreamRng('COST-GUARD');
    const session = new BattleSession({
      enemy: makeEnemy(),
      members: makeMembers(),
      deck: [CARD_NEEDS_LIBERATE, CARD_NEEDS_DISCARD],
      rng,
      handSize: 2,
    });

    const libCard = session.state.hand.find((c) => c.defId === CARD_NEEDS_LIBERATE.id)!;
    const disCard = session.state.hand.find((c) => c.defId === CARD_NEEDS_DISCARD.id)!;

    expect(session.canPlayCard(libCard.uid).ok).toBe(false);
    expect(session.playCard(disCard.uid, { discardHandUid: libCard.uid }).ok).toBe(true);
    expect(session.state.members[0]?.permBonus).toBe(8);
    expect(session.state.hand).toHaveLength(0);
  });

  it('applies member swaps, momentum bonus, Balatro scoring formula, and early victory gold', () => {
    const rng = new MultiStreamRng('SCORE-FLOW');
    const replay = new ReplayRecorder('SCORE-FLOW');
    const session = new BattleSession({
      enemy: makeEnemy({ targetScore: 150, tier: 'normal' }),
      members: makeMembers(),
      deck: [CARD_MOMENTUM, CARD_RED_BOOST, CARD_BLUE_SUPPORT, CARD_YELLOW_RETAIN],
      rng,
      replay,
      handSize: 4,
    });

    expect(session.swapMembers(0, 4).ok).toBe(true);
    expect(session.state.members[0]?.defId).toBe('m5');
    expect(session.state.members[4]?.defId).toBe('m1');

    const momentum = session.state.hand.find((c) => c.defId === CARD_MOMENTUM.id)!;
    const redBoost = session.state.hand.find((c) => c.defId === CARD_RED_BOOST.id)!;
    const blueSup = session.state.hand.find((c) => c.defId === CARD_BLUE_SUPPORT.id)!;

    // 1. Gain 2 stacks of momentum -> red card gives +10 + (2 * 2) = +14 -> 24 -> immediate x1.5 = 36
    expect(session.playCard(momentum.uid).ok).toBe(true);
    expect(session.playCard(redBoost.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[0]!)).toBe(36);
    expect(session.playCard(blueSup.uid).ok).toBe(true);

    // Member 0: 36; Members 1..4: 10 each -> sum = 76
    // Hand retain yellow: indep mult x1.5; Backstage blue support: base mult +0.5 -> 1.5
    // Total = floor(76 * 1.5 * 1.5) = 171 >= 150 -> Turn 1 Victory!
    const res = session.perform();
    expect(res.sumMemberSegments).toBe(76);
    expect(res.teamBaseMult).toBe(1.5);
    expect(res.teamIndepMultProduct).toBe(1.5);
    expect(res.turnScore).toBe(171);
    expect(res.victory).toBe(true);
    expect(session.state.phase).toBe('victory');
    expect(session.state.remainingTurnGold).toBe(5 * 15);
    expect(res.steps.map((s) => s.block)).toEqual([
      'members', 'members', 'members', 'members', 'members',
      'hand', 'backstage', 'total',
    ]);
  });

  it('transitions to defeat when 6 turns expire without reaching targetScore', () => {
    const rng = new MultiStreamRng('DEFEAT-FLOW');
    const session = new BattleSession({
      enemy: makeEnemy({ targetScore: 9999, tier: 'boss' }),
      members: makeMembers(),
      deck: [CARD_RED_BOOST, CARD_RED_BOOST, CARD_RED_BOOST],
      rng,
      handSize: 2,
    });

    for (let t = 1; t <= 6; t += 1) {
      expect(session.state.turn).toBe(t);
      expect(session.state.phase).toBe('setup');
      session.perform();
    }
    expect(session.state.phase).toBe('defeat');
  });
});
