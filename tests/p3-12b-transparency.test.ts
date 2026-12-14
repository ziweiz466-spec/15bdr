/**
 * P3-12b 战斗信息透明化与效果勘测打磨单元测试：
 * 1. 弗洛洛奇偶回合、星神阿哈翻倍/归零色、王境泽、知更鸟、五条悟动态修正实时计算与卡面颜色徽章直显；
 * 2. 阿哈文案消歧与 perform_flat_score 翻倍/归零对齐；
 * 3. 战斗 HUD 常驻展示特殊挑战事件限制条件、手牌/出牌上限与静默资源/惩罚胶囊；
 * 4. 四维反馈断点（立希 5 牌/8 牌、律、海铃、翻面、D-7 遗物）与敌方 lastTraitLog 完备性。
 */
import { describe, expect, it } from 'vitest';
import { buildStarterDeck, CARD_BY_ID, ENEMY_BY_ID, MEMBER_BY_ID, PHASE1_MEMBERS } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { pushToBackstage } from '../src/game/backstage';
import { getCardDisplayInfo, getProjectedPerformSummary } from '../src/game/card-preview';
import { renderHandLimitsHtml, renderStageRulePillsHtml } from '../src/ui/battle-hud-rules';
import { renderUnifiedCardHtml } from '../src/ui/card-renderer';
import { captureFourDimSnapshot, detectTriggeredVisualEvents, evaluateMemberVisualState } from '../src/ui/four-dim-fx';

function makeSession(enemyId: string, opts?: { specialAffix?: 'record_shop_duel' | 'black_fest_encore' | 'street_speedrun'; relicIds?: string[]; members?: typeof PHASE1_MEMBERS; initialNervousStacks?: number }) {
  return new BattleSession({
    enemy: ENEMY_BY_ID.get(enemyId)!,
    members: opts?.members ?? PHASE1_MEMBERS,
    memberLevels: [1, 1, 1, 1, 1],
    deck: buildStarterDeck(),
    relicIds: opts?.relicIds,
    specialAffix: opts?.specialAffix,
    initialNervousStacks: opts?.initialNervousStacks,
    initialGold: 30,
    rng: new MultiStreamRng(`P3-12B-${enemyId}`),
  });
}

