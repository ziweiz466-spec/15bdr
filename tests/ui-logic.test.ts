import { describe, expect, it } from 'vitest';
import { ALL_MEMBERS, buildStarterDeck, CARD_BY_ID, ENEMY_BY_ID, PHASE1_MEMBERS } from '../src/content/catalog';
import { getMemberPortraitUrl, renderMemberPortraitHtml } from '../src/ui/battle-art';
import { ReplayRecorder } from '../src/core/replay';
import { MultiStreamRng } from '../src/core/rng';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance, MOMENTUM_STATUS_ID } from '../src/game/battle';
import { getCardDisplayInfo, getProjectedPerformSummary, previewCardBackstageEviction } from '../src/game/card-preview';
import { formatCompactNumber, formatMultiplier } from '../src/ui/num-format';
import { renderUnifiedCardHtml, toReadonlyCardInstance } from '../src/ui/card-renderer';
import { renderMemberCassetteInnerHtml } from '../src/ui/member-card-renderer';
import { summarizeRunDeck } from '../src/ui/run-hud';
import {
  buildInPlaceChoiceView,
  detectPreCommitPicker,
  isInPlacePendingChoice,
  stepConfirmInPlace,
  stepPickInPlaceCard,
} from '../src/ui/in-place-choice';
import {
  captureFourDimSnapshot,
  detectTriggeredVisualEvents,
  evaluateEnemyVisualState,
  evaluateMemberVisualState,
  evaluateRelicVisualState,
} from '../src/ui/four-dim-fx';
import { calcOrbCount, shouldShowcaseCenter } from '../src/ui/card-flight';
import {
  advanceLiveMixForStep,
  calcBackstageIntensityTier,
  calcMemberIntensityTier,
  createInitialLiveMix,
  evaluateLiveJudgement,
  resolveCardHitCue,
  resolveMemberInstrument,
} from '../src/ui/live-rhythm';

