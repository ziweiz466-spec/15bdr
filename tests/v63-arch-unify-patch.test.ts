/**
 * 架构统一与实机修复补丁回归验收：
 * 1. 全队实时能力乘算（燃尽安可 / 灰烬赋格 / 山田凉3★ / 超频功放均匀生效）与荧光海衍生物计数
 * 2. 倒计时 0T 留场完整周期（进入 0T 准备类 → 0T 演奏阶段逐张亮起结算 → 演后离场重置）
 * 3. 初华2★翻面&双面生星屑&哀悼星屑、秋山澪手牌酝酿、回合末保留结算时序
 * 4. 【连击】统一定义（完美连奏跨回合3次 / 盲盒预知2）、预知去置底与全量弃牌被动、6 敌平滑化、全卡动态括号预览
 */
import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, ENEMY_BY_ID, MEMBER_BY_ID } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession } from '../src/game/battle';
import { createCardInstance } from '../src/game/battle-interactive';
import { getCardDisplayInfo } from '../src/game/card-preview';
import { getMemberCurrentScore } from '../src/game/scoring';
import { buildInPlaceChoiceView } from '../src/ui/in-place-choice';
import { cycleScryAction, renderScryInPlacePanel } from '../src/ui/in-place-scry';
import type { TooltipController } from '../src/ui/tooltip';

const MYGO_MEMBERS = [
  MEMBER_BY_ID.get('member_tomori')!,
  MEMBER_BY_ID.get('member_anon')!,
  MEMBER_BY_ID.get('member_rana')!,
  MEMBER_BY_ID.get('member_soyo')!,
  MEMBER_BY_ID.get('member_taki')!,
];

const CLEAN_ENEMY = { ...ENEMY_BY_ID.get('enemy_act1_nyanpasu')!, targetScore: 9999 };

