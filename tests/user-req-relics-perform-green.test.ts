import { describe, expect, it } from 'vitest';
import { buildStarterDeck, CARD_BY_ID, ENEMY_BY_ID, MEMBER_BY_ID, PHASE1_MEMBERS } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { RunController } from '../src/game/run-state';

function createMemoryStorage(): StorageAdapter {
  const raw = new Map<string, string>();
  return {
    getItem: (key) => raw.get(key) ?? null,
    setItem: (key, value) => { raw.set(key, value); },
    removeItem: (key) => { raw.delete(key); },
  };
}
import { renderMemberCassetteInnerHtml } from '../src/ui/member-card-renderer';
import {
  evaluateRelicVisualState,
  getRelicBattleCounter,
  getRelicRunCounter,
} from '../src/ui/relic-visuals';

describe('遗物计数器/失效变灰 + 演奏前角色能力结算 + 绿色状态入底', () => {
  it('1. 遗物各自计数器正确追踪，且一次性/耗尽遗物失效后状态为 spent（变灰）', () => {
    const enemy = { ...ENEMY_BY_ID.get('enemy_cold_crowd')!, traitId: undefined, targetScore: 9999 };
    const session = new BattleSession({
      enemy,
      members: PHASE1_MEMBERS,
      memberLevels: [1, 1, 1, 1, 1],
      relicIds: [
        'relic_spare_pick',
        'relic_eco_metronome',
        'relic_used_tuner',
        'relic_iem_monitor',
        'relic_crazy_thursday',
        'relic_pinhaofan',
        'relic_dual_mixer',
        'relic_konbini_stamp',
      ],
      relicCounters: { konbiniStamps: 3 },
      initialGold: 100, // > 50，疯狂星期四收据本场直接失效
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('RELIC-COUNTER-TEST'),
    });

    // 开局一次性遗物已触发 -> spent
    expect(evaluateRelicVisualState(session.state, 'relic_spare_pick')).toBe('spent');
    expect(evaluateRelicVisualState(session.state, 'relic_eco_metronome')).toBe('spent');
    expect(getRelicBattleCounter(session.state, 'relic_spare_pick').badge).toBe('✓');

    // 金币 > 50 时疯狂星期四收据失效 -> spent
    expect(evaluateRelicVisualState(session.state, 'relic_crazy_thursday')).toBe('spent');
    expect(getRelicBattleCounter(session.state, 'relic_crazy_thursday').badge).toBe('×');

    // 便利店集点卡修复键名后应激活并显示 3
    expect(evaluateRelicVisualState(session.state, 'relic_konbini_stamp')).toBe('active');
    expect(getRelicBattleCounter(session.state, 'relic_konbini_stamp').badge).toBe('3');

    // 15 块拼好饭：T1-T2 active，T3 spent
    expect(evaluateRelicVisualState(session.state, 'relic_pinhaofan')).toBe('active');
    expect(getRelicBattleCounter(session.state, 'relic_pinhaofan').badge).toBe('1/2');

    // 无线返听耳机：3 连红牌触发后变为 spent
    const p1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const p2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const p3 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    session.state.hand = [p1, p2, p3];
    expect(getRelicBattleCounter(session.state, 'relic_iem_monitor').badge).toBe('0/3');
    session.playCard(p1.uid, { memberSlot: 0 });
    expect(getRelicBattleCounter(session.state, 'relic_iem_monitor').badge).toBe('1/3');
    session.playCard(p2.uid, { memberSlot: 0 });
    expect(getRelicBattleCounter(session.state, 'relic_iem_monitor').badge).toBe('2/3');
    session.playCard(p3.uid, { memberSlot: 0 });
    expect(evaluateRelicVisualState(session.state, 'relic_iem_monitor')).toBe('spent');
    expect(getRelicBattleCounter(session.state, 'relic_iem_monitor').badge).toBe('✓');

    // 双轨混音台：0/2 -> 1/2 -> 2/2 (spent)
    expect(getRelicBattleCounter(session.state, 'relic_dual_mixer').badge).toBe('0/2');
    session.swapMembers(0, 1);
    expect(getRelicBattleCounter(session.state, 'relic_dual_mixer').badge).toBe('1/2');
    session.swapMembers(0, 1);
    expect(getRelicBattleCounter(session.state, 'relic_dual_mixer').badge).toBe('2/2');
    expect(evaluateRelicVisualState(session.state, 'relic_dual_mixer')).toBe('spent');

    // 第 3 回合时拼好饭失效 -> spent
    session.state.turn = 3;
    expect(evaluateRelicVisualState(session.state, 'relic_pinhaofan')).toBe('spent');

    // 局外删牌计数器（贤者之石）
    const run = RunController.startNew(createMemoryStorage(), { seed: 'RELIC-RUN-CNT' });
    run.addRelic('relic_philosopher_stone');
    run.removeCardFromDeck(0);
    run.removeCardFromDeck(0);
    expect(getRelicRunCounter(run.state, 'relic_philosopher_stone').badge).toBe('2');
  });

  it('2. 演奏前角色能力发动结算仅结算影响能力值的效果并输出提示数据，不混入全队倍率效果', () => {
    const enemy = { ...ENEMY_BY_ID.get('enemy_cold_crowd')!, traitId: undefined, targetScore: 9999 };
    // 0: Taki, 1: Kita(喜多给0与2加分), 2: Anon(3号位复制1与3较高者), 3: Soyo(仅影响倍率，不应进入abilitySteps), 4: Tomori
    const members = [
      MEMBER_BY_ID.get('member_taki')!,
      MEMBER_BY_ID.get('member_kita')!,
      MEMBER_BY_ID.get('member_anon')!,
      MEMBER_BY_ID.get('member_soyo')!,
      MEMBER_BY_ID.get('member_tomori')!,
    ];
    const session = new BattleSession({
      enemy,
      members,
      memberLevels: [1, 1, 1, 1, 1],
      relicIds: ['relic_pop_filter'],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('ABILITY-PRE-SETTLE'),
    });

    // 给 Taki(0号) 上锁位以触发防喷罩 +8；给 Kita(1号)与 Soyo(3号) 各+5 使邻位均为 12；后台2色让喜多光环+4
    session.state.members[0]!.locked = true;
    session.state.members[1]!.tempBonus = 5;
    session.state.members[3]!.tempBonus = 5;
    session.state.turnCounters.backstageLeftCount = 2;
    session.state.backstage = [
      createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!), // blue
      createCardInstance(CARD_BY_ID.get('yellow_full_mic')!), // yellow
    ];

    const res = session.perform();
    const steps = res.abilitySteps ?? [];
    // 应包含 喜多光环 / 防喷罩 / 千早爱音 C 位复制；不应包含长崎素世（仅改全队倍率）
    const sourceIds = steps.map((s) => s.sourceId);
    expect(sourceIds).toContain('member_kita');
    expect(sourceIds).toContain('relic_pop_filter');
    expect(sourceIds).toContain('member_anon');
    expect(sourceIds).not.toContain('member_soyo');

    // 验证次序：喜多光环 & 防喷罩 在 爱音复制 之前结算
    expect(sourceIds.indexOf('member_kita')).toBeLessThan(sourceIds.indexOf('member_anon'));
    expect(sourceIds.indexOf('relic_pop_filter')).toBeLessThan(sourceIds.indexOf('member_anon'));

    // 爱音在喜多光环后（5+4=9）-> 邻位1号位(喜多=12) 与 3号位(素世=12) 较低者=12 -> 爱音变为 12 (+3)
    const anonStep = steps.find((s) => s.sourceId === 'member_anon')!;
    expect(anonStep.targets[0]?.beforeScore).toBe(9);
    expect(anonStep.targets[0]?.afterScore).toBe(12);
    expect(anonStep.targets[0]?.delta).toBe(3);

    // 角色卡渲染应携带 data-base-score 供演奏期原地变色判定
    const cardHtml = renderMemberCassetteInnerHtml({
      memberDefId: 'member_anon',
      name: '千早爱音',
      rarity: 'R',
      star: 1,
      score: 7,
      baseScore: 5,
    });
    expect(cardHtml).toContain('data-base-score="5"');
    expect(cardHtml).toContain('is-buffed');
  });

  it('3. 绿色状态（气势/余韵/和声/灵感）统一从后台底部置入且不顶出顶部普通牌', () => {
    const enemy = { ...ENEMY_BY_ID.get('enemy_cold_crowd')!, traitId: undefined, targetScore: 9999 };
    const session = new BattleSession({
      enemy,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('GREEN-BOTTOM'),
    });

    const prep = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    const blank = createCardInstance(CARD_BY_ID.get('token_blank_prep')!);
    session.state.backstage = [blank, prep];

    // 1) 打出《气势拉满》（生成 1 层「气势」）应进入后台底部，不顶出顶部普通牌
    const momentumCard = createCardInstance(CARD_BY_ID.get('red_full_momentum')!);
    session.state.hand = [momentumCard];
    expect(session.playCard(momentumCard.uid).ok).toBe(true);
    expect(session.state.backstage[0]?.defId).toBe('token_blank_prep');
    expect(session.state.backstage[1]?.defId).toBe('starter_backstage_prep');
    expect(session.state.backstage[session.state.backstage.length - 1]?.defId).toBe('status_momentum');
    expect(session.state.backstage[session.state.backstage.length - 1]?.stacks).toBe(1);

    // 2) 直接调用 pushToBackstage(..., 'top') 置入 余韵/和声/灵感 也应强制落在栈底
    for (const greenId of ['status_afterglow', 'status_harmony', 'status_inspiration']) {
      const green = createCardInstance(CARD_BY_ID.get(greenId)!);
      const res = pushToBackstage(session.state.backstage, green, 'top', session.state.discardPile, 6);
      expect(res.pushed).toBe(true);
      expect(session.state.backstage[0]?.defId).toBe('token_blank_prep');
      expect(session.state.backstage[session.state.backstage.length - 1]?.defId).toBe(greenId);
    }
  });
});
