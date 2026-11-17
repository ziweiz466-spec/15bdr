import { describe, expect, it } from 'vitest';
import { createCombat, endTurn, playCard } from '../src/game/combat/engine';
import { content } from '../src/content';

const SEED = 20261116;

function make() {
  return createCombat({
    seed: SEED,
    bandId: 'b1',
    enemyId: 'enemy-practice-room',
    levels: { 'b1-a': 1, 'b1-b': 1, 'b1-c': 1, 'b1-d': 1, 'b1-e': 1 },
  });
}

function give(state: ReturnType<typeof make>, cardIds: string[]): void {
  state.hand = cardIds.map((cardId, index) => ({ uid: `t${index}`, cardId }));
}

describe('V3 卡牌效果', () => {
  it('即兴小调生成 2 张即兴音符，音符打出后进入消耗区', () => {
    const state = make();
    give(state, ['card-v3-improv']);
    expect(playCard(state, 't0').ok).toBe(true);
    const notes = state.hand.filter((card) => card.cardId === 'card-improv-note');
    expect(notes).toHaveLength(2);
    expect(playCard(state, notes[0]!.uid).ok).toBe(true);
    expect(state.exhaust.some((card) => card.cardId === 'card-improv-note')).toBe(true);
  });

  it('气势使红色牌每层 +2 固定分', () => {
    const state = make();
    state.backstage = [{ uid: 'm1', cardId: 'card-basic-play' }];
    give(state, ['card-v3-anthem', 'card-basic-play']);
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.morale).toBe(3);
    const before = state.scoreCard;
    expect(playCard(state, 't1').ok).toBe(true);
    expect(state.scoreCard - before).toBe(14);
  });

  it('共鸣增幅消耗自身并让气势翻倍', () => {
    const state = make();
    state.morale = 2;
    state.backstage = [
      { uid: 'b0', cardId: 'card-basic-play' },
      { uid: 'b1', cardId: 'card-basic-play' },
    ];
    give(state, ['card-v3-limitbreak']);
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.morale).toBe(4);
    expect(state.exhaust.some((card) => card.cardId === 'card-v3-limitbreak')).toBe(true);
  });

  it('Stage1 新增卡牌均可打出', () => {
    const ids = [
      'card-v3-beat', 'card-v3-chorus', 'card-v3-harmony', 'card-v3-emotion',
      'card-v3-breathe', 'card-v3-select', 'card-v3-standby', 'card-v3-relay',
      'card-v3-cutchord', 'card-v3-resonance', 'card-v3-warmup', 'card-v3-thick',
      'card-v3-goldmult', 'card-v3-deep', 'card-v3-cheer', 'card-v3-strike',
      'card-v3-groove', 'card-v3-tricolor', 'card-v3-heavy',
      'card-v3-blindbox', 'card-v3-spotlight', 'card-v3-claw',
      'card-v3-amp', 'card-v3-tidy', 'card-v3-tempo',
    ];
    for (const id of ids) {
      const state = make();
      state.backstage = [
        { uid: 'b0', cardId: 'card-basic-play' },
        { uid: 'b1', cardId: 'card-basic-play' },
      ];
      give(state, [id, 'card-basic-play', 'card-basic-play', 'card-basic-play']);
      const result = playCard(state, 't0');
      expect(result.ok, `${id}: ${result.error ?? ''}`).toBe(true);
    }
  });

  it('MyGO 10 张入队卡均可打出', () => {
    const ids = [
      'card-v3-tomori-diary', 'card-v3-tomori-shout',
      'card-v3-rana-pluck', 'card-v3-rana-search',
      'card-v3-anon-first', 'card-v3-anon-card',
      'card-v3-soyo-tea', 'card-v3-soyo-courtesy',
      'card-v3-taki-drum', 'card-v3-taki-paper',
    ];
    for (const id of ids) {
      const state = make();
      state.backstage = [{ uid: 'b0', cardId: 'card-basic-play' }];
      give(state, [id, 'card-basic-play', 'card-basic-play', 'card-basic-play']);
      const result = playCard(state, 't0');
      expect(result.ok, `${id}: ${result.error ?? ''}`).toBe(true);
    }
  });

  it('无限回响消耗自身并把弃牌堆洗回抽牌堆', () => {
    const state = make();
    state.backstage = [{ uid: 'b0', cardId: 'card-basic-play' }];
    give(state, ['card-v3-echo']);
    state.discard = [{ uid: 'd0', cardId: 'card-basic-play' }];
    state.drawPile = [];
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.exhaust.some((card) => card.cardId === 'card-v3-echo')).toBe(true);
    expect(state.discard).toHaveLength(0);
    expect(state.hand).toHaveLength(2);
  });

  it('节奏大师在后台使红牌 +6', () => {
    const state = make();
    give(state, ['card-v3-tempo', 'card-basic-play']);
    expect(playCard(state, 't0').ok).toBe(true);
    const before = state.scoreCard;
    expect(playCard(state, 't1').ok).toBe(true);
    expect(state.scoreCard - before).toBe(16);
  });

  it('后台扩音器在首次解放后台牌时提供 +0.2 基础倍率', () => {
    const state = make();
    give(state, ['card-v3-amp', 'card-v3-deep']);
    expect(playCard(state, 't0').ok).toBe(true);
    state.backstage.push({ uid: 'b0', cardId: 'card-basic-play' });
    const before = state.baseMultiplier;
    expect(playCard(state, 't1').ok).toBe(true);
    expect(state.baseMultiplier - before).toBeCloseTo(0.25);
  });

  it('后台整备取回顶部、抽牌并把选择的手牌埋到底部', () => {
    const state = make();
    state.backstage = [{ uid: 'b0', cardId: 'card-basic-play' }];
    give(state, ['card-v3-tidy', 'card-v3-beat']);
    expect(playCard(state, 't0', { moveUids: ['t1'] }).ok).toBe(true);
    expect(state.backstage[0]?.uid).toBe('t1');
    expect(state.hand.some((card) => card.uid === 'b0')).toBe(true);
  });

  it('后台自选费用只移除指定牌', () => {
    const state = make();
    state.hand = [
      { uid: 'poem', cardId: 'card-v3-tomori-poem' },
      { uid: 'h1', cardId: 'card-basic-play' },
      { uid: 'h2', cardId: 'card-basic-play' },
      { uid: 'h3', cardId: 'card-basic-play' },
    ];
    state.backstage = [
      { uid: 'bg1', cardId: 'card-basic-play' },
      { uid: 'bg2', cardId: 'card-basic-play' },
      { uid: 'bg3', cardId: 'card-basic-play' },
    ];
    expect(playCard(state, 'poem', { backstageCostUids: ['bg2'] }).ok).toBe(true);
    expect(state.discard.some((card) => card.uid === 'bg2')).toBe(true);
    expect(state.backstage.some((card) => card.uid === 'bg1')).toBe(true);
    expect(state.hand.some((card) => card.uid === 'bg3')).toBe(true);
  });

  it('气势合并为唯一后台状态卡', () => {
    const state = make();
    state.backstage = [
      { uid: 'm3', cardId: 'card-basic-play' },
      { uid: 'm4', cardId: 'card-basic-play' },
      { uid: 'm5', cardId: 'card-basic-play' },
    ];
    give(state, ['card-v3-anthem', 'card-v3-anthem']);
    expect(playCard(state, 't0').ok).toBe(true);
    expect(playCard(state, 't1').ok).toBe(true);
    const moraleCards = state.backstage.filter((card) => card.cardId === 'card-status-morale');
    expect(moraleCards).toHaveLength(1);
    expect(moraleCards[0]?.layers).toBe(3);
  });

  it('重击大拍读出 3 倍气势', () => {
    const state = createCombat({ seed: SEED, bandId: 'b1', enemyId: 'enemy-practice-room' });
    state.morale = 3;
    state.backstage = [{ uid: 'cost', cardId: 'card-basic-play' }];
    give(state, ['card-v3-heavy']);
    const before = state.scoreCard;
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.scoreCard - before).toBe(16 + 3 * 6);
  });
  it('创可贴每回合首次弃牌提供 +0.25 基础倍率', () => {
    const state = make();
    state.backstage = [{ uid: 'band', cardId: 'card-v3-tomori-bandage' }];
    give(state, ['card-v3-tomori-shout', 'card-basic-play']);
    const before = state.baseMultiplier;
    expect(playCard(state, 't0', { discardUids: ['t1'] }).ok).toBe(true);
    expect(state.baseMultiplier - before).toBeCloseTo(0.25);
  });

  it('粉毛出击弃牌后本战固定分 +5', () => {
    const state = make();
    give(state, ['card-v3-anon-pink', 'card-basic-play']);
    expect(playCard(state, 't0', { discardUids: ['t1'] }).ok).toBe(true);
    expect(state.cardBonus['t0']).toBeGreaterThanOrEqual(5);
  });

  it('钻进纸箱把红牌放回牌堆顶并本战 +8', () => {
    const state = make();
    give(state, ['card-v3-rana-box', 'card-basic-play']);
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.drawPile[0]?.uid).toBe('t1');
    expect(state.cardBonus['t1']).toBeGreaterThanOrEqual(8);
  });

  it('随性即兴从牌堆顶打出时 +28 并抽 1', () => {
    const state = make();
    give(state, ['card-v3-rana-impromptu']);
    state.drawPile = [{ uid: 'd1', cardId: 'card-basic-play' }];
    expect(playCard(state, 't0', { fromTop: true }).ok).toBe(true);
    expect(state.scoreCard).toBe(28);
    expect(state.hand.some((card) => card.uid === 'd1')).toBe(true);
  });

  it('野猫拨弦让下一张红牌回到牌堆顶', () => {
    const state = make();
    give(state, ['card-v3-rana-pluck', 'card-basic-play']);
    expect(playCard(state, 't0').ok).toBe(true);
    expect(playCard(state, 't1').ok).toBe(true);
    expect(state.drawPile[0]?.uid).toBe('t1');
  });

  it('寻找抹茶预见 2 张并弃掉非红牌', () => {
    const state = make();
    give(state, ['card-v3-rana-search']);
    state.drawPile = [
      { uid: 'd1', cardId: 'card-basic-play' },
      { uid: 'd2', cardId: 'card-basic-schedule' },
    ];
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.drawPile[0]?.uid).toBe('d1');
    expect(state.discard.some((card) => card.uid === 'd2')).toBe(true);
    expect(state.hand.some((card) => card.cardId === 'card-v3-parfait')).toBe(true);
  });

  it('彻夜编曲在第 3 张牌触发 +0.3 倍率', () => {
    const state = make();
    state.backstage = [{ uid: 'night', cardId: 'card-v3-taki-night' }];
    give(state, ['card-basic-play', 'card-basic-play', 'card-basic-play']);
    const before = state.baseMultiplier;
    expect(playCard(state, 't0').ok).toBe(true);
    expect(playCard(state, 't1').ok).toBe(true);
    expect(playCard(state, 't2').ok).toBe(true);
    expect(state.baseMultiplier - before).toBeCloseTo(0.3);
  });

  it('深藏的仓库取回后台底部红牌并 +8', () => {
    const state = make();
    state.backstage = [
      { uid: 'red', cardId: 'card-basic-play' },
      { uid: 'yellow', cardId: 'card-v3-taki-night' },
    ];
    give(state, ['card-v3-soyo-warehouse']);
    const before = state.scoreCard;
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.hand.some((card) => card.uid === 'red')).toBe(true);
    expect(state.scoreCard - before).toBe(8);
  });

  it('猫猫神隐按抽牌堆红牌数加分', () => {
    const state = make();
    state.backstage = [
      { uid: 'b1', cardId: 'card-basic-play' },
      { uid: 'b2', cardId: 'card-basic-play' },
    ];
    give(state, ['card-v3-rana-vanish']);
    state.drawPile = [
      { uid: 'd1', cardId: 'card-basic-play' },
      { uid: 'd2', cardId: 'card-basic-play' },
    ];
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.scoreCard).toBeGreaterThanOrEqual(36);
  });

  it('迷子集会作曲人让本回合偶数位牌 +14/+0.2', () => {
    const state = make();
    state.backstage = [
      { uid: 'b1', cardId: 'card-basic-play' },
      { uid: 'b2', cardId: 'card-basic-play' },
    ];
    give(state, ['card-v3-taki-composer', 'card-basic-play', 'card-basic-play']);
    expect(playCard(state, 't0').ok).toBe(true);
    const scoreBefore = state.scoreCard;
    const multBefore = state.baseMultiplier;
    expect(playCard(state, 't1').ok).toBe(true);
    expect(state.scoreCard - scoreBefore).toBeGreaterThanOrEqual(14);
    expect(state.baseMultiplier - multBefore).toBeCloseTo(0.2);
  });

  it('诗超绊解放后台并弃光鹅卵石，按数量加分与倍率', () => {
    const state = make();
    state.backstage = [{ uid: 'bg', cardId: 'card-basic-play' }];
    give(state, ['card-v3-tomori-poem', 'card-v3-pebble', 'card-v3-pebble']);
    const scoreBefore = state.scoreCard;
    const multBefore = state.baseMultiplier;
    expect(playCard(state, 't0', { backstageCostUids: ['bg'] }).ok).toBe(true);
    expect(state.scoreCard - scoreBefore).toBeGreaterThanOrEqual(60);
    expect(state.baseMultiplier - multBefore).toBeCloseTo(0.6);
    expect(state.hand.some((card) => card.cardId === 'card-v3-pebble')).toBe(false);
  });

  it('春日影只弃后台底并触发解放加分', () => {
    const state = make();
    state.backstage = [
      { uid: 'bottom', cardId: 'card-basic-play' },
      { uid: 'top', cardId: 'card-basic-play' },
    ];
    give(state, ['card-v3-soyo-harusame']);
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.scoreCard).toBe(36);
    expect(state.backstage.map((card) => card.uid)).toEqual(['top']);
  });

});


