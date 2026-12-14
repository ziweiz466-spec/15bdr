import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, ENEMY_BY_ID, MEMBER_BY_ID, PHASE1_MEMBERS } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { runAutoBattle } from '../src/game/ai-battle-bot';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { buildInPlaceChoiceView, stepConfirmInPlace, stepPickInPlaceCard } from '../src/ui/in-place-choice';

describe('V6.4-A2: 手牌上限溢出自选弃置（不触发弃牌被动）', () => {
  it('1. 抽牌溢出上限时允许先抽入手牌再触发 hand_overflow_discard，且不触发废话文学与桃香弃牌被动', () => {
    const enemy = ENEMY_BY_ID.get('enemy_act1_nyanpasu')!;
    const momoka = MEMBER_BY_ID.get('member_momoka')!;
    const filler = CARD_BY_ID.get('starter_full_play')!;
    const members = [momoka, ...PHASE1_MEMBERS.slice(1)];
    const session = new BattleSession({
      enemy: { ...enemy, traitId: undefined, targetScore: 9999 },
      members,
      memberStars: [3, 1, 1, 1, 1],
      deck: Array.from({ length: 16 }, () => filler),
      rng: new MultiStreamRng('V64-A2-OVERFLOW-1'),
    });

    const drawCard = createCardInstance(CARD_BY_ID.get('starter_backstage_organize')!);
    const nonsense = createCardInstance(CARD_BY_ID.get('red_nonsense_lit')!);
    session.state.hand = [
      drawCard,
      nonsense,
      ...Array.from({ length: 8 }, () => createCardInstance(filler)),
    ];
    session.state.drawPile = Array.from({ length: 10 }, () => createCardInstance(filler));
    session.state.backstage.push(createCardInstance(CARD_BY_ID.get('token_pebble')!));
    const momokaScoreBefore = session.state.members[0]!.baseScore + session.state.members[0]!.tempBonus;

    // 10 张手牌打出 1 张抽 2 牌 -> 先变成 11 张（10-1+2），随后挂起溢出弃 1 张
    expect(session.playCard(drawCard.uid).ok).toBe(true);
    expect(session.state.hand.length).toBe(11);
    expect(session.state.pendingChoice).toEqual({
      kind: 'hand_overflow_discard',
      count: 1,
      handLimit: 10,
    });
    expect(session.canPlayCard(session.state.hand[0]!.uid).ok).toBe(false);
    expect(session.swapMembers(0, 1).ok).toBe(false);
    expect(() => session.perform()).toThrow();

    // 选错数量被拦截
    expect(session.resolvePendingChoice({ kind: 'hand_overflow_discard', discardHandUids: [] }).ok).toBe(false);

    // 故意选择弃掉《废话文学》：不得触发 onDiscarded，也不得触发桃香弃牌被动或增加 discardedCountThisTurn
    const resolveRes = session.resolvePendingChoice({
      kind: 'hand_overflow_discard',
      discardHandUids: [nonsense.uid],
    });
    expect(resolveRes.ok).toBe(true);
    expect(session.state.pendingChoice).toBeUndefined();
    expect(session.state.hand.length).toBe(10);
    expect(session.state.discardPile.some((c) => c.uid === nonsense.uid)).toBe(true);
    expect(session.state.turnCounters.discardedCountThisTurn).toBe(0);
    expect(session.state.members[0]!.baseScore + session.state.members[0]!.tempBonus).toBe(momokaScoreBefore);
  });

  it('2. 回合初生成衍生物（紬/唯）+ 保留牌允许溢出，若同时有走神则先结算走神再衔接溢出弃牌', () => {
    const enemy = ENEMY_BY_ID.get('enemy_act1_nyanpasu')!;
    const mugi = MEMBER_BY_ID.get('member_mugi')!;
    const yui = MEMBER_BY_ID.get('member_yui')!;
    const filler = CARD_BY_ID.get('starter_full_play')!;
    const session = new BattleSession({
      enemy: { ...enemy, traitId: undefined, targetScore: 9999 },
      members: [mugi, yui, ...PHASE1_MEMBERS.slice(2)],
      memberStars: [3, 3, 1, 1, 1],
      deck: Array.from({ length: 16 }, () => filler),
      rng: new MultiStreamRng('V64-A2-TURN-START'),
    });

    // T1 开局：5 抽 + 2 特制草莓蛋糕 + 2 小点心 + 1 抹茶芭菲（要乐奈）= 10 张（<=10），先不溢出
    expect(session.state.hand.length).toBe(10);
    expect(session.state.pendingChoice).toBeUndefined();

    // 构造 4 张保留牌 + 1 层走神进 T2：
    // T2 回合初：4 保留 + 5 抽 + 2 蛋糕 + 2 点心 + 1 芭菲 = 14 张，先弹出走神弃 1，剩 13 张后自动衔接溢出弃 3
    session.state.hand = Array.from({ length: 4 }, () => {
      const c = createCardInstance(filler);
      c.retain = true;
      return c;
    });
    session.state.drawPile = Array.from({ length: 12 }, () => createCardInstance(filler));
    session.state.backstage.push(createCardInstance(CARD_BY_ID.get('status_distracted')!, 1));
    session.perform();

    expect(session.state.hand.length).toBe(14);
    expect(session.state.pendingChoice).toEqual({
      kind: 'distracted_discard',
      stacks: 1,
      count: 1,
    });

    const firstDiscard = session.state.hand[0]!.uid;
    expect(session.resolvePendingChoice({ kind: 'distracted_discard', discardHandUids: [firstDiscard] }).ok).toBe(true);
    expect(session.state.hand.length).toBe(13);
    expect(session.state.turnCounters.discardedCountThisTurn).toBe(1);
    expect(session.state.pendingChoice).toEqual({
      kind: 'hand_overflow_discard',
      count: 3,
      handLimit: 10,
    });

    const overflowUids = session.state.hand.slice(0, 3).map((c) => c.uid);
    expect(session.resolvePendingChoice({ kind: 'hand_overflow_discard', discardHandUids: overflowUids }).ok).toBe(true);
    expect(session.state.hand.length).toBe(10);
    expect(session.state.pendingChoice).toBeUndefined();
    expect(session.state.turnCounters.discardedCountThisTurn).toBe(1);
  });

  it('3. UI 原地选牌适配与 AI Battle Bot 多回合抽爆/走神混战闭环', () => {
    const enemy = ENEMY_BY_ID.get('enemy_act1_nyanpasu')!;
    const mugi = MEMBER_BY_ID.get('member_mugi')!;
    const yui = MEMBER_BY_ID.get('member_yui')!;
    const filler = CARD_BY_ID.get('starter_full_play')!;
    const drawCard = CARD_BY_ID.get('starter_backstage_organize')!;
    const session = new BattleSession({
      enemy: { ...enemy, traitId: undefined, targetScore: 9999 },
      members: [mugi, yui, ...PHASE1_MEMBERS.slice(2)],
      memberStars: [3, 3, 1, 1, 1],
      deck: [drawCard, drawCard, drawCard, drawCard, ...Array.from({ length: 12 }, () => filler)],
      rng: new MultiStreamRng('V64-A2-UI-AI'),
    });

    session.state.hand = Array.from({ length: 12 }, () => createCardInstance(filler));
    session.state.pendingChoice = { kind: 'hand_overflow_discard', count: 2, handLimit: 10 };

    const picked: string[] = [];
    const view0 = buildInPlaceChoiceView(session.state, null, picked);
    expect(view0.showBackdrop).toBe(true);
    expect(view0.banner?.cancellable).toBe(false);
    expect(view0.banner?.canConfirm).toBe(false);
    expect(view0.banner?.prompt).toContain('手牌超过上限 (12/10)');

    expect(stepPickInPlaceCard(session.state.hand[0]!.uid, null, session.state.pendingChoice, picked).action).toBe('toggle');
    expect(stepPickInPlaceCard(session.state.hand[1]!.uid, null, session.state.pendingChoice, picked).action).toBe('toggle');
    const view2 = buildInPlaceChoiceView(session.state, null, picked);
    expect(view2.banner?.canConfirm).toBe(true);

    const confirm = stepConfirmInPlace(null, session.state.pendingChoice, picked);
    expect(confirm.action).toBe('resolve_pending');
    if (confirm.action === 'resolve_pending') {
      expect(session.resolvePendingChoice(confirm.input).ok).toBe(true);
    }
    expect(session.state.hand.length).toBe(10);

    // 验证 AI Bot 携走神与高频生成不会卡在串联 pendingChoice 上
    session.state.backstage.push(createCardInstance(CARD_BY_ID.get('status_distracted')!, 2));
    const botResult = runAutoBattle(session, 'smart');
    expect(['victory', 'defeat', 'retreat']).toContain(botResult.outcome);
  });
});
