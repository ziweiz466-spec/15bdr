import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, ENEMY_BY_ID, MEMBER_BY_ID } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { evaluateSeededCardIsolation, runSeededModeASweep, SEEDED_MODE_A_PRESETS } from '../src/game/monte-carlo-seeded-a';

const CLEAN_ENEMY = {
  ...ENEMY_BY_ID.get('enemy_act1_nyanpasu')!,
  targetScore: 99999,
};

describe('V6.1-3 Seeded Mode A 与流派校准回归', () => {
  it('1. SEEDED_MODE_A_PRESETS 完整覆盖 V6.1 12+2 张协作/黑牌交互卡且同种子 100% 可复现', () => {
    expect(SEEDED_MODE_A_PRESETS).toHaveLength(14);
    const ids = new Set(SEEDED_MODE_A_PRESETS.map((p) => p.cardId));
    expect(ids.size).toBe(14);

    const p = SEEDED_MODE_A_PRESETS.find((x) => x.cardId === 'yellow_dual_deck_dub')!;
    const r1 = evaluateSeededCardIsolation(p, { runs: 40, seedPrefix: 'TEST-SEEDED' });
    const r2 = evaluateSeededCardIsolation(p, { runs: 40, seedPrefix: 'TEST-SEEDED' });
    expect(r1).toEqual(r2);
    expect(r1.archetype).toBe('酝酿流');
    expect(r1.role).toBe('amp_loop');

    const sweep = runSeededModeASweep({ runs: 15, seedPrefix: 'TEST-SEEDED-SWEEP' });
    expect(sweep.results).toHaveLength(14);
  }, 15000);

  it('2. 《公关删帖》销毁黑/紫牌触发抽 1 张牌，未销毁时不额外抽牌', () => {
    const team = [
      MEMBER_BY_ID.get('npc_no_pick_bass')!,
      MEMBER_BY_ID.get('npc_thermos_drummer')!,
      MEMBER_BY_ID.get('member_anon')!,
      MEMBER_BY_ID.get('npc_gear_photographer')!,
      MEMBER_BY_ID.get('npc_ac_roadie')!,
    ];
    const s = new BattleSession({
      enemy: CLEAN_ENEMY,
      members: team,
      memberStars: [1, 1, 1, 1, 1],
      deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
      rng: new MultiStreamRng('V613-PR-DRAW'),
    });

    const pr1 = createCardInstance(CARD_BY_ID.get('blue_pr_delete_post')!);
    const curse = createCardInstance(CARD_BY_ID.get('curse_high_pitch')!);
    const keep1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const drawnCard = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    s.state.drawPile = [curse, keep1, drawnCard];
    s.state.hand = [pr1];

    expect(s.playCard(pr1.uid, {
      scryActions: { [curse.uid]: 'destroy', [keep1.uid]: 'top', [drawnCard.uid]: 'top' },
    }).ok).toBe(true);
    // 销毁了 1 张黑牌 -> 抽 1 张牌（keep1 被抽入手牌）
    expect(s.state.hand.some((c) => c.uid === keep1.uid)).toBe(true);
    expect(s.state.drawPile.some((c) => c.uid === curse.uid)).toBe(false);

    // 未销毁黑/紫牌时，不额外抽牌
    const pr2 = createCardInstance(CARD_BY_ID.get('blue_pr_delete_post')!);
    const k2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    s.state.drawPile = [k2];
    s.state.hand = [pr2];
    expect(s.playCard(pr2.uid, { scryActions: { [k2.uid]: 'top' } }).ok).toBe(true);
    expect(s.state.hand).toHaveLength(0);
  });

  it('3. 《双卡转录》打出抽 1 且安和昴 1★/若叶睦 1★/平泽唯 1★ 校准口径准确', () => {
    const s = new BattleSession({
      enemy: CLEAN_ENEMY,
      members: [
        MEMBER_BY_ID.get('member_subaru')!,
        MEMBER_BY_ID.get('member_mutsumi')!,
        MEMBER_BY_ID.get('member_yui')!,
        MEMBER_BY_ID.get('npc_gear_photographer')!,
        MEMBER_BY_ID.get('npc_ac_roadie')!,
      ],
      memberStars: [1, 1, 1, 1, 1],
      deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
      rng: new MultiStreamRng('V613-CAL-MEMBERS'),
    });

    // 双卡转录打出抽 1 张牌并入后台
    const dub = createCardInstance(CARD_BY_ID.get('yellow_dual_deck_dub')!);
    s.state.hand = [dub];
    expect(s.playCard(dub.uid).ok).toBe(true);
    expect(s.state.backstage.some((c) => c.uid === dub.uid)).toBe(true);
    expect(s.state.hand).toHaveLength(1);

    // 平泽唯 1★ 消耗小点心自身 +6（小点心 +4 + 被动 +6 = +10）
    const yui = s.state.members[2]!;
    const yuiPre = yui.baseScore + yui.tempBonus;
    const snack = createCardInstance(CARD_BY_ID.get('token_yui_snack')!);
    s.state.hand = [snack];
    expect(s.playCard(snack.uid).ok).toBe(true);
    expect(yui.baseScore + yui.tempBonus).toBe(yuiPre + 10);

    // 若叶睦 1★ 锁位表态 +7
    const mutsumi = s.state.members[1]!;
    mutsumi.locked = true;
    const mutBase = mutsumi.baseScore + mutsumi.tempBonus;
    // V6.5 安和昴 1★ 与上回合初换位：下回合初全队 +2（不额外抽牌）
    expect(s.swapMembers(0, 3).ok).toBe(true);
    const perf = s.perform();
    expect(perf.steps.find((st) => st.sourceId === 'member_mutsumi')?.deltaScore).toBe(mutBase + 7);
    expect(s.state.hand.filter((c) => c.defId !== 'token_yui_snack')).toHaveLength(5);
    expect(s.state.members[3]!.tempBonus).toBe(2);
  });
});
