import { describe, expect, it } from 'vitest';
import { ACT1_RELICS, CARD_BY_ID, ENEMY_BY_ID, PHASE1_MEMBERS, buildStarterDeck } from '../src/content/catalog';
import type { CardColor } from '../src/content/types';
import { validateCards } from '../src/content/validate';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { getCardDisplayInfo, getProjectedPerformSummary, previewCardBackstageEviction } from '../src/game/card-preview';
import {
  CHEST_FALLBACK_GOLD,
  CHEST_SPONSOR_BASE_GOLD,
  claimSponsorChest,
  ensureChestRoom,
  getActiveChest,
  leaveChestRoom,
  openSponsorChest,
} from '../src/game/chest';
import { claimRewardRelic, enterBattleReward, generateBattleReward, leaveRewardRoom } from '../src/game/reward';
import { RunController } from '../src/game/run-state';
import { getMemberCurrentScore, NERVOUS_STATUS_ID } from '../src/game/scoring';

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('V4.5 9色枚举、新版10件第一幕遗物钩子与赞助宝箱', () => {
  it('supports all 9 card colors and token rarity in schema validation', () => {
    const nineColors: CardColor[] = ['red', 'blue', 'yellow', 'green', 'purple', 'black', 'gray', 'white', 'prism'];
    const mockCards = nineColors.map((color, idx) => ({
      id: `test_color_${idx}`,
      name: `测试色卡-${color}`,
      color,
      rarity: 'token' as const,
      text: '测试文本。',
    }));
    expect(validateCards(mockCards)).toEqual([]);
  });

  it('treats 紧张 as purple backstage status and clears extra stack with 隔音耳塞', () => {
    const enemy = ENEMY_BY_ID.get('enemy_cold_crowd')!;
    const session = new BattleSession({
      enemy: { ...enemy, traitId: undefined, targetScore: 9999 },
      members: PHASE1_MEMBERS,
      relicIds: ['relic_earplugs'],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('NERVOUS-EARPLUGS'),
    });

    const nervousDef = CARD_BY_ID.get(NERVOUS_STATUS_ID)!;
    pushToBackstage(session.state.backstage, createCardInstance(nervousDef, 4), 'top', session.state.discardPile);
    const res1 = session.perform();
    expect(res1.enemyPenalty).toBe(24);
    // 常规 -1 层 + 隔音耳塞额外 -1 层 = 剩余 2 层
    expect(session.state.backstage[0]?.stacks).toBe(2);

    const res2 = session.perform();
    expect(res2.enemyPenalty).toBe(12);
    // 2 - 2 = 0 -> 自动销毁
    expect(session.state.backstage).toHaveLength(0);
  });

  it('executes V4.5 utility relics: 备用拨片 / 节能节拍器 / 二手调音器 / 应援荧光棒 / 神秘假面残片', () => {
    const enemy = ENEMY_BY_ID.get('enemy_cold_crowd')!;
    const deck = [
      CARD_BY_ID.get('starter_full_play')!,
      CARD_BY_ID.get('starter_full_play')!,
      CARD_BY_ID.get('starter_full_strike')!,
      CARD_BY_ID.get('starter_backstage_light')!,
      CARD_BY_ID.get('yellow_full_mic')!,
      CARD_BY_ID.get('starter_backstage_prep')!,
      CARD_BY_ID.get('starter_backstage_prep')!,
      CARD_BY_ID.get('starter_full_play')!,
      CARD_BY_ID.get('starter_full_play')!,
    ];

    const session = new BattleSession({
      enemy: { ...enemy, traitId: undefined, targetScore: 9999 },
      members: PHASE1_MEMBERS,
      relicIds: [
        'relic_spare_pick',
        'relic_eco_metronome',
        'relic_used_tuner',
        'relic_glowstick',
        'relic_mask_shard',
      ],
      deck,
      rng: new MultiStreamRng('V45-RELIC-UTILITY'),
      handSize: 5,
    });

    // 1. 节能节拍器：第 1 回合 5 + 2 = 7 张手牌
    expect(session.state.hand).toHaveLength(7);
    // 2. 备用拨片：开局生成 1 张「空白筹备」投入后台（带离场销毁）
    expect(session.state.backstage).toHaveLength(1);
    expect(session.state.backstage[0]?.defId).toBe('token_blank_prep');

    // 3. 首次支付弃牌代价（全力一击）：触发二手调音器抽 1 张（手牌 -2 + 1 = 6）
    const strike = createCardInstance(CARD_BY_ID.get('starter_full_strike')!);
    const light = createCardInstance(CARD_BY_ID.get('starter_backstage_light')!);
    const fullMic = createCardInstance(CARD_BY_ID.get('yellow_full_mic')!);
    const fodder = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    session.state.hand = [strike, light, fullMic, fodder];
    session.state.drawPile = [
      createCardInstance(CARD_BY_ID.get('starter_full_play')!),
      createCardInstance(CARD_BY_ID.get('starter_full_play')!),
      createCardInstance(CARD_BY_ID.get('starter_full_play')!),
    ];
    expect(session.playCard(strike.uid, { memberSlot: 0, discardHandUid: fodder.uid }).ok).toBe(true);
    expect(session.state.hand).toHaveLength(3); // 4 - strike - fodder + 1 draw
    expect(session.state.battleCounters.firstDiscardCostTriggered).toBe(true);

    // 4. 打出首张黄牌（后台打光）：解放「空白筹备」（离场销毁不进弃牌堆！）+ 应援荧光棒生成 1 层「气势」投入后台
    expect(session.playCard(light.uid).ok).toBe(true);
    expect(session.state.discardPile.some((c) => c.defId === 'token_blank_prep')).toBe(false);
    expect(session.state.backstage[0]?.defId).toBe('status_momentum');
    expect(session.state.backstage[1]?.defId).toBe('starter_backstage_light');

    // 5. 再打第 2 张黄牌（全开麦）：解放栈顶「气势」(绿状态) -> 触发神秘假面残片（抽 1 + 全队倍率 +0.3），且荧光棒本回合不再重复触发
    const handBeforeMic = session.state.hand.length;
    expect(session.playCard(fullMic.uid).ok).toBe(true);
    expect(session.state.hand).toHaveLength(handBeforeMic); // -fullMic + 1 draw from mask shard
    expect(session.state.teamBaseMult).toBeCloseTo(1.3, 4);
    expect(session.state.backstage.some((c) => c.defId === 'status_momentum')).toBe(false);
  });

  it('executes V4.5 rule-bending rare relics: 加长插线板 / 魔改堆叠机箱 / 超频功放', () => {
    const enemy = ENEMY_BY_ID.get('enemy_cold_crowd')!;
    const session = new BattleSession({
      enemy: { ...enemy, traitId: undefined, targetScore: 9999 },
      members: PHASE1_MEMBERS,
      relicIds: ['relic_power_strip', 'relic_stack_chassis', 'relic_overclock_amp'],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('V45-RELIC-RARE'),
    });

    // 1. 加长插线板：后台上限变为 7 格
    expect(session.state.backstageCapacity).toBe(7);

    // 2. 填满 7 格后台后，持有「魔改堆叠机箱」仍允许继续投入并顶出最底部卡牌至弃牌堆
    const bottomCard = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    pushToBackstage(session.state.backstage, bottomCard, 'bottom', session.state.discardPile, 7);
    for (let i = 0; i < 6; i += 1) {
      pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!), 'top', session.state.discardPile, 7);
    }
    expect(session.state.backstage).toHaveLength(7);

    const prep = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    session.state.hand = [prep];
    expect(session.canPlayCard(prep.uid).ok).toBe(true);
    expect(previewCardBackstageEviction(session.state, prep)?.evicted.uid).toBe(bottomCard.uid);
    expect(session.playCard(prep.uid).ok).toBe(true);
    expect(session.state.backstage).toHaveLength(7);
    expect(session.state.discardPile.some((c) => c.uid === bottomCard.uid)).toBe(true);

    // 3. 超频功放：每回合首次低于 ×2 的角色乘算改为 ×2（不降低 ×3，不白费在 ×2/×3 上）；第二次恢复原倍率
    const scream = createCardInstance(CARD_BY_ID.get('red_overdrive_scream')!);
    const d1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const d2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const hb1 = createCardInstance(CARD_BY_ID.get('red_headbang')!);
    const hb2 = createCardInstance(CARD_BY_ID.get('red_headbang')!);
    session.state.hand = [scream, d1, d2, hb1, hb2];

    // 先打王炸破音 (×3)：slot 0 base 4 -> ×3 = 12（不应降为 ×2，也不消耗超频功放次数）
    expect(session.playCard(scream.uid, { memberSlot: 0, preCostDiscardUids: [d1.uid, d2.uid] }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[0]!)).toBe(12);
    expect(session.state.turnCounters.overclockAmpUsedThisTurn).toBe(false);

    const preview1 = getCardDisplayInfo(session.state, hb1);
    expect(preview1.dynamicText).toContain('×2');
    expect(preview1.dynamicTokens.some((t) => t.text === '×2' && t.tone === 'buff')).toBe(true);

    // slot 4 要乐奈 base 12 -> 首次乘算 ×1.5 改 ×2 = 24；第二次正常 ×1.5 = 36
    expect(session.playCard(hb1.uid, { memberSlot: 4 }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[4]!)).toBe(24);
    expect(getCardDisplayInfo(session.state, hb2).dynamicText).toContain('×1.5');
    expect(session.playCard(hb2.uid, { memberSlot: 4 }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[4]!)).toBe(36);
  });

  it('applies 门票存根 (+10 gold/remaining turn) and elite/boss relic drops in battle reward', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'RELIC-REWARD' });
    run.addRelic('relic_ticket_stub');
    run.transitionTo('map');

    // 精英战 4/6 回合胜利 -> 剩 2 回合，门票存根每回合额外 +10 = +20 金币（总 25/回合）
    const rewardPreview = generateBattleReward(
      run.state,
      { nodeKind: 'elite', enemyId: 'enemy_strict_scout', turnsUsed: 4 },
      new MultiStreamRng('ELITE-DROP').stream('reward'),
    );
    expect(rewardPreview.relicBonusGold).toBe(2 * 10);
    expect(rewardPreview.totalGold).toBe(45 + 2 * 15 + 2 * 10);
    expect(rewardPreview.relicId).toBeTruthy();
    expect(rewardPreview.relicId).not.toBe('relic_ticket_stub');

    run.transitionTo('battle', { floor: 5, room: { nodeKind: 'elite', enemyId: 'enemy_strict_scout' } });
    const entered = enterBattleReward(run, { turnsUsed: 4 });
    expect(entered.relicId).toBeTruthy();
    expect(claimRewardRelic(run)).toEqual({ ok: true, relicId: entered.relicId! });
    expect(claimRewardRelic(run)).toEqual({ ok: false, relicId: null });
    expect(run.state.relicIds).toContain(entered.relicId);

    leaveRewardRoom(run);
    expect(run.state.phase).toBe('map');
  });

  it('handles Floor 6 Sponsor Chest lifecycle, uncommon relic pool, deterministic SL, and empty-pool fallback', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'CHEST-SL' });
    run.transitionTo('map');
    run.transitionTo('chest', { floor: 6, room: { nodeKind: 'chest' } });

    const chest = ensureChestRoom(run)!;
    expect(chest.opened).toBe(false);
    expect(chest.claimed).toBe(false);
    expect(chest.relicId).toBeTruthy();
    expect(chest.bonusGold).toBe(CHEST_SPONSOR_BASE_GOLD);

    const resumed1 = RunController.resume(storage)!;
    expect(getActiveChest(resumed1.controller.state)?.relicId).toBe(chest.relicId);

    expect(openSponsorChest(resumed1.controller).ok).toBe(true);
    expect(openSponsorChest(resumed1.controller).ok).toBe(false);
    const resumed2 = RunController.resume(storage)!;
    expect(getActiveChest(resumed2.controller.state)?.opened).toBe(true);
    expect(getActiveChest(resumed2.controller.state)?.claimed).toBe(false);

    const claimRes = claimSponsorChest(resumed2.controller);
    expect(claimRes).toEqual({ ok: true, relicId: chest.relicId, gold: CHEST_SPONSOR_BASE_GOLD });
    expect(claimSponsorChest(resumed2.controller).ok).toBe(false);
    expect(resumed2.controller.state.relicIds).toContain(chest.relicId);
    expect(resumed2.controller.state.gold).toBe(CHEST_SPONSOR_BASE_GOLD);

    leaveChestRoom(resumed2.controller);
    expect(resumed2.controller.state.phase).toBe('map');

    const fullRun = RunController.startNew(createMemoryStorage(), { seed: 'CHEST-EMPTY' });
    for (const r of ACT1_RELICS) fullRun.addRelic(r.id);
    fullRun.transitionTo('map');
    fullRun.transitionTo('chest', { floor: 6, room: { nodeKind: 'chest' } });
    const fallbackChest = ensureChestRoom(fullRun)!;
    expect(fallbackChest.emptyPoolFallback).toBe(true);
    expect(fallbackChest.relicId).toBeNull();
    expect(fallbackChest.bonusGold).toBe(CHEST_FALLBACK_GOLD);
    leaveChestRoom(fullRun);
    expect(fullRun.state.gold).toBe(CHEST_FALLBACK_GOLD);
  });
});
