import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, ENEMY_BY_ID, MEMBER_BY_ID, PHASE1_CARDS, PHASE1_MEMBERS } from '../src/content/catalog';
import type { StorageAdapter } from '../src/core/save';
import { MultiStreamRng } from '../src/core/rng';
import { BattleSession } from '../src/game/battle';

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}
import { getCardDisplayInfo } from '../src/game/card-preview';
import { resolveNodeEnemyId } from '../src/game/map-config';
import { generateActMap } from '../src/game/map-gen';
import { migrateAndValidateRunState } from '../src/game/run-migration';
import { RunController } from '../src/game/run-state';
import {
  buildCardTooltipData,
  buildMemberTooltipData,
  highlightCardKeywordsHtml,
  KEYWORD_GLOSSARY,
} from '../src/ui/glossary';
import { toReadonlyCardInstance } from '../src/ui/card-renderer';

describe('P3-8a：暗箱评审团代价修复、关键词加粗/工艺 Tooltip 与敌人防重', () => {
  it('暗箱评审团对 liberate_backstage_color 与所有简写后台代价卡均正确 +1', () => {
    const jury = ENEMY_BY_ID.get('enemy_rigged_jury')!;
    const deck = [
      'yellow_deep_breath',
      'sig_anon_1',
      'sig_anon_2',
      'prism_chorus_cue',
      'red_eject_energy',
      'yellow_dense_arrange',
    ].map((id) => CARD_BY_ID.get(id)!);
    const session = new BattleSession({
      enemy: jury,
      members: PHASE1_MEMBERS,
      deck,
      rng: new MultiStreamRng('p3-8a-jury'),
    });
    const state = session.state;
    // 把测试牌全放进手牌
    state.hand = [
      ...state.hand,
      ...state.drawPile.splice(0, state.drawPile.length),
    ];

    const deepBreath = state.hand.find((c) => c.defId === 'yellow_deep_breath')!;
    // 后台仅放 1 张紫牌：面对暗箱评审团应需 2 张紫牌，禁止打出
    const nervous1 = toReadonlyCardInstance('status_nervous')!;
    nervous1.uid = 'n1';
    state.backstage = [nervous1];

    const info1 = getCardDisplayInfo(state, deepBreath);
    expect(info1.playable).toBe(false);
    expect(info1.unplayableReason).toContain('2 张紫牌');
    expect(info1.dynamicText).toContain('2');
    expect(info1.dynamicTokens.some((t) => t.tone === 'nerf' && t.text === '2')).toBe(true);
    expect(session.playCard(deepBreath.uid).ok).toBe(false);

    // 后台放入第 2 张独立紫牌（绕过同名合并构造 2 张紫牌校验实际消耗数量）
    const nervous2 = toReadonlyCardInstance('status_nervous')!;
    nervous2.uid = 'n2';
    state.backstage.push(nervous2);
    const info2 = getCardDisplayInfo(state, deepBreath);
    expect(info2.playable).toBe(true);
    const playRes = session.playCard(deepBreath.uid);
    expect(playRes.ok).toBe(true);
    // 2 张紫牌都被解放销毁，深呼吸别慌自己投入后台（仅剩 1 张）
    expect(state.backstage.length).toBe(1);
    expect(state.backstage[0]!.defId).toBe('yellow_deep_breath');

    // 验证所有简写文案卡的动态卡面均标红 +1
    for (const defId of ['sig_anon_1', 'sig_anon_2', 'prism_chorus_cue', 'red_eject_energy', 'yellow_dense_arrange']) {
      const card = state.hand.find((c) => c.defId === defId)!;
      const info = getCardDisplayInfo(state, card);
      expect(info.dynamicTokens.some((t) => t.tone === 'nerf' && t.text === '2')).toBe(true);
    }
  });

  it('KEYWORD_GLOSSARY 完整覆盖 cards.json 所有 keywords，且支持正文自动加粗与工艺悬浮窗释义', () => {
    for (const cardDef of PHASE1_CARDS) {
      for (const kw of cardDef.keywords ?? []) {
        expect(KEYWORD_GLOSSARY[kw], `缺少词条释义: ${kw} (${cardDef.id})`).toBeTruthy();
      }
    }

    const html = highlightCardKeywordsHtml('保留。解放后台 1 张牌，投入后台。演奏时独立倍率 ×1.35。');
    expect(html).toContain('<strong class="kw-ref">保留</strong>');
    expect(html).toContain('<strong class="kw-ref">解放</strong>');
    expect(html).toContain('<strong class="kw-ref">投入</strong>');
    expect(html).toContain('<strong class="kw-ref">独立倍率</strong>');

    const craftedCard = toReadonlyCardInstance({
      uid: 'rc_1',
      defId: 'yellow_max_lights',
      craft: 'holo',
    })!;
    const cardTip = buildCardTooltipData(null, craftedCard, craftedCard.text, {});
    expect(cardTip.entries.some((e) => e.term.includes('全息') && e.desc.includes('+0.2'))).toBe(true);
    expect(cardTip.entries.some((e) => e.term === '独立倍率')).toBe(true);
    expect(cardTip.entries.some((e) => e.term === '后台演出')).toBe(true);

    const memberDef = MEMBER_BY_ID.get('member_anon')!;
    const memberTip = buildMemberTooltipData(
      {
        defId: memberDef.id,
        name: memberDef.name,
        slotIndex: 2,
        level: 2,
        star: 2,
        rarity: 'R',
        baseScore: 8,
        permBonus: 2,
        tempBonus: 0,
        absent: false,
        locked: false,
        craft: 'prism_standee',
      },
      memberDef,
    );
    expect(memberTip.entries.some((e) => e.term.includes('流麻立牌') && e.desc.includes('+2'))).toBe(true);
  });

  it('敌人防重机制优先避开已遇敌人，并在池耗尽时避免连续重复且兼容存档迁移', () => {
    const rng = new MultiStreamRng('p3-8a-dedup');
    const map = generateActMap(1, rng.stream('map'));

    const first = resolveNodeEnemyId('battle_easy', map, 1, rng.stream('event'), [])!;
    const second = resolveNodeEnemyId('battle_easy', map, 1, rng.stream('event'), [first])!;
    expect(second).not.toBe(first);

    // 精英池共 2 个敌人：第 2 场必然不同；第 3 场池耗尽时至少避开最近刚打过的 secondElite
    const firstElite = resolveNodeEnemyId('elite', map, 4, rng.stream('event'), [])!;
    const secondElite = resolveNodeEnemyId('elite', map, 5, rng.stream('event'), [firstElite])!;
    expect(secondElite).not.toBe(firstElite);
    const thirdElite = resolveNodeEnemyId('elite', map, 7, rng.stream('event'), [firstElite, secondElite])!;
    expect(thirdElite).not.toBe(secondElite);

    // 实战进入地图战斗节点自动记录 seenEnemyIds
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'p3-8a-run', memberIds: PHASE1_MEMBERS.map((m) => m.id) });
    run.transitionTo('map');
    const f1Node = run.state.map!.nodes.find((n) => n.floor === 1)!;
    run.enterMapNode(f1Node.id);
    expect(run.state.seenEnemyIds?.length).toBe(1);
    expect(run.state.seenEnemyIds?.[0]).toBe(run.state.currentRoom?.enemyId);

    // 旧存档无 seenEnemyIds 时迁移默认补空数组
    const rawClone = JSON.parse(JSON.stringify(run.state)) as Record<string, unknown>;
    delete rawClone.seenEnemyIds;
    const migrated = migrateAndValidateRunState(rawClone);
    expect(migrated?.seenEnemyIds).toEqual([]);
    expect(CARD_BY_ID.has('yellow_deep_breath')).toBe(true);
  });
});
