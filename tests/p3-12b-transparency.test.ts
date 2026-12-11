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
import { renderStageRulePillsHtml } from '../src/ui/battle-hud-rules';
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

    // Turn 1 (奇回合)：红牌数值减半 +5 -> +2，×1.5 -> ×1.25
    const rPlayInfo = getCardDisplayInfo(s.state, redPlay);
    expect(rPlayInfo.dynamicTokens.some((t) => t.text === '+2' && t.tone === 'nerf')).toBe(true);
    expect(rPlayInfo.enemyBadge).toEqual({ text: '奇回合 数值½', tone: 'nerf', colorTag: 'red' });
    expect(getCardDisplayInfo(s.state, redStrike).dynamicTokens.some((t) => t.text === '×1.25' && t.tone === 'nerf')).toBe(true);
    expect(getCardDisplayInfo(s.state, yellowLight).enemyBadge).toBeUndefined();

    const html1 = renderUnifiedCardHtml(redPlay, { variant: 'hand', battleState: s.state });
    expect(html1).toContain('has-enemy-nerf');
    expect(html1).toContain('data-testid="card-enemy-badge"');
    expect(html1).toContain('<span class="dyn-num is-nerf">+2</span>');

    // Turn 2 (偶回合)：红牌恢复 +5，黄牌倍率减半 +0.4 -> +0.2、×1.25 -> ×1.125
    s.perform();
    s.state.hand = [redPlay, yellowLight, yellowMax];
    expect(getCardDisplayInfo(s.state, redPlay).dynamicTokens.some((t) => t.text === '+5' && !t.tone)).toBe(true);
    const yLightInfo = getCardDisplayInfo(s.state, yellowLight);
    expect(yLightInfo.dynamicTokens.some((t) => t.text === '+0.2' && t.tone === 'nerf')).toBe(true);
    expect(yLightInfo.enemyBadge).toEqual({ text: '偶回合 倍率½', tone: 'nerf', colorTag: 'yellow' });
    expect(getCardDisplayInfo(s.state, yellowMax).dynamicTokens.some((t) => t.text === '×1.125' && t.tone === 'nerf')).toBe(true);
  });

  it('clarifies Aha wording, shows double/zero badges & values on hand cards, and scales flat perform score', () => {
    const ahaDef = ENEMY_BY_ID.get('enemy_act3_aha')!;
    expect(ahaDef.traitText).toContain('红/黄/蓝');
    expect(ahaDef.traitText).toContain('不含抽牌');

    const s = makeSession('enemy_act3_aha');
    expect(s.state.enemyState?.lastTraitLog).toContain('数值×2');
    s.state.enemyState!.ahaDoubleColor = 'yellow';
    s.state.enemyState!.ahaZeroColor = 'blue';

    const crowdCall = createCardInstance(CARD_BY_ID.get('yellow_crowd_call')!); // +38 perform_flat_score
    const takiSig = createCardInstance(CARD_BY_ID.get('sig_taki_1')!); // 蓝：抽 2；立希左侧 +3
    const unplug = createCardInstance(CARD_BY_ID.get('blue_unplug')!); // 蓝：纯解放抽牌
    s.state.hand = [crowdCall, takiSig, unplug];

    const ccInfo = getCardDisplayInfo(s.state, crowdCall);
    expect(ccInfo.dynamicTokens.some((t) => t.text === '+76' && t.tone === 'buff')).toBe(true);
    expect(ccInfo.enemyBadge).toEqual({ text: '黄 数值×2', tone: 'buff', colorTag: 'yellow' });

    const takiInfo = getCardDisplayInfo(s.state, takiSig);
    expect(takiInfo.dynamicText).toContain('抽 2 张牌');
    expect(takiInfo.dynamicTokens.some((t) => t.text === '+0' && t.tone === 'nerf')).toBe(true);
    expect(takiInfo.enemyBadge).toEqual({ text: '蓝 数值×0', tone: 'ban', colorTag: 'blue' });

    const unplugInfo = getCardDisplayInfo(s.state, unplug);
    expect(unplugInfo.enemyBadge).toEqual({ text: '蓝×0 调度照常', tone: 'warn', colorTag: 'blue' });

    // 验证 perform_flat_score 在阿哈黄×2下实际演奏分也同步翻倍为 +76
    pushToBackstage(s.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', s.state.discardPile, 6);
    expect(s.playCard(crowdCall.uid).ok).toBe(true);
    expect(getProjectedPerformSummary(s.state).performFlatBonus).toBe(76);
    const perf = s.perform();
    expect(perf.performFlatBonus).toBe(76);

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

  it('reflects Wangjingze, Robin and Gojo card modifiers in hand card display info', () => {
    const wjz = makeSession('enemy_act2_wangjingze');
    wjz.state.enemyState!.currentTurnRedBonus = 3;
    const redPlay = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    wjz.state.hand = [redPlay];
    const wjzInfo = getCardDisplayInfo(wjz.state, redPlay);
    expect(wjzInfo.dynamicTokens.some((t) => t.text === '+8' && t.tone === 'buff')).toBe(true);
    expect(wjzInfo.enemyBadge).toEqual({ text: '真香红 +3', tone: 'buff', colorTag: 'red' });

    const robin = makeSession('enemy_act2_robin');
    const yLight = createCardInstance(CARD_BY_ID.get('starter_backstage_light')!);
    robin.state.hand = [yLight];
    const robinInfo = getCardDisplayInfo(robin.state, yLight);
    expect(robinInfo.dynamicTokens.some((t) => t.text === '+0.28' && t.tone === 'nerf')).toBe(true);
    expect(robinInfo.enemyBadge?.text).toBe('倍率 -30%');

    const gojo = makeSession('enemy_act3_gojo');
    const gPlay = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    gojo.state.hand = [gPlay];
    expect(getCardDisplayInfo(gojo.state, gPlay).dynamicTokens.some((t) => t.text === '+0' && t.tone === 'nerf')).toBe(true);
    expect(getCardDisplayInfo(gojo.state, gPlay).enemyBadge?.text).toBe('无下限 1/2 归0');
    gojo.state.turnCounters.actualCardsPlayed = 2;
    expect(getCardDisplayInfo(gojo.state, gPlay).dynamicTokens.some((t) => t.text === '+5' && !t.tone)).toBe(true);
    expect(getCardDisplayInfo(gojo.state, gPlay).enemyBadge).toBeUndefined();
  });

  it('renders persistent HUD pills for special battle affixes, hand/play limits and silent penalties', () => {
    const duel = makeSession('enemy_act1_nyanpasu', { specialAffix: 'record_shop_duel' });
    duel.state.battleCounters.nextTurnDrawBonus = -1;
    duel.state.battleCounters.postBattleBonusGold = 6;
    duel.state.turnCursePenalty = 12;
    const duelHud = renderStageRulePillsHtml(duel.state);
    expect(duelHud).toContain('data-testid="hud-special-affix"');
    expect(duelHud).toContain('秘密擂台 · 上限8 · 首红+6待触发');
    expect(duelHud).toContain('data-testid="hud-hand-limit"');
    expect(duelHud).toContain('data-testid="hud-next-draw"');
    expect(duelHud).toContain('data-testid="hud-bonus-gold"');
    expect(duelHud).toContain('data-testid="hud-curse-penalty"');

    const speedrun = makeSession('enemy_act1_nyanpasu', { specialAffix: 'street_speedrun' });
    expect(renderStageRulePillsHtml(speedrun.state)).toContain('速通悬赏 · 限1/3回 超时脱战');

    const malenia = makeSession('enemy_act3_malenia');
    expect(renderStageRulePillsHtml(malenia.state)).toContain('data-testid="hud-play-cap"');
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
