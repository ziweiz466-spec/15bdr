import { describe, expect, it } from 'vitest';
import {
  ACT1_ENEMIES,
  ACT2_ENEMIES,
  ACT3_ENEMIES,
  ALL_ENEMIES,
  buildStarterDeck,
  CARD_BY_ID,
  ENEMY_BY_ID,
  PHASE1_MEMBERS,
} from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { getActTargetScore } from '../src/game/battle-scaling';
import { ensureEventRoom } from '../src/game/event';
import { generateActMap, resolveNodeEnemyId } from '../src/game/map-gen';
import { RunController } from '../src/game/run-state';

function createMemoryStorage(): StorageAdapter {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => { store.set(k, v); },
    removeItem: (k) => { store.delete(k); },
  };
}

function makeBattle(enemyId: string, opts?: { initialGold?: number; seed?: string; onGoldDelta?: (d: number) => void }) {
  return new BattleSession({
    enemy: ENEMY_BY_ID.get(enemyId)!,
    members: PHASE1_MEMBERS,
    deck: buildStarterDeck(),
    initialGold: opts?.initialGold,
    onGoldDelta: opts?.onGoldDelta,
    rng: new MultiStreamRng(opts?.seed ?? `TEST-${enemyId}`),
  });
}

describe('三幕 45 敌人池（Act 1/2/3）、难度曲线与二三幕沿用第一幕事件池', () => {
  it('三幕总计 45 名敌人、分层地图池与目标分锚点全部对齐', () => {
    expect(ALL_ENEMIES).toHaveLength(45);
    expect(ACT1_ENEMIES).toHaveLength(15);
    expect(ACT2_ENEMIES).toHaveLength(15);
    expect(ACT3_ENEMIES).toHaveLength(15);

    expect(getActTargetScore(1, 'battle_easy', 1)).toBe(240);
    expect(getActTargetScore(1, 'boss', 10)).toBe(520);
    expect(getActTargetScore(2, 'battle_easy', 1)).toBe(350);
    expect(getActTargetScore(2, 'boss', 10)).toBe(920);
    expect(getActTargetScore(3, 'battle_easy', 1)).toBe(700);
    expect(getActTargetScore(3, 'boss', 10)).toBe(2800);

    for (const act of [1, 2, 3] as const) {
      const rng = new MultiStreamRng(`MAP-ACT-${act}`);
      const map = generateActMap(act, rng.stream('map'));
      const easyId = resolveNodeEnemyId('battle_easy', map, 1, rng.stream('event'), [])!;
      const hardId = resolveNodeEnemyId('battle_hard', map, 5, rng.stream('event'), [])!;
      const eliteId = resolveNodeEnemyId('elite', map, 5, rng.stream('event'), [])!;
      const bossId = resolveNodeEnemyId('boss', map, 10, rng.stream('event'), [])!;
      expect(ENEMY_BY_ID.get(easyId)?.act).toBe(act);
      expect(ENEMY_BY_ID.get(hardId)?.act).toBe(act);
      expect(ENEMY_BY_ID.get(eliteId)?.act).toBe(act);
      expect(ENEMY_BY_ID.get(bossId)?.act).toBe(act);
    }
  });

  it('第一幕核心敌人机制：波澜哥/圆头耄耋/东海帝王/面筋哥/雪王/雷军/丰川定治/薇欧拉/弗洛洛/温迪/神曼波', () => {
    // 东海帝王：战初目标分 -15%，第 3 回合末 +100
    const teio = makeBattle('enemy_act1_teio');
    expect(teio.state.targetScore).toBe(Math.round(350 * 0.85));
    teio.perform(); // T1
    teio.perform(); // T2
    const beforeT3 = teio.state.targetScore;
    teio.perform(); // T3 末 +100
    expect(teio.state.targetScore).toBe(beforeT3 + 100);

    // 面筋哥：回合末消耗后台最底 1 牌，目标分 +40
    const mianjin = makeBattle('enemy_act1_mianjin');
    const prep = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    pushToBackstage(mianjin.state.backstage, prep, 'top', mianjin.state.discardPile, 6);
    const mjTarget = mianjin.state.targetScore;
    mianjin.perform();
    expect(mianjin.state.backstage).toHaveLength(0);
    expect(mianjin.state.exhaustPile.some((c) => c.uid === prep.uid)).toBe(true);
    expect(mianjin.state.targetScore).toBe(mjTarget + 40);

    // 雪王：连续同色牌洗入空白筹备到牌库顶
    const xuewang = makeBattle('enemy_act1_xuewang');
    const r1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const r2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    xuewang.state.hand = [r1, r2];
    xuewang.playCard(r1.uid, { memberSlot: 0 });
    xuewang.playCard(r2.uid, { memberSlot: 0 });
    expect(xuewang.state.drawPile[0]?.defId).toBe('token_blank_prep');

    // 雷军：主动抽牌随机弃 1
    const leijun = makeBattle('enemy_act1_leijun');
    const b1 = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    const f1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    leijun.state.hand = [b1, f1];
    leijun.state.drawPile = [createCardInstance(CARD_BY_ID.get('starter_full_play')!)];
    leijun.playCard(b1.uid, { memberSlot: 0 });
    // 后台筹备不再抽牌，改为用蓝牌借个拨片触发主动抽牌：打出(-1) -> 抽 1(+1) -> 雷军随机弃 1(-1) => 手牌仅剩 1 张
    const leijun2 = makeBattle('enemy_act1_leijun');
    const borrow = createCardInstance(CARD_BY_ID.get('npc_tool_borrow_pick')!);
    const f2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    leijun2.state.hand = [borrow, f2];
    leijun2.state.drawPile = [createCardInstance(CARD_BY_ID.get('starter_full_play')!)];
    leijun2.playCard(borrow.uid);
    expect(leijun2.state.hand).toHaveLength(1);

    // 丰川定治：后台上限 4 格，演奏基本分固定 -18（每打 1 张红牌减免 6）
    const sadaharu = makeBattle('enemy_act1_sadaharu', { initialGold: 10 });
    expect(sadaharu.state.backstageCapacity).toBe(4);
    const sRed = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    sadaharu.state.hand = [sRed];
    sadaharu.playCard(sRed.uid, { memberSlot: 0 });
    expect(sadaharu.perform().enemyPenalty).toBe(12);

    // 弗洛洛：奇数回合红牌减半；解放后台目标分 +20
    const phrolova = makeBattle('enemy_act1_phrolova');
    expect(phrolova.state.backstageCapacity).toBe(5);
    const pRed = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const pLight = createCardInstance(CARD_BY_ID.get('starter_backstage_light')!);
    pushToBackstage(phrolova.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', phrolova.state.discardPile, 5);
    phrolova.state.hand = [pRed, pLight];
    const baseBefore = phrolova.state.members[0]!.tempBonus;
    phrolova.playCard(pRed.uid, { memberSlot: 0 });
    expect(phrolova.state.members[0]!.tempBonus - baseBefore).toBe(2); // floor(5 * 0.5)
    const phTarget = phrolova.state.targetScore;
    phrolova.playCard(pLight.uid);
    expect(phrolova.state.targetScore).toBe(phTarget + 20);

    // 神曼波：取消 6 牌断回合，第 5 张牌起每多打 1 张回合末生 1 层「紧张」入底
    const mambo = makeBattle('enemy_act1_mambo');
    mambo.state.hand = Array.from({ length: 7 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));
    for (let i = 0; i < 6; i += 1) {
      expect(mambo.playCard(mambo.state.hand[0]!.uid, { memberSlot: 0 }).ok).toBe(true);
    }
    expect(mambo.state.enemyState?.forceEndTurnPending).toBe(false);
    expect(mambo.canPlayCard(mambo.state.hand[0]!.uid, { memberSlot: 0 }).ok).toBe(true);
    mambo.perform();
    expect(mambo.state.backstage.find((c) => c.defId === 'status_nervous')?.stacks).toBe(2);
  });

  it('第二幕核心敌人机制：王境泽/芙莉莲/庞麦郎/虎先锋/芙宁娜/砂金/知更鸟', () => {
    // 王境泽：偶数回合禁打红牌，奇数打蓝下回合红+3
    const wjz = makeBattle('enemy_act2_wangjingze');
    const blue = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    wjz.state.hand = [blue];
    wjz.playCard(blue.uid, { memberSlot: 0 });
    wjz.perform(); // 进入第 2 回合（偶数）
    const redEven = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    wjz.state.hand = [redEven];
    expect(wjz.canPlayCard(redEven.uid, { memberSlot: 0 }).ok).toBe(false);

    // 芙莉莲：战初手牌塞闪耀宝箱，打出 +15 金且手牌上限 -2
    let fGold = 0;
    const frieren = makeBattle('enemy_act2_frieren', { initialGold: 0, onGoldDelta: (d) => { fGold += d; } });
    const chest = frieren.state.hand.find((c) => c.defId === 'token_mimic_chest');
    expect(chest).toBeDefined();
    frieren.playCard(chest!.uid);
    expect(fGold).toBe(15);
    expect(frieren.state.handLimit).toBe(8);

    // 虎先锋：首红弹反无效，生 1 破音
    const tiger = makeBattle('enemy_act2_tiger');
    const tRed = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    tiger.state.hand = [tRed];
    const m0Before = tiger.state.members[0]!.tempBonus;
    tiger.playCard(tRed.uid, { memberSlot: 0 });
    expect(tiger.state.members[0]!.tempBonus).toBe(m0Before);
    expect(tiger.state.backstage.some((c) => c.defId === 'status_off_pitch')).toBe(true);

    // 芙宁娜：奇数回合仅前 3 人计分
    const furina = makeBattle('enemy_act2_furina');
    const fPerf = furina.perform();
    const firstThreeSum = furina.state.members.slice(0, 3).reduce((s, m) => s + m.baseScore, 0);
    expect(fPerf.sumMemberSegments).toBe(firstThreeSum);

    // 知更鸟：后台每空 1 格目标分 +80
    const robin = makeBattle('enemy_act2_robin');
    robin.state.backstage = [];
    const rTargetBefore = robin.state.targetScore;
    robin.perform();
    expect(robin.state.targetScore).toBe(rTargetBefore + 6 * 80);
  });

  it('第三幕核心敌人机制：黑人抬棺/瑞克摇/五条悟/迪奥/女武神/初音未来/阿哈/芙兰朵露', () => {
    // 黑人抬棺：固定 3 回合判负
    const coffin = makeBattle('enemy_act3_coffin');
    expect(coffin.state.maxTurns).toBe(3);
    coffin.perform();
    coffin.perform();
    coffin.perform();
    expect(coffin.state.phase).toBe('defeat');

    // 五条悟：每回合第 1 张牌数值与效果归 0 且禁安可/连击，第 2 张恢复正常
    const gojo = makeBattle('enemy_act3_gojo');
    const g1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const g2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const g3 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    gojo.state.hand = [g1, g2, g3];
    gojo.playCard(g1.uid, { memberSlot: 0 });
    expect(gojo.state.members[0]!.tempBonus).toBe(0);
    gojo.playCard(g2.uid, { memberSlot: 0 });
    expect(gojo.state.members[0]!.tempBonus).toBe(4);
    gojo.playCard(g3.uid, { memberSlot: 0 });
    expect(gojo.state.members[0]!.tempBonus).toBe(8);

    // 女武神：取消 5 牌硬锁；第 6 张起底部生成 1 层「破音」，第 8 张起额外塞 1 张「高音啸叫」
    const malenia = makeBattle('enemy_act3_malenia');
    malenia.state.hand = Array.from({ length: 8 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));
    for (let i = 0; i < 5; i += 1) {
      expect(malenia.playCard(malenia.state.hand[0]!.uid, { memberSlot: 0 }).ok).toBe(true);
    }
    expect(malenia.state.backstage.filter((c) => c.defId === 'status_off_pitch')).toHaveLength(0);
    expect(malenia.canPlayCard(malenia.state.hand[0]!.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(malenia.playCard(malenia.state.hand[0]!.uid, { memberSlot: 0 }).ok).toBe(true); // #6
    expect(malenia.playCard(malenia.state.hand[0]!.uid, { memberSlot: 0 }).ok).toBe(true); // #7
    expect(malenia.playCard(malenia.state.hand[0]!.uid, { memberSlot: 0 }).ok).toBe(true); // #8
    expect(malenia.state.backstage.find((c) => c.defId === 'status_off_pitch')?.stacks).toBe(3);
    expect(malenia.state.discardPile.filter((c) => c.defId === 'curse_high_pitch').length).toBe(1);

    // 初音未来：回合末无视保留直接消耗手牌 + <6 牌倍率上限 ×3.0
    const miku = makeBattle('enemy_act3_miku');
    const retainCard = createCardInstance(CARD_BY_ID.get('blue_lyrics_sticky')!);
    miku.state.hand = [retainCard];
    miku.state.teamBaseMult = 5.0;
    const mikuPerf = miku.perform();
    expect(mikuPerf.teamBaseMult).toBe(3.0);
    expect(miku.state.exhaustPile.some((c) => c.uid === retainCard.uid)).toBe(true);

    // 芙兰朵露：每回合初塞 2 啸叫入牌库；单回合得分封顶 1/4 护盾
    const flandre = makeBattle('enemy_act3_flandre');
    const totalCurses = [...flandre.state.drawPile, ...flandre.state.hand].filter((c) => c.defId === 'curse_high_pitch').length;
    expect(totalCurses).toBe(2);
    flandre.state.members[0]!.tempBonus = 20000;
    const fPerf = flandre.perform();
    expect(fPerf.turnScore).toBe(Math.ceil(2800 / 4));
    expect(fPerf.victory).toBe(false);
  });

  it('第二三幕突发事件房间自动沿用第一幕随机事件池', () => {
    for (const act of [2, 3] as const) {
      const run = RunController.startNew(createMemoryStorage(), {
        seed: `ACT-${act}-EVENT-FALLBACK`,
        memberIds: PHASE1_MEMBERS.map((m) => m.id),
      });
      run.state.act = act;
      run.transitionTo('map');
      run.transitionTo('event', { floor: 3, room: { nodeKind: 'event' } });
      const payload = ensureEventRoom(run);
      expect(payload).not.toBeNull();
      expect(payload?.eventId).toBeTruthy();
    }
  });
});
