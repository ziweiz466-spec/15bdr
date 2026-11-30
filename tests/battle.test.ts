import { describe, expect, it } from 'vitest';
import type { CardDef, EnemyDef, MemberDef } from '../src/content/types';
import { ReplayRecorder } from '../src/core/replay';
import { MultiStreamRng } from '../src/core/rng';
import {
  BACKSTAGE_CAPACITY,
  popBackstageTop,
  previewBackstageEviction,
  pushToBackstage,
} from '../src/game/backstage';
import { BattleSession, createCardInstance, MOMENTUM_STATUS_ID } from '../src/game/battle';
import type { CardInstance } from '../src/game/battle-types';

function makeMembers(): MemberDef[] {
  return [
    { id: 'm1', name: '高松灯', bandId: 'mygo', cost: 3, baseScore: 10, starterCardId: 'c_m1', lv1Desc: '', lv3Desc: '' },
    { id: 'm2', name: '千早爱音', bandId: 'mygo', cost: 2, baseScore: 10, starterCardId: 'c_m2', lv1Desc: '', lv3Desc: '' },
    { id: 'm3', name: '要乐奈', bandId: 'mygo', cost: 3, baseScore: 10, starterCardId: 'c_m3', lv1Desc: '', lv3Desc: '' },
    { id: 'm4', name: '长崎素世', bandId: 'mygo', cost: 3, baseScore: 10, starterCardId: 'c_m4', lv1Desc: '', lv3Desc: '' },
    { id: 'm5', name: '椎名立希', bandId: 'mygo', cost: 4, baseScore: 10, starterCardId: 'c_m5', lv1Desc: '', lv3Desc: '' },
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

const CARD_RED_BOOST: CardDef = {
  id: 'c_red_boost',
  name: '情绪爆发',
  color: 'red',
  rarity: 'common',
  text: '使目标角色本回合基础分 +10，个人倍率 +0.5。',
  requiresTarget: true,
  playEffects: [
    { type: 'add_member_temp_score', amount: 10, target: 'selected' },
    { type: 'add_member_personal_mult', amount: 0.5, target: 'selected' },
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

describe('Backstage 6-slot LIFO & Option B Overflow', () => {
  it('evicts opposite end on overflow and destroys evicted status cards', () => {
    const backstage: CardInstance[] = [];
    const discard: CardInstance[] = [];

    const statusBottom = createCardInstance({
      id: MOMENTUM_STATUS_ID,
      name: '气势',
      color: 'status',
      rarity: 'status',
      text: '状态牌',
    }, 3);
    pushToBackstage(backstage, statusBottom, 'top', discard);

    for (let i = 1; i <= 5; i += 1) {
      pushToBackstage(backstage, createCardInstance({ ...CARD_BLUE_SUPPORT, id: `b_${i}`, name: `B${i}` }), 'top', discard);
    }
    expect(backstage).toHaveLength(BACKSTAGE_CAPACITY);
    expect(backstage[backstage.length - 1]?.defId).toBe(MOMENTUM_STATUS_ID);

    // Same-name status card merges stacks without overflowing
    const mergeRes = pushToBackstage(backstage, createCardInstance({
      id: MOMENTUM_STATUS_ID,
      name: '气势',
      color: 'status',
      rarity: 'status',
      text: '状态牌',
    }, 2), 'top', discard);
    expect(mergeRes.merged).toBe(true);
    expect(mergeRes.evicted).toBeNull();
    expect(backstage[backstage.length - 1]?.stacks).toBe(5);

    // Pushing a normal card to TOP evicts BOTTOM (status card -> destroyed, not in discard)
    const incomingTop = createCardInstance({ ...CARD_BLUE_SUPPORT, id: 'b_new', name: 'NewTop' });
    expect(previewBackstageEviction(backstage, incomingTop, 'top')?.defId).toBe(MOMENTUM_STATUS_ID);
    const res1 = pushToBackstage(backstage, incomingTop, 'top', discard);
    expect(res1.evicted?.defId).toBe(MOMENTUM_STATUS_ID);
    expect(discard).toHaveLength(0);

    // Burying a normal card at BOTTOM evicts TOP (normal card -> goes to discard)
    const incomingBot = createCardInstance({ ...CARD_BLUE_SUPPORT, id: 'b_bot', name: 'NewBot' });
    expect(previewBackstageEviction(backstage, incomingBot, 'bottom')?.defId).toBe('b_new');
    const res2 = pushToBackstage(backstage, incomingBot, 'bottom', discard);
    expect(res2.evicted?.defId).toBe('b_new');
    expect(discard.map((c) => c.defId)).toEqual(['b_new']);
  });

  it('destroys status cards when liberated from top', () => {
    const backstage = [
      createCardInstance({ id: MOMENTUM_STATUS_ID, name: '气势', color: 'status', rarity: 'status', text: '状态牌' }, 2),
    ];
    const discard: ReturnType<typeof createCardInstance>[] = [];
    const hand: ReturnType<typeof createCardInstance>[] = [];
    const exhaust: ReturnType<typeof createCardInstance>[] = [];

    const popped = popBackstageTop(backstage, 'discard', discard, hand, exhaust);
    expect(popped?.defId).toBe(MOMENTUM_STATUS_ID);
    expect(backstage).toHaveLength(0);
    expect(discard).toHaveLength(0);
    expect(exhaust).toHaveLength(0);
  });
});

describe('V4 Battle Core Engine', () => {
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

    // Backstage is empty -> cannot play liberate card
    expect(session.canPlayCard(libCard.uid).ok).toBe(false);

    // Discard card works when another card is in hand, then fails when alone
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

    // Free swap slot 0 and slot 4
    expect(session.swapMembers(0, 4).ok).toBe(true);
    expect(session.state.members[0]?.defId).toBe('m5');
    expect(session.state.members[4]?.defId).toBe('m1');

    const momentum = session.state.hand.find((c) => c.defId === CARD_MOMENTUM.id)!;
    const redBoost = session.state.hand.find((c) => c.defId === CARD_RED_BOOST.id)!;
    const blueSup = session.state.hand.find((c) => c.defId === CARD_BLUE_SUPPORT.id)!;

    // 1. Gain 2 stacks of momentum -> red card gives +10 + (2 * 2) = +14 temp score & +0.5 personal mult
    expect(session.playCard(momentum.uid).ok).toBe(true);
    expect(session.playCard(redBoost.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.playCard(blueSup.uid).ok).toBe(true);

    // Member 0: floor((10 + 14) * 1.5) = 36; Members 1..4: 10 each -> sum = 76
    // Hand retain yellow: indep mult x1.5; Backstage blue support: base mult +0.5 -> 1.5
    // Total = floor(76 * 1.5 * 1.5) = floor(171) = 171 >= 150 -> Turn 1 Victory!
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