describe('Rana V3.2 边界', () => {
  it('牌库顶非红：弃置且只结算原牌', () => {
    const state = createCombat({ seed: 7, bandId: 'b5', characterIds: ['b5-a','b5-b','b5-c','b5-d','b5-e'], enemyId: 'enemy-practice-room', levels: { 'b5-e': 1 } });
    state.hand = [{ uid: 'r1', cardId: 'card-basic-play' }];
    state.drawPile = [{ uid: 'r2', cardId: 'card-basic-schedule' }];
    state.discard = [];
    playCard(state, 'r1');
    expect(state.scoreCard).toBe(8);
    expect(state.discard.some((card) => card.uid === 'r2')).toBe(true);
  });

  it('牌库空时先把弃牌堆洗回再翻顶', () => {
    const state = createCombat({ seed: 8, bandId: 'b5', characterIds: ['b5-a','b5-b','b5-c','b5-d','b5-e'], enemyId: 'enemy-practice-room', levels: { 'b5-e': 1 } });
    state.hand = [{ uid: 's1', cardId: 'card-basic-play' }];
    state.drawPile = [];
    state.discard = [{ uid: 's2', cardId: 'card-basic-schedule' }, { uid: 's3', cardId: 'card-basic-schedule' }];
    playCard(state, 's1');
    expect(state.log.some((line) => line.includes('弃牌堆洗回抽牌堆'))).toBe(true);
  });
});


