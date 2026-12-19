import { describe, expect, it } from 'vitest';
import {
  AVEMUJICA_MEMBERS,
  CARD_BY_ID,
  ENEMY_BY_ID,
  GBC_MEMBERS,
  MEMBER_BY_ID,
} from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { buildMemberTooltipData } from '../src/ui/glossary';

function makeBandSession(members: typeof GBC_MEMBERS, stars: (1 | 2 | 3)[] = [2, 2, 2, 2, 2], seed = 'p3-10d-seed') {
  const enemy = { ...ENEMY_BY_ID.get('enemy_act1_bolange')!, targetScore: 9999 };
  const filler = CARD_BY_ID.get('starter_full_play')!;
  return new BattleSession({
    enemy,
    members,
    memberStars: stars,
    deck: Array.from({ length: 12 }, () => filler),
    rng: new MultiStreamRng(seed),
  });
}

describe('P3-10d 哭泣少女 GBC（5人）与 Ave Mujica（5人 + 翻面状态机）', () => {
  it('1. GBC：井芹仁菜生成紫牌全队加分+消耗全紫乘区，河原木桃香弃全手牌爆发，海老冢智少手牌加分', () => {
    const session = makeBandSession(GBC_MEMBERS, [2, 2, 2, 2, 2], 'gbc-1');
    const outburst = createCardInstance(CARD_BY_ID.get('red_emotional_outburst')!);
    const sigNina2 = createCardInstance(CARD_BY_ID.get('sig_nina_2')!);
    session.state.hand.push(outburst, sigNina2);

    // 情绪失控生成 1 紧张 -> V6.5 仁菜(2★)被动全队 +3
    const momoka = session.state.members.find((m) => m.defId === 'member_momoka')!;
    const beforeM = momoka.baseScore + momoka.tempBonus;
    expect(session.playCard(outburst.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(momoka.baseScore + momoka.tempBonus).toBe(beforeM + 3);

    // 再塞 1 张破音，打出仁菜 2★ 消耗全部 2 层紫牌 -> 独立倍率 ×1.16^2 = ×1.3456
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('status_off_pitch')!, 1), 'top', session.state.discardPile, 6);
    expect(session.playCard(sigNina2.uid).ok).toBe(true);
    expect(session.state.teamIndepMults).toContain(1.3456);

    // 桃香 2★ 弃全部其他手牌（纯自身：被动 +10 + 招牌 +6 = +16/张，不再给队友加分）
    const nina = session.state.members.find((m) => m.defId === 'member_nina')!;
    const ninaBefore = nina.baseScore + nina.tempBonus;
    const handCountBefore = session.state.hand.length;
    const sigMomoka2 = createCardInstance(CARD_BY_ID.get('sig_momoka_2')!);
    session.state.hand.push(sigMomoka2);
    const beforeAll = momoka.baseScore + momoka.tempBonus;
    expect(session.playCard(sigMomoka2.uid).ok).toBe(true);
    expect(momoka.baseScore + momoka.tempBonus).toBe(beforeAll + handCountBefore * 16);
    expect(nina.baseScore + nina.tempBonus).toBe(ninaBefore);

    // 海老冢智 2★ 演奏时手牌 <= 2 张，自身 +15
    session.state.hand = session.state.hand.slice(0, 2);
    const tomo = session.state.members.find((m) => m.defId === 'member_tomo')!;
    const tomoRaw = tomo.baseScore + tomo.tempBonus;
    const res = session.perform();
    expect(res.steps.find((s) => s.sourceId === 'member_tomo')?.deltaScore).toBe(tomoRaw + 15);
  });

  it('2. GBC：安和昴回合初站位位移对比抽牌加分 & RUPA 3★ 满 6 格独立倍率 + 倒计时 2 清紫爆发', () => {
    const session = makeBandSession(GBC_MEMBERS, [3, 3, 3, 3, 3], 'gbc-2');
    // 放 1 张燃料 + 1 张紧张入后台，打出 RUPA 3★ 倒计时 2
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('status_nervous')!, 1), 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', session.state.discardPile, 6);
    const sigRupa3 = createCardInstance(CARD_BY_ID.get('sig_rupa_3')!);
    session.state.hand.push(sigRupa3);
    expect(session.playCard(sigRupa3.uid).ok).toBe(true);

    // 回合 1 结束记录安和昴在 slot 2；在回合 2 换位至 slot 0 -> 回合 3 初触发位移对比（3★抽 2 且全队 +6）
    session.perform(); // T1 -> T2，倒计时 2->1
    const subaruSlot = session.state.members.find((m) => m.defId === 'member_subaru')!.slotIndex;
    const targetSlot = subaruSlot === 0 ? 1 : 0;
    expect(session.swapMembers(subaruSlot, targetSlot).ok).toBe(true);
    session.perform(); // T2 -> T3，进入 0T 触发 RUPA 3★（V6.5 光环持续 +0.9；回合初清底部 1 层紫牌）+ 安和昴 3★ 位移对比（抽2 + 全队+4）

    expect(session.state.backstage.some((c) => c.color === 'purple')).toBe(false);
    expect(sigRupa3.countdown).toBe(0);
    expect(session.state.hand.length).toBe(7); // 基础 5 + 安和昴 3★ 位移抽 2
    expect(session.state.members[0]!.tempBonus).toBe(4);
    const rupaPerf = session.perform();
    expect(rupaPerf.teamBaseMult).toBeCloseTo(1.9, 4); // 1.0 + 0.9
    expect(rupaPerf.performFlatBonus).toBe(25); // V6.5 统一归入演奏基本分 +25
    expect(session.state.backstage.some((c) => c.uid === sigRupa3.uid)).toBe(false);
  });

  it('3. Ave Mujica：丰川祥子（消耗3翻面→Oblivionis）、八幡海铃（后台3色翻面→Timoris）与 Tooltip 展示', () => {
    const session = makeBandSession(AVEMUJICA_MEMBERS, [2, 2, 2, 2, 2], 'ave-1');
    const sakiko = session.state.members.find((m) => m.defId === 'member_sakiko')!;
    const umiri = session.state.members.find((m) => m.defId === 'member_umiri')!;
    expect(sakiko.flipped).toBeFalsy();
    expect(sakiko.flipTarget).toBe(3);

    const tipBefore = buildMemberTooltipData(sakiko, MEMBER_BY_ID.get('member_sakiko'));
    expect(tipBefore.entries.some((e) => e.term.includes('翻面进度 0/3'))).toBe(true);

    // 后台已有红/黄/蓝 3 色（顶部再垫 1 张空白筹备供海铃 1★ 解放代价），打出海铃 1★ 后后台集齐红/黄/蓝 3 色 -> 翻面为 Timoris！
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('starter_full_play')!), 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('starter_backstage_light')!), 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!), 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', session.state.discardPile, 6);
    const umiriSig = createCardInstance(CARD_BY_ID.get('sig_umiri_1')!);
    session.state.hand.push(umiriSig);
    expect(session.playCard(umiriSig.uid).ok).toBe(true);
    expect(umiri.flipped).toBe(true);

    // 消耗 3 张后台牌触发丰川祥子翻面为 Oblivionis；第 4 次消耗触发里形态独立倍率 ×1.2
    for (let i = 0; i < 4; i += 1) {
      pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('token_stardust')!), 'top', session.state.discardPile, 6);
    }
    const sakikoSig2 = createCardInstance(CARD_BY_ID.get('sig_sakiko_2')!); // 消 2
    const sakikoSig1a = createCardInstance(CARD_BY_ID.get('sig_sakiko_1')!); // 消 1 -> 第 3 张触发翻面
    const sakikoSig1b = createCardInstance(CARD_BY_ID.get('sig_sakiko_1')!); // 消 1 -> 里形态 ×1.2
    session.state.hand.push(sakikoSig2, sakikoSig1a, sakikoSig1b);
    expect(session.playCard(sakikoSig2.uid).ok).toBe(true);
    expect(sakiko.flipped).toBeFalsy();
    expect(sakiko.flipProgress).toBe(2);
    expect(session.playCard(sakikoSig1a.uid).ok).toBe(true);
    expect(sakiko.flipped).toBe(true);
    expect(session.playCard(sakikoSig1b.uid).ok).toBe(true);
    expect(session.state.teamIndepMults).toContain(1.2);

    const tipAfter = buildMemberTooltipData(sakiko, MEMBER_BY_ID.get('member_sakiko'));
    expect(tipAfter.entries.some((e) => e.term.includes('假面形态 · Oblivionis'))).toBe(true);
  });

  it('4. Ave Mujica：若叶睦（Mortis 锁其余全员加倍率）、三角初华（保留3翻面→Doloris）、祐天寺若麦（弃3翻面→Amoris 吸左实时连乘）', () => {
    const session = makeBandSession(AVEMUJICA_MEMBERS, [3, 3, 3, 3, 3], 'ave-2');
    const mutsumi = session.state.members.find((m) => m.defId === 'member_mutsumi')!;
    const uika = session.state.members.find((m) => m.defId === 'member_uika')!;
    const nyamu = session.state.members.find((m) => m.defId === 'member_nyamu')!;

    // 睦 3★ 招牌卡：立即翻面为 Mortis -> 解除自身锁位，锁位其余 4 人 -> 演奏倍率 +4*0.7 = +2.8
    const sigMutsumi3 = createCardInstance(CARD_BY_ID.get('sig_mutsumi_3')!);
    session.state.hand.push(sigMutsumi3);
    expect(session.playCard(sigMutsumi3.uid).ok).toBe(true);
    expect(mutsumi.flipped).toBe(true);
    expect(mutsumi.locked).toBe(false);
    expect(session.state.members.filter((m) => m.locked)).toHaveLength(4);

    // 若麦 3★：先打 1 张弃2牌（表·素颜 +9×2，进度 2/3），再打【撕毁假面】（弃1：第3张触发表·素颜 +9 并翻面 Amoris，再自身 ×2.5）
    const brute = createCardInstance(CARD_BY_ID.get('red_brute_force')!);
    const sigNyamu3 = createCardInstance(CARD_BY_ID.get('sig_nyamu_3')!);
    const f1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const f2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const f3 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    session.state.hand.push(brute, sigNyamu3, f1, f2, f3);
    expect(session.playCard(brute.uid, { memberSlot: nyamu.slotIndex, preCostDiscardUids: [f1.uid, f2.uid] }).ok).toBe(true);
    expect(nyamu.flipped).toBeFalsy();
    expect(session.playCard(sigNyamu3.uid, { discardHandUid: f3.uid }).ok).toBe(true);
    expect(nyamu.flipped).toBe(true);

    // 演奏结算：验证 Mortis 4 锁位 +2.8 倍率，且若麦数值已在操作阶段实时结算完毕
    const nyamuScoreBeforePerform = nyamu.baseScore + nyamu.tempBonus;
    const res = session.perform();
    expect(res.teamBaseMult).toBeGreaterThanOrEqual(3.8); // 1.0 + 4 * 0.7
    expect(res.steps.find((s) => s.sourceId === 'member_nyamu')?.deltaScore).toBe(nyamuScoreBeforePerform);

    // 第 2 回合给全手牌加保留 -> 回合末保留 >= 3 触发三角初华翻面为 Doloris！
    const sigUika2 = createCardInstance(CARD_BY_ID.get('sig_uika_2')!);
    session.state.hand.push(sigUika2);
    expect(session.playCard(sigUika2.uid).ok).toBe(true);
    session.perform();
    expect(uika.flipped).toBe(true);
  });
});