describe('Interactive Choices & Dynamic Card Preview (V4.5)', () => {
  it('supports interactive pendingChoice flow for 创可贴 and 走后门', () => {
    const enemy = ENEMY_BY_ID.get('enemy_act1_nyanpasu')!;
    const replay = new ReplayRecorder('INTERACTIVE-V45');
    const session = new BattleSession({
      enemy,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('INTERACTIVE-V45'),
      replay,
    });

    // 1. 歌词便利贴(原创可贴): 交互选择 1 张其他手牌赋予本场「保留」并抽 1 张牌
    const bandaid = createCardInstance(CARD_BY_ID.get('blue_lyrics_sticky')!);
    const fodder = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    session.state.hand = [bandaid, fodder];
    session.state.drawPile = [createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!)];
    expect(session.playCard(bandaid.uid, undefined, true).ok).toBe(true);
    expect(session.state.pendingChoice?.kind).toBe('grant_retain_hand');
    expect(session.swapMembers(0, 1).ok).toBe(false);
    expect(session.resolvePendingChoice({ kind: 'grant_retain_hand', retainHandUid: fodder.uid }).ok).toBe(true);
    expect(session.state.pendingChoice).toBeUndefined();
    expect(fodder.retain).toBe(true);
    expect(session.state.hand).toHaveLength(2);

    // 2. 定格抓拍: interactive choice puts selected hand card to backstage top
    const freezeShot = createCardInstance(CARD_BY_ID.get('npc_tool_freeze_shot')!);
    const targetCard = createCardInstance(CARD_BY_ID.get('yellow_encore_return')!);
    session.state.hand = [freezeShot, targetCard];
    expect(session.playCard(freezeShot.uid, undefined, true).ok).toBe(true);
    expect(session.state.pendingChoice?.kind).toBe('put_hand_backstage');
    expect(session.resolvePendingChoice({ kind: 'put_hand_backstage', putBackstageHandUid: targetCard.uid }).ok).toBe(true);
    expect(session.state.backstage[0]?.uid).toBe(targetCard.uid);
  });

  it('computes dynamic momentum text, 4-slot hard-cap block, overflow preview, and flat score projection', () => {
    const boss = ENEMY_BY_ID.get('enemy_act1_sadaharu')!;
    const session = new BattleSession({
      enemy: boss,
      members: PHASE1_MEMBERS,
      memberLevels: [0, 0, 0, 0, 0],
      initialGold: 20,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('PREVIEW-V45'),
    });

    // Fill 4-slot backstage with 1 momentum + 2 大功率音响 (+0.6 each) + 1 全场打Call (+38 flat)
    const status = createCardInstance(CARD_BY_ID.get(MOMENTUM_STATUS_ID)!, 2);
    pushToBackstage(session.state.backstage, status, 'bottom', session.state.discardPile, 4);
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('yellow_big_amp')!), 'top', session.state.discardPile, 4);
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('yellow_big_amp')!), 'top', session.state.discardPile, 4);
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('yellow_crowd_call')!), 'top', session.state.discardPile, 4);

    const fullPlay = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const prep = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    const light = createCardInstance(CARD_BY_ID.get('starter_backstage_light')!);
    const scream = createCardInstance(CARD_BY_ID.get('red_overdrive_scream')!);
    session.state.hand = [fullPlay, prep, light, scream];

    // 气势 2 层 -> 全力弹奏 +4 显示为 +8 (buff)
    const playInfo = getCardDisplayInfo(session.state, fullPlay);
    expect(playInfo.dynamicText).toContain('+8');
    expect(playInfo.dynamicTokens.some((t) => t.text === '+8' && t.tone === 'buff')).toBe(true);
    expect(playInfo.modifierNotes.some((n) => n.label === '气势加成' && n.detail.includes('+4'))).toBe(true);

    // 后台打光 解放 1
    const lightInfo = getCardDisplayInfo(session.state, light);
    expect(lightInfo.costBadge).toBe('解放1');
    expect(lightInfo.playable).toBe(true);

    // 王炸破音需弃置 2 张手牌
    const screamInfo = getCardDisplayInfo(session.state, scream);
    expect(screamInfo.needsDiscardChoice).toBe(true);
    expect(screamInfo.discardChoiceCount).toBe(2);
    expect(screamInfo.costBadge).toBe('需弃2牌');

    // 默认硬上限：4/4 满格阻挡直接投入
    const prepInfo = getCardDisplayInfo(session.state, prep);
    expect(prepInfo.playable).toBe(false);
    expect(prepInfo.unplayableReason).toContain('后台已满 4/4');
    expect(previewCardBackstageEviction(session.state, prep)).toBeNull();

    // 持有「魔改堆叠机箱」时允许满格入场并预览顶出底部气势
    session.state.relicIds.push('relic_stack_chassis');
    expect(getCardDisplayInfo(session.state, prep).playable).toBe(true);
    const evict = previewCardBackstageEviction(session.state, prep);
    expect(evict?.evicted.defId).toBe(MOMENTUM_STATUS_ID);
    expect(evict?.destroysStatus).toBe(true);

    // 预期演奏得分应包含全场打Call 的 +24、丰川定治 -18 基本分惩罚与两张大功率音响 +1.4：(37 + 24 - 18) * 2.4 = 103
    const proj = getProjectedPerformSummary(session.state);
    expect(proj.sumMembers).toBe(37);
    expect(proj.performFlatBonus).toBe(24);
    expect(proj.enemyPenalty).toBe(18);
    expect(proj.baseMult).toBe(2.4);
    expect(proj.projectedTurnScore).toBe(103);
  });

  it('formats compact numbers and scientific notation per D-018 thresholds', () => {
    expect(formatCompactNumber(0)).toBe('0');
    expect(formatCompactNumber(9999)).toBe('9999');
    expect(formatCompactNumber(10_000)).toBe('10K');
    expect(formatCompactNumber(12_400)).toBe('12.4K');
    expect(formatCompactNumber(999_900)).toBe('999.9K');
    expect(formatCompactNumber(1_420_000)).toBe('1.42e6');
    expect(formatMultiplier(1.5)).toBe('1.50');
    expect(formatMultiplier(12_400)).toBe('12.4K');
    expect(formatMultiplier(2_500_000)).toBe('2.50e6');
  });

  it('builds in-place choice states for pre-cost discard (single/multi) and pendingChoice', () => {
    const enemy = ENEMY_BY_ID.get('enemy_act1_nyanpasu')!;
    const session = new BattleSession({
      enemy,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('INPLACE-UI'),
    });
    const scream = createCardInstance(CARD_BY_ID.get('red_overdrive_scream')!); // 需弃2牌
    const c1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const c2 = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    session.state.hand = [scream, c1, c2];

    const picker = detectPreCommitPicker(session.state, scream, 2)!;
    expect(picker?.mode).toBe('discard');
    const view0 = buildInPlaceChoiceView(session.state, picker, []);
    expect(view0.showBackdrop).toBe(true);
    expect(view0.handChoice?.sourceCardUid).toBe(scream.uid);
    expect(view0.handChoice?.candidateUids.has(scream.uid)).toBe(false);
    expect(view0.handChoice?.candidateUids.size).toBe(2);
    expect(view0.banner?.cancellable).toBe(true);
    expect(view0.banner?.canConfirm).toBe(false);

    expect(stepPickInPlaceCard(c1.uid, picker, undefined, []).action).toBe('toggle');
    expect(stepPickInPlaceCard(c2.uid, picker, undefined, []).action).toBe('toggle');
    const view2 = buildInPlaceChoiceView(session.state, picker, []);
    expect(view2.banner?.canConfirm).toBe(true);
    const confirmOut = stepConfirmInPlace(picker, undefined, []);
    expect(confirmOut).toEqual({
      action: 'commit_play',
      cardUid: scream.uid,
      target: { memberSlot: 2, preCostDiscardUids: [c1.uid, c2.uid] },
    });

    // 定格抓拍 (put_hand_backstage) uses identical pre-commit hand-pick + backdrop + cancellable UX
    const freezeShot = createCardInstance(CARD_BY_ID.get('npc_tool_freeze_shot')!);
    session.state.hand = [freezeShot, c1, c2];
    const bdPicker = detectPreCommitPicker(session.state, freezeShot)!;
    expect(bdPicker?.mode).toBe('put_backstage');
    const bdView = buildInPlaceChoiceView(session.state, bdPicker, []);
    expect(bdView.showBackdrop).toBe(true);
    expect(bdView.handChoice?.sourceCardUid).toBe(freezeShot.uid);
    expect(bdView.banner?.cancellable).toBe(true);
    expect(stepPickInPlaceCard(c1.uid, bdPicker, undefined, [])).toEqual({
      action: 'commit_play',
      cardUid: freezeShot.uid,
      target: { putBackstageHandUid: c1.uid },
    });

    // Engine pendingChoice fallback (e.g. 温柔提醒 after retrieve) also shows backdrop
    expect(session.playCard(freezeShot.uid, undefined, true).ok).toBe(true);
    expect(isInPlacePendingChoice(session.state.pendingChoice)).toBe(true);
    const pendingView = buildInPlaceChoiceView(session.state, null, []);
    expect(pendingView.backstageChoice?.insertHint).toBe('top');
    expect(pendingView.banner?.cancellable).toBe(false);
    expect(stepPickInPlaceCard(c1.uid, null, session.state.pendingChoice, [])).toEqual({
      action: 'resolve_pending',
      input: { kind: 'put_hand_backstage', putBackstageHandUid: c1.uid },
    });

    // 走神 (distracted_discard) 原地多选点选与确认
    session.state.pendingChoice = { kind: 'distracted_discard', stacks: 2, count: 1 };
    session.state.hand = [c1, c2];
    const pickedDistracted: string[] = [];
    expect(isInPlacePendingChoice(session.state.pendingChoice)).toBe(true);
    const dView0 = buildInPlaceChoiceView(session.state, null, pickedDistracted);
    expect(dView0.showBackdrop).toBe(true);
    expect(dView0.banner?.canConfirm).toBe(false);
    expect(dView0.banner?.cancellable).toBe(false);
    expect(stepPickInPlaceCard(c1.uid, null, session.state.pendingChoice, pickedDistracted)).toEqual({ action: 'toggle' });
    expect(pickedDistracted).toEqual([c1.uid]);
    const dView1 = buildInPlaceChoiceView(session.state, null, pickedDistracted);
    expect(dView1.banner?.canConfirm).toBe(true);
    expect(stepConfirmInPlace(null, session.state.pendingChoice, pickedDistracted)).toEqual({
      action: 'resolve_pending',
      input: { kind: 'distracted_discard', discardHandUids: [c1.uid] },
    });
  });

  it('evaluates four-dimensional ready states and detects triggered activation events', () => {
    const crowd = ENEMY_BY_ID.get('enemy_act1_nyanpasu')!;
    const session = new BattleSession({
      enemy: crowd,
      members: PHASE1_MEMBERS,
      memberLevels: [1, 1, 1, 1, 1],
      relicIds: ['relic_glowstick', 'relic_overclock_amp', 'relic_mask_shard'],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('FOUR-DIM-FX'),
    });

    // 1. Enemy slow_start active on turn 1-2, dormant on turn 3
    expect(evaluateEnemyVisualState(session.state).traitActive).toBe(true);
    session.state.turn = 3;
    expect(evaluateEnemyVisualState(session.state).traitActive).toBe(false);

    // 2. Relics ready before trigger -> spent after playing yellow + x1.5 red card
    expect(evaluateRelicVisualState(session.state, 'relic_glowstick')).toBe('ready');
    expect(evaluateRelicVisualState(session.state, 'relic_overclock_amp')).toBe('ready');
    expect(evaluateRelicVisualState(session.state, 'relic_mask_shard')).toBe('idle');

    const headbang = createCardInstance(CARD_BY_ID.get('red_headbang')!); // ×1.5 -> overclock upgrades to ×2
    const fullPlay = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const yellowLight = createCardInstance(CARD_BY_ID.get('starter_backstage_light')!);
    const prep = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    session.state.hand = [fullPlay, headbang, yellowLight, prep];

    // Anon in center (slot 2) & Tomori with retain card (headbang) should glow ready
    const anon = session.state.members.find((m) => m.defId === 'member_anon')!;
    const tomori = session.state.members.find((m) => m.defId === 'member_tomori')!;
    expect(evaluateMemberVisualState(session.state, tomori).readyGlow).toBe(true);
    if (anon.slotIndex === 2) expect(evaluateMemberVisualState(session.state, anon).readyGlow).toBe(true);

    // Capture before -> play headbang on slot 0 -> detect overclock_amp & member delta with multed=true
    const snap1 = captureFourDimSnapshot(session.state);
    expect(session.playCard(headbang.uid, { memberSlot: 0 }).ok).toBe(true);
    const ev1 = detectTriggeredVisualEvents(snap1, session.state, headbang);
    expect(ev1.triggeredRelicIds).toContain('relic_overclock_amp');
    expect(ev1.memberDeltas).toEqual([
      { defId: session.state.members[0]!.defId, delta: session.state.members[0]!.tempBonus, multed: true },
    ]);

    // Put prep backstage -> play yellowLight -> detect relic_glowstick trigger
    expect(session.playCard(prep.uid, { memberSlot: 0 }).ok).toBe(true);
    const snap2 = captureFourDimSnapshot(session.state);
    expect(session.playCard(yellowLight.uid).ok).toBe(true);
    const ev2 = detectTriggeredVisualEvents(snap2, session.state, yellowLight);
    expect(ev2.triggeredRelicIds).toContain('relic_glowstick');
    expect(evaluateRelicVisualState(session.state, 'relic_glowstick')).toBe('spent');

    // Differentiated showcase: common targeted red card skips center showcase; rare/multiply/non-targeted uses center showcase
    expect(shouldShowcaseCenter(fullPlay, 0)).toBe(false);
    expect(shouldShowcaseCenter(headbang, 0)).toBe(true);
    expect(shouldShowcaseCenter(prep)).toBe(true);
    expect(shouldShowcaseCenter(yellowLight)).toBe(true);

    // Orb counts scale with score/multiplier and clamp cleanly
    expect(calcOrbCount(4, false)).toBe(3);
    expect(calcOrbCount(18, false)).toBe(6);
    expect(calcOrbCount(35, false)).toBe(10);
    expect(calcOrbCount(65, false)).toBe(14);
    expect(calcOrbCount(250, false)).toBe(18);
    expect(calcOrbCount(1.5, true)).toBe(6);
  });

  it('computes P2-3c live rhythm tiers, 6-track mix progression, card hit cues, and judgement ranks', () => {
    // 1. Three-tier member & backstage intensity mapping
    expect(calcMemberIntensityTier(8)).toBe(1);
    expect(calcMemberIntensityTier(15)).toBe(2);
    expect(calcMemberIntensityTier(34)).toBe(2);
    expect(calcMemberIntensityTier(35)).toBe(3);
    expect(calcBackstageIntensityTier(1.2, 0)).toBe(1);
    expect(calcBackstageIntensityTier(1.5, 0)).toBe(2);
    expect(calcBackstageIntensityTier(2.4, 0)).toBe(3);

    // 2. Instrument mapping for MyGO members & fallback for future bands
    expect(resolveMemberInstrument('member_soyo', 0)).toBe('bass');
    expect(resolveMemberInstrument('member_taki', 1)).toBe('drums');
    expect(resolveMemberInstrument('member_tomori', 2)).toBe('vocal');
    expect(resolveMemberInstrument('member_anon', 3)).toBe('rhythm_guitar');
    expect(resolveMemberInstrument('member_rana', 4)).toBe('lead_guitar');
    expect(resolveMemberInstrument('member_future_guest', 2)).toBe('vocal');

    // 3. 6-track mix progression across 1->5 members + backstage synth
    const session = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_act1_nyanpasu')!,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('LIVE-MIX-P23C'),
    });
    let mix = createInitialLiveMix(session.state);
    expect(mix.tracks).toHaveLength(6);
    expect(mix.activeCount).toBe(0);

    const step1 = advanceLiveMixForStep(
      mix,
      { block: 'members', sourceId: 'member_tomori', sourceName: '高松灯', deltaScore: 10, note: '' },
      1.0,
      0,
    );
    mix = step1.next;
    expect(step1.cutInTrack).toBe('vocal');
    expect(step1.cutInTier).toBe(1);
    expect(mix.activeCount).toBe(1);

    const step2 = advanceLiveMixForStep(
      mix,
      { block: 'members', sourceId: 'member_rana', sourceName: '要乐奈', deltaScore: 42, note: '' },
      1.0,
      0,
    );
    mix = step2.next;
    expect(step2.cutInTrack).toBe('lead_guitar');
    expect(step2.cutInTier).toBe(3);
    expect(mix.peakTier).toBe(3);

    const step3 = advanceLiveMixForStep(
      mix,
      { block: 'backstage', sourceId: 'bs-1', sourceName: '灯光拉满', indepMult: 1.5, note: '' },
      2.4,
      0,
    );
    mix = step3.next;
    expect(step3.cutInTrack).toBe('backstage_synth');
    expect(step3.cutInTier).toBe(3);
    expect(mix.backstageActive).toBe(true);
    expect(mix.activeCount).toBe(3);

    // 4. Card hit cues (no meaningless combo counter)
    const fullPlay = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const headbang = createCardInstance(CARD_BY_ID.get('red_headbang')!);
    const prep = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    const light = createCardInstance(CARD_BY_ID.get('starter_backstage_light')!);
    const encore = createCardInstance(CARD_BY_ID.get('yellow_encore_return')!);
    expect(resolveCardHitCue(fullPlay).label).toBe('HIT!');
    expect(resolveCardHitCue(headbang).label).toBe('CRITICAL!');
    expect(resolveCardHitCue(prep).label).toBe('SYNC!');
    expect(resolveCardHitCue(light).label).toBe('BOOST!');
    expect(resolveCardHitCue(encore).label).toBe('MAX!!');

    // 5. Final live judgement ranks by turnScore / targetScore & victory finisher
    expect(evaluateLiveJudgement(45, 280, false).rank).toBe('GOOD');
    expect(evaluateLiveJudgement(90, 280, false).rank).toBe('GREAT');
    expect(evaluateLiveJudgement(150, 280, false).rank).toBe('PERFECT!');
    expect(evaluateLiveJudgement(120, 280, true).rank).toBe('PERFECT!');
    expect(evaluateLiveJudgement(160, 280, true).rank).toBe('ALL PERFECT!!');
    expect(evaluateLiveJudgement(300, 280, true).rank).toBe('ALL PERFECT!!');
  });

  it('renders unified 5-element card HTML for battle instances, run instances, and deck summaries', () => {
    const enemy = ENEMY_BY_ID.get('enemy_act1_nyanpasu')!;
    const session = new BattleSession({
      enemy,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('CARD-RENDER-P23D'),
    });
    pushToBackstage(
      session.state.backstage,
      createCardInstance(CARD_BY_ID.get(MOMENTUM_STATUS_ID)!, 2),
      'top',
      session.state.discardPile,
      session.state.backstageCapacity,
    );

    const playCard = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    playCard.retain = true;
    const battleCardHtml = renderUnifiedCardHtml(playCard, {
      variant: 'display',
      battleState: session.state,
      badgeCount: 3,
      attrs: { 'data-uid': playCard.uid },
    });
    expect(battleCardHtml).toContain('play-card c-red is-display-card');
    expect(battleCardHtml).toContain('data-rarity="starter"');
    expect(battleCardHtml).toContain('pc-left-spine');
    expect(battleCardHtml).toContain('pc-sticker-ribbon');
    expect(battleCardHtml).toContain('lowpoly-art');
    expect(battleCardHtml).toContain('pc-band');
    expect(battleCardHtml).toContain('×3');
    expect(battleCardHtml).toContain('<strong class="kw-ref is-granted">保留</strong>');
    expect(battleCardHtml).toContain('+8');

    // Member cassette card rendering verification
    const ssrMemberHtml = renderMemberCassetteInnerHtml({
      memberDefId: 'member_tomori',
      name: '高松灯',
      rarity: 'SSR',
      star: 3,
      score: 12,
      baseScore: 9,
    });
    expect(ssrMemberHtml).toContain('mc-acrylic-shell');
    expect(ssrMemberHtml).toContain('mc-left-spine');
    expect(ssrMemberHtml).toContain('mc-star-box is-lit is-holo');
    expect(ssrMemberHtml).toContain('data-member-score="member_tomori"');
    expect(ssrMemberHtml).toContain('ac-poster-name');
    expect(ssrMemberHtml).toContain('ac-score is-buffed');

    const npcMemberHtml = renderMemberCassetteInnerHtml({
      memberDefId: 'npc_no_pick_bass',
      name: '忘带拨片的贝斯路人',
      rarity: 'N',
      star: 1,
      score: 6,
      baseScore: 6,
    });
    expect(npcMemberHtml).toContain('mc-npc-chip');
    expect(npcMemberHtml).not.toContain('mc-star-box');

    const aveMemberHtml = renderMemberCassetteInnerHtml({
      memberDefId: 'member_sakiko',
      name: '丰川祥子',
      rarity: 'SSR',
      star: 2,
      score: 8,
      baseScore: 8,
      flipBadgeHtml: '<span class="ac-mask-alias">🎭 Oblivionis</span>',
    });
    expect(aveMemberHtml).toContain('ac-mask-alias');

    // RunCardInstance should list every card individually in items without collapsing
    const runSummary = summarizeRunDeck([
      { uid: 'rc_1', defId: 'starter_full_play', origin: 'starter' },
      { uid: 'rc_2', defId: 'starter_full_play', origin: 'starter' },
      { uid: 'rc_3', defId: 'starter_full_play', origin: 'reward', permRetain: true },
    ]);
    expect(runSummary.total).toBe(3);
    expect(runSummary.items).toHaveLength(3);
    expect(runSummary.items.map((it) => it.sample.uid)).toEqual(['rc_1', 'rc_2', 'rc_3']);
    expect(toReadonlyCardInstance({ uid: 'rc_3', defId: 'starter_full_play', permRetain: true })?.retain).toBe(true);
  });

  it('resolves portrait URLs for all 25 core band members and falls back to SVG for NPCs', () => {
    const coreMembers = ALL_MEMBERS.filter((m) => m.rarity !== 'N');
    const npcMembers = ALL_MEMBERS.filter((m) => m.rarity === 'N');
    expect(coreMembers).toHaveLength(25);
    expect(npcMembers).toHaveLength(6);

    const seenUrls = new Set<string>();
    for (const m of coreMembers) {
      const url = getMemberPortraitUrl(m.id);
      expect(url, `missing portrait for ${m.id}`).toBeTruthy();
      expect(decodeURIComponent(url!)).toMatch(/^\/assets\/portraits\/.+\.webp$/);
      expect(seenUrls.has(url!)).toBe(false);
      seenUrls.add(url!);
      const html = renderMemberPortraitHtml(m.id, m.name);
      expect(html).toContain('<img');
      expect(html).toContain(url!);
    }

    for (const npc of npcMembers) {
      const npcUrl = getMemberPortraitUrl(npc.id);
      expect(npcUrl, `missing portrait for ${npc.id}`).toBeTruthy();
      expect(decodeURIComponent(npcUrl!)).toMatch(/^\/npc_.+\.png$/);
      expect(renderMemberPortraitHtml(npc.id, npc.name)).toContain('<img');
    }
  });
});
