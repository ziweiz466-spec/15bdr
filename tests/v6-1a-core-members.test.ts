import { describe, expect, it } from 'vitest';
import {
  AVEMUJICA_MEMBERS,
  CARD_BY_ID,
  ENEMY_BY_ID,
  GBC_MEMBERS,
  HTT_MEMBERS,
  KESSOKU_MEMBERS,
  MEMBER_BY_ID,
  MYGO_MEMBERS,
  NPC_MEMBERS,
  PHASE1_CARDS,
} from '../src/content/catalog';
import type { CardColor } from '../src/content/types';
import { validateCards } from '../src/content/validate';
import { MultiStreamRng } from '../src/core/rng';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { getRelicBackstagePushOptions } from '../src/game/relic-helpers';
import { createInitialRunState, migrateAndValidateRunState } from '../src/game/run-migration';

function makeCleanEnemy() {
  return { ...ENEMY_BY_ID.get('enemy_cold_crowd')!, traitId: undefined, targetScore: 99999 };
}

describe('V6-1a 灰白合并、移除角色轻工艺、机箱入顶惩罚与 10 名角色修复/质变', () => {
  it('1. 灰白合并为 white + 草台班子通行证兼容白牌/N工具牌 + 移除角色轻工艺与存档兼容', () => {
    expect(
      validateCards([
        { id: 'test_legacy_gray', name: '灰卡拦截测试', color: 'gray' as unknown as CardColor, rarity: 'token', text: '测试' },
      ]).length,
    ).toBeGreaterThan(0);
    expect(PHASE1_CARDS.some((c) => (c.color as string) === 'gray')).toBe(false);

    const mergedIds = [
      'token_stardust',
      'token_strawberry_cake',
      'token_strawberry_cake_plus',
      'gray_scratched_disc',
      'token_rickroll_tape',
      'token_signal_crosstalk',
      'token_yui_snack',
    ];
    for (const id of mergedIds) {
      expect(CARD_BY_ID.get(id)?.color).toBe('white');
    }

    // 草台班子通行证：触发于 N 级工具牌与白牌，不触发于红/蓝/黄初始牌
    const makeshiftSession = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      relicIds: ['relic_makeshift_crew'],
      deck: [CARD_BY_ID.get('starter_full_play')!],
      rng: new MultiStreamRng('V61A-MAKESHIFT'),
    });
    const npcTool = createCardInstance(CARD_BY_ID.get('npc_tool_borrow_pick')!);
    const discCard = createCardInstance(CARD_BY_ID.get('gray_scratched_disc')!);
    const starter = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    makeshiftSession.state.hand = [npcTool, discCard, starter];
    expect(makeshiftSession.playCard(npcTool.uid).ok).toBe(true);
    expect(makeshiftSession.playCard(discCard.uid).ok).toBe(true);
    expect(makeshiftSession.playCard(starter.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(makeshiftSession.perform().performFlatBonus).toBe(12); // 6 (N工具牌) + 6 (白牌)

    // 旧存档中的 member.craft 在迁移后自动剥离，同时保留卡牌 craft
    const baseRun = createInitialRunState({ seed: 'V61A-MIG', memberIds: MYGO_MEMBERS.map((m) => m.id) });
    const legacy = {
      ...baseRun,
      members: baseRun.members.map((m, idx) => ({ ...m, craft: idx === 0 ? 'prism_standee' : 'full_art_stage' })),
      deck: [{ ...baseRun.deck[0]!, craft: 'foil' }, ...baseRun.deck.slice(1)],
    };
    const migrated = migrateAndValidateRunState(legacy)!;
    expect(migrated).not.toBeNull();
    expect(migrated.members.every((m) => !('craft' in m))).toBe(true);
    expect(migrated.deck[0]?.craft).toBe('foil');
  });

  it('2. 魔改堆叠机箱紫牌从顶部进入 + 素世 3★ 解放全部但仅常规色抽牌', () => {
    const pushOpts = getRelicBackstagePushOptions(['relic_stack_chassis']);
    expect(pushOpts.purpleEnterTop).toBe(true);

    const backstage = [createCardInstance(CARD_BY_ID.get('token_blank_prep')!)];
    const discardPile: typeof backstage = [];
    // 即便传入 bottom，魔改堆叠机箱仍强制让紫牌从后台顶部(index 0)进入，而绿牌仍从底部(末尾)进入
    pushToBackstage(backstage, createCardInstance(CARD_BY_ID.get('status_nervous')!, 1), 'bottom', discardPile, 6, pushOpts);
    expect(backstage[0]?.defId).toBe('status_nervous');
    pushToBackstage(backstage, createCardInstance(CARD_BY_ID.get('status_momentum')!, 1), 'bottom', discardPile, 6, pushOpts);
    expect(backstage[backstage.length - 1]?.defId).toBe('status_momentum');

    // 长崎素世 3★：后台放 2 常规色(红/彩) + 1 白 + 1 紫 + 1 绿，全解放但仅抽 2 张
    const soyoSession = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      memberStars: [1, 3, 1, 1, 1],
      deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
      rng: new MultiStreamRng('V61A-SOYO3'),
    });
    soyoSession.state.backstage = [
      createCardInstance(CARD_BY_ID.get('starter_full_play')!),
      createCardInstance(CARD_BY_ID.get('token_flash_inspiration')!), // prism
      createCardInstance(CARD_BY_ID.get('token_stardust')!), // white
      createCardInstance(CARD_BY_ID.get('status_nervous')!, 1), // purple
      createCardInstance(CARD_BY_ID.get('status_momentum')!, 1), // green
    ];
    const handBefore = soyoSession.state.hand.length;
    const sigSoyo3 = createCardInstance(CARD_BY_ID.get('sig_soyo_3')!);
    soyoSession.state.hand.push(sigSoyo3);
    expect(soyoSession.playCard(sigSoyo3.uid).ok).toBe(true);
    expect(soyoSession.state.backstage).toHaveLength(0);
    expect(soyoSession.state.hand.length).toBe(handBefore + 2);
  });

  it('3. 平泽唯小点心/仅消耗白牌触发、喜多余韵、若叶睦锁队/锁自、秋山澪投入酝酿', () => {
    const s = new BattleSession({
      enemy: makeCleanEnemy(),
      members: [
        MEMBER_BY_ID.get('member_yui')!,
        MEMBER_BY_ID.get('member_kita')!,
        MEMBER_BY_ID.get('member_mutsumi')!,
        MEMBER_BY_ID.get('member_mio')!,
        NPC_MEMBERS[0]!,
      ],
      memberStars: [3, 3, 2, 1, 1],
      deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
      rng: new MultiStreamRng('V61A-YUI-KITA-MUTSUMI'),
    });

    // 平泽唯 3★ 回合初生成 2 张「小点心」；普通打出不消耗的白牌(划伤的唱片)不触发唯被动，打小点心触发 +14 且全队 ×1.08
    expect(s.state.hand.filter((c) => c.defId === 'token_yui_snack')).toHaveLength(2);
    const yui = s.state.members[0]!;
    const yuiBefore = yui.baseScore + yui.tempBonus;
    const disc = createCardInstance(CARD_BY_ID.get('gray_scratched_disc')!);
    s.state.hand.push(disc);
    expect(s.playCard(disc.uid).ok).toBe(true);
    expect(yui.baseScore + yui.tempBonus).toBe(yuiBefore);
    expect(s.state.teamIndepMults).toHaveLength(0);

    const snack = s.state.hand.find((c) => c.defId === 'token_yui_snack')!;
    expect(s.playCard(snack.uid).ok).toBe(true);
    expect(yui.baseScore + yui.tempBonus).toBe(yuiBefore + 4 + 14);
    expect(s.state.teamIndepMults).toContain(1.08);

    // 喜多 1★ 招牌卡生成 2 层余韵，3★ 支援光环回合末生 2 层余韵
    const sigKita1 = createCardInstance(CARD_BY_ID.get('sig_kita_1')!);
    const sigKita3 = createCardInstance(CARD_BY_ID.get('sig_kita_3')!);
    s.state.hand.push(sigKita1, sigKita3);
    expect(s.playCard(sigKita1.uid).ok).toBe(true);
    expect(s.state.backstage.find((c) => c.defId === 'status_afterglow')?.stacks).toBe(2);
    expect(s.playCard(sigKita3.uid).ok).toBe(true);

    // 若叶睦 1★ 锁定全队并抽 1；2★ 锁定自身并抽 2（均无需选择目标）
    const handBeforeM1 = s.state.hand.length;
    const sigMut1 = createCardInstance(CARD_BY_ID.get('sig_mutsumi_1')!);
    s.state.hand.push(sigMut1);
    expect(s.playCard(sigMut1.uid).ok).toBe(true);
    expect(s.state.members.every((m) => m.locked)).toBe(true);
    expect(s.state.hand.length).toBe(handBeforeM1 + 1);

    s.state.members[2]!.locked = false;
    const handBeforeM2 = s.state.hand.length;
    const sigMut2 = createCardInstance(CARD_BY_ID.get('sig_mutsumi_2')!);
    s.state.hand.push(sigMut2);
    expect(s.playCard(sigMut2.uid).ok).toBe(true);
    expect(s.state.members[2]!.locked).toBe(true);
    expect(s.state.hand.length).toBe(handBeforeM2 + 2);

    // 秋山澪 1★ 招牌卡为保留+手牌酝酿：留在手牌过回合末本战加值永久 +6，次回合打出给澪 +12
    const sigMio1 = createCardInstance(CARD_BY_ID.get('sig_mio_1')!);
    s.state.hand.push(sigMio1);

    // 演奏结束回合：喜多 3★ 光环再加 2 层余韵（此前 2 层随回合末触发/新入后台，确认后台余韵来自光环至少 2 层）
    s.perform();
    expect(sigMio1.brewBonus).toBe(6);
    const mio = s.state.members.find((m) => m.defId === 'member_mio')!;
    const mioBeforePlay = mio.tempBonus;
    expect(s.playCard(sigMio1.uid).ok).toBe(true);
    expect(mio.tempBonus).toBe(mioBeforePlay + 12);
    const afterglowStacks = s.state.backstage
      .filter((c) => c.defId === 'status_afterglow')
      .reduce((sum, c) => sum + c.stacks, 0);
    expect(afterglowStacks).toBeGreaterThanOrEqual(2);
  });

  it('4. 琴吹紬 3★ 衍生物全队永久+1、仁菜 3★ 紫消独立乘区、律 3★ 倒计时爆发×1.2、桃香 3★ 每3弃×1.15', () => {
    // A: 琴吹紬 3★ + 田井中律 3★ + 河原木桃香 3★
    const s = new BattleSession({
      enemy: makeCleanEnemy(),
      members: [
        MEMBER_BY_ID.get('member_mugi')!,
        MEMBER_BY_ID.get('member_ritsu')!,
        MEMBER_BY_ID.get('member_momoka')!,
        ...HTT_MEMBERS.slice(0, 2),
      ],
      memberStars: [3, 3, 3, 1, 1],
      deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
      rng: new MultiStreamRng('V61A-MUGI-RITSU-MOMOKA'),
    });
    // 回合初 琴吹紬 3★ 生 2 张特制蛋糕(衍生物)，打出 1 张 -> 全队 permBonus +1
    const cake = s.state.hand.find((c) => c.defId === 'token_strawberry_cake_plus')!;
    expect(s.playCard(cake.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(s.state.members.every((m) => m.permBonus >= 1)).toBe(true);

    // 律 3★：打出 6 张红/蓝牌不再旧触发；友方【倒计时】爆发时团队独立 ×1.2
    const delay = createCardInstance(CARD_BY_ID.get('blue_delay_pedal')!);
    s.state.hand.push(delay);
    expect(s.playCard(delay.uid).ok).toBe(true);
    // 桃香 3★：单回合累计弃置 3 张牌触发 ×1.15
    const sigMomoka2 = createCardInstance(CARD_BY_ID.get('sig_momoka_2')!);
    while (s.state.hand.length < 3) {
      s.state.hand.push(createCardInstance(CARD_BY_ID.get('starter_full_play')!));
    }
    s.state.hand = s.state.hand.slice(0, 3);
    s.state.hand.push(sigMomoka2);
    expect(s.playCard(sigMomoka2.uid).ok).toBe(true);
    expect(s.state.teamIndepMults).toContain(1.15);

    // 演奏 2 次推进 blue_delay_pedal (倒计时 2 -> 1 -> 0 爆发) -> 触发律 3★ 团队独立 ×1.2
    s.perform();
    s.perform();
    expect(s.state.teamIndepMults).toContain(1.2);

    // B: 井芹仁菜 3★ 消耗后台 2 层紫牌触发 1.12^2
    const sNina3 = new BattleSession({
      enemy: makeCleanEnemy(),
      members: GBC_MEMBERS,
      memberStars: [3, 1, 1, 1, 1],
      deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
      rng: new MultiStreamRng('V61A-NINA3'),
    });
    pushToBackstage(sNina3.state.backstage, createCardInstance(CARD_BY_ID.get('status_nervous')!, 2), 'bottom', sNina3.state.discardPile, 6);
    const sigNina3 = createCardInstance(CARD_BY_ID.get('sig_nina_3')!);
    sNina3.state.hand.push(sigNina3);
    expect(sNina3.playCard(sigNina3.uid).ok).toBe(true);
    expect(sNina3.state.teamIndepMults).toContain(Number(Math.pow(1.2, 2).toFixed(4)));
    expect(sNina3.state.teamIndepMults).toContain(Number(Math.pow(1.12, 2).toFixed(4)));
  });

  it('5. Kessoku / Ave Mujica 图鉴基础目录加载无报错', () => {
    expect(KESSOKU_MEMBERS).toHaveLength(5);
    expect(AVEMUJICA_MEMBERS).toHaveLength(5);
  });
});
