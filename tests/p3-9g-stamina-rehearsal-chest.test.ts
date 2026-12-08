import { describe, expect, it } from 'vitest';
import {
  ACT1_RELICS,
  ALL_MEMBERS,
  buildStarterDeck,
  ENEMY_BY_ID,
  getMemberBaseScore,
  MEMBER_BY_ID,
  MYGO_MEMBERS,
  NPC_MEMBERS,
} from '../src/content/catalog';
import { validateMembers } from '../src/content/validate';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { BattleSession } from '../src/game/battle';
import { openCharPack, recruitMemberFromCharPack } from '../src/game/char-pack';
import {
  CHEST_FALLBACK_GOLD,
  CHEST_SPONSOR_BASE_GOLD,
  claimSponsorChest,
  ensureChestRoom,
  leaveChestRoom,
  openSponsorChest,
} from '../src/game/chest';
import { generateActMap } from '../src/game/map-gen';
import {
  addMemberStarPoints,
  allocateRehearsalPoint,
  allocateRehearsalPointInRun,
  BASE_REHEARSAL_POINT_GAIN,
  getMemberRunPermScoreBonus,
  getRehearsalPointGain,
  MAX_STAR_REHEARSAL_MULTIPLIER,
} from '../src/game/member-roster';
import { confirmMixedPack, inspectMixedPackSlot, recycleMixedPackSlot } from '../src/game/mixed-pack';
import {
  chooseRehearsalGainPoint,
  chooseRehearsalRestStamina,
  ensureRehearsalRoom,
  getActiveRehearsal,
  leaveRehearsalRoom,
  REHEARSAL_GAIN_POINTS,
  REHEARSAL_REST_STAMINA,
} from '../src/game/rehearsal';
import { migrateAndValidateRunState } from '../src/game/run-migration';
import { RunController } from '../src/game/run-state';
import { DEFAULT_MAX_STAMINA } from '../src/game/run-types';
import { getMemberCurrentScore } from '../src/game/scoring';

function createMemoryStorage(): StorageAdapter {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => { store.set(k, v); },
    removeItem: (k) => { store.delete(k); },
  };
}

function makeCleanEnemy(targetScore: number, maxTurns = 6) {
  return { ...ENEMY_BY_ID.get('enemy_cold_crowd')!, traitId: undefined, targetScore, maxTurns };
}

