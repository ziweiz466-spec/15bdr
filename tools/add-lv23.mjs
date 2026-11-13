import { readFileSync, writeFileSync } from 'node:fs';

const charsPath = 'src/content/characters.json';
const cardsPath = 'src/content/cards.json';
const chars = JSON.parse(readFileSync(charsPath, 'utf8'));
const cards = JSON.parse(readFileSync(cardsPath, 'utf8'));

const C = { red: 'red', yellow: 'yellow', blue: 'blue' };

// 每名角色 3 张 LV2 专属卡：红=输出、黄=倍率、蓝=调度。
const designs = {
  'b5-a': [
    ['歌词独白', C.red, [{ kind: 'score', amount: 8, when: { kind: 'handAtLeast', count: 4 } }], '本次演奏 +8 固定分；若手牌不少于 4 张，再 +6。', [{ kind: 'score', amount: 6 }]],
    ['诗的朗读', C.yellow, [{ kind: 'baseMult', amount: 0.3 }], '本次演奏基础倍率 +0.3。'],
    ['捡起词句', C.blue, [{ kind: 'draw', count: 2 }, { kind: 'discard', count: 1 }], '抽 2 张，然后弃 1 张。'],
  ],
  'b5-b': [
    ['换色领奏', C.red, [{ kind: 'score', amount: 10, when: { kind: 'colorsPlayedAtLeast', count: 2 } }], '本次演奏 +10 固定分；若本回合打出至少 2 种颜色，再 +6。', [{ kind: 'score', amount: 6 }]],
    ['社交节拍', C.yellow, [{ kind: 'nextCardScore', amount: 6, colors: [C.red, C.yellow, C.blue] }], '本回合下一张牌 +6 固定分。'],
    ['圆场', C.blue, [{ kind: 'draw', count: 1 }, { kind: 'moveToBackstage', count: 1 }], '抽 1 张，然后将 1 张手牌置入后台。'],
  ],
  'b5-c': [
    ['野性独奏', C.red, [{ kind: 'mult', amount: 1.4 }], '本次演奏获得独立倍率 ×1.4。'],
    ['追着光跑', C.yellow, [{ kind: 'nextCardMult', factor: 1.3 }], '本回合下一张牌获得独立倍率 ×1.3。'],
    ['随性发挥', C.blue, [{ kind: 'releaseBackstage', count: 1 }, { kind: 'draw', count: 1 }], '将后台顶部 1 张返回手牌，然后抽 1 张。'],
  ],
  'b5-d': [
    ['严格拍点', C.red, [{ kind: 'score', amount: 9, when: { kind: 'cardsPlayedAtLeast', count: 3 } }], '本次演奏 +9 固定分；若本回合已打出至少 3 张牌，再 +9。', [{ kind: 'score', amount: 9 }]],
    ['定音', C.yellow, [{ kind: 'baseMult', amount: 0.2, when: { kind: 'cardsPlayedAtLeast', count: 3 } }], '若本回合已打出至少 3 张牌，基础倍率 +0.2。'],
    ['数拍子', C.blue, [{ kind: 'draw', count: 2 }], '抽 2 张牌。'],
  ],
  'b5-e': [
    ['圆滑低音', C.yellow, [{ kind: 'baseMult', amount: 0.3, when: { kind: 'backstageLeftAtLeast', count: 1 } }], '若本回合已有牌离开后台，基础倍率 +0.3。'],
    ['表面功夫', C.blue, [{ kind: 'recoverFromDiscard', count: 1 }, { kind: 'score', amount: 6 }], '从弃牌堆选择 1 张置入后台；本次演奏 +6 固定分。'],
    ['幕后支撑', C.red, [{ kind: 'scorePerBackstage', amount: 2, cap: 8 }], '每张后台牌 +2 固定分，最多 +8。'],
  ],
  'b6-a': [
    ['孤独独奏', C.red, [{ kind: 'score', amount: 12, when: { kind: 'handAtMost', count: 3 } }], '本次演奏 +12 固定分；若手牌不多于 3 张，再 +6。', [{ kind: 'score', amount: 6 }]],
    ['社恐爆发', C.yellow, [{ kind: 'mult', amount: 1.4, when: { kind: 'handAtMost', count: 4 } }], '若手牌不多于 4 张，本次演奏获得独立倍率 ×1.4。'],
    ['缩回壳里', C.blue, [{ kind: 'moveToBackstage', count: 2 }, { kind: 'draw', count: 1 }], '将 2 张手牌置入后台，然后抽 1 张。'],
  ],
  'b6-b': [
    ['开场鼓点', C.red, [{ kind: 'nextCardScore', amount: 8, colors: [C.red] }], '本回合下一张红卡 +8 固定分。'],
    ['元气满满', C.yellow, [{ kind: 'nextCardScore', amount: 8, colors: [C.yellow] }], '本回合下一张黄卡 +8 固定分。'],
    ['带动全场', C.blue, [{ kind: 'draw', count: 2 }, { kind: 'discard', count: 1 }], '抽 2 张，然后弃 1 张。'],
  ],
  'b6-c': [
    ['省钱贝斯', C.red, [{ kind: 'score', amount: 8, when: { kind: 'cardsPlayedAtLeast', count: 2 } }], '本次演奏 +8 固定分；若本回合已打出至少 2 张牌，再 +4。', [{ kind: 'score', amount: 4 }]],
    ['冷淡旁观', C.yellow, [{ kind: 'baseMult', amount: 0.3 }], '本次演奏基础倍率 +0.3。'],
    ['借钱生活', C.blue, [{ kind: 'draw', count: 1 }, { kind: 'discard', count: 1 }], '抽 1 张，然后弃 1 张。'],
  ],
  'b6-d': [
    ['阳光主唱', C.red, [{ kind: 'score', amount: 9, when: { kind: 'colorPlayed', color: C.yellow } }], '本次演奏 +9 固定分；若本回合打出过黄卡，再 +5。', [{ kind: 'score', amount: 5 }]],
    ['放声歌唱', C.yellow, [{ kind: 'baseMult', amount: 0.25, when: { kind: 'colorPlayed', color: C.yellow } }], '若本回合打出过黄卡，基础倍率 +0.25。'],
    ['自来熟', C.blue, [{ kind: 'draw', count: 1 }, { kind: 'nextCardScore', amount: 4, colors: [C.red, C.yellow, C.blue] }], '抽 1 张；本回合下一张牌 +4 固定分。'],
  ],
  'b7-a': [
    ['不服输', C.red, [{ kind: 'score', amount: 11, when: { kind: 'cardsPlayedAtLeast', count: 3 } }], '本次演奏 +11 固定分；若本回合已打出至少 3 张牌，再 +5。', [{ kind: 'score', amount: 5 }]],
    ['怒吼', C.yellow, [{ kind: 'mult', amount: 1.4 }], '本次演奏获得独立倍率 ×1.4。'],
    ['冲劲', C.blue, [{ kind: 'draw', count: 2 }, { kind: 'discard', count: 1 }], '抽 2 张，然后弃 1 张。'],
  ],
  'b7-b': [
    ['老练拨弦', C.red, [{ kind: 'score', amount: 10, when: { kind: 'cardsPlayedAtLeast', count: 2 } }], '本次演奏 +10 固定分；若本回合已打出至少 2 张牌，再 +4。', [{ kind: 'score', amount: 4 }]],
    ['稳住音准', C.yellow, [{ kind: 'baseMult', amount: 0.3 }], '本次演奏基础倍率 +0.3。'],
    ['收束', C.blue, [{ kind: 'releaseBackstage', count: 1 }, { kind: 'score', amount: 6 }], '将后台顶部 1 张返回手牌；本次演奏 +6 固定分。'],
  ],
  'b7-c': [
    ['舞台灯', C.red, [{ kind: 'scorePerBackstage', amount: 2, cap: 6 }], '每张后台牌 +2 固定分，最多 +6。'],
    ['聚光', C.yellow, [{ kind: 'baseMult', amount: 0.2, when: { kind: 'backstageAtLeast', count: 2 } }], '若后台不少于 2 张牌，基础倍率 +0.2。'],
    ['换场', C.blue, [{ kind: 'draw', count: 2 }, { kind: 'moveToBackstage', count: 1 }], '抽 2 张，然后将 1 张手牌置入后台。'],
  ],
  'b7-d': [
    ['精确计算', C.red, [{ kind: 'score', amount: 9, when: { kind: 'handAtMost', count: 4 } }], '本次演奏 +9 固定分；若手牌不多于 4 张，再 +5。', [{ kind: 'score', amount: 5 }]],
    ['键盘铺底', C.yellow, [{ kind: 'nextCardBaseMult', amount: 0.3, color: C.blue }], '本回合下一张蓝卡基础倍率 +0.3。'],
    ['精简配置', C.blue, [{ kind: 'discard', count: 2 }, { kind: 'draw', count: 2 }], '弃 2 张，然后抽 2 张。'],
  ],
};