describe('P3-12b: enemy dynamic card modifiers, HUD affix pills & silent feedback fixes', () => {
  it('reflects Phrolova odd/even turn halving on hand card values, badges and HTML', () => {
    const s = makeSession('enemy_act1_phrolova');
    const redPlay = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const redStrike = createCardInstance(CARD_BY_ID.get('starter_full_strike')!);
    const yellowLight = createCardInstance(CARD_BY_ID.get('starter_backstage_light')!);
    const yellowMax = createCardInstance(CARD_BY_ID.get('yellow_max_lights')!);
    s.state.hand = [redPlay, redStrike, yellowLight, yellowMax];

    const phroDef = ENEMY_BY_ID.get('enemy_act1_phrolova')!;
    expect(phroDef.traitText).toContain('红牌提供的能力值减半');
    expect(phroDef.traitText).toContain('黄牌提供的倍率减半');

    // Turn 1 (奇回合)：红牌能力值减半 +4 -> +2，×1.2 -> ×1.1（不再显示冗余数值徽章，保留变色数字与 Tooltip 说明）
    const rPlayInfo = getCardDisplayInfo(s.state, redPlay);
    expect(rPlayInfo.dynamicTokens.some((t) => t.text === '+2' && t.tone === 'nerf')).toBe(true);
    expect(rPlayInfo.enemyBadge).toBeUndefined();
    expect(rPlayInfo.modifierNotes.some((n) => n.detail.includes('红牌提供的能力值'))).toBe(true);
    expect(getCardDisplayInfo(s.state, redStrike).dynamicTokens.some((t) => t.text === '×1.1' && t.tone === 'nerf')).toBe(true);
    expect(getCardDisplayInfo(s.state, yellowLight).enemyBadge).toBeUndefined();

    const html1 = renderUnifiedCardHtml(redPlay, { variant: 'hand', battleState: s.state });
    expect(html1).not.toContain('data-testid="card-enemy-badge"');
    expect(html1).toContain('<span class="dyn-num is-nerf">+2</span>');

    // Turn 2 (偶回合)：红牌恢复 +4，黄牌倍率减半 +0.2 -> +0.1、×1.35 -> ×1.175
    s.perform();
    s.state.hand = [redPlay, yellowLight, yellowMax];
    expect(getCardDisplayInfo(s.state, redPlay).dynamicTokens.some((t) => t.text === '+4' && !t.tone)).toBe(true);
    const yLightInfo = getCardDisplayInfo(s.state, yellowLight);
    expect(yLightInfo.dynamicTokens.some((t) => t.text === '+0.1' && t.tone === 'nerf')).toBe(true);
    expect(yLightInfo.enemyBadge).toBeUndefined();
    expect(yLightInfo.modifierNotes.some((n) => n.detail.includes('黄牌提供的演奏倍率减半'))).toBe(true);
    expect(getCardDisplayInfo(s.state, yellowMax).dynamicTokens.some((t) => t.text === '×1.175' && t.tone === 'nerf')).toBe(true);
  });

  it('clarifies Aha wording, drops redundant card badges while keeping dynamic numbers, and scales flat perform score', () => {
    const ahaDef = ENEMY_BY_ID.get('enemy_act3_aha')!;
    expect(ahaDef.traitText).toContain('红/黄/蓝');
    expect(ahaDef.traitText).toContain('提供的能力值、基本分与倍率翻倍');
    expect(ahaDef.traitText).toContain('不影响抽牌、生成与代价');

    const s = makeSession('enemy_act3_aha');
    expect(s.state.enemyState?.lastTraitLog).toContain('分/倍×2');
    s.state.enemyState!.ahaDoubleColor = 'yellow';
    s.state.enemyState!.ahaZeroColor = 'blue';

    const crowdCall = createCardInstance(CARD_BY_ID.get('yellow_crowd_call')!); // +24 perform_flat_score
    const takiSig = createCardInstance(CARD_BY_ID.get('sig_taki_1')!); // 蓝：抽 2；立希左侧 +3
    const unplug = createCardInstance(CARD_BY_ID.get('blue_unplug')!); // 蓝：纯解放抽牌
    s.state.hand = [crowdCall, takiSig, unplug];

    const ccInfo = getCardDisplayInfo(s.state, crowdCall);
    expect(ccInfo.dynamicTokens.some((t) => t.text === '+48' && t.tone === 'buff')).toBe(true);
    expect(ccInfo.enemyBadge).toBeUndefined();
    expect(ccInfo.modifierNotes.some((n) => n.detail.includes('提供的能力值、基本分与倍率 ×2（不影响抽牌、生成与代价）'))).toBe(true);

    const takiInfo = getCardDisplayInfo(s.state, takiSig);
    expect(takiInfo.dynamicText).toContain('抽 2 张牌');
    expect(takiInfo.dynamicTokens.some((t) => t.text === '+0' && t.tone === 'nerf')).toBe(true);
    expect(takiInfo.enemyBadge).toBeUndefined();
    expect(takiInfo.modifierNotes.some((n) => n.detail.includes('不影响抽牌、生成与代价'))).toBe(true);

    const unplugInfo = getCardDisplayInfo(s.state, unplug);
    expect(unplugInfo.enemyBadge).toBeUndefined();

    // 验证 perform_flat_score 在阿哈黄×2下实际演奏分也同步翻倍为 +48
    pushToBackstage(s.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', s.state.discardPile, 6);
    expect(s.playCard(crowdCall.uid).ok).toBe(true);
    expect(getProjectedPerformSummary(s.state).performFlatBonus).toBe(48);
    const perf = s.perform();
    expect(perf.performFlatBonus).toBe(48);

    // 阿哈黄×0时 perform_flat_score 归 0
    const s2 = makeSession('enemy_act3_aha');
    s2.state.enemyState!.ahaDoubleColor = 'red';
    s2.state.enemyState!.ahaZeroColor = 'yellow';
    const cc2 = createCardInstance(CARD_BY_ID.get('yellow_crowd_call')!);
    pushToBackstage(s2.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', s2.state.discardPile, 6);
    s2.state.hand = [cc2];
    expect(getCardDisplayInfo(s2.state, cc2).dynamicTokens.some((t) => t.text === '+0' && t.tone === 'nerf')).toBe(true);
    expect(s2.playCard(cc2.uid).ok).toBe(true);
    expect(s2.perform().performFlatBonus).toBe(0);
  });

  it('updates Wangjingze/Robin/Gojo dynamic card numbers and behavioral warning badges', () => {
    const wjz = makeSession('enemy_act2_wangjingze');
    const bluePrep = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    wjz.state.hand = [bluePrep];
    wjz.playCard(bluePrep.uid, { memberSlot: 0 });
    wjz.perform(); // 进入偶数回合：禁打红牌，且上回合蓝牌赋予本回合全队基础倍率 +0.15
    const redPlay = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    expect(getCardDisplayInfo(wjz.state, redPlay).enemyBadge?.text).toBe('偶回合 禁红');
    expect(wjz.state.enemyState?.currentTurnBaseMultBonus).toBeCloseTo(0.15, 4);

    const dingzhen = makeSession('enemy_act1_dingzhen');
    const yLightDz = createCardInstance(CARD_BY_ID.get('starter_backstage_light')!);
    dingzhen.state.hand = [yLightDz];
    expect(getCardDisplayInfo(dingzhen.state, yLightDz).enemyBadge).toEqual({ text: '首黄生僵直', tone: 'warn', colorTag: 'yellow' });

    const robin = makeSession('enemy_act2_robin');
    const yLight = createCardInstance(CARD_BY_ID.get('starter_backstage_light')!);
    robin.state.hand = [yLight];
    const robinInfo = getCardDisplayInfo(robin.state, yLight);
    expect(robinInfo.dynamicTokens.some((t) => t.text === '+0.14' && t.tone === 'nerf')).toBe(true);
    expect(robinInfo.enemyBadge).toBeUndefined();

    const gojo = makeSession('enemy_act3_gojo');
    const gPlay = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    gojo.state.hand = [gPlay];
    expect(getCardDisplayInfo(gojo.state, gPlay).dynamicTokens.some((t) => t.text === '+0' && t.tone === 'nerf')).toBe(true);
    expect(getCardDisplayInfo(gojo.state, gPlay).enemyBadge).toBeUndefined();
    gojo.state.turnCounters.actualCardsPlayed = 2;
    expect(getCardDisplayInfo(gojo.state, gPlay).dynamicTokens.some((t) => t.text === '+4' && !t.tone)).toBe(true);
    expect(getCardDisplayInfo(gojo.state, gPlay).enemyBadge).toBeUndefined();
  });

  it('renders hand/play limits near LIVE bar (not in top-left relic bar) and keeps affix/penalty pills in top HUD', () => {
    const duel = makeSession('enemy_act1_nyanpasu', { specialAffix: 'record_shop_duel' });
    duel.state.battleCounters.nextTurnDrawBonus = -1;
    duel.state.battleCounters.postBattleBonusGold = 6;
    duel.state.turnCursePenalty = 12;
    const duelHud = renderStageRulePillsHtml(duel.state);
    expect(duelHud).toContain('data-testid="hud-special-affix"');
    expect(duelHud).toContain('秘密擂台 · 上限8 · 首红+6待触发');
    expect(duelHud).not.toContain('data-testid="hud-hand-limit"');
    expect(duelHud).not.toContain('data-testid="hud-play-cap"');
    expect(duelHud).toContain('data-testid="hud-next-draw"');
    expect(duelHud).toContain('data-testid="hud-bonus-gold"');
    expect(duelHud).toContain('data-testid="hud-curse-penalty"');

    const duelLimits = renderHandLimitsHtml(duel.state);
    expect(duelLimits).toContain('data-testid="hud-hand-limit"');
    expect(duelLimits).toContain('✋ 手牌 ');
    expect(duelLimits).toContain('/8');

    const speedrun = makeSession('enemy_act1_nyanpasu', { specialAffix: 'street_speedrun' });
    expect(renderStageRulePillsHtml(speedrun.state)).toContain('速通悬赏 · 限1/3回 超时脱战');

    const malenia = makeSession('enemy_act3_malenia');
    expect(renderStageRulePillsHtml(malenia.state)).not.toContain('data-testid="hud-play-cap"');
    const softDecayRelic = makeSession('enemy_act1_nyanpasu', { relicIds: ['relic_velvet_choker'] });
    expect(renderStageRulePillsHtml(softDecayRelic.state)).not.toContain('data-testid="hud-play-cap"');
    expect(renderHandLimitsHtml(softDecayRelic.state)).not.toContain('data-testid="hud-play-cap"');
  });

  it('fixes Taki 5/8-card four-dim detection, covers Ave/D-7 triggers, and sets event nervous originNote', () => {
    const s = makeSession('enemy_act1_sadaharu', {
      relicIds: ['relic_dual_mixer', 'relic_cyber_muyu'],
      initialNervousStacks: 2,
    });
    expect(s.state.enemyState?.lastTraitLog).toContain('家族施压');
    const nervous = s.state.backstage.find((c) => c.defId === 'status_nervous');
    expect(nervous?.originNote).toContain('事件惩罚');

    // Taki 在 4 牌时提示“下张抽1”，第 5 牌时触发高亮（不再是旧版 3 牌）
    const taki = s.state.members.find((m) => m.defId === 'member_taki')!;
    s.state.turnCounters.cardsPlayed = 3;
    expect(evaluateMemberVisualState(s.state, taki).readyGlow).toBe(false);
    s.state.turnCounters.cardsPlayed = 4;
    expect(evaluateMemberVisualState(s.state, taki).hint).toBe('下张抽1');

    const snap = captureFourDimSnapshot(s.state);
    s.state.turnCounters.cardsPlayed = 5;
    s.state.turnCounters.dualMixerTriggers = 1;
    s.state.battleCounters.extraFlags = { exhaustedCount: 1 };
    const ev = detectTriggeredVisualEvents(snap, s.state, null);
    expect(ev.triggeredMemberIds).toContain('member_taki');
    expect(ev.triggeredRelicIds).toContain('relic_dual_mixer');
    expect(ev.triggeredRelicIds).toContain('relic_cyber_muyu');

    // Ave Mujica 成员翻面触发高亮
    const aveMembers = [
      MEMBER_BY_ID.get('member_sakiko')!,
      MEMBER_BY_ID.get('member_mutsumi')!,
      MEMBER_BY_ID.get('member_uika')!,
      MEMBER_BY_ID.get('member_umiri')!,
      MEMBER_BY_ID.get('member_nyamu')!,
    ];
    const sAve = makeSession('enemy_act1_nyanpasu', { members: aveMembers });
    const snapAve = captureFourDimSnapshot(sAve.state);
    sAve.state.members[0]!.flipped = true;
    expect(detectTriggeredVisualEvents(snapAve, sAve.state, null).triggeredMemberIds).toContain('member_sakiko');
  });
});