describe('P3-9g V5.2 局外 3 体力续命、排练点解耦成长、F6 纯遗物宝箱与二选一排练室', () => {
  it('1. 局外 3 体力超时多回合续打：扣 1 体力追加 1 回合、实时同步 RunState、续打达标胜利与 0 体力败北，且 street_speedrun 不耗体力', () => {
    const run = RunController.startNew(createMemoryStorage(), {
      seed: 'P39G-STAMINA-WIN',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    expect(run.state.stamina).toBe(DEFAULT_MAX_STAMINA);
    expect(run.state.maxStamina).toBe(3);

    // MyGO 1★ 总基础分 37/回合：6 回合仅 222 分，目标 260 需续命到第 8 回合（7×37=259 仍差 1 分，第 8 回合 296 达标！）
    const session = new BattleSession({
      enemy: makeCleanEnemy(260, 6),
      members: MYGO_MEMBERS,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      initialStamina: run.state.stamina,
      onConsumeStamina: () => run.consumeStamina(1),
      rng: new MultiStreamRng('P39G-OT-WIN'),
    });

    for (let t = 1; t <= 5; t += 1) {
      const r = session.perform();
      expect(r.overtimeGranted).toBeUndefined();
      expect(session.state.phase).toBe('setup');
    }
    expect(run.state.stamina).toBe(3);

    // 第 6 回合结束未达标 (222 < 260) → 扣 1 体力（3→2），追加第 7 回合
    const r6 = session.perform();
    expect(r6.victory).toBe(false);
    expect(r6.staminaConsumed).toBe(true);
    expect(r6.overtimeGranted).toBe(true);
    expect(r6.staminaRemaining).toBe(2);
    expect(r6.overtimeNotice).toContain('第 7 回合');
    expect(session.state.phase).toBe('setup');
    expect(session.state.maxTurns).toBe(7);
    expect(session.state.turn).toBe(7);
    expect(session.state.overtimeTurnsUsed).toBe(1);
    expect(session.state.lastOvertimeEvent?.newMaxTurns).toBe(7);
    expect(run.state.stamina).toBe(2);

    // 第 7 回合结束仍差 1 分 (259 < 260) → 再扣 1 体力（2→1），追加第 8 回合
    const r7 = session.perform();
    expect(r7.overtimeGranted).toBe(true);
    expect(r7.staminaRemaining).toBe(1);
    expect(session.state.maxTurns).toBe(8);
    expect(session.state.turn).toBe(8);
    expect(session.state.overtimeTurnsUsed).toBe(2);
    expect(run.state.stamina).toBe(1);

    // 第 8 回合达标胜利（296 >= 260），保留剩余 1 点体力
    const r8 = session.perform();
    expect(r8.victory).toBe(true);
    expect(session.state.phase).toBe('victory');
    expect(session.state.remainingTurnGold).toBe(0);
    expect(run.state.stamina).toBe(1);

    // 2) 体力耗尽后超时直接判负（从 1 点体力起步：T6 续命至 T7 耗尽体力 → T7 结束仍未达标判负）
    const loseSession = new BattleSession({
      enemy: makeCleanEnemy(99999, 6),
      members: MYGO_MEMBERS,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      initialStamina: run.state.stamina, // 1
      onConsumeStamina: () => run.consumeStamina(1),
      rng: new MultiStreamRng('P39G-OT-LOSE'),
    });
    for (let t = 1; t <= 5; t += 1) loseSession.perform();
    const ot1 = loseSession.perform(); // T6 耗尽最后 1 点体力
    expect(ot1.overtimeGranted).toBe(true);
    expect(run.state.stamina).toBe(0);
    expect(loseSession.state.phase).toBe('setup');

    const failT7 = loseSession.perform(); // T7 无剩余体力 → 判负
    expect(failT7.victory).toBe(false);
    expect(failT7.overtimeGranted).toBeUndefined();
    expect(loseSession.state.phase).toBe('defeat');
    expect(run.state.stamina).toBe(0);

    // 3) 0 体力进战，第 6 回合直接判负
    const zeroSession = new BattleSession({
      enemy: makeCleanEnemy(99999, 6),
      members: MYGO_MEMBERS,
      deck: buildStarterDeck(),
      initialStamina: 0,
      rng: new MultiStreamRng('P39G-ZERO-STAMINA'),
    });
    for (let t = 1; t <= 6; t += 1) zeroSession.perform();
    expect(zeroSession.state.phase).toBe('defeat');
    expect(zeroSession.state.overtimeTurnsUsed).toBe(0);

    // 4) street_speedrun 超时脱战不败且绝不消耗局外体力
    const speedRun = RunController.startNew(createMemoryStorage(), {
      seed: 'P39G-SPEEDRUN',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    const speedBattle = new BattleSession({
      enemy: makeCleanEnemy(400, 6),
      specialAffix: 'street_speedrun',
      members: MYGO_MEMBERS,
      deck: buildStarterDeck(),
      initialStamina: speedRun.state.stamina,
      onConsumeStamina: () => speedRun.consumeStamina(1),
      rng: new MultiStreamRng('P39G-SPEED-BATTLE'),
    });
    speedBattle.perform();
    speedBattle.perform();
    const t3 = speedBattle.perform();
    expect(t3.overtimeGranted).toBeUndefined();
    expect(speedBattle.state.phase).toBe('retreat');
    expect(speedRun.state.stamina).toBe(3);
  });

  it('2. 升星与基础能力值彻底解耦：1★/2★/3★ 基础分严格相同，升星仅进化被动与招牌卡', () => {
    expect(validateMembers(ALL_MEMBERS)).toEqual([]);
    for (const m of ALL_MEMBERS) {
      expect(getMemberBaseScore(m, 1)).toBe(m.baseScore);
      expect(getMemberBaseScore(m, 2)).toBe(m.baseScore);
      expect(getMemberBaseScore(m, 3)).toBe(m.baseScore);
    }

    const b1 = new BattleSession({
      enemy: makeCleanEnemy(9999),
      members: MYGO_MEMBERS,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P39G-STAR1'),
    });
    const b3 = new BattleSession({
      enemy: makeCleanEnemy(9999),
      members: MYGO_MEMBERS,
      memberStars: [3, 3, 3, 3, 3],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P39G-STAR3'),
    });
    const scoreById = (bs: BattleSession) =>
      MYGO_MEMBERS.map((def) => bs.state.members.find((m) => m.defId === def.id)!.baseScore);
    expect(scoreById(b1)).toEqual([5, 9, 7, 7, 9]);
    expect(scoreById(b3)).toEqual([5, 9, 7, 7, 9]);
  });

  it('3. 排练点驱动能力成长（不设上限 & 1★/2★ +2 / 3★ 双倍 +4 & 禁分 N 卡 & 遗物钩子 & 战内生效）', () => {
    expect(BASE_REHEARSAL_POINT_GAIN).toBe(2);
    expect(MAX_STAR_REHEARSAL_MULTIPLIER).toBe(2);
    expect(getRehearsalPointGain(1)).toBe(2);
    expect(getRehearsalPointGain(2)).toBe(2);
    expect(getRehearsalPointGain(3)).toBe(4);

    const run = RunController.startNew(createMemoryStorage(), {
      seed: 'P39G-REH-PTS',
      memberIds: [NPC_MEMBERS[0]!.id, 'member_anon', 'member_taki', 'member_soyo', 'member_tomori'],
    });
    expect(run.state.rehearsalPoints).toBe(0);

    // 无排练点时拒绝分配
    expect(allocateRehearsalPoint(run.state, 'member_anon').ok).toBe(false);

    // 给待分配池注入 15 点（验证不设上限）
    run.addRehearsalPoints(15);
    expect(run.state.rehearsalPoints).toBe(15);

    // 禁止分配给 N 卡路人
    expect(allocateRehearsalPoint(run.state, NPC_MEMBERS[0]!.id).ok).toBe(false);
    expect(run.state.rehearsalPoints).toBe(15);

    // 1★ 爱音连分 6 点（V5.3 双线并进升星）：前 5 点各 +2 且由 1★→2★(2点)→3★(3点)，第 6 点已满 3★ 享双倍 +4，共 +14
    const anonGains: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const r = allocateRehearsalPoint(run.state, 'member_anon');
      expect(r.ok).toBe(true);
      anonGains.push(r.gain!);
    }
    expect(anonGains).toEqual([2, 2, 2, 2, 2, 4]);
    const anon = run.state.members.find((m) => m.defId === 'member_anon')!;
    expect(anon.star).toBe(3);
    expect(anon.rehearsalPointsSpent).toBe(6);
    expect(anon.rehearsalScoreBonus).toBe(14);

    // 2★ 立希分配 2 点 → 仍是每点 +2（共 +4）
    addMemberStarPoints(run, 'member_taki', 2);
    expect(run.state.members.find((m) => m.defId === 'member_taki')?.star).toBe(2);
    expect(allocateRehearsalPoint(run.state, 'member_taki').gain).toBe(2);
    expect(allocateRehearsalPointInRun(run, 'member_taki').gain).toBe(2);
    expect(run.state.members.find((m) => m.defId === 'member_taki')?.rehearsalScoreBonus).toBe(4);

    // 3★ 高松灯分配 3 点 → 双倍每点 +4（共 +12）
    addMemberStarPoints(run, 'member_tomori', 5);
    const tomori = run.state.members.find((m) => m.defId === 'member_tomori')!;
    expect(tomori.star).toBe(3);
    for (let i = 0; i < 3; i += 1) {
      const r = allocateRehearsalPoint(run.state, 'member_tomori');
      expect(r.ok).toBe(true);
      expect(r.gain).toBe(4);
    }
    expect(tomori.rehearsalPointsSpent).toBe(3);
    expect(tomori.rehearsalScoreBonus).toBe(12);
    expect(run.state.rehearsalPoints).toBe(4); // 15 - 6 - 2 - 3

    // 战斗中正确把排练点能力加成计入基础分
    const sorted = [...run.state.members].sort((a, b) => a.slotIndex - b.slotIndex);
    const battle = new BattleSession({
      enemy: makeCleanEnemy(9999),
      members: sorted.map((m) => MEMBER_BY_ID.get(m.defId)!),
      memberStars: sorted.map((m) => m.star),
      memberPermBonuses: sorted.map((m) => getMemberRunPermScoreBonus(m)),
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P39G-REH-BATTLE'),
    });
    expect(getMemberCurrentScore(battle.state.members.find((m) => m.defId === 'member_anon')!)).toBe(5 + 14);
    expect(getMemberCurrentScore(battle.state.members.find((m) => m.defId === 'member_taki')!)).toBe(7 + 4);
    expect(getMemberCurrentScore(battle.state.members.find((m) => m.defId === 'member_tomori')!)).toBe(9 + 12);
  });

  it('4. 3★ 满星同名角色再次入队：不再禁选/折现，直接增加双倍 +4 永久能力值（全路径一致）', () => {
    const run = RunController.startNew(createMemoryStorage(), {
      seed: 'P39G-MAXSTAR-DUP',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    addMemberStarPoints(run, 'member_anon', 5);
    const anon = run.state.members.find((m) => m.defId === 'member_anon')!;
    expect(anon.star).toBe(3);
    expect(anon.permBaseScoreBonus ?? 0).toBe(0);

    // 路径 A：直接 addMemberStarPoints → +4 永久能力值，0 金币折现
    const resDirect = addMemberStarPoints(run, 'member_anon', 1);
    expect(resDirect.ok).toBe(true);
    expect(resDirect.maxStarScoreBonus).toBe(4);
    expect(resDirect.cashoutGold).toBe(0);
    expect(anon.permBaseScoreBonus).toBe(4);

    // 路径 B：混搭卡包保留已有 3★ 同名角色并确认领取 → 允许且再 +4
    const mixedPack = {
      tier: 'select' as const,
      opened: true,
      resolved: false,
      slots: [
        { slotIndex: 0, kind: 'member' as const, memberDefId: 'member_anon', rarity: 'R' as const, state: 'kept' as const, recycleGold: 15 },
        { slotIndex: 1, kind: 'card' as const, cardId: 'red_brute_force', state: 'kept' as const, recycleGold: 6 },
      ],
    };
    expect(inspectMixedPackSlot(run.state, mixedPack, 0).mode).toBe('member_max_star_bonus');
    expect(recycleMixedPackSlot(mixedPack, 1).ok).toBe(true);
    const resMixed = confirmMixedPack(run, mixedPack);
    expect(resMixed.ok).toBe(true);
    expect(resMixed.summary).toContain('+4');
    expect(anon.permBaseScoreBonus).toBe(8);

    // 路径 C：角色卡包选择已有 3★ 同名角色 → 允许且再 +4
    const charPack = {
      tier: 'normal' as const,
      opened: false,
      resolved: false,
      options: [
        { memberDefId: 'member_anon', rarity: 'R' as const, slotIndex: 0 as const },
        { memberDefId: 'member_taki', rarity: 'SR' as const, slotIndex: 1 as const },
        { memberDefId: 'member_soyo', rarity: 'SR' as const, slotIndex: 2 as const },
      ],
    };
    openCharPack(charPack);
    const resChar = recruitMemberFromCharPack(run, charPack, 'member_anon');
    expect(resChar.ok).toBe(true);
    expect(resChar.goldGained).toBe(0);
    expect(resChar.summary).toContain('+4');
    expect(anon.permBaseScoreBonus).toBe(12);
    expect(run.state.gold).toBe(6);
  });

  it('5. F6 纯遗物赞助宝箱回归：三幕地图第 6 层恒为 chest，开箱纯产出 1 件遗物且 0 金币/0 角色加成', () => {
    for (const act of [1, 2, 3] as const) {
      for (let i = 0; i < 15; i += 1) {
        const map = generateActMap(act, new MultiStreamRng(`P39G-F6-${act}-${i}`).stream('map'));
        const f6 = map.nodes.filter((n) => n.floor === 6);
        expect(f6.length).toBeGreaterThan(0);
        expect(f6.every((n) => n.kind === 'chest')).toBe(true);
      }
    }

    const run = RunController.startNew(createMemoryStorage(), {
      seed: 'P39G-PURE-CHEST',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    run.transitionTo('map');
    run.transitionTo('chest', { floor: 6, room: { nodeKind: 'chest' } });

    const chest = ensureChestRoom(run)!;
    expect(CHEST_SPONSOR_BASE_GOLD).toBe(0);
    expect(CHEST_FALLBACK_GOLD).toBe(0);
    expect(chest.relicId).toBeTruthy();
    expect(chest.bonusGold).toBe(0);
    expect(chest.memberCraftReward).toBeNull();

    expect(openSponsorChest(run).ok).toBe(true);
    const claim = claimSponsorChest(run);
    expect(claim).toEqual({ ok: true, relicId: chest.relicId, gold: 0 });
    expect(run.state.relicIds).toEqual([chest.relicId]);
    expect(run.state.gold).toBe(0);
    expect(run.state.members.every((m) => !m.craft && !m.permBaseScoreBonus && !m.rehearsalScoreBonus)).toBe(true);
    leaveChestRoom(run);

    // 遗物池空时同样 0 金币
    const emptyRun = RunController.startNew(createMemoryStorage(), {
      seed: 'P39G-EMPTY-CHEST',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    for (const r of ACT1_RELICS) emptyRun.addRelic(r.id);
    const goldBeforeEmptyChest = emptyRun.state.gold;
    emptyRun.transitionTo('map');
    emptyRun.transitionTo('chest', { floor: 6, room: { nodeKind: 'chest' } });
    const emptyChest = ensureChestRoom(emptyRun)!;
    expect(emptyChest.emptyPoolFallback).toBe(true);
    expect(emptyChest.relicId).toBeNull();
    expect(emptyChest.bonusGold).toBe(0);
    claimSponsorChest(emptyRun);
    expect(emptyRun.state.gold).toBe(goldBeforeEmptyChest);
  });

  it('6. 排练室互斥免费二选一（休息回体不超过 maxStamina vs +1 排练点）与旧存档无损迁移', () => {
    expect(REHEARSAL_REST_STAMINA).toBe(1);
    expect(REHEARSAL_GAIN_POINTS).toBe(1);

    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'P39G-REH-ROOM',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    run.consumeStamina(1); // 3 -> 2
    run.transitionTo('map');
    run.transitionTo('rehearsal', { floor: 5, room: { nodeKind: 'rehearsal' } });

    const room = ensureRehearsalRoom(run)!;
    expect(room.primaryAction).toBeNull();

    // 选项 A：休息回体 2 -> 3，互斥锁死选项 B
    const restRes = chooseRehearsalRestStamina(run);
    expect(restRes).toEqual({ ok: true, restored: 1, stamina: 3, maxStamina: 3 });
    expect(chooseRehearsalGainPoint(run).ok).toBe(false);
    expect(chooseRehearsalRestStamina(run).ok).toBe(false);
    leaveRehearsalRoom(run);

    // 满体力时选 A 严格封顶不超过 maxStamina (restored = 0)
    run.transitionTo('rehearsal', { floor: 7, room: { nodeKind: 'rehearsal' } });
    const fullRest = chooseRehearsalRestStamina(run);
    expect(fullRest).toEqual({ ok: true, restored: 0, stamina: 3, maxStamina: 3 });
    leaveRehearsalRoom(run);

    // 选项 B：专项排练 +1 排练点，SL 一致，互斥锁死选项 A
    run.transitionTo('rehearsal', { floor: 9, room: { nodeKind: 'rehearsal' } });
    const ptRes = chooseRehearsalGainPoint(run);
    expect(ptRes).toEqual({ ok: true, pointsGained: 1, totalRehearsalPoints: 1 });
    expect(chooseRehearsalRestStamina(run).ok).toBe(false);
    const resumed = RunController.resume(storage)!;
    expect(getActiveRehearsal(resumed.controller.state)?.primaryAction).toBe('gain_rehearsal_point');
    expect(resumed.controller.state.rehearsalPoints).toBe(1);
    expect(resumed.controller.state.stamina).toBe(3);

    // 旧存档迁移：缺失 stamina / maxStamina 时无损补齐 3/3，并保留已有排练成长字段
    const legacyRaw = JSON.parse(JSON.stringify(resumed.controller.state)) as Record<string, unknown>;
    delete legacyRaw.stamina;
    delete legacyRaw.maxStamina;
    const migrated = migrateAndValidateRunState(legacyRaw);
    expect(migrated).not.toBeNull();
    expect(migrated!.stamina).toBe(3);
    expect(migrated!.maxStamina).toBe(3);
    expect(migrated!.rehearsalPoints).toBe(1);
  });
});
