import { describe, expect, it } from 'vitest';
import {
  ACT1_RELICS,
  BLESSING_BY_ID,
  CARD_BY_ID,
  ENEMY_BY_ID,
  MEMBER_BY_ID,
  MYGO_MEMBERS,
  PHASE1_MEMBERS,
  RELIC_BY_ID,
  STARTER_BLESSINGS,
} from '../src/content/catalog';
import { validateStarterBlessings } from '../src/content/validate';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { BattleSession } from '../src/game/battle';
import { loadMetaProgress, markMetaAct1BossReached } from '../src/game/meta-progress';
import { rollBattleRewardRelic, rollRelicFromPool } from '../src/game/relics';
import { enterBattleReward } from '../src/game/reward';
import { RunController } from '../src/game/run-state';
import { ensureShopRoom } from '../src/game/shop';
import { WARMUP_MIC_BLESSING_ID } from '../src/game/starter-blessings';
import { renderStarterBlessingStepHtml } from '../src/ui/blessing-view';
import { renderBattleRelicBar } from '../src/ui/battle-hud';
import { renderRunHudHtml } from '../src/ui/run-hud';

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

describe('V6.2-A 开局 3 选 1 启程祝福系统（starter-blessings）', () => {
  it('12 件启程祝福数据合法且与常规遗物池 100% 隔离', () => {
    expect(STARTER_BLESSINGS).toHaveLength(12);
    expect(STARTER_BLESSINGS.filter((b) => b.slot === 'A')).toHaveLength(4);
    expect(STARTER_BLESSINGS.filter((b) => b.slot === 'B')).toHaveLength(4);
    expect(STARTER_BLESSINGS.filter((b) => b.slot === 'C')).toHaveLength(4);
    expect(validateStarterBlessings(STARTER_BLESSINGS, ACT1_RELICS)).toEqual([]);

    const blessingIds = new Set(STARTER_BLESSINGS.map((b) => b.id));
    for (const r of ACT1_RELICS) {
      expect(blessingIds.has(r.id)).toBe(false);
    }

    const rng = new MultiStreamRng('BLESSING-ISOLATION').stream('reward');
    for (let i = 0; i < 60; i += 1) {
      const rolled = rollRelicFromPool([], { act: 1, pools: ['common', 'elite', 'boss', 'event'] }, rng);
      expect(rolled).not.toBeNull();
      expect(blessingIds.has(rolled!.id)).toBe(false);
      const eliteDrop = rollBattleRewardRelic('elite', [], 1, rng);
      expect(eliteDrop && blessingIds.has(eliteDrop)).toBe(false);
    }
    const shopRun = RunController.startNew(createMemoryStorage(), { seed: 'SHOP-ISOLATION' });
    shopRun.transitionTo('map');
    shopRun.transitionTo('shop', { floor: 2 });
    const shop = ensureShopRoom(shopRun);
    expect(shop).not.toBeNull();
    expect(shop!.relics.every((r) => !blessingIds.has(r.relicId))).toBe(true);
  });

  it('渐进解锁流：首局自动装配热身麦 → 第2局 2选1 → 见Act1 Boss后永久 3选1（且 ?dev=1 自动全解锁）', () => {
    const storage = createMemoryStorage();

    // 第 1 局：跳过选择界面，自动装配热身调试麦克风
    const run1 = RunController.startNew(storage, { seed: 'META-1' });
    expect(run1.state.blessingId).toBe(WARMUP_MIC_BLESSING_ID);
    expect(run1.state.starterBlessingOffer).toBeNull();
    expect(loadMetaProgress(storage).runsStarted).toBe(1);

    // 第 2 局（未见第 1 幕 Boss）：2 选 1（A + B）
    const run2 = RunController.startNew(storage, { seed: 'META-2' });
    expect(run2.state.blessingId).toBeNull();
    expect(run2.state.starterBlessingOffer?.tier).toBe('choice_2');
    expect(run2.state.starterBlessingOffer?.optionIds).toHaveLength(2);
    expect(BLESSING_BY_ID.get(run2.state.starterBlessingOffer!.optionIds[0]!)?.slot).toBe('A');
    expect(BLESSING_BY_ID.get(run2.state.starterBlessingOffer!.optionIds[1]!)?.slot).toBe('B');

    // ?dev=1 自动全解锁 3 选 1
    const devRun = RunController.startNew(createMemoryStorage(), { seed: 'META-DEV', devMode: true });
    expect(devRun.state.starterBlessingOffer?.tier).toBe('choice_3');
    expect(devRun.state.starterBlessingOffer?.optionIds).toHaveLength(3);

    // 抵达第 1 幕 Boss 后永久解锁 3 选 1
    markMetaAct1BossReached(storage);
    const run3 = RunController.startNew(storage, { seed: 'META-3' });
    expect(run3.state.starterBlessingOffer?.tier).toBe('choice_3');
    expect(run3.state.starterBlessingOffer?.optionIds).toHaveLength(3);
    expect(BLESSING_BY_ID.get(run3.state.starterBlessingOffer!.optionIds[0]!)?.slot).toBe('A');
    expect(BLESSING_BY_ID.get(run3.state.starterBlessingOffer!.optionIds[1]!)?.slot).toBe('B');
    expect(BLESSING_BY_ID.get(run3.state.starterBlessingOffer!.optionIds[2]!)?.slot).toBe('C');
  });

  it('A1 热身调试麦克风仅前 3 场战斗降低目标分 25%，第 4 场失效', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'WARMUP-TEST' });
    const enemy = ENEMY_BY_ID.get('enemy_act1_nyanpasu')!;

    run.transitionTo('map');
    for (let i = 0; i < 3; i += 1) {
      run.transitionTo('battle', { floor: i + 1, room: { nodeKind: 'battle_easy', enemyId: enemy.id } });
      const battle = new BattleSession({
        enemy,
        members: PHASE1_MEMBERS,
        blessingId: run.state.blessingId,
        relicCounters: run.state.relicCounters,
        deck: [CARD_BY_ID.get('starter_full_play')!],
        rng: new MultiStreamRng(`WARMUP-B${i}`),
      });
      expect(battle.state.targetScore).toBe(Math.round(enemy.targetScore * 0.75));
      enterBattleReward(run, { turnsUsed: 1, maxTurns: 6, scoreEarned: 300 });
      run.transitionTo('map', { room: null });
    }

    expect(run.state.relicCounters?.warmupBattlesUsed).toBe(3);
    const battle4 = new BattleSession({
      enemy,
      members: PHASE1_MEMBERS,
      blessingId: run.state.blessingId,
      relicCounters: run.state.relicCounters,
      deck: [CARD_BY_ID.get('starter_full_play')!],
      rng: new MultiStreamRng('WARMUP-B4'),
    });
    expect(battle4.state.targetScore).toBe(enemy.targetScore);
  });

  it('A2/A3/B4/C1/C2/C3/C4 一次性开局祝福与代价精确生效', () => {
    const makeDevRun = (seed: string) => {
      const s = createMemoryStorage();
      return RunController.startNew(s, { seed, devMode: true });
    };

    // A2 演出交通补贴：+75 金币
    const rGold = makeDevRun('BLESS-A2');
    rGold.state.starterBlessingOffer!.optionIds = ['blessing_travel_stipend'];
    expect(rGold.pickStarterBlessing('blessing_travel_stipend').ok).toBe(true);
    expect(rGold.state.gold).toBe(75);

    // A3 旧琴房备忘录：移 2 全力弹奏，加 1 普通通用卡
    const rMemo = makeDevRun('BLESS-A3');
    rMemo.state.starterBlessingOffer!.optionIds = ['blessing_practice_memo'];
    expect(rMemo.pickStarterBlessing('blessing_practice_memo').ok).toBe(true);
    expect(rMemo.state.deck.filter((c) => c.defId === 'starter_full_play')).toHaveLength(3);
    expect(rMemo.state.deck).toHaveLength(15);

    // B4 彩排贴纸盒：随机 2 张初始卡贴闪膜或浮雕（浮雕补 permRetain）
    const rSticker = makeDevRun('BLESS-B4');
    rSticker.state.starterBlessingOffer!.optionIds = ['blessing_sticker_box'];
    expect(rSticker.pickStarterBlessing('blessing_sticker_box').ok).toBe(true);
    const crafted = rSticker.state.deck.filter((c) => Boolean(c.craft));
    expect(crafted).toHaveLength(2);
    for (const c of crafted) {
      expect(['foil', 'emboss']).toContain(c.craft);
      if (c.craft === 'emboss') expect(c.permRetain).toBe(true);
    }

    // C1 透支的巡演契约：+1 Elite 遗物，maxStamina = 2
    const rContract = makeDevRun('BLESS-C1');
    rContract.state.starterBlessingOffer!.optionIds = ['blessing_overdraft_contract'];
    expect(rContract.pickStarterBlessing('blessing_overdraft_contract').ok).toBe(true);
    expect(rContract.state.maxStamina).toBe(2);
    expect(rContract.state.stamina).toBe(2);
    expect(rContract.state.relicIds).toHaveLength(1);
    expect(RELIC_BY_ID.get(rContract.state.relicIds[0]!)?.relicPool).toBe('elite');

    // C2 临时替补名额：1 N → 随机 R + 1★招牌 + 1 催债传单
    const rSub = makeDevRun('BLESS-C2');
    rSub.state.starterBlessingOffer!.optionIds = ['blessing_temp_sub'];
    expect(rSub.pickStarterBlessing('blessing_temp_sub').ok).toBe(true);
    const rMembers = rSub.state.members.filter((m) => MEMBER_BY_ID.get(m.defId)?.rarity === 'R');
    expect(rMembers).toHaveLength(1);
    expect(rSub.state.deck.some((c) => c.defId === 'curse_debt_flyer')).toBe(true);
    expect(rSub.state.deck.some((c) => CARD_BY_ID.get(c.defId)?.ownerMemberId === rMembers[0]!.defId)).toBe(true);

    // C3 地下乐队盲盒：5 全力弹奏替换为 5 普通/进阶卡，当前体力 -1
    const rBlind = makeDevRun('BLESS-C3');
    rBlind.state.starterBlessingOffer!.optionIds = ['blessing_underground_blindbox'];
    expect(rBlind.pickStarterBlessing('blessing_underground_blindbox').ok).toBe(true);
    expect(rBlind.state.deck.filter((c) => c.defId === 'starter_full_play')).toHaveLength(0);
    expect(rBlind.state.deck).toHaveLength(16);
    expect(rBlind.state.stamina).toBe(2);
    expect(rBlind.state.maxStamina).toBe(3);

    // C4 突击特训券：+2 排练点 + 1 黑粉应援
    const rTrain = makeDevRun('BLESS-C4');
    rTrain.state.starterBlessingOffer!.optionIds = ['blessing_crash_training'];
    expect(rTrain.pickStarterBlessing('blessing_crash_training').ok).toBe(true);
    expect(rTrain.state.rehearsalPoints).toBe(2);
    expect(rTrain.state.deck.some((c) => c.defId === 'curse_anti_fan')).toBe(true);
  });

  it('A4/B1/B2/B3 战斗钩子（首回合多抽2、首弃+4、首回合空白筹备、紫牌离场+4）生效', () => {
    const enemy = ENEMY_BY_ID.get('enemy_act1_nyanpasu')!;

    // A4 加厚谱包：T1 多抽 2（5 -> 7）
    const deck7 = Array.from({ length: 10 }, () => CARD_BY_ID.get('starter_full_play')!);
    const bThick = new BattleSession({
      enemy,
      members: MYGO_MEMBERS,
      blessingId: 'blessing_thick_chart_bag',
      deck: deck7,
      rng: new MultiStreamRng('THICK-BAG'),
    });
    expect(bThick.state.hand).toHaveLength(7);

    // B2 便携小音箱：T1 后台顶部放入 1 张空白筹备
    const bAmp = new BattleSession({
      enemy,
      members: MYGO_MEMBERS,
      blessingId: 'blessing_portable_amp',
      deck: deck7,
      rng: new MultiStreamRng('PORTABLE-AMP'),
    });
    expect(bAmp.state.backstage[0]?.defId).toBe('token_blank_prep');

    // B1 废稿回收箱：每回合首次弃置手牌时，随机 1 名角色 +4（第 2 次弃置不再触发）
    const brute = CARD_BY_ID.get('red_brute_force')!;
    const fullPlay = CARD_BY_ID.get('starter_full_play')!;
    const bScrap = new BattleSession({
      enemy,
      members: MYGO_MEMBERS,
      blessingId: 'blessing_scrap_bin',
      deck: [brute, brute, fullPlay, fullPlay, fullPlay, fullPlay, fullPlay, fullPlay],
      rng: new MultiStreamRng('SCRAP-BIN'),
    });
    const sumBefore = bScrap.state.members.reduce((s, m) => s + m.tempBonus, 0);
    const s1 = bScrap.state.hand.find((c) => c.defId === 'red_brute_force')!;
    const others1 = bScrap.state.hand.filter((c) => c.uid !== s1.uid && c.defId === 'starter_full_play').slice(0, 2);
    expect(bScrap.playCard(s1.uid, { memberSlot: 0, preCostDiscardUids: others1.map((c) => c.uid) }).ok).toBe(true);
    const sumAfter1 = bScrap.state.members.reduce((s, m) => s + m.tempBonus, 0);
    expect(sumAfter1 - sumBefore).toBe(26); // +22 from 大力出奇迹 +4 from 废稿回收箱
    expect(bScrap.state.turnCounters.firstHandDiscardRelicTriggered).toBe(true);

    // 补抽手牌再弃 1 次，不应再次触发 +4
    bScrap.drawCards(3, true);
    const s2 = bScrap.state.hand.find((c) => c.defId === 'red_brute_force');
    const others2 = s2 ? bScrap.state.hand.filter((c) => c.uid !== s2.uid).slice(0, 2) : [];
    if (s2 && others2.length === 2) {
      expect(bScrap.playCard(s2.uid, { memberSlot: 0, preCostDiscardUids: others2.map((c) => c.uid) }).ok).toBe(true);
      const sumAfter2 = bScrap.state.members.reduce((s, m) => s + m.tempBonus, 0);
      expect(sumAfter2 - sumAfter1).toBe(22);
    }

    // B3 润喉糖礼盒：后台紫牌被消耗/离场时，随机 1 名角色 +4
    const cleanPurple = CARD_BY_ID.get('yellow_deep_breath')!;
    const bLozenge = new BattleSession({
      enemy,
      members: MYGO_MEMBERS,
      blessingId: 'blessing_lozenge_box',
      initialNervousStacks: 2,
      deck: [cleanPurple, fullPlay, fullPlay, fullPlay, fullPlay],
      rng: new MultiStreamRng('LOZENGE-BOX'),
    });
    const cardClean = bLozenge.state.hand.find((c) => c.defId === 'yellow_deep_breath')!;
    expect(bLozenge.playCard(cardClean.uid).ok).toBe(true);
    const lozSum = bLozenge.state.members.reduce((s, m) => s + m.tempBonus, 0);
    expect(lozSum).toBe(4);
  });

  it('HUD 与出发页 UI 正常复用遗物栏展示启程祝福', () => {
    const storage = createMemoryStorage();
    const run2 = RunController.startNew(createMemoryStorage(), { seed: 'UI-BLESS', devMode: true });
    const stepHtml = renderStarterBlessingStepHtml(run2.state.starterBlessingOffer!, 3, true);
    expect(stepHtml).toContain('选择启程祝福');
    expect(stepHtml).toContain('STEP 1 / 3');

    const run1 = RunController.startNew(storage, { seed: 'UI-HUD-1' });
    const hudHtml = renderRunHudHtml(run1.state);
    expect(hudHtml).toContain('hud-blessing-chip');
    expect(hudHtml).toContain('热身调试麦克风');

    if (typeof document !== 'undefined') {
      const bar = document.createElement('div');
      const b = new BattleSession({
        enemy: ENEMY_BY_ID.get('enemy_act1_nyanpasu')!,
        members: MYGO_MEMBERS,
        blessingId: 'blessing_warmup_mic',
        relicCounters: { warmupBattlesUsed: 1 },
        deck: Array.from({ length: 6 }, () => CARD_BY_ID.get('starter_full_play')!),
        rng: new MultiStreamRng('UI-HUD-B'),
      });
      renderBattleRelicBar(bar, b.state);
      expect(bar.innerHTML).toContain('blessing_warmup_mic');
      expect(bar.innerHTML).toContain('1/3');
    }
  });
});
