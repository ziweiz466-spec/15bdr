import { describe, expect, it } from 'vitest';
import {
  CARD_BY_ID,
  ENEMY_BY_ID,
  HTT_MEMBERS,
  KESSOKU_MEMBERS,
} from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance } from '../src/game/battle';

function makeBandBattle(
  members: typeof KESSOKU_MEMBERS,
  stars: (1 | 2 | 3)[] = [1, 1, 1, 1, 1],
  initialGold = 50,
  onGoldDelta?: (delta: number) => void,
) {
  const enemy = { ...ENEMY_BY_ID.get('enemy_act1_bolange')!, targetScore: 9999 };
  const filler = CARD_BY_ID.get('starter_full_play')!;
  return new BattleSession({
    enemy,
    members,
    memberStars: stars,
    deck: Array.from({ length: 12 }, () => filler),
    initialGold,
    onGoldDelta,
    rng: new MultiStreamRng('p3-10c-seed'),
  });
}

describe('P3-10c 结束乐队（5人）与 HTT（5人）被动与进化招牌卡', () => {
  it('1. 结束乐队：后藤一里（1/5号位紫牌+移至3号位锁位×）、喜多（按色加邻位）、广井菊里（紫牌倍率）', () => {
    const session = makeBandBattle(KESSOKU_MEMBERS, [2, 2, 1, 2, 2], 50);
    // 0:波奇 1:喜多 2:虹夏(1★不主动清紫) 3:凉 4:菊里；给后台放 2 张紫牌（紧张+破音）和 1 张蓝牌（共 2 色）
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('status_nervous')!, 1), 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('status_off_pitch')!, 1), 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!), 'top', session.state.discardPile, 6);

    const res = session.perform();
    // 波奇(2★)在 1 号位：9 + 2紫×9 = 27；喜多(2★)在 2 号位给左右(波奇+虹夏)各 +2色×3=+6 -> 波奇 33，虹夏 6+6=12
    expect(res.steps.find((s) => s.sourceId === 'member_bocchi')?.deltaScore).toBe(33);
    expect(res.steps.find((s) => s.sourceId === 'member_nijika')?.deltaScore).toBe(12);
    // 广井菊里(2★)：2 层紫牌 -> +0.4 基础倍率，破音 -0.15 -> 1.25
    expect(res.teamBaseMult).toBeCloseTo(1.25, 2);

    // 第 2 回合测试波奇 2★ 招牌卡：V6.5 实时 ×2.3 -> floor((9+18)*2.3) = 62
    const sigBocchi = createCardInstance(CARD_BY_ID.get('sig_bocchi_2')!);
    session.state.hand.push(sigBocchi);
    expect(session.playCard(sigBocchi.uid).ok).toBe(true);
    const bocchi = session.state.members.find((m) => m.defId === 'member_bocchi')!;
    expect(bocchi.slotIndex).toBe(2);
    expect(bocchi.locked).toBe(true);
    expect(bocchi.baseScore + bocchi.tempBonus).toBe(Math.floor((9 + 18) * 2.3));
  });

  it('2. 结束乐队：山田凉战中花金币/弃牌加分，伊地知虹夏 3★ 解放抽 1 清紫牌 & 数值翻倍', () => {
    let goldDeltaSum = 0;
    const session = makeBandBattle(KESSOKU_MEMBERS, [3, 3, 3, 3, 3], 30, (d) => {
      goldDeltaSum += d;
    });
    const sigRyo = createCardInstance(CARD_BY_ID.get('sig_ryo_1')!);
    session.state.hand.push(sigRyo);
    const ryo = session.state.members.find((m) => m.defId === 'member_ryo')!;
    const ryoBefore = ryo.baseScore + ryo.tempBonus;
    expect(session.playCard(sigRyo.uid).ok).toBe(true);
    expect(goldDeltaSum).toBe(-10);
    expect(session.state.enemyState?.availableGold).toBe(20);
    // 凉 3★ 被动花金币 +9，招牌卡 1★ 自身 +10 -> 共 +19
    expect(ryo.baseScore + ryo.tempBonus).toBe(ryoBefore + 19);

    // 虹夏 3★：后台放 1 张全力弹奏(+4)在顶、1 张紧张(紫)在底；V6.5 改为本回合下次结算 2 次 + 清底部 1 层紫牌
    const playCard = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('status_nervous')!, 1), 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, playCard, 'top', session.state.discardPile, 6);
    const sigNijika3 = createCardInstance(CARD_BY_ID.get('sig_nijika_3')!);
    session.state.hand.push(sigNijika3);
    expect(session.playCard(sigNijika3.uid, { retrieveBackstageUids: [playCard.uid] }).ok).toBe(true);
    expect(playCard.doubleNextPlay).toBe(true);
    // 打出被赋予本回合双倍结算的全力弹奏(+4 触发两次 -> +8)
    const beforeScore = session.state.members[0]!.baseScore + session.state.members[0]!.tempBonus;
    expect(session.playCard(playCard.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.state.members[0]!.baseScore + session.state.members[0]!.tempBonus).toBe(beforeScore + 8);

    // 解放 1 触发虹夏 3★ 被动：抽 1 并清除后台紫牌
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', session.state.discardPile, 6);
    const light = createCardInstance(CARD_BY_ID.get('starter_backstage_light')!);
    session.state.hand.push(light);
    expect(session.playCard(light.uid).ok).toBe(true);
    expect(session.state.backstage.some((c) => c.defId === 'status_nervous')).toBe(false);
  });

  it('3. HTT：平泽唯消耗灰牌加分与乘算、琴吹紬特制草莓蛋糕、秋山澪保留生余韵与取回爆发', () => {
    const session = makeBandBattle(HTT_MEMBERS, [3, 3, 3, 3, 3]);
    // 琴吹紬 3★ 回合初生成 2 张特制草莓蛋糕
    const cakes = session.state.hand.filter((c) => c.defId === 'token_strawberry_cake_plus');
    expect(cakes).toHaveLength(2);

    // 唯 3★ + 紬 3★：唯回合初生 2 张小点心，紬生 2 张特制蛋糕；全部打出消耗累计 4 张白牌（均为衍生物）
    const snacks = session.state.hand.filter((c) => c.defId === 'token_yui_snack');
    expect(snacks).toHaveLength(2);
    const yui = session.state.members.find((m) => m.defId === 'member_yui')!;
    for (const sCard of snacks) expect(session.playCard(sCard.uid).ok).toBe(true);
    for (const cCard of cakes) expect(session.playCard(cCard.uid, { memberSlot: yui.slotIndex }).ok).toBe(true);
    // 消耗 4 张白牌：唯被动 +56、小点心 2×4=+8、特制蛋糕 2×7=+14、紬 3★ 永久 +4 -> 当前分 9+4+78=91
    const scoreBeforeSig = yui.baseScore + yui.permBonus + yui.tempBonus;
    expect(yui.permBonus).toBe(4);
    expect(scoreBeforeSig).toBe(91);

    // 打出 3★ 招牌卡【轻飘飘时间】：已消耗 4 张白牌 → ceil(4/2)=2 次 → 实时 ×1.55^2
    const sigYui3 = createCardInstance(CARD_BY_ID.get('sig_yui_3')!);
    session.state.hand.push(sigYui3);
    expect(session.playCard(sigYui3.uid).ok).toBe(true);
    expect(yui.baseScore + yui.permBonus + yui.tempBonus).toBe(Math.floor(scoreBeforeSig * Math.pow(1.55, 2)));

    // 秋山澪 3★：手牌保留 1 张 sig_mio_3，回合末生 2 层余韵且下回合自身 +4
    const sigMio3 = createCardInstance(CARD_BY_ID.get('sig_mio_3')!);
    session.state.hand.push(sigMio3);
    session.perform();
    const mio = session.state.members.find((m) => m.defId === 'member_mio')!;
    expect(mio.tempBonus).toBeGreaterThanOrEqual(4);
    expect(session.state.backstage.some((c) => c.defId === 'status_afterglow' && c.stacks >= 2)).toBe(true);
  });

  it('4. HTT：田井中律第 3 张红蓝牌抽 1+全队+2，中野梓在 2/4 号位同步 3 号位红牌增益', () => {
    const session = makeBandBattle(HTT_MEMBERS, [2, 2, 2, 2, 2]);
    // 把中野梓换到 2 号位（slotIndex 1）
    const azusaSlot = session.state.members.find((m) => m.defId === 'member_azusa')!.slotIndex;
    if (azusaSlot !== 1) session.swapMembers(azusaSlot, 1);

    const azusa = session.state.members[1]!;
    const center = session.state.members[2]!;
    const azusaBefore = azusa.baseScore + azusa.tempBonus;
    const centerBefore = center.baseScore + center.tempBonus;

    // V6.5 田井中律 2★：第 3 张红/蓝牌抽 1、推进爆发倒计时 1 回合、随机 2 人 +3
    const reds = session.state.hand.filter((c) => c.defId === 'starter_full_play').slice(0, 3);
    for (const r of reds) {
      expect(session.playCard(r.uid, { memberSlot: 2 }).ok).toBe(true);
    }
    expect(center.baseScore + center.tempBonus).toBeGreaterThanOrEqual(centerBefore + 12);
    expect(azusa.baseScore + azusa.tempBonus).toBeGreaterThanOrEqual(azusaBefore + 9);
    const teamTempGainSum = session.state.members.reduce((s, m) => s + m.tempBonus, 0);
    // 12(center) + 9(azusa) + 2*3(律2★随机2人+3) = 27
    expect(teamTempGainSum).toBe(12 + 9 + 6);
  });
});
