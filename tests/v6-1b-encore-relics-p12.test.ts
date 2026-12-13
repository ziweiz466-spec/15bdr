import { describe, expect, it } from 'vitest';
import {
  CARD_BY_ID,
  ENEMY_BY_ID,
  MYGO_MEMBERS,
  NPC_MEMBERS,
  PHASE1_ENEMIES,
} from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { cloneCardInstance, RESONANCE_STATUS_ID, STIFF_STATUS_ID } from '../src/game/card-encore';
import { getCardDisplayInfo } from '../src/game/card-preview';
import { RunController } from '../src/game/run-state';
import { buildBackstagePanelHtml } from '../src/ui/backstage-panel';
import { getRelicBattleCounter, getRelicRunCounter } from '../src/ui/relic-visuals';

function makeCleanEnemy(targetScore = 99999) {
  return { ...PHASE1_ENEMIES[0]!, traitId: undefined, targetScore };
}

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

describe('V6-1b 安可/复制/共振/僵直 + P1-2 六项指数升级 + 7 件新遗物与盲盒 UI', () => {
  it('1. 【安可 N】统一执行：共振消耗、双生节拍器、超载零帧踏板、先全部安可再消耗及代价零白嫖', () => {
    const s = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      memberStars: [1, 1, 1, 1, 1],
      relicIds: ['relic_zero_frame', 'relic_twin_metronome'],
      deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
      rng: new MultiStreamRng('V61B-ENCORE'),
    });

    // 放入 1 层「共振」入后台底部
    const resonance = createCardInstance(CARD_BY_ID.get(RESONANCE_STATUS_ID)!, 1);
    pushToBackstage(s.state.backstage, resonance, 'bottom', s.state.discardPile, 6);
    expect(s.state.backstage.some((c) => c.defId === RESONANCE_STATUS_ID)).toBe(true);

    // 第 1 张牌：消耗 1 张手牌代价的「全力一击」(×1.2)，同时触发「共振」+「超载零帧踏板」= 安可 2（共执行 3 次），仅弃 1 张手牌
    const f1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const f2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const strike = createCardInstance(CARD_BY_ID.get('starter_full_strike')!); // 红 ×1.2, 弃 1
    s.state.hand = [strike, f1, f2];
    s.state.members[0]!.tempBonus = 15; // 5 + 15 = 20
    expect(s.playCard(strike.uid, { memberSlot: 0, discardHandUid: f1.uid }).ok).toBe(true);
    // 20 -> floor(20*1.2)=24 -> floor(24*1.2)=28 -> floor(28*1.2)=33
    expect(s.state.members[0]!.baseScore + s.state.members[0]!.tempBonus).toBe(33);
    expect(s.state.hand).toHaveLength(1); // 仅弃掉 f1，不重复弃掉 f2
    expect(s.state.backstage.some((c) => c.defId === RESONANCE_STATUS_ID)).toBe(false); // 共振已消耗

    // 第 2 张牌：打出同色红牌「王炸破音」（带消耗），触发双生节拍器(顺色连击 安可 1)，共执行 2 次后才进消耗堆
    const overdrive = createCardInstance(CARD_BY_ID.get('red_overdrive_scream')!); // 红 ×2.4, 消耗, 弃2
    const d1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const d2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const d3 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    s.state.hand = [overdrive, d1, d2, d3];
    s.state.members[1]!.tempBonus = 1; // 高松灯 9 + 1 = 10
    expect(s.playCard(overdrive.uid, { memberSlot: 1, preCostDiscardUids: [d1.uid, d2.uid] }).ok).toBe(true);
    expect(s.state.members[1]!.baseScore + s.state.members[1]!.tempBonus).toBe(57); // floor(floor(10 * 2.4) * 2.4)
    expect(s.state.exhaustPile.some((c) => c.uid === overdrive.uid)).toBe(true);
    expect(s.state.hand).toHaveLength(1); // d3 未被重复弃掉

    // 边界：依赖代价数量的牌「底轨抽带」(底部解放紫牌再抽 1) 在持有【安可】时仅首轮吃紫牌奖励，重放不白嫖
    const res2 = createCardInstance(CARD_BY_ID.get(RESONANCE_STATUS_ID)!, 1);
    const nervous = createCardInstance(CARD_BY_ID.get('status_nervous')!, 1);
    const bluePad = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    s.state.backstage = [bluePad, nervous, res2];
    const bottomDraw = createCardInstance(CARD_BY_ID.get('blue_bottom_draw')!);
    s.state.hand = [bottomDraw];
    // 底轨抽带底解放 1(删掉 res2? 等等：res2 入底在最底 -> 先放 res2 到顶再放 nervous 到底确保 nervous 在最底)
    s.state.backstage = [bluePad, res2, nervous];
    expect(s.playCard(bottomDraw.uid).ok).toBe(true);
    // 首轮：底解放 nervous(紫)抽 1 + 紫牌奖励再抽 1 = 2；安可 1 重放：再抽 1（lastCostLiberatedColors 已清空不白嫖第 4 张）= 3 张
    expect(s.state.hand).toHaveLength(3);
  });

  it('2. 【复制】原语继承改造并默认消耗 + 新紫状态「僵直」回合初锁位及任务反转', () => {
    const s = new BattleSession({
      enemy: makeCleanEnemy(),
      members: NPC_MEMBERS.slice(0, 5),
      memberStars: [1, 1, 1, 1, 1],
      deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
      rng: new MultiStreamRng('V61B-COPY-STIFF'),
    });

    const orig = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    orig.craft = 'foil';
    orig.encoreBonus = 1;
    const copy = cloneCardInstance(orig);
    expect(copy.uid).not.toBe(orig.uid);
    expect(copy.exhaust).toBe(true);
    expect(copy.craft).toBe('foil');
    expect(copy.encoreBonus).toBe(1);
    expect(copy.isCopiedTemp).toBe(true);

    // 僵直 2 层：回合初随机锁位 2 名角色
    const stiff = createCardInstance(CARD_BY_ID.get(STIFF_STATUS_ID)!, 2);
    pushToBackstage(s.state.backstage, stiff, 'bottom', s.state.discardPile, 6);
    expect(s.state.backstage[s.state.backstage.length - 1]?.defId).toBe(STIFF_STATUS_ID);
    s.perform(); // T1 -> T2 回合初结算僵直
    expect(s.state.members.filter((m) => m.locked)).toHaveLength(2);

    // 任务反转后：下回合初不再锁位，而是随机加分
    for (const m of s.state.members) m.locked = false;
    s.state.quests.push({
      id: 'quest_middle_finger',
      name: '向世界竖起中指',
      color: 'purple',
      progress: 6,
      target: 6,
      completed: true,
      completedCount: 1,
      goalText: '',
      rewardText: '',
    });
    s.perform(); // T2 -> T3
    expect(s.state.members.filter((m) => m.locked)).toHaveLength(0);
    expect(s.state.members.some((m) => m.tempBonus >= 4)).toBe(true);
  });

  it('3. P1-2 升级：燃尽安可 / 五彩斑斓的Live(5色→每色×1.15) / 黑胶典藏版 / 贤者之石 / 手作贴膜 / 武道馆之梦', () => {
    const run = RunController.startNew(createMemoryStorage(), { seed: 'V61B-P12-RUN' });
    run.addRelic('relic_philosopher_stone');
    run.addRelic('relic_craft_kit');
    for (let i = 0; i < 5; i += 1) run.removeCardFromDeck(0); // 删 5 张 -> 贤者之石独立 ×1.10^(5-3) = ×1.21

    expect(getRelicRunCounter(run.state, 'relic_philosopher_stone').detail).toContain('×1.21');

    const s = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      relicIds: run.state.relicIds,
      relicCounters: run.state.relicCounters,
      deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
      rng: new MultiStreamRng('V61B-P12'),
    });

    // 手作贴膜套装：手牌工艺不计，仅后台 2 张工艺牌独立 ×1.12^2 = ×1.2544
    const handCraft = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    handCraft.craft = 'foil';
    s.state.hand = [handCraft];
    const bsCraft1 = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    bsCraft1.craft = 'holo';
    const bsCraft2 = createCardInstance(CARD_BY_ID.get('token_stardust')!);
    bsCraft2.craft = 'full_art';
    s.state.backstage = [bsCraft1, bsCraft2];
    expect(getRelicBattleCounter(s.state, 'relic_craft_kit').badge).toBe('2');

    // 武道馆之梦首次归 0 (于 0T 演奏给 ×1.6)，第二次归 0 (于 0T 演奏给 ×1.95)
    const budokan1 = createCardInstance(CARD_BY_ID.get('prism_budokan_dream')!);
    pushToBackstage(s.state.backstage, budokan1, 'top', s.state.discardPile, 6);
    const perf1 = s.perform(); // 贤者之石(1.21) * 手作贴膜(1.12^2)
    expect(perf1.teamIndepMultProduct).toBeCloseTo(1.21 * 1.12 * 1.12, 3);
    s.perform(); // 武道馆进入 0T
    expect(budokan1.countdown).toBe(0);
    const perfBud1 = s.perform(); // 第 1 次 0T 演奏 ×1.6 并离场
    expect(perfBud1.teamIndepMultProduct / (1.21 * 1.12 * 1.12)).toBeCloseTo(1.6, 2);

    const budokan2 = createCardInstance(CARD_BY_ID.get('prism_budokan_dream')!);
    pushToBackstage(s.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', s.state.discardPile, 6);
    pushToBackstage(s.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', s.state.discardPile, 6);
    s.state.hand.push(budokan2);
    expect(s.playCard(budokan2.uid).ok).toBe(true);
    s.perform(); // 2 -> 1
    s.perform(); // 1 -> 0 (0T)
    expect(budokan2.countdown).toBe(0);
    const perfBud2 = s.perform(); // 第 2 次 0T 演奏 ×1.95
    expect(perfBud2.steps.some((st) => st.sourceId === budokan2.uid && st.indepMult === 1.95)).toBe(true);
  });

  it('4. 7 件新遗物：二手周边箱 / 破壁重锤 / 定格相框 / 奇迹安可券 / 失控过载协议 / 闭眼瞎弹控台', () => {
    // A. 破壁重锤 + 芙兰朵露四重护盾同步缩放 + 二手周边箱 + 定格相框
    const flandre = { ...ENEMY_BY_ID.get('enemy_act3_flandre')!, targetScore: 1000 };
    const sA = new BattleSession({
      enemy: flandre,
      members: MYGO_MEMBERS,
      relicIds: ['relic_wallbreaker_hammer', 'relic_secondhand_merch', 'relic_freeze_frame'],
      deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
      rng: new MultiStreamRng('V61B-RELICS-A'),
    });
    expect(sA.state.targetScore).toBe(850); // 1000 * 0.85
    expect(sA.state.enemyState?.flandreShieldCap).toBe(Math.ceil(850 / 4));

    const snack = createCardInstance(CARD_BY_ID.get('token_yui_snack')!);
    const retainCard1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    retainCard1.retain = true;
    const retainCard2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    retainCard2.retain = true;
    sA.state.hand = [snack, retainCard1, retainCard2];
    expect(sA.playCard(snack.uid).ok).toBe(true); // 衍生物 +1 -> 二手周边箱 +4 基本分
    const perfA = sA.perform();
    expect(perfA.performFlatBonus).toBe(4);
    // 回合末保留 2 张 -> 定格相框下回合基础倍率 +0.4
    expect(sA.state.teamBaseMult).toBeCloseTo(1.4, 2);

    // B. 奇迹安可券：0 体力超时濒死触发消耗遗物，恢复 2 点体力并扣 1 点续打追加第 7 回合且 ×1.5
    const runB = RunController.startNew(createMemoryStorage(), { seed: 'V61B-MIRACLE' });
    runB.addRelic('relic_miracle_ticket');
    runB.consumeStamina(3); // 剩余 0 点体力
    const sB = new BattleSession({
      enemy: makeCleanEnemy(99999),
      members: MYGO_MEMBERS,
      relicIds: [...runB.state.relicIds],
      initialStamina: runB.state.stamina,
      onConsumeStamina: () => runB.consumeStamina(1),
      onRestoreStamina: (amt) => runB.restoreStamina(amt),
      onConsumeRelic: (id) => { runB.removeRelic(id); },
      deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
      rng: new MultiStreamRng('V61B-MIRACLE-B'),
    });
    for (let t = 1; t <= 6; t += 1) {
      const r = sB.perform();
      if (t === 6) {
        expect(r.overtimeGranted).toBe(true);
        expect(r.overtimeNotice).toContain('奇迹安可券');
      }
    }
    expect(sB.state.phase).toBe('setup');
    expect(sB.state.maxTurns).toBe(7);
    expect(runB.state.stamina).toBe(1); // 0 + 2(恢复) - 1(续打第7回合) = 1
    expect(runB.state.relicIds.includes('relic_miracle_ticket')).toBe(false);
    const r7 = sB.perform();
    expect(r7.teamIndepMultProduct).toBeCloseTo(1.5, 2);

    // C. 失控过载协议：免解放/消耗后台代价，含安可结算后才改为消耗
    const sC = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      relicIds: ['relic_overclock_protocol', 'relic_zero_frame'],
      deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
      rng: new MultiStreamRng('V61B-OVERLOAD'),
    });
    const bigAmp = createCardInstance(CARD_BY_ID.get('yellow_big_amp')!); // 需解放 2 投入后台
    const pullPlug = createCardInstance(CARD_BY_ID.get('blue_unplug')!); // 需解放 1 抽 1
    sC.state.backstage = []; // 后台全空
    sC.state.hand = [pullPlug, bigAmp];
    expect(getCardDisplayInfo(sC.state, pullPlug).costBadge).toContain('免后台代价');
    expect(sC.playCard(pullPlug.uid).ok).toBe(true); // 含超载零帧踏板安可 1 -> 抽 2 牌，随后自身消耗
    expect(sC.state.exhaustPile.some((c) => c.uid === pullPlug.uid)).toBe(true);
    expect(sC.playCard(bigAmp.uid).ok).toBe(true); // 无视解放 2 直接入后台，演完后自身消耗不进弃牌堆
    sC.perform();
    expect(sC.state.exhaustPile.some((c) => c.uid === bigAmp.uid)).toBe(true);

    // D. 闭眼瞎弹控台：多抽 1 牌 + ×1.6 + UI 隐藏卡名与颜色并支持盲点第 K 格
    const sD = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      relicIds: ['relic_blindfold_console'],
      deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
      rng: new MultiStreamRng('V61B-BLINDFOLD'),
    });
    expect(sD.state.hand).toHaveLength(6); // 5 + 1
    const hiddenCard = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    pushToBackstage(sD.state.backstage, hiddenCard, 'top', sD.state.discardPile, 6);
    const blindView = buildBackstagePanelHtml(sD.state, {
      evictionPreview: null,
      choiceMode: { candidateUids: new Set([hiddenCard.uid]), pickedUids: new Set() },
    });
    expect(blindView.isBlindfolded).toBe(true);
    expect(blindView.html).toContain('1 / 6');
    expect(blindView.html).not.toContain('后台筹备');
    expect(blindView.html).not.toContain('c-blue');
    expect(blindView.html).toContain('盲槽 #1');
    expect(blindView.html).toContain(`data-bs-uid="${hiddenCard.uid}"`);
    expect(sD.perform().teamIndepMultProduct).toBeCloseTo(1.6, 2);
  });
});
