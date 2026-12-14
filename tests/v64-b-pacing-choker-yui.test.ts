import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, ENEMY_BY_ID, MEMBER_BY_ID, NPC_MEMBERS } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { buildCardDynamicPreviewSuffix } from '../src/game/card-dynamic-preview';
import { getCardDisplayInfo } from '../src/game/card-preview';
import { generateActMap } from '../src/game/map-gen';
import { getBattleWhiteConsumedCount } from '../src/game/member-passives-exp';
import { calcSoftDecayRelicMult } from '../src/game/relic-hooks-v6';
import { evaluateMemberVisualState } from '../src/ui/four-dim-fx';
import { evaluateRelicVisualState, getRelicBattleCounter } from '../src/ui/relic-visuals';

function makeCleanEnemy(targetScore = 9999) {
  return { ...ENEMY_BY_ID.get('enemy_cold_crowd')!, targetScore, traitId: undefined, maxTurns: 6 };
}

describe('V6.4-B：地图节奏 + 防沉迷手环软衰减 + 平泽唯重构', () => {
  it('1. 地图节奏：F4–F7 排练岔路提升、F9 分化抉择层、Act 3 商店后移至 F7–F8 终局整备', () => {
    let act3EarlyShops = 0;
    let act3LateShops = 0;
    let midRehearsalTotal = 0;
    const SAMPLES = 80;

    for (const act of [1, 2, 3] as const) {
      for (let i = 0; i < SAMPLES; i += 1) {
        const map = generateActMap(act, new MultiStreamRng(`V64B-MAP-${act}-${i}`).stream('map'));
        const f4to7 = map.nodes.filter((n) => n.floor === 4 || n.floor === 5 || n.floor === 7);
        const rehCnt = f4to7.filter((n) => n.kind === 'rehearsal').length;
        expect(rehCnt).toBeGreaterThanOrEqual(1);
        midRehearsalTotal += rehCnt;

        const f9 = map.nodes.filter((n) => n.floor === 9);
        expect(f9.some((n) => n.kind === 'rehearsal')).toBe(true);
        if (f9.length >= 2) {
          expect(new Set(f9.map((n) => n.kind)).size).toBeGreaterThanOrEqual(2);
        }

        if (act === 3) {
          const f2to3 = map.nodes.filter((n) => n.floor === 2 || n.floor === 3);
          const f7to8 = map.nodes.filter((n) => n.floor === 7 || n.floor === 8);
          act3EarlyShops += f2to3.filter((n) => n.kind === 'shop').length;
          const lateShops = f7to8.filter((n) => n.kind === 'shop').length;
          expect(lateShops).toBeGreaterThanOrEqual(1);
          act3LateShops += lateShops;
        }
      }
    }

    expect(midRehearsalTotal / (SAMPLES * 3)).toBeGreaterThan(1.4);
    expect(act3LateShops).toBeGreaterThan(act3EarlyShops * 2);
  });

  it('2. 防沉迷手环软衰减：≤4 张 ×1.60，第 5 张起每多打 1 张 -0.15，保底 ×1.00 且不拦截出牌', () => {
    const spec = { baseMult: 1.6, decayStartAtPlay: 5, decayPerPlay: 0.15, minMult: 1.0 };
    expect(calcSoftDecayRelicMult(0, spec)).toBe(1.6);
    expect(calcSoftDecayRelicMult(4, spec)).toBe(1.6);
    expect(calcSoftDecayRelicMult(5, spec)).toBe(1.45);
    expect(calcSoftDecayRelicMult(6, spec)).toBe(1.3);
    expect(calcSoftDecayRelicMult(7, spec)).toBe(1.15);
    expect(calcSoftDecayRelicMult(8, spec)).toBe(1.0);
    expect(calcSoftDecayRelicMult(10, spec)).toBe(1.0);

    const makeRun = (playCount: number) => {
      const s = new BattleSession({
        enemy: makeCleanEnemy(),
        members: [NPC_MEMBERS[0]!, NPC_MEMBERS[1]!, NPC_MEMBERS[2]!, NPC_MEMBERS[3]!, NPC_MEMBERS[4]!],
        relicIds: ['relic_velvet_choker'],
        deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
        rng: new MultiStreamRng(`V64B-CHOKER-${playCount}`),
      });
      s.state.hand = Array.from({ length: Math.max(playCount, 1) }, () =>
        createCardInstance(CARD_BY_ID.get('starter_full_play')!),
      );
      for (let i = 0; i < playCount; i += 1) {
        expect(s.playCard(s.state.hand[0]!.uid, { memberSlot: 0 }).ok).toBe(true);
      }
      return s;
    };

    const s4 = makeRun(4);
    expect(evaluateRelicVisualState(s4.state, 'relic_velvet_choker')).toBe('active');
    expect(getRelicBattleCounter(s4.state, 'relic_velvet_choker').badge).toBe('×1.6');
    expect(s4.perform().teamIndepMultProduct).toBeCloseTo(1.6, 4);

    const s6 = makeRun(6);
    expect(evaluateRelicVisualState(s6.state, 'relic_velvet_choker')).toBe('ready');
    expect(getRelicBattleCounter(s6.state, 'relic_velvet_choker').badge).toBe('×1.3');
    expect(s6.perform().teamIndepMultProduct).toBeCloseTo(1.3, 4);

    const s9 = makeRun(9);
    expect(evaluateRelicVisualState(s9.state, 'relic_velvet_choker')).toBe('spent');
    expect(getRelicBattleCounter(s9.state, 'relic_velvet_choker').badge).toBe('×1');
    expect(s9.perform().teamIndepMultProduct).toBeCloseTo(1.0, 4);
  });

  it('3. 平泽唯重构：1★/2★/3★ 被动 +6/+10/+14（3★ 全队 ×1.08）与招牌卡按全战已消耗白牌每 2 张向上取整（至少 1 次）×1.30/1.40/1.55', () => {
    const makeYuiSession = (star: 1 | 2 | 3) =>
      new BattleSession({
        enemy: makeCleanEnemy(),
        members: [
          MEMBER_BY_ID.get('member_yui')!,
          NPC_MEMBERS[0]!,
          NPC_MEMBERS[1]!,
          NPC_MEMBERS[2]!,
          NPC_MEMBERS[3]!,
        ],
        memberStars: [star, 1, 1, 1, 1],
        deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
        rng: new MultiStreamRng(`V64B-YUI-${star}`),
      });

    // 1★：回合初 1 张小点心；0 张已消耗白牌打 sig_yui_1 仍至少触发 1 次 ×1.30
    const s1 = makeYuiSession(1);
    const yui1 = s1.state.members[0]!;
    expect(s1.state.hand.filter((c) => c.defId === 'token_yui_snack')).toHaveLength(1);
    const sig1 = createCardInstance(CARD_BY_ID.get('sig_yui_1')!);
    s1.state.hand.push(sig1);
    expect(buildCardDynamicPreviewSuffix(s1.state, sig1)).toBe('（当前：×1.3）');
    expect(s1.playCard(sig1.uid).ok).toBe(true);
    expect(yui1.baseScore + yui1.tempBonus).toBe(Math.floor(9 * 1.3));

    // 打小点心消耗 1 张白牌：1★ 自身 +4(点心) +6(被动) = +10；已消耗白牌=1
    const snack1 = s1.state.hand.find((c) => c.defId === 'token_yui_snack')!;
    const beforeSnack1 = yui1.baseScore + yui1.tempBonus;
    expect(s1.playCard(snack1.uid).ok).toBe(true);
    expect(yui1.baseScore + yui1.tempBonus).toBe(beforeSnack1 + 10);
    expect(getBattleWhiteConsumedCount(s1.state)).toBe(1);
    expect(evaluateMemberVisualState(s1.state, yui1).hint).toBe('已消白×1');

    // 2★：每消耗白牌 +10；消耗 3 张白牌（含后台离场销毁的空白筹备）→ ceil(3/2)=2 次 → ×1.40^2
    const s2 = makeYuiSession(2);
    const yui2 = s2.state.members[0]!;
    const snack2 = s2.state.hand.find((c) => c.defId === 'token_yui_snack')!;
    expect(s2.playCard(snack2.uid).ok).toBe(true);
    expect(yui2.baseScore + yui2.tempBonus).toBe(9 + 4 + 10);
    const cake = createCardInstance(CARD_BY_ID.get('token_strawberry_cake')!);
    s2.state.hand.push(cake);
    expect(s2.playCard(cake.uid, { memberSlot: 0 }).ok).toBe(true);
    // 后台塞入 1 张空白筹备（离场销毁白牌），用燃尽安可消耗之，验证仍计入全战白牌消耗计数
    pushToBackstage(s2.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', s2.state.discardPile, 6);
    const burnout = createCardInstance(CARD_BY_ID.get('red_burnout_encore')!);
    s2.state.hand.push(burnout);
    expect(s2.playCard(burnout.uid).ok).toBe(true);
    expect(getBattleWhiteConsumedCount(s2.state)).toBe(3);

    const sig2 = createCardInstance(CARD_BY_ID.get('sig_yui_2')!);
    s2.state.hand.push(sig2);
    expect(buildCardDynamicPreviewSuffix(s2.state, sig2)).toBe('（当前：×1.96）');
    expect(getCardDisplayInfo(s2.state, sig2).conditionBadge).toBe('已消 3 白牌：×1.96');
    const scoreBeforeSig2 = yui2.baseScore + yui2.tempBonus;
    expect(s2.playCard(sig2.uid).ok).toBe(true);
    expect(yui2.baseScore + yui2.tempBonus).toBe(Math.floor(scoreBeforeSig2 * Math.pow(1.4, 2)));

    // 3★：累计消耗 5 张白牌 → ceil(5/2)=3 次 → ×1.55^3
    const s3 = makeYuiSession(3);
    const yui3 = s3.state.members[0]!;
    expect(s3.state.hand.filter((c) => c.defId === 'token_yui_snack')).toHaveLength(2);
    for (let i = 0; i < 3; i += 1) {
      s3.state.hand.push(createCardInstance(CARD_BY_ID.get('token_yui_snack')!));
    }
    const allSnacks = s3.state.hand.filter((c) => c.defId === 'token_yui_snack');
    for (const sn of allSnacks) expect(s3.playCard(sn.uid).ok).toBe(true);
    expect(getBattleWhiteConsumedCount(s3.state)).toBe(5);
    expect(s3.state.teamIndepMults).toHaveLength(5);

    const sig3 = createCardInstance(CARD_BY_ID.get('sig_yui_3')!);
    s3.state.hand.push(sig3);
    expect(buildCardDynamicPreviewSuffix(s3.state, sig3)).toBe('（当前：×3.72）');
    const scoreBeforeSig3 = yui3.baseScore + yui3.tempBonus;
    expect(s3.playCard(sig3.uid).ok).toBe(true);
    expect(yui3.baseScore + yui3.tempBonus).toBe(Math.floor(scoreBeforeSig3 * Math.pow(1.55, 3)));
  });
});
