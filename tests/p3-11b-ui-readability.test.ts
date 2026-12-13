/**
 * P3-11b UI 可读性重构单元测试：
 * 1. 动态赋予关键词/特性（保留、持久基本分、工艺、数值翻倍）直接加粗拼入卡面正文；
 * 2. 技能点式排练弹窗 5 节点进度映射与 HTML 渲染（含 2★/3★ 里程碑与满星超限节点）；
 * 3. 三幕 45 敌人高对比度实时 Buff / 计数状态评估覆盖率与实时联动校验。
 */
import { describe, expect, it } from 'vitest';
import {
  ALL_ENEMIES,
  buildStarterDeck,
  CARD_BY_ID,
  ENEMY_BY_ID,
  MEMBER_BY_ID,
  PHASE1_MEMBERS,
} from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { BattleSession } from '../src/game/battle';
import { createCardInstance } from '../src/game/battle-interactive';
import { getCardDisplayInfo } from '../src/game/card-preview';
import { buildStaticCardTokens } from '../src/game/card-preview-text';
import { evaluateEnemyLiveStatus } from '../src/game/enemy-buff-status';
import { renderUnifiedCardHtml, toReadonlyCardInstance } from '../src/ui/card-renderer';
import {
  getMemberSkillTrackProgress,
  renderMemberSkillTrackHtml,
} from '../src/ui/roster-skill-track';

