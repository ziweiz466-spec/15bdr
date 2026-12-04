import { describe, expect, it } from 'vitest';
import { buildStarterDeck, CARD_BY_ID, ENEMY_BY_ID, PHASE1_MEMBERS } from '../src/content/catalog';
import { ReplayRecorder } from '../src/core/replay';
import { MultiStreamRng } from '../src/core/rng';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance, MOMENTUM_STATUS_ID } from '../src/game/battle';
import { getCardDisplayInfo, getProjectedPerformSummary, previewCardBackstageEviction } from '../src/game/card-preview';

describe('Interactive Choices & Dynamic Card Preview', () => {
  it('supports interactive pendingChoice flow for 温柔的微笑, 即兴编排, and 暗度陈仓', () => {
    const enemy = ENEMY_BY_ID.get('enemy_cold_crowd')!;
    const replay = new ReplayRecorder('INTERACTIVE-TEST');
    const session = new BattleSession({
      enemy,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('INTERACTIVE-TEST'),
      replay,
    });

    // 1. 温柔的微笑: discard 1 upfront, then pick from top 3 scry
    const smile = createCardInstance(CARD_BY_ID.get('mygo_soyo_smile')!);
    const fodder = createCardInstance(CARD_BY_ID.get('starter_pluck')!);
    session.state.hand = [smile, fodder];
    expect(session.playCard(smile.uid, { discardHandUid: fodder.uid }, true).ok).toBe(true);
    expect(session.state.pendingChoice?.kind).toBe('scry_backstage');
    expect(session.swapMembers(0, 1).ok).toBe(false); // blocked while pendingChoice active
    expect(session.resolvePendingChoice({ kind: 'scry_backstage', scryPickIndex: 1 }).ok).toBe(true);
    expect(session.state.pendingChoice).toBeUndefined();
    expect(session.state.backstage).toHaveLength(1);

    // 2. 即兴编排: draw 3, then pick 2 to discard
    const improv = createCardInstance(CARD_BY_ID.get('blue_improv_arrange')!);
    session.state.hand = [improv];
    expect(session.playCard(improv.uid, undefined, true).ok).toBe(true);
    expect(session.state.pendingChoice?.kind).toBe('discard_hand');
    expect(session.state.hand).toHaveLength(3);
    const pickTwo = session.state.hand.slice(0, 2).map((c) => c.uid);
    expect(session.resolvePendingChoice({ kind: 'discard_hand', discardHandUids: pickTwo }).ok).toBe(true);
    expect(session.state.hand).toHaveLength(1);

    // 3. 暗度陈仓: liberate 1 + discard 1, draw 1, then pick 1 to bury
    const sneak = createCardInstance(CARD_BY_ID.get('blue_sneak_in')!);
    const extraFodder = createCardInstance(CARD_BY_ID.get('starter_pluck')!);
    session.state.hand.push(sneak, extraFodder);
    expect(session.playCard(sneak.uid, { discardHandUid: extraFodder.uid }, true).ok).toBe(true);
    expect(session.state.pendingChoice?.kind).toBe('bury_hand');
    const buryUid = session.state.hand[0]!.uid;
    expect(session.resolvePendingChoice({ kind: 'bury_hand', buryHandUid: buryUid }).ok).toBe(true);
    expect(session.state.backstage[session.state.backstage.length - 1]?.uid).toBe(buryUid);
  });

  it('computes dynamic momentum text, conditional glow, eviction preview, and projected score', () => {
    const boss = ENEMY_BY_ID.get('enemy_rigged_jury')!;
    const session = new BattleSession({
      enemy: boss,
      members: PHASE1_MEMBERS,
      memberLevels: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('PREVIEW-TEST'),
    });

    // Fill 4-slot boss backstage with 3 cards + 1 status at bottom
    const status = createCardInstance(CARD_BY_ID.get(MOMENTUM_STATUS_ID)!, 2);
    pushToBackstage(session.state.backstage, status, 'bottom', session.state.discardPile, 4);
    for (let i = 0; i < 3; i += 1) {
      pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('yellow_resident_vocal')!), 'top', session.state.discardPile, 4);
    }

    const pluck = createCardInstance(CARD_BY_ID.get('starter_pluck')!);
    const charge = createCardInstance(CARD_BY_ID.get('starter_charge_beat')!);
    const light = createCardInstance(CARD_BY_ID.get('starter_light_chord')!);
    const flood = createCardInstance(CARD_BY_ID.get('blue_full_flood')!);
    session.state.hand = [pluck, charge, light, flood];

    const pluckInfo = getCardDisplayInfo(session.state, pluck);
    expect(pluckInfo.dynamicText).toContain('+10');
    expect(pluckInfo.dynamicText).not.toContain('(');
    expect(pluckInfo.dynamicTokens.some((t) => t.text === '+10' && t.tone === 'buff')).toBe(true);
    expect(pluckInfo.modifierNotes.some((n) => n.label === '气势加成' && n.detail.includes('+4'))).toBe(true);

    const lightInfo = getCardDisplayInfo(session.state, light);
    expect(lightInfo.costBadge).toBe('解放2');
    expect(lightInfo.costBadgeTone).toBe('nerf');
    expect(lightInfo.dynamicText).toContain('解放后台 2 张牌');
    expect(lightInfo.dynamicText).not.toContain('(+1)');
    expect(lightInfo.dynamicTokens.some((t) => t.text === '2' && t.tone === 'nerf')).toBe(true);
    expect(lightInfo.modifierNotes.some((n) => n.label === '代价增加')).toBe(true);
    expect(lightInfo.playable).toBe(true);
    expect(previewCardBackstageEviction(session.state, light)).toBeNull(); // pays liberation cost first

    // V4.5 硬上限：4/4 满格时，直接投入后台的牌被阻挡，且默认不产生顶出预览
    const chargeInfo = getCardDisplayInfo(session.state, charge);
    expect(chargeInfo.playable).toBe(false);
    expect(chargeInfo.unplayableReason).toContain('后台已满 4/4');
    expect(previewCardBackstageEviction(session.state, charge)).toBeNull();

    // 特化溢出动词 (allowOverflow: true) 仍可预览顶出另一端的卡牌
    const overflowCard = createCardInstance({
      ...CARD_BY_ID.get('starter_charge_beat')!,
      playEffects: [{ type: 'put_self_backstage', position: 'top', allowOverflow: true }],
    });
    const overflowEvict = previewCardBackstageEviction(session.state, overflowCard);
    expect(overflowEvict?.evicted.defId).toBe(MOMENTUM_STATUS_ID);
    expect(overflowEvict?.destroysStatus).toBe(true);

    const floodInfo = getCardDisplayInfo(session.state, flood);
    expect(floodInfo.conditionActive).toBe(true);

    const proj = getProjectedPerformSummary(session.state);
    expect(proj.sumMembers).toBe(40);
    expect(proj.baseMult).toBe(1.75); // 1.0 + 3 * 0.25 后台驻唱
    expect(proj.projectedTurnScore).toBe(70);
  });
});
