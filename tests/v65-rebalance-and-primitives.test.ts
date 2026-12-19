import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, MEMBER_BY_ID, PHASE1_CARDS, PHASE1_ENEMIES, RELIC_BY_ID } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { countBackstageDistinctColors, pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { countBackstagePrimaryColors } from '../src/game/member-passives-flip';
import { getPackCardWeight } from '../src/game/pack-affinity';
import { createInitialRunState } from '../src/game/run-state';
import { allocateRehearsalPoint } from '../src/game/member-roster';
import { getMemberCurrentScore } from '../src/game/scoring';
import { KEYWORD_GLOSSARY } from '../src/ui/glossary';

const MYGO_5 = ['member_tomori', 'member_anon', 'member_soyo', 'member_taki', 'member_rana'].map((id) => MEMBER_BY_ID.get(id)!);
const BASE_ENEMY = PHASE1_ENEMIES.find((e) => e.id === 'enemy_act1_nyanpasu')!;

function makeSession(opts?: {
  members?: string[];
  levels?: (0 | 1 | 2 | 3)[];
  relicIds?: string[];
  targetScore?: number;
  runFloor?: number;
  deckIds?: string[];
}) {
  const members = (opts?.members ?? ['member_tomori', 'member_anon', 'member_soyo', 'member_taki', 'member_rana']).map(
    (id) => MEMBER_BY_ID.get(id)!,
  );
  const deck = (opts?.deckIds ?? ['starter_full_play', 'starter_full_play', 'starter_full_play', 'starter_full_play', 'starter_full_play', 'starter_full_play']).map(
    (id) => CARD_BY_ID.get(id)!,
  );
  return new BattleSession({
    enemy: { ...BASE_ENEMY, traitId: undefined, targetScore: opts?.targetScore ?? 99999, maxTurns: 6 },
    members,
    memberLevels: opts?.levels ?? [1, 1, 1, 1, 1],
    relicIds: opts?.relicIds ?? [],
    runFloor: opts?.runFloor ?? 1,
    deck,
    rng: new MultiStreamRng('65001'),
  });
}

describe('V6.5 定案全链路回归验收', () => {
  it('1. 废弃【共振】彻底清除、11 件独立乘区遗物白名单精确对齐、彩卡控量与 0.6× 权重', () => {
    expect(CARD_BY_ID.has('status_resonance')).toBe(false);
    expect('共振' in KEYWORD_GLOSSARY).toBe(false);
    expect('安可' in KEYWORD_GLOSSARY).toBe(false);

    const indepRelics = [...RELIC_BY_ID.values()].filter(
      (r) => JSON.stringify(r.effects ?? []).includes('indep') || r.text.includes('独立'),
    );
    expect(indepRelics.map((r) => r.id).sort()).toEqual(
      [
        'relic_blindfold_console',
        'relic_burning_soul',
        'relic_craft_kit',
        'relic_iem_monitor',
        'relic_legend_encore',
        'relic_masquerade_invite',
        'relic_miracle_ticket',
        'relic_philosopher_stone',
        'relic_red_comet',
        'relic_tui_fan',
        'relic_velvet_choker',
      ].sort(),
    );

    expect(CARD_BY_ID.get('prism_improv_mod')?.color).toBe('blue');
    expect(CARD_BY_ID.get('prism_breath_rest')?.color).toBe('blue');
    expect(CARD_BY_ID.get('prism_chorus_cue')?.color).toBe('red');

    const generalPrism = PHASE1_CARDS.filter((c) => c.color === 'prism' && ['common', 'uncommon', 'rare'].includes(c.rarity));
    expect(generalPrism.map((c) => c.id).sort()).toEqual(
      ['prism_blindbox_draw', 'prism_budokan_dream', 'prism_chord_variation', 'prism_total_chaos'].sort(),
    );
    expect(getPackCardWeight(CARD_BY_ID.get('prism_chord_variation')!, new Set(), new Set())).toBe(0.6);
  });

  it('2. 后台颜色判定：普通彩卡仅计 1 种色，仅海铃 3★【全能雇佣兵】视作红黄蓝三色', () => {
    const ordinaryPrism = createCardInstance(CARD_BY_ID.get('prism_chord_variation')!);
    const red = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const umiri3 = createCardInstance(CARD_BY_ID.get('sig_umiri_3')!);

    expect(countBackstageDistinctColors([ordinaryPrism])).toBe(1);
    expect(countBackstageDistinctColors([ordinaryPrism, red])).toBe(2);
    expect(countBackstagePrimaryColors([ordinaryPrism])).toBe(0);
    expect(countBackstagePrimaryColors([ordinaryPrism, red])).toBe(1);

    expect(countBackstageDistinctColors([umiri3])).toBe(3);
    expect(countBackstagePrimaryColors([umiri3])).toBe(3);
    expect(countBackstageDistinctColors([umiri3, ordinaryPrism])).toBe(4);
  });

  it('3. 新版【酝酿】：条件即刻成长、单回合限 4 次、双卡转录 +50% 向上取整、陈酿母带盒首次额外 +1', () => {
    const s = makeSession({ relicIds: ['relic_aged_tape'] });
    const dub = createCardInstance(CARD_BY_ID.get('yellow_dual_deck_dub')!);
    const demo = createCardInstance(CARD_BY_ID.get('red_underground_demo')!);
    const strike = createCardInstance(CARD_BY_ID.get('starter_full_strike')!);
    const f1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const f2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const f3 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const f4 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    s.state.hand = [dub, demo, strike, f1, f2, f3, f4];
    expect(s.playCard(dub.uid).ok).toBe(true); // 酝酿成长 +50% 向上取整：3 -> 5
    expect(s.playCard(demo.uid, { memberSlot: 0 }).ok).toBe(true); // 入后台

    // 第 1 次触发弃置：基础 +5 + 陈酿母带盒首次额外 +5 = +10 (brewTriggersThisTurn=1)
    expect(s.playCard(strike.uid, { memberSlot: 0, discardHandUid: f1.uid }).ok).toBe(true);
    expect(demo.brewBonus).toBe(10);
    expect(demo.brewTriggersThisTurn).toBe(1);

    // 连续解放触发上限 4 次验证
    const lib = createCardInstance(CARD_BY_ID.get('starter_backstage_organize')!);
    const filler1 = createCardInstance(CARD_BY_ID.get('token_pebble')!);
    const filler2 = createCardInstance(CARD_BY_ID.get('token_pebble')!);
    const filler3 = createCardInstance(CARD_BY_ID.get('token_pebble')!);
    const filler4 = createCardInstance(CARD_BY_ID.get('token_pebble')!);
    const filler5 = createCardInstance(CARD_BY_ID.get('token_pebble')!);
    s.state.backstage.unshift(filler1, filler2, filler3, filler4, filler5);
    const lib2 = createCardInstance(CARD_BY_ID.get('starter_backstage_organize')!);
    const lib3 = createCardInstance(CARD_BY_ID.get('starter_backstage_organize')!);
    const lib4 = createCardInstance(CARD_BY_ID.get('starter_backstage_organize')!);
    s.state.hand.push(lib, lib2, lib3, lib4);
    s.playCard(lib.uid); // trigger 2 -> +5 = 15
    s.playCard(lib2.uid); // trigger 3 -> +5 = 20
    s.playCard(lib3.uid); // trigger 4 -> +5 = 25
    s.playCard(lib4.uid); // 超过单回合上限 4，不再成长
    expect(demo.brewBonus).toBe(25);
  });

  it('4. 【倒计时】两极化：二倍速/加速卡不缩短光环型，爆发型归 0 即刻抽牌并离场，RUPA 光环持续生效+0T 清紫+25', () => {
    const s = makeSession({
      members: ['member_rupa', 'member_ritsu', 'member_anon', 'member_soyo', 'member_taki'],
      levels: [1, 3, 1, 1, 1],
      relicIds: ['relic_2x_speed'],
    });
    const doubler = createCardInstance(CARD_BY_ID.get('yellow_resonance_doubler')!); // aura cd=2
    const delayFx = createCardInstance(CARD_BY_ID.get('blue_delay_pedal')!); // burst cd=3, discard accel
    const fast = createCardInstance(CARD_BY_ID.get('blue_beat_fast_forward')!);
    const accel = createCardInstance(CARD_BY_ID.get('blue_backstage_resonance')!); // 节拍加速轨
    const fodder = createCardInstance(CARD_BY_ID.get('token_pebble')!);
    s.state.backstage = [fodder];
    s.state.hand = [doubler, delayFx, fast, accel];
    expect(s.playCard(doubler.uid).ok).toBe(true);
    expect(s.playCard(delayFx.uid).ok).toBe(true);
    expect(s.playCard(fast.uid).ok).toBe(true); // 推进爆发型 3->2；不缩短光环型（仍为 2）
    expect(doubler.countdown).toBe(2);
    expect(delayFx.countdown).toBe(2);
    s.state.backstage.unshift(createCardInstance(CARD_BY_ID.get('token_pebble')!)); // 置于栈顶充当解放代价

    // 紧接打出蓝色《节拍加速轨》，触发连击推进爆发型 2 回合 -> 0，立即抽 3 并离场 + 触发律 3★ ×1.20！
    expect(s.playCard(accel.uid).ok).toBe(true);
    expect(doubler.countdown).toBe(2);
    expect(s.state.backstage.some((c) => c.uid === delayFx.uid)).toBe(false);
    expect(s.state.teamIndepMults).toContain(1.2);

    // T1 演奏：光环型《共鸣倍频器》在 2T 期间就已提供 +0.75 基础倍率（叠加素世 1★ 离场 3 牌 +0.4 = 2.15）
    const p1 = s.perform();
    expect(p1.teamBaseMult).toBeCloseTo(2.15, 4);

    // RUPA 1★ 光环型：入场即享 +0.4 基础倍率，回合初清底部 1 层紫牌，0T 清空全部紫牌并基本分 +25
    const sRupa = makeSession({ members: ['member_rupa', 'member_anon', 'member_soyo', 'member_taki', 'member_tomori'], levels: [1, 1, 1, 1, 1] });
    const rupa1 = createCardInstance(CARD_BY_ID.get('sig_rupa_1')!);
    const n1 = createCardInstance(CARD_BY_ID.get('status_nervous')!, 2);
    const pFod = createCardInstance(CARD_BY_ID.get('token_pebble')!);
    sRupa.state.backstage = [pFod, n1];
    sRupa.state.hand = [rupa1];
    expect(sRupa.playCard(rupa1.uid).ok).toBe(true);
    const rp1 = sRupa.perform(); // T1 (2T aura): +0.4 baseMult
    expect(rp1.steps.some((st) => st.sourceName === '微醺安可' && st.deltaBaseMult === 0.4)).toBe(true);
    const rp2 = sRupa.perform(); // T2 (1T aura): turnStart cleansed 1 nervous (2->1)
    expect(rp2.steps.some((st) => st.sourceName === '微醺安可' && st.deltaBaseMult === 0.4)).toBe(true);
    const rp3 = sRupa.perform(); // T3 (0T): clears all purple + flat score +25 then leaves!
    expect(rp3.steps.some((st) => st.deltaScore === 25 && st.sourceName === '微醺安可')).toBe(true);
    expect(sRupa.state.backstage.some((c) => c.color === 'purple')).toBe(false);
    expect(sRupa.state.backstage.some((c) => c.uid === rupa1.uid)).toBe(false);
  });

  it('5. 虹夏 3★ 繁星之梦（取回指定牌+本回合下次结算 2 次+清底紫）与和弦变奏（弃置触发随机酝酿/余韵）', () => {
    const s = makeSession();
    const targetPlay = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const nervous = createCardInstance(CARD_BY_ID.get('status_nervous')!, 2);
    const nijika3 = createCardInstance(CARD_BY_ID.get('sig_nijika_3')!);
    s.state.backstage = [targetPlay, nervous];
    s.state.hand = [nijika3];
    expect(s.playCard(nijika3.uid, { retrieveBackstageUids: [targetPlay.uid] }).ok).toBe(true);
    expect(targetPlay.doubleNextPlay).toBe(true);
    expect(nervous.stacks).toBe(1);

    const before = getMemberCurrentScore(s.state.members[0]!);
    expect(s.playCard(targetPlay.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(getMemberCurrentScore(s.state.members[0]!) - before).toBe(8); // +4 结算 2 次 = +8
    expect(targetPlay.doubleNextPlay).toBe(false);

    // 和弦变奏被弃置时无酝酿牌 -> 生成 1 层「余韵」
    const chord = createCardInstance(CARD_BY_ID.get('prism_chord_variation')!);
    const strike = createCardInstance(CARD_BY_ID.get('starter_full_strike')!);
    s.state.hand = [strike, chord];
    expect(s.playCard(strike.uid, { memberSlot: 0, discardHandUid: chord.uid }).ok).toBe(true);
    expect(s.state.backstage.some((c) => c.defId === 'status_afterglow')).toBe(true);
  });

  it('6. 遗物重塑验证：破壁重锤暖场 / 假面舞会分段 / 闭眼瞎弹控台 / 双生节拍器 / 花篮自身+6/+10', () => {
    const s = makeSession({
      members: ['member_sakiko', 'member_mutsumi', 'member_umiri', 'member_uika', 'member_nyamu'],
      relicIds: ['relic_wallbreaker_hammer', 'relic_masquerade_invite', 'relic_blindfold_console', 'relic_twin_metronome'],
      targetScore: 1000,
    });
    expect(s.state.totalScore).toBe(120); // 1000 * 12% = 120

    // 仅 1 人翻面：假面请柬给基础倍率 +0.25（无独立乘区）
    s.state.members[0]!.flipped = true;
    const p1 = s.perform();
    expect(p1.teamBaseMult).toBeCloseTo(2.05, 4); // 1.0 + 0.25(假面) + 0.8(闭眼)
    expect(p1.teamIndepMultProduct).toBeCloseTo(1, 4);

    // 2 人翻面 + 后台 4 张常规牌：假面 ×1.35 + 闭眼 ×1.25
    s.state.members[1]!.flipped = true;
    for (let i = 0; i < 4; i += 1) {
      pushToBackstage(s.state.backstage, createCardInstance(CARD_BY_ID.get('starter_full_play')!), 'top', s.state.discardPile, 6);
    }
    const p2 = s.perform();
    expect(p2.teamIndepMultProduct).toBeCloseTo(1.35 * 1.25, 4);

    // 未拆封的应援花篮：成员升至 2★ 仅该成员自身永久 +6
    const runState = createInitialRunState({ seed: 'V65-TEST' });
    runState.members = MYGO_5.map((m, idx) => ({
      defId: m.id, slotIndex: idx, level: 1, star: 1, starPoints: 1, permBaseScoreBonus: 0,
    }));
    runState.relicIds = ['relic_fan_basket'];
    runState.rehearsalPoints = 1;
    allocateRehearsalPoint(runState, 'member_tomori');
    expect(runState.members[0]!.star).toBe(2);
    expect(runState.members[0]!.permBaseScoreBonus).toBe(6);
    expect(runState.members[1]!.permBaseScoreBonus).toBe(0);
  });
});