describe('Rana 与耄耋回归', () => {
  it('基础演奏 + 乐奈免费打出只结算两张牌', () => {
    const state = createCombat({ seed: 1, bandId: 'b5', characterIds: ['b5-a','b5-b','b5-c','b5-d','b5-e'], enemyId: 'enemy-cat', levels: { 'b5-e': 1 } });
    state.hand = [{ uid: 'k1', cardId: 'card-basic-play' }];
    state.drawPile = [{ uid: 'k2', cardId: 'card-basic-play' }];
    playCard(state, 'k1');
    expect(state.scoreCard).toBe(16);
  });
});


describe('Rana LV3', () => {
  it('前两次红牌翻顶免费打出并 +10，结算独立 ×1.5', () => {
    const lv3 = content.characters.find((char) => char.id === 'b5-e')?.lv3Options?.[0]?.passive;
    const state = createCombat({ seed: 3, bandId: 'b5', characterIds: ['b5-a','b5-b','b5-c','b5-d','b5-e'], enemyId: 'enemy-practice-room', levels: { 'b5-e': 3 }, passiveOverrides: { 'b5-e': lv3! } });
    state.hand = [{ uid: 'l1', cardId: 'card-basic-play' }];
    state.drawPile = [{ uid: 'l2', cardId: 'card-basic-play' }];
    playCard(state, 'l1');
    expect(state.scoreCard).toBeGreaterThan(16);
    expect(state.ranaTopPlayed).toBe(true);
    endTurn(state);
    expect(state.log.some((line) => line.includes('独立倍率 ×1.5'))).toBe(true);
  });
});
