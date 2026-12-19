import { describe, expect, it } from 'vitest';
import {
  ALL_RELICS,
  AVEMUJICA_MEMBERS,
  buildStarterDeck,
  CARD_BY_ID,
  ENEMY_BY_ID,
  NPC_MEMBERS,
  PHASE1_MEMBERS,
} from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { pushToBackstage } from '../src/game/backstage';
import { CARD_CRAFT_META } from '../src/game/crafts';
import { allocateRehearsalPoint } from '../src/game/member-roster';
import { generateMixedPack, MIXED_PACK_TIER_META } from '../src/game/mixed-pack';
import { chooseRehearsalGainPoint, ensureRehearsalRoom, leaveRehearsalRoom } from '../src/game/rehearsal';
import { rollRelicFromPool } from '../src/game/relics';
import { generateBattleReward } from '../src/game/reward';
import { RunController } from '../src/game/run-state';
import { getMemberCurrentScore } from '../src/game/scoring';
import { ensureShopRoom, getShopRemovePrice, removeCardAtShop } from '../src/game/shop';

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

function makeCleanEnemy(targetScore = 9999) {
  return { ...ENEMY_BY_ID.get('enemy_act1_nyanpasu')!, traitId: undefined, targetScore };
}

describe('D-7 过牌收束、工艺重构与 51 件三幕遗物池扩充', () => {
  it('verifies 53 relics pool distribution, draw/retain ratio, and minAct 1 vs 2 filtering', () => {
    expect(ALL_RELICS).toHaveLength(53);
    const drawIds = new Set(['relic_eco_metronome', 'relic_used_tuner', 'relic_folding_stand', 'relic_tour_pass', 'relic_blindfold_console']);
    expect(ALL_RELICS.filter((r) => drawIds.has(r.id))).toHaveLength(5);
    expect(ALL_RELICS.filter((r) => (r.minAct ?? 1) <= 1)).toHaveLength(44);
    expect(ALL_RELICS.filter((r) => r.minAct === 2)).toHaveLength(8);
    expect(ALL_RELICS.filter((r) => r.minAct === 3)).toHaveLength(1);

    const rng = new MultiStreamRng('D7-MINACT').stream('reward');
    for (let i = 0; i < 60; i += 1) {
      const r1 = rollRelicFromPool([], { act: 1, pools: ['common', 'elite', 'boss', 'event'] }, rng);
      expect(r1?.minAct ?? 1).toBe(1);
    }
    const act1OnlyIds = ALL_RELICS.filter((r) => (r.minAct ?? 1) <= 1).map((r) => r.id);
    expect(rollRelicFromPool(act1OnlyIds, { act: 1, pools: ['common', 'elite', 'boss', 'event'] }, rng)).toBeNull();
    const act2Pick = rollRelicFromPool(act1OnlyIds, { act: 2, pools: ['elite', 'boss', 'event'] }, rng);
    expect(act2Pick?.minAct).toBe(2);
  });

  it('verifies craft swap (holo/full_art) and lowered pack craft drop rates', () => {
    expect(CARD_CRAFT_META.holo.grantsPutSelfBackstage).toBe(true);
    expect(CARD_CRAFT_META.holo.recycleBonusGold).toBe(6);
    expect(CARD_CRAFT_META.full_art.baseMult).toBe(0.25);
    expect(CARD_CRAFT_META.full_art.recycleBonusGold).toBe(12);
    expect(MIXED_PACK_TIER_META.common.craftRate).toBe(0.03);
    expect(MIXED_PACK_TIER_META.select.craftRate).toBe(0.1);
    expect(MIXED_PACK_TIER_META.master.craftRate).toBe(0.22);
    expect(MIXED_PACK_TIER_META.master.guaranteeCraftCard).toBeUndefined();

    // 确认取消工艺必出后，黑金包允许出现全无工艺样本
    const rng = new MultiStreamRng('D7-MASTER-CRAFT').stream('reward');
    let sawNoCraft = false;
    for (let i = 0; i < 40; i += 1) {
      const p = generateMixedPack({}, 'master', rng);
      if (p.slots.every((s) => s.kind !== 'card' || !s.craft)) {
        sawNoCraft = true;
        break;
      }
    }
    expect(sawNoCraft).toBe(true);
  });

  it('verifies rebalanced general cards: 硬扛压力(-1下回合抽), 一键退带(消耗), 延时(抽2), 极速节拍(6牌+1抽), 深呼吸(消耗紫+0.8)', () => {
    const s = new BattleSession({
      enemy: makeCleanEnemy(),
      members: PHASE1_MEMBERS,
      relicIds: ['relic_mask_shard', 'relic_cyber_muyu'],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('D7-CARDS'),
    });
    s.state.drawPile = Array.from({ length: 20 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));

    const tank = createCardInstance(CARD_BY_ID.get('blue_tank_pressure')!);
    const deep = createCardInstance(CARD_BY_ID.get('yellow_deep_breath')!);
    const eject = createCardInstance(CARD_BY_ID.get('blue_quick_eject')!);
    const speed = createCardInstance(CARD_BY_ID.get('quest_card_speed_beat')!);
    s.state.hand = [tank, deep, eject, speed];

    expect(s.playCard(tank.uid).ok).toBe(true);
    expect(s.state.exhaustPile.some((c) => c.uid === tank.uid)).toBe(true);
    expect(s.state.battleCounters.nextTurnDrawBonus).toBe(-1);

    // 深呼吸消耗紫牌 → 触发神秘假面残片(+0.4)与电子木鱼(+6×2，硬扛压力+紫牌)
    expect(s.playCard(deep.uid).ok).toBe(true);
    expect(s.state.teamBaseMult).toBeCloseTo(1.4, 4);

    // 一键退带现为 uncommon + 消耗
    expect(eject.rarity).toBe('uncommon');
    expect(eject.exhaust).toBe(true);

    // 极速节拍打 6 张达成（严格仅后台计进度）→ 下回合多抽 1（与硬扛压力 -1 抵消为 5）
    expect(s.playCard(speed.uid).ok).toBe(true);
    for (let i = 0; i < 5; i += 1) {
      const f = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
      s.state.hand.push(f);
      expect(s.playCard(f.uid, { memberSlot: 0 }).ok).toBe(true);
    }
    expect(s.state.quests.find((q) => q.id === 'quest_speed_beat')?.completed).toBe(true);
    const perf1 = s.perform();
    // 硬扛压力(-1) + 极速节拍(+1) => 第 2 回合仍抽 5 张，且 nextTurnDrawBonus 已清零
    expect(s.state.hand).toHaveLength(5);
    expect(s.state.battleCounters.nextTurnDrawBonus).toBe(0);
    // 电子木鱼累计消耗：tank(1) + nervous(1) + quest(1) = 3 * 6 = 18；deep_breath +0.8 => 2.2
    expect(perf1.performFlatBonus).toBe(18);
    expect(perf1.teamBaseMult).toBeCloseTo(2.2, 4);
  });

  it('verifies common & elite new relics: 拼好饭 / 打卡表 / 防啸叫 / 防喷罩 / 十年之约 / 二倍速 / 陈酿 / 灵魂宝石 / 彩虹大闪 / 假面舞会 / 赤红彗星', () => {
    const run = RunController.startNew(createMemoryStorage(), {
      seed: 'D7-COMMON-ELITE',
      memberIds: AVEMUJICA_MEMBERS.map((m) => m.id),
    });
    run.addRelic('relic_rehearsal_timesheet');
    run.addRelic('relic_philosopher_stone');
    run.addRehearsalPoints(1);
    const ptRes = allocateRehearsalPoint(run.state, AVEMUJICA_MEMBERS[0]!.id);
    expect(ptRes.gain).toBe(3); // +2 base +1 打卡表

    // 贤者之石：V6.5 改为永久基本分 +6/张（记录在 philosopherRemovals），换人不误触
    const rmIdx = run.state.deck.findIndex((c) => c.defId === 'starter_full_play');
    expect(run.removeCardFromDeck(rmIdx)?.defId).toBe('starter_full_play');
    expect(run.state.relicCounters?.philosopherRemovals).toBe(1);
    run.removeCardsByDefIds(['starter_backstage_prep']);
    expect(run.state.relicCounters?.philosopherRemovals).toBe(1);

    // 战斗内测试：拼好饭 / 防啸叫 / 防喷罩 / 十年之约 / 二倍速 / 陈酿 / 灵魂宝石 / 彩虹 / 假面舞会 / 赤红彗星
    const s = new BattleSession({
      enemy: makeCleanEnemy(),
      runFloor: 10,
      members: AVEMUJICA_MEMBERS,
      relicIds: [
        'relic_pinhaofan',
        'relic_feedback_suppressor',
        'relic_pop_filter',
        'relic_ten_year_promise',
        'relic_2x_speed',
        'relic_aged_tape',
        'relic_soul_gem',
        'relic_rainbow_uo',
        'relic_masquerade_invite',
        'relic_red_comet',
      ],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('D7-ELITE-TEST'),
    });
    s.state.members[0]!.locked = true; // 防喷罩 +8
    s.state.members[0]!.flipped = true; // 假面舞会 ×1.15

    const delay = createCardInstance(CARD_BY_ID.get('blue_delay_pedal')!);
    const demo = createCardInstance(CARD_BY_ID.get('red_underground_demo')!);
    const emotional = createCardInstance(CARD_BY_ID.get('red_emotional_outburst')!);
    const prep = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    s.state.hand = [delay, demo, emotional, prep];
    s.state.drawPile = Array.from({ length: 10 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));

    expect(s.playCard(delay.uid).ok).toBe(true); // countdown 2
    expect(s.playCard(emotional.uid, { memberSlot: 1 }).ok).toBe(true); // 生紫牌 → 灵魂宝石 +0.2
    expect(s.state.teamBaseMult).toBeCloseTo(1.2, 4);
    expect(s.playCard(prep.uid, { memberSlot: 0 }).ok).toBe(true); // 蓝牌入后台（现有蓝/紫/红共 3 色? 至少紫+蓝）
    pushToBackstage(s.state.backstage, demo, 'top', s.state.discardPile, 6);
    pushToBackstage(s.state.backstage, createCardInstance(CARD_BY_ID.get('yellow_full_mic')!), 'top', s.state.discardPile, 6);

    // 打满 7 张测试赤红彗星
    for (let i = 0; i < 4; i += 1) {
      const f = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
      s.state.hand.push(f);
      expect(s.playCard(f.uid, { memberSlot: 1 }).ok).toBe(true);
    }

    const baseBeforePerform = getMemberCurrentScore(s.state.members[0]!);
    const p1 = s.perform();
    // V6.5：十年之约(F10 T1 +0.6, +15) + 灵魂宝石(+0.2) + 彩虹大闪(≥4色 +0.8) + 假面舞会(1人翻面 +0.25) + 赤红彗星(×1.35)
    expect(p1.performFlatBonus).toBe(15 + 15 + 10); // 拼好饭 15 + 十年之约 15 + 防啸叫 10×1
    expect(p1.teamBaseMult).toBeCloseTo(1 + 0.2 + 0.3 + 0.6 + 0.8 + 0.25, 4);
    expect(p1.teamIndepMultProduct).toBeCloseTo(1.35, 3);
    // 防喷罩(+8) 计入角色演出步（防啸叫已改基本分 +10）
    const slot0Step = p1.steps.find((st) => st.block === 'members' && st.sourceId === AVEMUJICA_MEMBERS[0]!.id);
    expect(slot0Step?.deltaScore).toBe(baseBeforePerform + 8);

    // V6.5：延时效果器为爆发倒计时 3，二倍速 T1 不触发、T1 末 -1 -> 2；地下试音带改为条件触发酝酿（本回合无弃/解 -> 0）
    expect(delay.countdown).toBe(2);
    expect(demo.brewBonus ?? 0).toBe(0);
    s.perform();
    // T2 末 2->1，T3 初二倍速再推进 1 -> 0 立即抽 3 并离场
    expect(s.state.backstage.some((c) => c.uid === delay.uid)).toBe(false);
  });

  it('verifies boss & out-of-battle relics: 防沉迷手环 / 黑卡预支券 / 超载零帧踏板 / 燃魂续命契 / 共享充电宝 / 闲鱼 / 疯狂星期四 / 草台班子 / 战力探测 / 大妈扇', () => {
    // 1. 黑卡预支券 + 闲鱼捡漏卡 + 共享充电宝 + 燃魂续命契
    const run = RunController.startNew(createMemoryStorage(), { seed: 'D7-OUT-RELICS' });
    run.addRelic('relic_black_card');
    expect(run.state.gold).toBe(180);
    expect(run.state.shopPriceMultiplier).toBeCloseTo(0.7, 4);
    run.addRelic('relic_burning_soul');
    expect(run.state.maxStamina).toBe(2);
    expect(run.state.stamina).toBe(2);

    // 战后金币归 0
    const reward = generateBattleReward(run.state, { nodeKind: 'battle_easy', turnsUsed: 2 }, new MultiStreamRng('NO-GOLD').stream('reward'));
    expect(reward.totalGold).toBe(0);

    // 共享充电宝：满体力离排练室 +25 金
    run.addRelic('relic_power_bank');
    run.transitionTo('map');
    run.transitionTo('rehearsal', { floor: 2, room: { nodeKind: 'rehearsal' } });
    ensureRehearsalRoom(run);
    expect(leaveRehearsalRoom(run).bonusGold).toBe(25);
    expect(run.state.gold).toBe(205);

    // 互斥：选了专项排练但仍满体力也触发
    run.transitionTo('rehearsal', { floor: 3, room: { nodeKind: 'rehearsal' } });
    chooseRehearsalGainPoint(run);
    expect(leaveRehearsalRoom(run).bonusGold).toBe(25);

    // 闲鱼捡漏卡：删牌再半价
    run.addRelic('relic_xianyu_bargain');
    run.transitionTo('shop', { floor: 4, room: { nodeKind: 'shop' } });
    ensureShopRoom(run);
    const rmPrice = getShopRemovePrice(0, run.state.shopPriceMultiplier, 1, run.state.relicIds);
    expect(rmPrice).toBe(Math.round(25 * 0.7 * 0.5));
    const nonLockIdx = run.state.deck.findIndex((c) => c.defId === 'starter_full_play');
    expect(removeCardAtShop(run, nonLockIdx).price).toBe(rmPrice);

    // 2. 战斗 Boss/Event 遗物：防沉迷手环(限5牌×1.45) / 超载零帧(手牌上限7,首牌双响) / 疯狂星期四(<=50金+0.6) / 草台班子 / 战力探测 / 燃魂 / 大妈扇
    const s = new BattleSession({
      enemy: { ...makeCleanEnemy(99999), maxTurns: 1 },
      members: [PHASE1_MEMBERS[0]!, ...NPC_MEMBERS.slice(0, 4)],
      relicIds: [
        'relic_velvet_choker',
        'relic_zero_frame',
        'relic_burning_soul',
        'relic_makeshift_crew',
        'relic_crazy_thursday',
        'relic_scouter',
        'relic_tui_fan',
      ],
      initialGold: 45,
      initialStamina: 1,
      onConsumeStamina: () => true,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('D7-BOSS-TEST'),
    });
    expect(s.state.handLimit).toBe(7);
    s.state.discardPile.push(createCardInstance(CARD_BY_ID.get('npc_tool_borrow_pick')!));
    s.state.backstage.push(createCardInstance(CARD_BY_ID.get('token_stardust')!));

    // 第 1 张牌：全力弹奏 +5，超载零帧双响变 +10；加满到 30 测试战力探测器 ×1.25
    const fp1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    s.state.members[0]!.permBonus = 20; // 5 + 20 = 25 -> 双响+10 => 35 (>=30)
    const fillers = Array.from({ length: 5 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));
    s.state.hand = [fp1, ...fillers];
    expect(s.playCard(fp1.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(getMemberCurrentScore(s.state.members[0]!)).toBe(33);
    for (let i = 0; i < 4; i += 1) expect(s.playCard(fillers[i]!.uid, { memberSlot: 1 }).ok).toBe(true);
    // V6.4-B 防沉迷手环改为软衰减：第 6 张牌不再被硬拦截，当前 5 张时独立倍率恰为 1.6 - 0.15 = 1.45
    expect(s.canPlayCard(fillers[4]!.uid, { memberSlot: 1 }).ok).toBe(true);

    const p1 = s.perform();
    // V6.5 战力探测器：阈值 35（33 < 35 不触发）
    const slot0Step = p1.steps.find((st) => st.block === 'members' && st.sourceId === PHASE1_MEMBERS[0]!.id);
    expect(slot0Step?.deltaScore).toBe(33);
    // 疯狂星期四(+0.6)
    expect(p1.teamBaseMult).toBeCloseTo(1.6, 4);
    // 防沉迷手环(第 5 张 → 1.45) × 燃魂(1.6)
    expect(p1.teamIndepMultProduct).toBeCloseTo(1.45 * 1.6, 3);
    // 草台班子：2 张(npc_tool + gray) × 6 = 12
    expect(p1.performFlatBonus).toBe(12);

    // 体力续打进入 Turn 2 → 大妈扇 ×1.8 激活
    expect(p1.overtimeGranted).toBe(true);
    const p2 = s.perform();
    // 追加回合未出牌（0 张 ≤ 4）：防沉迷手环满额 ×1.6 × 燃魂 1.6 × 大妈扇 1.8
    expect(p2.teamIndepMultProduct).toBeCloseTo(1.6 * 1.6 * 1.8, 3);
  });
});
