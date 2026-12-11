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

  it('treats 紧张 as purple backstage status (-8 constant) and clears 1 stack with 隔音耳塞', () => {
    const enemy = ENEMY_BY_ID.get('enemy_cold_crowd')!;
    const session = new BattleSession({
      enemy: { ...enemy, traitId: undefined, targetScore: 9999 },
      members: PHASE1_MEMBERS,
      relicIds: ['relic_earplugs'],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('NERVOUS-EARPLUGS'),
    });

    const nervousDef = CARD_BY_ID.get(NERVOUS_STATUS_ID)!;
    pushToBackstage(session.state.backstage, createCardInstance(nervousDef, 4), 'bottom', session.state.discardPile);
    const res1 = session.perform();
    expect(res1.enemyPenalty).toBe(32);
    // V5.1 常驻占格不自减；隔音耳塞清除 1 层 = 剩余 3 层
    expect(session.state.backstage[0]?.stacks).toBe(3);

    const res2 = session.perform();
    expect(res2.enemyPenalty).toBe(24);
    expect(session.state.backstage[0]?.stacks).toBe(2);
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

    // 1. 节能节拍器(+1) + 备用拨片(0抽)：第 1 回合 5 + 1 = 6 张手牌
    expect(session.state.hand).toHaveLength(6);
    // 2. 备用拨片：开局生成 2 张「空白筹备」投入后台（带离场销毁）
    expect(session.state.backstage).toHaveLength(2);
    expect(session.state.backstage[0]?.defId).toBe('token_blank_prep');
    expect(session.state.backstage[1]?.defId).toBe('token_blank_prep');

    // 3. 首次支付弃牌代价（全力一击）：触发二手调音器抽 1 张（手牌 -2 + 1 = 3）
    const strike = createCardInstance(CARD_BY_ID.get('starter_full_strike')!);
    const light = createCardInstance(CARD_BY_ID.get('starter_backstage_light')!);
    const light2 = createCardInstance(CARD_BY_ID.get('starter_backstage_light')!);
    const fodder = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    session.state.hand = [strike, light, light2, fodder];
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

    // 5. 消耗栈顶「气势」(绿状态) -> 触发神秘假面残片（不抽牌，全队倍率 +0.4）
    const clearField = createCardInstance(CARD_BY_ID.get('blue_clear_field')!);
    session.state.hand = [clearField];
    expect(session.playCard(clearField.uid).ok).toBe(true);
    expect(session.state.hand).toHaveLength(2); // 只抽清场本身的 2 张，假面残片不再抽牌
    expect(session.state.teamBaseMult).toBeCloseTo(1.4, 4);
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

    // 3. 超频功放（D-024）：每回合首次使角色能力值乘算时，该乘算倍率额外 +0.4；第二次恢复原倍率
    const hb1 = createCardInstance(CARD_BY_ID.get('red_headbang')!);
    const hb2 = createCardInstance(CARD_BY_ID.get('red_headbang')!);
    session.state.hand = [hb1, hb2];

    const preview1 = getCardDisplayInfo(session.state, hb1);
    expect(preview1.dynamicText).toContain('×1.8');
    expect(preview1.dynamicTokens.some((t) => t.text === '×1.8' && t.tone === 'buff')).toBe(true);

    // slot 4 要乐奈 V5.1 base 9 -> 首次乘算 ×1.4 + 0.4 = ×1.8 => floor(9*1.8) = 16；第二次正常 ×1.4 => floor(16*1.4) = 22
    expect(session.playCard(hb1.uid, { memberSlot: 4 }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[4]!)).toBe(16);
    expect(session.state.turnCounters.overclockAmpUsedThisTurn).toBe(true);
    expect(session.state.exhaustPile.some((c) => c.uid === hb1.uid)).toBe(true);
    expect(getCardDisplayInfo(session.state, hb2).dynamicText).toContain('×1.4');
    expect(session.playCard(hb2.uid, { memberSlot: 4 }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[4]!)).toBe(22);
  });

  it('applies 门票存根 (+10 gold/remaining turn) and elite/boss relic drops in battle reward', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'RELIC-REWARD' });
    run.addRelic('relic_ticket_stub');
    run.transitionTo('map');

    // 精英战 4/6 回合胜利 -> 剩 2 回合，V5.1 门票存根：战后 +10 且剩余 ≥2 额外 +6 = +16 金币
    const rewardPreview = generateBattleReward(
      run.state,
      { nodeKind: 'elite', enemyId: 'enemy_strict_scout', turnsUsed: 4 },
      new MultiStreamRng('ELITE-DROP').stream('reward'),
    );
    expect(rewardPreview.relicBonusGold).toBe(10 + 6);
    expect(rewardPreview.totalGold).toBe(38 + 10 + 10 + 6);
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

  it('handles Floor 6 Pure-Relic Sponsor Chest lifecycle (0 gold, no member craft), deterministic SL, and empty-pool fallback', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'CHEST-SL' });
    run.transitionTo('map');
    run.transitionTo('chest', { floor: 6, room: { nodeKind: 'chest' } });

    const chest = ensureChestRoom(run)!;
    expect(chest.opened).toBe(false);
    expect(chest.claimed).toBe(false);
    expect(chest.relicId).toBeTruthy();
    expect(CHEST_SPONSOR_BASE_GOLD).toBe(0);
    expect(chest.bonusGold).toBe(0);
    expect(chest.memberCraftReward).toBeNull();

    const resumed1 = RunController.resume(storage)!;
    expect(getActiveChest(resumed1.controller.state)?.relicId).toBe(chest.relicId);

    expect(openSponsorChest(resumed1.controller).ok).toBe(true);
    expect(openSponsorChest(resumed1.controller).ok).toBe(false);
    const resumed2 = RunController.resume(storage)!;
    expect(getActiveChest(resumed2.controller.state)?.opened).toBe(true);
    expect(getActiveChest(resumed2.controller.state)?.claimed).toBe(false);

    const claimRes = claimSponsorChest(resumed2.controller);
    expect(claimRes).toEqual({ ok: true, relicId: chest.relicId, gold: 0 });
    expect(claimSponsorChest(resumed2.controller).ok).toBe(false);
    expect(resumed2.controller.state.relicIds).toContain(chest.relicId);
    expect(resumed2.controller.state.gold).toBe(0);
    expect(resumed2.controller.state.members.every((m) => !m.craft && !m.permBaseScoreBonus)).toBe(true);

    leaveChestRoom(resumed2.controller);
    expect(resumed2.controller.state.phase).toBe('map');

    const fullRun = RunController.startNew(createMemoryStorage(), { seed: 'CHEST-EMPTY' });
    for (const r of ACT1_RELICS) fullRun.addRelic(r.id);
    const goldBeforeChest = fullRun.state.gold;
    fullRun.transitionTo('map');
    fullRun.transitionTo('chest', { floor: 6, room: { nodeKind: 'chest' } });
    const fallbackChest = ensureChestRoom(fullRun)!;
    expect(fallbackChest.emptyPoolFallback).toBe(true);
    expect(fallbackChest.relicId).toBeNull();
    expect(CHEST_FALLBACK_GOLD).toBe(0);
    expect(fallbackChest.bonusGold).toBe(0);
    leaveChestRoom(fullRun);
    expect(fullRun.state.gold).toBe(goldBeforeChest);
  });
});
