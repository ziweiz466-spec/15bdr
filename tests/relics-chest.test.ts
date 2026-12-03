import { describe, expect, it } from 'vitest';
import { ACT1_RELICS, CARD_BY_ID, ENEMY_BY_ID, PHASE1_MEMBERS, buildStarterDeck } from '../src/content/catalog';
import type { CardColor } from '../src/content/types';
import { validateCards } from '../src/content/validate';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { getProjectedPerformSummary } from '../src/game/card-preview';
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
import { NERVOUS_STATUS_ID } from '../src/game/scoring';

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

describe('P2-1e 9色枚举、新版紧张状态、遗物钩子引擎与赞助宝箱', () => {
  it('supports all 9 card colors in schema validation', () => {
    const nineColors: CardColor[] = ['red', 'blue', 'yellow', 'green', 'purple', 'black', 'gray', 'white', 'prism'];
    const mockCards = nineColors.map((color, idx) => ({
      id: `test_color_${idx}`,
      name: `测试色卡-${color}`,
      color,
      rarity: 'common' as const,
      text: '测试文本。',
    }));
    expect(validateCards(mockCards)).toEqual([]);
  });

  it('treats 紧张 as purple backstage status: -6 per stack in backstage block, clamps >=0, auto -1 stack', () => {
    const enemy = ENEMY_BY_ID.get('enemy_cold_crowd')!;
    const session = new BattleSession({
      enemy: { ...enemy, traitId: undefined, targetScore: 9999 },
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('NERVOUS-PURPLE'),
    });

    const nervousDef = CARD_BY_ID.get(NERVOUS_STATUS_ID)!;
    expect(nervousDef.color).toBe('purple');

    // 放 8 层紧张（8 * 6 = 48 > 40 基础分），基础分应扣至 0 并产生 backstage 区块扣分步骤
    pushToBackstage(session.state.backstage, createCardInstance(nervousDef, 8), 'top', session.state.discardPile);
    expect(getProjectedPerformSummary(session.state).projectedTurnScore).toBe(0);

    const res1 = session.perform();
    const bsStep = res1.steps.find((s) => s.block === 'backstage' && s.sourceName === '紧张');
    expect(bsStep).toBeDefined();
    expect(bsStep?.deltaScore).toBe(-48);
    expect(res1.enemyPenalty).toBe(48);
    expect(res1.turnScore).toBe(0);

    // 结算后自动 -1 层（剩 7 层）；若放 1 层则在结算后归 0 自动销毁
    expect(session.state.backstage[0]?.stacks).toBe(7);

    session.state.backstage = [];
    pushToBackstage(session.state.backstage, createCardInstance(nervousDef, 1), 'top', session.state.discardPile);
    const res2 = session.perform();
    expect(res2.turnScore).toBe(40 - 6);
    expect(session.state.backstage).toHaveLength(0);
  });

  it('executes Act 1 relic hooks across battle start, turn start, card play, backstage enter/leave, and perform', () => {
    const enemy = ENEMY_BY_ID.get('enemy_cold_crowd')!;
    const deck = [
      CARD_BY_ID.get('starter_pluck')!,
      CARD_BY_ID.get('starter_pluck')!,
      CARD_BY_ID.get('starter_charge_beat')!,
      CARD_BY_ID.get('starter_charge_beat')!,
      CARD_BY_ID.get('starter_light_chord')!,
      CARD_BY_ID.get('starter_dig_score')!,
      CARD_BY_ID.get('starter_pluck')!,
      CARD_BY_ID.get('starter_pluck')!,
    ];

    const session = new BattleSession({
      enemy: { ...enemy, traitId: undefined, targetScore: 9999 },
      members: PHASE1_MEMBERS,
      relicIds: [
        'relic_metronome',
        'relic_guitar_pick',
        'relic_c_spotlight',
        'relic_spare_cable',
        'relic_score_clipboard',
        'relic_amp_overdrive',
        'relic_backstage_pass',
        'relic_encore_bell',
        'relic_golden_microphone',
      ],
      deck,
      rng: new MultiStreamRng('RELIC-COMBO'),
      handSize: 5,
    });

    // 1. 标记谱夹：5 + 2 = 7 张手牌
    expect(session.state.hand).toHaveLength(7);
    // 2. 磨损的拨片：开局 2 层气势入后台 -> 同时触发后台通行证（首次入后台 C位 +4）
    expect(session.state.backstage[0]?.defId).toBe('status_momentum');
    expect(session.state.backstage[0]?.stacks).toBe(2);
    // 3. 备用节拍器（全队 +1）+ 聚光灯滤镜（C位倍率 +0.15）
    expect(session.state.members[0]!.tempBonus).toBe(1);
    expect(session.state.members[2]!.tempBonus).toBe(1 + 4);
    expect(session.state.members[2]!.personalMult).toBeCloseTo(1.15, 4);

    // 4. 打出 4 张牌：含 1 张解放后台的「轻快和弦」触发安可摇铃（+0.15基础倍率）& 第 4 张触发破音效果器（全队 +2）
    const pluck1 = session.state.hand.find((c) => c.defId === 'starter_pluck')!;
    expect(session.playCard(pluck1.uid, { memberSlot: 2 }).ok).toBe(true);
    const chord = session.state.hand.find((c) => c.defId === 'starter_light_chord')!;
    expect(session.playCard(chord.uid).ok).toBe(true);
    expect(session.state.teamBaseMult).toBeCloseTo(1.15, 4); // 安可摇铃已触发

    const charge = session.state.hand.find((c) => c.defId === 'starter_charge_beat')!;
    expect(session.playCard(charge.uid).ok).toBe(true);
    const pluck2 = session.state.hand.find((c) => c.defId === 'starter_pluck')!;
    expect(session.playCard(pluck2.uid, { memberSlot: 2 }).ok).toBe(true);
    // 第 4 张牌触发破音效果器：非 C 位成员应有 1(节拍器) + 2(破音) = 3
    expect(session.state.members[0]!.tempBonus).toBe(3);

    // 5. 演奏预览与实际结算一致：
    // 后台非空 -> 备用音频线 +0.15；轻快和弦 +0.35；安可摇铃 +0.15 => 基础倍率 1.65
    // C 位能力值远 >= 18 -> 黄金麦克风 ×1.25
    const preview = getProjectedPerformSummary(session.state);
    expect(preview.baseMult).toBeCloseTo(1.65, 2);
    expect(preview.indepMult).toBeCloseTo(1.25, 2);

    const perf = session.perform();
    expect(perf.teamBaseMult).toBeCloseTo(1.65, 4);
    expect(perf.teamIndepMultProduct).toBeCloseTo(1.25, 4);
    expect(perf.turnScore).toBe(preview.projectedTurnScore);
  });

  it('applies LiveHouse 票根 bonus gold and elite/boss relic drops in battle reward', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'RELIC-REWARD' });
    run.addRelic('relic_ticket_stub');
    run.transitionTo('map');

    const rewardPreview = generateBattleReward(
      run.state,
      { nodeKind: 'elite', enemyId: 'enemy_strict_scout', turnsUsed: 4 },
      new MultiStreamRng('ELITE-DROP').stream('reward'),
    );
    expect(rewardPreview.relicBonusGold).toBe(15);
    expect(rewardPreview.totalGold).toBe(45 + 2 * 15 + 15);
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

  it('handles Floor 6 Sponsor Chest lifecycle, deterministic SL, and empty-pool fallback', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'CHEST-SL' });
    run.transitionTo('map');
    run.transitionTo('chest', { floor: 6, room: { nodeKind: 'chest' } });

    const chest = ensureChestRoom(run)!;
    expect(chest.opened).toBe(false);
    expect(chest.claimed).toBe(false);
    expect(chest.relicId).toBeTruthy();
    expect(chest.bonusGold).toBe(CHEST_SPONSOR_BASE_GOLD);

    // 刷新页面恢复：宝箱应锁定同一件遗物（防 SL 刷池）
    const resumed1 = RunController.resume(storage)!;
    expect(getActiveChest(resumed1.controller.state)?.relicId).toBe(chest.relicId);

    // 开箱后刷新恢复：应保持已开箱未领取状态
    expect(openSponsorChest(resumed1.controller).ok).toBe(true);
    expect(openSponsorChest(resumed1.controller).ok).toBe(false);
    const resumed2 = RunController.resume(storage)!;
    expect(getActiveChest(resumed2.controller.state)?.opened).toBe(true);
    expect(getActiveChest(resumed2.controller.state)?.claimed).toBe(false);

    // 领取奖励（幂等）并离开回到地图
    const claimRes = claimSponsorChest(resumed2.controller);
    expect(claimRes).toEqual({ ok: true, relicId: chest.relicId, gold: CHEST_SPONSOR_BASE_GOLD });
    expect(claimSponsorChest(resumed2.controller).ok).toBe(false);
    expect(resumed2.controller.state.relicIds).toContain(chest.relicId);
    expect(resumed2.controller.state.gold).toBe(CHEST_SPONSOR_BASE_GOLD);

    leaveChestRoom(resumed2.controller);
    expect(resumed2.controller.state.phase).toBe('map');

    // 当所有非 Boss 遗物都已持有时，开箱优雅降级为 +60 金币
    const fullRun = RunController.startNew(createMemoryStorage(), { seed: 'CHEST-EMPTY' });
    for (const r of ACT1_RELICS) {
      if (r.rarity !== 'boss') fullRun.addRelic(r.id);
    }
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