describe('P3-11b: inline dynamic card keywords, skill-track roster & live enemy buffs', () => {
  it('splices dynamically granted retain, permBonusScore, craft and multiplier directly into card body text', () => {
    const enemy = ENEMY_BY_ID.get('enemy_act1_nyanpasu')!;
    const session = new BattleSession({
      enemy,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P3-11B-INLINE'),
    });

    // 1) 动态获得「保留」+ 折叠谱架持久基本分 +6
    const card = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    card.retain = true;
    card.permBonusScore = 6;
    const info = getCardDisplayInfo(session.state, card);
    expect(info.dynamicText.startsWith('保留。')).toBe(true);
    expect(info.dynamicText).toContain('基本分 +6。');
    expect(info.dynamicTokens.some((t) => t.text === '保留' && t.tone === 'granted')).toBe(true);
    expect(info.dynamicTokens.some((t) => t.text === '基本分 +6' && t.tone === 'granted')).toBe(true);

    // 战斗手牌（variant='hand'）正文中直接渲染加粗高亮关键词，不再隐藏在 display-only 胶囊中
    const handHtml = renderUnifiedCardHtml(card, { variant: 'hand', battleState: session.state });
    expect(handHtml).toContain('<strong class="kw-ref is-granted">保留</strong>');
    expect(handHtml).toContain('<strong class="kw-ref is-granted">基本分 +6</strong>');
    expect(handHtml).not.toContain('pc-inst-pill is-retain');
    expect(handHtml).not.toContain('pc-inst-pill is-perm');

    // 2) 非战斗展示态 RunCardInstance（浮雕工艺授予保留 + 闪膜/全息/出框直显）
    const embossInst = toReadonlyCardInstance({
      uid: 'rc_emboss',
      defId: 'starter_full_play',
      origin: 'reward',
      craft: 'emboss',
    })!;
    expect(embossInst.retain).toBe(true);
    const embossTokens = buildStaticCardTokens(embossInst);
    expect(embossTokens.some((t) => t.text === '保留' && t.tone === 'granted')).toBe(true);

    // 原生保留牌贴浮雕：绝不重复拼接「保留」
    const nativeRetainCard = toReadonlyCardInstance({
      uid: 'rc_native_ret',
      defId: 'red_headbang',
      origin: 'reward',
      craft: 'emboss',
    })!;
    const nativeText = buildStaticCardTokens(nativeRetainCard).map((t) => t.text).join('');
    expect(nativeText.match(/保留/g)?.length).toBe(1);

    // 全息工艺（投入后台）+ 出框工艺（倍率 +0.25）+ 数值翻倍直显
    const holoCard = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    holoCard.craft = 'holo';
    holoCard.valueMultiplier = 2;
    const holoHtml = renderUnifiedCardHtml(holoCard, { variant: 'hand', battleState: session.state });
    expect(holoHtml).toContain('<strong class="kw-ref is-granted">投入后台</strong>');
    expect(holoHtml).toContain('<strong class="kw-ref is-granted">数值 ×2</strong>');

    const fullArtCard = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    fullArtCard.craft = 'full_art';
    const fullArtHtml = renderUnifiedCardHtml(fullArtCard, { variant: 'hand', battleState: session.state });
    expect(fullArtHtml).toContain('<strong class="kw-ref is-granted">倍率 +0.25</strong>');
  });

  it('maps member star/starPoints onto a 5-node graphical skill track with milestones & overclock node', () => {
    expect(getMemberSkillTrackProgress(1, 0)).toBe(0);
    expect(getMemberSkillTrackProgress(1, 1)).toBe(1);
    expect(getMemberSkillTrackProgress(2, 0)).toBe(2);
    expect(getMemberSkillTrackProgress(2, 2)).toBe(4);
    expect(getMemberSkillTrackProgress(3, 0)).toBe(5);

    const soyoDef = MEMBER_BY_ID.get('member_soyo')!;
    const track1 = renderMemberSkillTrackHtml(
      { defId: 'member_soyo', slotIndex: 2, level: 1, star: 1, starPoints: 1 },
      soyoDef,
      true,
      2,
    );
    expect(track1).toContain('data-progress="1"');
    expect(track1).toContain('data-roster-node-allocate="member_soyo"');
    expect(track1).toContain('data-rm-star-tip="member_soyo:2"');
    expect(track1).toContain('data-rm-star-tip="member_soyo:3"');

    // 满 3★ 解锁 ∞ 超限强化节点（+4）
    const track3 = renderMemberSkillTrackHtml(
      { defId: 'member_soyo', slotIndex: 2, level: 3, star: 3, starPoints: 0 },
      soyoDef,
      true,
      4,
    );
    expect(track3).toContain('is-overclock');
    expect(track3).toContain('+4');

    // N 卡路人显示固定态，无加点按钮
    const npcDef = MEMBER_BY_ID.get('npc_no_pick_bass')!;
    const npcTrack = renderMemberSkillTrackHtml(
      { defId: 'npc_no_pick_bass', slotIndex: 0, level: 1, star: 1, starPoints: 0 },
      npcDef,
      true,
      2,
    );
    expect(npcTrack).toContain('is-npc');
    expect(npcTrack).not.toContain('data-roster-node-allocate');
  });

  it('produces high-contrast live buff items for all 45 enemies across Acts 1-3 and reacts to combat counters', () => {
    for (const enemy of ALL_ENEMIES) {
      const session = new BattleSession({
        enemy,
        members: PHASE1_MEMBERS,
        deck: buildStarterDeck(),
        rng: new MultiStreamRng(`ENEMY-BUFF-${enemy.id}`),
      });
      const status = evaluateEnemyLiveStatus(session.state);
      expect(status.items.length, `enemy ${enemy.id} should expose live buff bar items`).toBeGreaterThan(0);
    }

    // 温迪：0 牌时充能 0/2（info），第 2 牌后进入风眼生效中（danger）
    const venti = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_act1_venti')!,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('VENTI-BUFF'),
    });
    expect(evaluateEnemyLiveStatus(venti.state).items[0]!.tone).toBe('info');
    expect(evaluateEnemyLiveStatus(venti.state).items[0]!.progress).toEqual({ current: 0, max: 2 });
    venti.state.turnCounters.actualCardsPlayed = 2;
    const ventiHot = evaluateEnemyLiveStatus(venti.state);
    expect(ventiHot.traitActive).toBe(true);
    expect(ventiHot.items[0]!.tone).toBe('danger');
    expect(ventiHot.items[0]!.label).toContain('风眼生效');

    // 神曼波：0/4 info → 超额紧张 danger
    const mambo = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_act1_mambo')!,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('MAMBO-BUFF'),
    });
    expect(evaluateEnemyLiveStatus(mambo.state).items[0]!.progress).toEqual({ current: 0, max: 4 });
    mambo.state.enemyState!.mamboPlayCount = 2;
    const mamboHot = evaluateEnemyLiveStatus(mambo.state);
    expect(mamboHot.traitActive).toBe(true);
    expect(mamboHot.items[0]!.tone).toBe('danger');
    expect(mamboHot.items[0]!.value).toBe('回末+2紧张');

    // 芙兰朵露：4 段护盾与单回封顶双条展示
    const flandre = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_act3_flandre')!,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('FLANDRE-BUFF'),
    });
    const flStatus = evaluateEnemyLiveStatus(flandre.state);
    expect(flStatus.items).toHaveLength(2);
    expect(flStatus.items[0]!.progress).toEqual({ current: 4, max: 4 });
  });
});