describe('V6.3 架构统一与实机修复补丁验收', () => {
  it('1. 燃尽安可 / 灰烬赋格 / 山田凉 3★ 改为全队角色实时乘算，并兼容超频功放均匀增幅与动态括号预览', () => {
    const s = new BattleSession({
      enemy: CLEAN_ENEMY,
      members: MYGO_MEMBERS,
      memberStars: [1, 1, 1, 1, 1],
      relicIds: ['relic_overclock_amp'],
      deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
      rng: new MultiStreamRng('V63-TEAM-MULT'),
      initialGold: 50,
    });

    // 先放 2 张空白筹备至后台
    pushToBackstage(s.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', s.state.discardPile, 6);
    pushToBackstage(s.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', s.state.discardPile, 6);
    const encore = createCardInstance(CARD_BY_ID.get('red_burnout_encore')!);
    expect(getCardDisplayInfo(s.state, encore).dynamicText).toContain('（当前：×1.32）');

    const beforeScores = s.state.members.map((m) => m.baseScore + m.tempBonus);
    s.state.hand = [encore];
    s.state.pendingMemberMultPops = [];
    expect(s.playCard(encore.uid).ok).toBe(true);
    // V6.5 超频功放本回合首次角色乘算：1.15^2 = 1.3225 -> +0.5 = 1.8225，全队 5 人同步享受
    expect(s.state.pendingMemberMultPops).toHaveLength(5);
    expect(new Set(s.state.pendingMemberMultPops.map((p) => p.factor))).toEqual(new Set([1.8225]));
    s.state.members.forEach((m, i) => {
      expect(m.baseScore + m.tempBonus).toBe(Math.floor(beforeScores[i]! * 1.8225));
    });

    // 灰烬赋格：本战已消耗 4 张 -> 1.12^2 = 1.2544，全队实时乘算 + 括号预览
    s.state.exhaustPile.push(
      createCardInstance(CARD_BY_ID.get('starter_full_play')!),
      createCardInstance(CARD_BY_ID.get('starter_full_play')!),
      createCardInstance(CARD_BY_ID.get('starter_full_play')!),
      createCardInstance(CARD_BY_ID.get('starter_full_play')!),
    );
    const ash = createCardInstance(CARD_BY_ID.get('red_ash_fugue')!);
    expect(getCardDisplayInfo(s.state, ash).dynamicText).toContain('（当前：×1.25）');
    const preAsh = s.state.members.map((m) => m.baseScore + m.tempBonus);
    s.state.hand = [ash];
    expect(s.playCard(ash.uid).ok).toBe(true);
    s.state.members.forEach((m, i) => {
      expect(m.baseScore + m.tempBonus).toBe(Math.floor(preAsh[i]! * Number(Math.pow(1.12, 2).toFixed(4))));
    });

    // 山田凉 3★【杂草盛宴】：花 15 金抽 3 牌并全队实时 ×1.35
    const ryo3 = createCardInstance(CARD_BY_ID.get('sig_ryo_3')!);
    s.state.drawPile = Array.from({ length: 6 }, () => CARD_BY_ID.get('starter_full_play')!).map((d) => createCardInstance(d));
    const preRyo = s.state.members.map((m) => m.baseScore + m.tempBonus);
    s.state.hand = [ryo3];
    expect(s.playCard(ryo3.uid).ok).toBe(true);
    expect(s.state.hand).toHaveLength(3);
    s.state.members.forEach((m, i) => {
      expect(m.baseScore + m.tempBonus).toBe(Math.floor(preRyo[i]! * 1.35));
    });
  });

  it('2. 高松灯 3★ / 哀悼星屑 / 秋山澪手牌酝酿 / 初华 2★ 翻面与回合末保留判定时序', () => {
    const s = new BattleSession({
      enemy: CLEAN_ENEMY,
      members: [
        MEMBER_BY_ID.get('member_tomori')!,
        MEMBER_BY_ID.get('member_uika')!,
        MEMBER_BY_ID.get('member_mio')!,
        MEMBER_BY_ID.get('member_rana')!,
        MEMBER_BY_ID.get('member_soyo')!,
      ],
      memberStars: [3, 3, 3, 1, 1],
      relicIds: ['relic_folding_stand'], // 每回合末额外保留 1 张非保留牌
      deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
      rng: new MultiStreamRng('V63-RETAIN-ORDER'),
    });

    // 手牌中有 1 张天生保留(诗超绊) + 1 张普通红牌(将由折叠谱架于回合末额外保留) + 1 张秋山澪 3★
    const tomori3 = createCardInstance(CARD_BY_ID.get('sig_tomori_3')!);
    const mio3 = createCardInstance(CARD_BY_ID.get('sig_mio_3')!);
    const extraNormal = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    s.state.hand = [tomori3, mio3, extraNormal];

    // 先测回合末保留时序：折叠谱架保留了 1 张 + 天生保留 2 张 = 共 3 张保留 -> 初华 3★ 生成满额 3 星屑并因 ≥2 翻面！秋山澪 3★ brewBonus += 12
    s.perform();
    const uika = s.state.members.find((m) => m.defId === 'member_uika')!;
    expect(uika.flipped).toBe(true);
    expect(s.state.backstage.filter((c) => c.defId === 'token_stardust')).toHaveLength(3);
    // V6.5：共 3 张保留 -> 秋山澪 3★ 每张保留 +8 -> brewBonus += 24
    expect(mio3.brewBonus).toBe(24);
    expect(getCardDisplayInfo(s.state, mio3).dynamicText).toContain('+32'); // base 8 + 24
    expect(getCardDisplayInfo(s.state, mio3).dynamicText).toContain('（当前：+24）');

    // 里·Doloris 形态继续每保留 1 牌生 1「星屑」：清空后台后第 2 回合再保留手牌仍应生成 3 张星屑
    s.state.backstage = [];
    s.perform();
    expect(s.state.backstage.filter((c) => c.defId === 'token_stardust')).toHaveLength(3);

    // V6.5 高松灯 3★【诗超绊】消耗后台 3 小石头：灯自身 ×(1.35^3)，全队 +9（被动 perm +6）
    s.state.backstage = [
      createCardInstance(CARD_BY_ID.get('token_pebble')!),
      createCardInstance(CARD_BY_ID.get('token_pebble')!),
      createCardInstance(CARD_BY_ID.get('token_pebble')!),
    ];
    const t3 = createCardInstance(CARD_BY_ID.get('sig_tomori_3')!);
    expect(getCardDisplayInfo(s.state, t3).dynamicText).toContain('（当前：×2.46，全队+9）');
    const tomoriSlot = s.state.members.find((m) => m.defId === 'member_tomori')!;
    const otherSlot = s.state.members.find((m) => m.defId === 'member_soyo')!;
    const tomoriBefore = getMemberCurrentScore(tomoriSlot);
    const otherBefore = getMemberCurrentScore(otherSlot);
    s.state.hand = [t3];
    expect(s.playCard(t3.uid).ok).toBe(true);
    expect(s.state.backstage).toHaveLength(0);
    // 消耗 3 颗小石头触发灯 3★ 被动(全队 permBonus +6) + 诗超绊全队 +9，随后灯自身先加后乘 ×1.35^3
    expect(getMemberCurrentScore(otherSlot)).toBe(otherBefore + 6 + 9);
    expect(getMemberCurrentScore(tomoriSlot)).toBe(Math.floor((tomoriBefore + 6 + 9) * Number(Math.pow(1.35, 3).toFixed(4))));

    // 三角初华 3★【哀悼星屑】：保留，投入后台（不销毁白/紫牌）；演奏时手牌保留数 + 后台白紫数 → +0.2 / ×1.10
    s.state.backstage = [
      createCardInstance(CARD_BY_ID.get('token_stardust')!),
      createCardInstance(CARD_BY_ID.get('status_nervous')!, 2),
    ];
    const uika3 = createCardInstance(CARD_BY_ID.get('sig_uika_3')!);
    const retainCard = createCardInstance(CARD_BY_ID.get('blue_lyrics_sticky')!);
    s.state.hand = [uika3, retainCard];
    expect(getCardDisplayInfo(s.state, uika3).dynamicText).toContain('（当前：+0.8/×1.46）');
    expect(s.playCard(uika3.uid).ok).toBe(true);
    expect(s.state.backstage.some((c) => c.uid === uika3.uid)).toBe(true);
    expect(s.state.backstage.filter((c) => c.defId === 'token_stardust')).toHaveLength(1); // 未销毁白牌
    const uikaPerf = s.perform();
    // 1 保留 + 1 星屑 + 2 紧张 = 4 单位（并计入 Doloris 里形态 3 张白紫倍率）
    expect(uikaPerf.steps.some((st) => st.sourceId === uika3.uid && st.deltaBaseMult === 0.8)).toBe(true);
    expect(uikaPerf.steps.some((st) => st.sourceId === uika3.uid && st.indepMult === Number(Math.pow(1.1, 4).toFixed(4)))).toBe(true);
  });

  it('3. 【连击】整合（跨回合完美连奏 3 次 / 盲盒连击预知 2 / 预知 UI 无置底与全量弃牌联动 / 6 敌重平衡）', () => {
    // 3a. 完美连奏：在后台跨回合累计触发 3 次同色【连击】才完成
    const sCombo = new BattleSession({
      enemy: CLEAN_ENEMY,
      members: MYGO_MEMBERS,
      deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
      rng: new MultiStreamRng('V63-COMBO-QUEST'),
    });
    const qCombo = createCardInstance(CARD_BY_ID.get('quest_card_perfect_combo')!);
    sCombo.state.hand = [qCombo];
    expect(sCombo.playCard(qCombo.uid).ok).toBe(true);
    const r1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const r2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    sCombo.state.hand = [r1, r2];
    expect(sCombo.playCard(r1.uid, { memberSlot: 0 }).ok).toBe(true); // #1 连击 (红->红)
    expect(sCombo.playCard(r2.uid, { memberSlot: 0 }).ok).toBe(true); // #2 连击 (红->红)
    expect(sCombo.state.quests.find((q) => q.id === 'quest_perfect_combo')?.progress).toBe(2);
    expect(sCombo.state.quests.find((q) => q.id === 'quest_perfect_combo')?.completed).toBe(false);

    sCombo.perform(); // 跨回合不清空累计！
    expect(qCombo.counter).toBe(2);
    const b1 = createCardInstance(CARD_BY_ID.get('blue_lyrics_sticky')!);
    const b2 = createCardInstance(CARD_BY_ID.get('blue_lyrics_sticky')!);
    sCombo.state.hand = [b1, b2];
    expect(sCombo.playCard(b1.uid).ok).toBe(true); // 首牌不连击
    expect(sCombo.playCard(b2.uid).ok).toBe(true); // 第 3 次【连击】(蓝->蓝) -> 达成任务！
    expect(sCombo.state.quests.find((q) => q.id === 'quest_perfect_combo')?.completed).toBe(true);

    // 3b. 公关删帖：预知 2，弃置黑/紫改为销毁并抽 1 牌，且 UI 不含置底按钮
    const sScry = new BattleSession({
      enemy: CLEAN_ENEMY,
      members: [MEMBER_BY_ID.get('member_ryo')!, ...MYGO_MEMBERS.slice(0, 4)],
      deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
      rng: new MultiStreamRng('V63-SCRY-UI'),
    });
    const pr = createCardInstance(CARD_BY_ID.get('blue_pr_delete_post')!);
    const curse = createCardInstance(CARD_BY_ID.get('curse_high_pitch')!);
    const normal = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const drawAfter = createCardInstance(CARD_BY_ID.get('starter_full_strike')!);
    sScry.state.drawPile = [curse, normal, drawAfter];
    sScry.state.hand = [pr];
    expect(sScry.playCard(pr.uid, undefined, true).ok).toBe(true);
    const view = buildInPlaceChoiceView(sScry.state, null, [], {});
    expect(view.banner?.prompt).not.toContain('置底');
    expect(cycleScryAction('top', false)).toBe('discard');
    expect(cycleScryAction('top', true)).toBe('destroy');
    if (typeof document !== 'undefined') {
      const host = document.createElement('div');
      const stubTip = { show() {}, hide() {} } as unknown as TooltipController;
      renderScryInPlacePanel(host, sScry.state, view.scryChoice!, stubTip, () => {});
      expect(host.querySelector('[data-scry-act="bottom"]')).toBeNull();
    }
    // 传入 discard 给黑牌也会转为销毁并抽 1 牌
    expect(sScry.resolvePendingChoice({ kind: 'scry_deck', actions: { [curse.uid]: 'discard', [normal.uid]: 'top' } }).ok).toBe(true);
    expect(sScry.state.hand.some((c) => c.uid === normal.uid)).toBe(true);
    expect(sScry.state.discardPile.some((c) => c.uid === curse.uid)).toBe(false);

    // 3c. 初音未来 ≥5 牌解锁倍率上限
    const miku = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_act3_miku')!,
      members: MYGO_MEMBERS,
      deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
      rng: new MultiStreamRng('V63-MIKU-5'),
    });
    miku.state.hand = Array.from({ length: 5 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));
    for (let i = 0; i < 5; i += 1) miku.playCard(miku.state.hand[0]!.uid, { memberSlot: 0 });
    miku.state.teamBaseMult = 4.2;
    expect(miku.perform().teamBaseMult).toBeCloseTo(4.2, 2);
  });
});