let added = 0;
for (const [charId, list] of Object.entries(designs)) {
  const char = chars.find((entry) => entry.id === charId);
  if (!char) throw new Error(`missing ${charId}`);
  char.lv2Cards = [];
  list.forEach((entry, index) => {
    const [name, color, effects, text, extra] = entry;
    const id = `lv2-${charId}-${index + 1}`;
    if (cards.some((card) => card.id === id)) return;
    cards.push({
      id,
      name,
      color,
      rarity: 'rare',
      cost: { kind: 'none' },
      effects: extra ? [...effects, ...extra] : effects,
      text,
    });
    char.lv2Cards.push(id);
    added++;
  });
}

// LV3：两张被动升级，均由基础被动的触发与效果派生。
for (const char of chars) {
  if (!char.lv2Cards) continue;
  if (char.lv3Options) continue;
  const base = char.passive;
  const grown = structuredClone(base);
  const first = grown.effects[0];
  if (first && typeof first.amount === 'number') {
    first.amount = Number((first.amount * 1.5).toFixed(2));
  }
  grown.id = `${base.id}-lv3a`;
  grown.text = `${base.text}（强化：效果数值提升）`;
  const extended = structuredClone(base);
  extended.effects.push({ kind: 'draw', count: 1 });
  extended.id = `${base.id}-lv3b`;
  extended.text = `${base.text}（扩展：触发时额外抽 1 张）`;
  char.lv3Options = [
    { id: `${char.id}-lv3a`, name: '强化', description: '提高基础被动的数值。', passive: grown },
    { id: `${char.id}-lv3b`, name: '扩展', description: '保留基础被动，并在触发时抽 1 张。', passive: extended },
  ];
}

writeFileSync(cardsPath, `${JSON.stringify(cards, null, 2)}\n`);
writeFileSync(charsPath, `${JSON.stringify(chars, null, 2)}\n`);
console.log(`added ${added} LV2 cards; lv3 options for ${chars.filter((c) => c.lv3Options).length} chars`);
