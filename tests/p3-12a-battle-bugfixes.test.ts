import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, ENEMY_BY_ID, MEMBER_BY_ID, MYGO_MEMBERS, NPC_MEMBERS, buildStarterDeck } from '../src/content/catalog';
import type { CardDef, EnemyDef } from '../src/content/types';
import { MultiStreamRng } from '../src/core/rng';
import { countBackstageColorStacks, countBackstageDistinctColors, pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { getInitialBlankPrepForFloor } from '../src/game/battle-scaling';
import { getProjectedPerformSummary } from '../src/game/card-preview';
import { computeMemberPerformSnapshot } from '../src/game/perform-members';
import { HARMONY_STATUS_ID } from '../src/game/card-keywords';
import { countBackstagePrimaryColors, flipMemberToMask } from '../src/game/member-passives-flip';
import { getMemberCurrentScore } from '../src/game/scoring';

function card(id: string): CardDef {
  const found = CARD_BY_ID.get(id);
  if (!found) throw new Error(`Missing card: ${id}`);
  return found;
}

function makeCleanEnemy(targetScore = 9999): EnemyDef {
  return {
    id: 'enemy_p312a_dummy',
    name: '测验靶子',
    tier: 'normal',
    act: 1,
    targetScore,
    maxTurns: 6,
    traitTitle: '无',
    traitText: '无特质',
  };
}

describe('P3-12a 战斗逻辑 Bug 止血回归', () => {
  it('① 非消耗【倒计时】卡归 0 回弃牌堆后再打出重新计时，且中途离场同样重置倒计时', () => {
    const s = new BattleSession({
      enemy: { ...makeCleanEnemy(), maxTurns: 10 },
      members: MYGO_MEMBERS,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312A-CD-RESET'),
    });
    const delay = createCardInstance(card('blue_delay_pedal')); // initialCountdown: 2, 归 0 抽 2
    s.state.hand = [delay];
    s.state.drawPile = Array.from({ length: 20 }, () => createCardInstance(card('starter_full_play')));

    expect(s.playCard(delay.uid).ok).toBe(true);
    expect(delay.countdown).toBe(2);

    s.perform(); // T1 末 -> countdown = 1
    expect(delay.countdown).toBe(1);
    expect(s.state.backstage.includes(delay)).toBe(true);

    s.perform(); // T2 末 -> countdown = 0 -> T3 初进入 0T 激活态抽 2（演后回弃并重置为 2）
    expect(delay.countdown).toBe(0);
    expect(s.state.backstage.includes(delay)).toBe(true);
    s.perform();
    expect(s.state.backstage.includes(delay)).toBe(false);
    expect(s.state.discardPile.includes(delay)).toBe(true);
    expect(delay.countdown).toBe(2);
    expect(delay.countdownReady).toBe(false);

    // 二次抽到打出：应重新倒数 2 回合后再次爆发
    const idx = s.state.discardPile.indexOf(delay);
    s.state.discardPile.splice(idx, 1);
    s.state.hand = [delay];
    expect(s.playCard(delay.uid).ok).toBe(true);
    expect(delay.countdown).toBe(2);

    s.perform(); // T4 末 -> countdown = 1
    expect(delay.countdown).toBe(1);
    s.state.hand = [];
    s.state.drawPile = Array.from({ length: 12 }, () => createCardInstance(card('starter_full_play')));
    s.perform(); // T5 末 -> countdown = 0 -> T6 初再次进入 0T 触发抽 2（5 基础 + 1 乐奈芭菲 + 2 倒计时 = 8 张手牌）
    expect(delay.countdown).toBe(0);
    expect(s.state.hand.length).toBe(8);
    s.perform();
    expect(s.state.backstage.includes(delay)).toBe(false);
    expect(delay.countdown).toBe(2);

    // 中途倒数到 1 被解放离场时，同样重置回 initialCountdown=2
    const idx2 = s.state.discardPile.indexOf(delay);
    if (idx2 >= 0) s.state.discardPile.splice(idx2, 1);
    s.state.hand = [delay];
    expect(s.playCard(delay.uid).ok).toBe(true);
    s.perform(); // countdown -> 1
    expect(delay.countdown).toBe(1);
    const unplug = createCardInstance(card('blue_unplug'));
    s.state.hand.push(unplug);
    expect(s.playCard(unplug.uid).ok).toBe(true);
    expect(delay.countdown).toBe(2);
    expect(delay.countdownReady).toBe(false);
  });

  it('② N 卡搬运工离队后无被动残留，F6+ / 二三幕开场空白筹备带明确来源提示与规则标记', () => {
    const roadie = MEMBER_BY_ID.get('npc_ac_roadie')!;
    const noRoadieTeam = [
      MEMBER_BY_ID.get('member_anon')!,
      ...NPC_MEMBERS.filter((m) => m.id !== 'npc_ac_roadie').slice(0, 4),
    ];

    // 1. 队内有搬运工（F1）：注入 1 张来源为搬运工被动的空白筹备
    const withRoadie = new BattleSession({
      enemy: makeCleanEnemy(),
      members: [roadie, ...noRoadieTeam.slice(0, 4)],
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      initialBlankPrepCount: getInitialBlankPrepForFloor(1, 1),
      rng: new MultiStreamRng('P312A-ROADIE-IN'),
    });
    expect(withRoadie.state.initialBlankPrepRule).toBeFalsy();
    expect(withRoadie.state.backstage).toHaveLength(1);
    expect(withRoadie.state.backstage[0]!.originNote).toContain('器材搬运工');

    // 2. 搬运工离队后（F1–F5）：开场 0 张空白筹备，无残留
    const afterLeave = new BattleSession({
      enemy: makeCleanEnemy(),
      members: noRoadieTeam,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      initialBlankPrepCount: getInitialBlankPrepForFloor(5, 1),
      rng: new MultiStreamRng('P312A-ROADIE-OUT'),
    });
    expect(afterLeave.state.backstage).toHaveLength(0);
    expect(afterLeave.state.initialBlankPrepRule).toBeFalsy();

    // 3. 搬运工不在队但处于 F6+ 或 Act 2：场馆规则注入 1 张空白筹备并标记 initialBlankPrepRule + originNote
    const act1F6 = new BattleSession({
      enemy: makeCleanEnemy(),
      members: noRoadieTeam,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      initialBlankPrepCount: getInitialBlankPrepForFloor(6, 1),
      rng: new MultiStreamRng('P312A-F6-BLANK'),
    });
    expect(act1F6.state.initialBlankPrepRule).toBe(true);
    expect(act1F6.state.backstage).toHaveLength(1);
    expect(act1F6.state.backstage[0]!.defId).toBe('token_blank_prep');
    expect(act1F6.state.backstage[0]!.originNote).toContain('第 6 层起');

    expect(getInitialBlankPrepForFloor(1, 2)).toBe(1);
  });

  it('③ 全色（彩牌）计色改为现有异色基础上的通配 N+1（含上限与海铃原色翻面）', () => {
    expect(countBackstageDistinctColors([{ color: 'prism' }])).toBe(1);
    expect(countBackstageDistinctColors([{ color: 'red' }, { color: 'yellow' }, { color: 'blue' }])).toBe(3);
    // 已有红黄蓝 3 色时，再加 1 张彩牌应为 3 + 1 = 4（修复原固定红黄蓝导致 +0 的问题）
    expect(
      countBackstageDistinctColors([
        { color: 'red' },
        { color: 'yellow' },
        { color: 'blue' },
        { color: 'prism' },
      ]),
    ).toBe(4);
    expect(countBackstageDistinctColors([{ color: 'red' }, { color: 'red' }, { color: 'prism' }, { color: 'prism' }])).toBe(3);
    // 超过 7 种可用具体颜色时封顶为 7
    expect(
      countBackstageDistinctColors([
        { color: 'red' },
        { color: 'blue' },
        { color: 'yellow' },
        { color: 'green' },
        { color: 'purple' },
        { color: 'black' },
        { color: 'white' },
        { color: 'prism' },
      ]),
    ).toBe(7);

    // 海铃原色集齐计数：普通彩牌为 N+1 通配，3★招牌卡【全能雇佣兵】视作三色
    expect(countBackstagePrimaryColors([{ color: 'prism', defId: 'sig_umiri_1' }])).toBe(1);
    expect(
      countBackstagePrimaryColors([
        { color: 'red', defId: 'starter_full_play' },
        { color: 'yellow', defId: 'starter_backstage_light' },
        { color: 'prism', defId: 'sig_umiri_1' },
      ]),
    ).toBe(3);
    expect(countBackstagePrimaryColors([{ color: 'prism', defId: 'sig_umiri_3' }])).toBe(3);
  });

  it('④A 离场加分/加倍率跨阶段结算归属：虹夏清紫同步手牌上限、面筋哥回合末消耗顺延至下回合', () => {
    // 1. 虹夏 2★ 解放时从后台底部清除 1 层紫牌（2层降为1层；再清1层后完全消失并恢复手牌上限且计入 backstageLeftCount）
    const sNijika = new BattleSession({
      enemy: makeCleanEnemy(),
      members: [MEMBER_BY_ID.get('member_nijika')!, ...MYGO_MEMBERS.slice(0, 4)],
      memberStars: [2, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312A-NIJIKA-LEAVE'),
    });
    const distracted = createCardInstance(card('status_distracted'), 2);
    const prep1 = createCardInstance(card('token_blank_prep'));
    const prep2 = createCardInstance(card('token_blank_prep'));
    pushToBackstage(sNijika.state.backstage, distracted, 'top', sNijika.state.discardPile, 6);
    pushToBackstage(sNijika.state.backstage, prep1, 'top', sNijika.state.discardPile, 6);
    pushToBackstage(sNijika.state.backstage, prep2, 'top', sNijika.state.discardPile, 6);
    const unplug = createCardInstance(card('blue_unplug'));
    const unplug2 = createCardInstance(card('blue_unplug'));
    sNijika.state.hand = [unplug];
    expect(sNijika.playCard(unplug.uid).ok).toBe(true);
    expect(sNijika.state.backstage.find((c) => c.defId === 'status_distracted')?.stacks).toBe(1);
    expect(sNijika.state.turnCounters.backstageLeftCount).toBe(1);
    // 2★ 每回合限 1 次；下一回合解决剩余 1 层走神的抽弃提示后再解放，彻底清掉最后 1 层走神并恢复手牌上限
    sNijika.perform();
    if (sNijika.state.pendingChoice?.kind === 'distracted_discard') {
      const pick = sNijika.state.hand.slice(0, sNijika.state.pendingChoice.count).map((c) => c.uid);
      expect(sNijika.resolvePendingChoice({ kind: 'distracted_discard', discardHandUids: pick }).ok).toBe(true);
    }
    sNijika.state.hand = [unplug2];
    expect(sNijika.playCard(unplug2.uid)).toEqual({ ok: true });
    expect(sNijika.state.backstage.some((c) => c.defId === 'status_distracted')).toBe(false);
    expect(sNijika.state.handLimit).toBe(10); // 走神全部清掉后手牌上限保持 10
    expect(sNijika.state.turnCounters.backstageLeftCount).toBe(2); // T2 解放 prep1 + 彻底清除走神 = 2

    // 2. 面筋哥回合末消耗后台底部的绿状态牌：神秘假面残片(+0.4)与里·祥子(×1.2)应顺延至下一回合，不被清零
    const sMianjin = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_act1_mianjin')!,
      members: [MEMBER_BY_ID.get('member_sakiko')!, ...MYGO_MEMBERS.slice(0, 4)],
      memberStars: [2, 1, 1, 1, 1],
      relicIds: ['relic_mask_shard'],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312A-MIANJIN-LEAVE'),
    });
    flipMemberToMask(sMianjin.state, 'member_sakiko');
    pushToBackstage(
      sMianjin.state.backstage,
      createCardInstance(card(HARMONY_STATUS_ID), 1),
      'top',
      sMianjin.state.discardPile,
      6,
    );
    sMianjin.perform(); // T1 末面筋哥消耗后台底部的和声
    expect(sMianjin.state.turn).toBe(2);
    expect(sMianjin.state.teamBaseMult).toBeCloseTo(1.4, 4); // 神秘假面残片 +0.4 顺延到第 2 回合
    expect(sMianjin.state.teamIndepMults).toContain(1.2); // 里·祥子 2★ ×1.2 顺延到第 2 回合
    expect(sMianjin.state.turnCounters.backstageLeftCount).toBe(1);
    const t2Perf = sMianjin.perform();
    expect(t2Perf.teamBaseMult).toBeCloseTo(1.4, 4);
    expect(t2Perf.teamIndepMultProduct).toBeCloseTo(1.2, 4);
  });

  it('④B 后台状态牌统一按层数 (stacks) 统计：波奇/菊里/仁菜/RUPA/初华/越吵越嗨/防啸叫抑制器', () => {
    const s = new BattleSession({
      enemy: makeCleanEnemy(),
      members: [
        MEMBER_BY_ID.get('member_bocchi')!,
        MEMBER_BY_ID.get('member_kikuri')!,
        MEMBER_BY_ID.get('member_rupa')!,
        MEMBER_BY_ID.get('member_uika')!,
        MEMBER_BY_ID.get('member_nina')!,
      ],
      memberStars: [1, 1, 1, 1, 1],
      relicIds: ['relic_feedback_suppressor'],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312A-STACKS'),
    });
    flipMemberToMask(s.state, 'member_uika');
    // 压入 3 层「紧张」（合并为 1 格 stacks=3）与 2 层「和声」（合并为 1 格 stacks=2）
    pushToBackstage(s.state.backstage, createCardInstance(card('status_nervous'), 3), 'top', s.state.discardPile, 6);
    pushToBackstage(s.state.backstage, createCardInstance(card(HARMONY_STATUS_ID), 2), 'top', s.state.discardPile, 6);
    expect(s.state.backstage).toHaveLength(2);
    expect(countBackstageColorStacks(s.state.backstage, ['purple'])).toBe(3);
    expect(countBackstageColorStacks(s.state.backstage, ['green', 'purple'])).toBe(5);

    // 越吵越嗨：3 层紫牌 -> 全队 +12（不是 +4）
    const bocchiBefore = getMemberCurrentScore(s.state.members[0]!);
    const hype = createCardInstance(card('red_louder_fight'));
    s.state.hand = [hype];
    expect(s.playCard(hype.uid).ok).toBe(true);
    expect(getMemberCurrentScore(s.state.members[0]!)).toBe(bocchiBefore + 12);

    // 预览与实际演奏均按层数计算：
    // 波奇(1★, 1号位)：基础 9 + 越吵越嗨 12 + 社恐结界(3×6=18) + 防啸叫(3×4=12) = 51（RUPA 在 3 号位仅覆盖 2/3/4 号位）
    // 菊里(1★, 2号位)：基础 9 + 越吵越嗨 12 + RUPA(5×3=15) + 防啸叫(3×4=12) = 48
    // RUPA(1★, 3号位)：基础 8 + 越吵越嗨 12 + RUPA(5×3=15) + 防啸叫(3×4=12) = 47
    // 菊里(1★)：3 层紫牌 -> 基础倍率 +0.45 (1.45)
    // 初华 里·Doloris(1★)：3 层紫牌 -> 独立倍率 1.08^3
    const snap = computeMemberPerformSnapshot(s.state);
    expect(snap.entries[0]?.score).toBe(51);
    expect(snap.entries[1]?.score).toBe(48);
    expect(snap.entries[2]?.score).toBe(47);
    const proj = getProjectedPerformSummary(s.state);
    expect(proj.baseMult).toBeCloseTo(1.45, 2);
    expect(proj.indepMult).toBeCloseTo(Number(Math.pow(1.08, 3).toFixed(2)), 2);

    // 再测仁菜 1★ 招牌卡消耗全部紫牌：消耗 1 格 3 层紧张 -> 按 3 层计算 1.12^3 = 1.4049
    const sigNina1 = createCardInstance(card('sig_nina_1'));
    s.state.hand = [sigNina1];
    expect(s.playCard(sigNina1.uid).ok).toBe(true);
    expect(s.state.teamIndepMults).toContain(Number(Math.pow(1.12, 3).toFixed(4)));
  });

  it('⑤ 神曼波（回合末）与薇欧拉（回合初）改为向后台直接投入 1 层「紧张」，不再洗入牌库卡手牌', () => {
    const mambo = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_act1_mambo')!,
      members: [MEMBER_BY_ID.get('member_nina')!, ...MYGO_MEMBERS.slice(0, 4)],
      memberStars: [1, 1, 1, 1, 1],
      relicIds: ['relic_soul_gem'],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312A-MAMBO-BS'),
    });
    // 打满 5 张触发神曼波第 5 张超额：回合末向后台底部投入 1 层紧张，不洗入牌库
    mambo.state.hand = Array.from({ length: 5 }, () => createCardInstance(card('starter_full_play')));
    for (let i = 0; i < 5; i += 1) {
      expect(mambo.playCard(mambo.state.hand[0]!.uid, { memberSlot: 0 }).ok).toBe(true);
    }
    mambo.perform(); // T1 末向后台投入 1 层紧张
    expect(mambo.state.drawPile.some((c) => c.defId === 'status_nervous')).toBe(false);
    expect(mambo.state.hand.some((c) => c.defId === 'status_nervous')).toBe(false);
    expect(mambo.state.backstage.find((c) => c.defId === 'status_nervous')?.stacks).toBe(1);
    expect(mambo.state.battleCounters.purpleGeneratedOrConsumed).toBeGreaterThanOrEqual(1);
    expect(mambo.state.teamBaseMult).toBeCloseTo(1.2, 4); // 灵魂宝石响应敌方生成紫牌

    const viola = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_act1_viola')!,
      members: MYGO_MEMBERS,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312A-VIOLA-BS'),
    });
    expect(viola.state.drawPile.some((c) => c.defId === 'token_stage_fright')).toBe(false);
    expect(viola.state.backstage.some((c) => c.defId === 'token_stage_fright')).toBe(true);
  });
});
