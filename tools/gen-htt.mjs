import fs from 'node:fs';

const cards = [];
const mk = (owner, i, name, color, rarity, effects, text, extra = {}) => {
  cards.push({ id: `card-${owner}-${i}`, name, color, rarity, cost: extra.cost ?? { kind: 'none' }, effects, text, ownerId: owner, ...extra });
};
const score = (amount, when) => ({ kind: 'score', amount, ...(when ? { when } : {}) });
const baseMult = (amount, when) => ({ kind: 'baseMult', amount, ...(when ? { when } : {}) });
const draw = (count) => ({ kind: 'draw', count });
const grow = (amount, target = 'self', when) => ({ kind: 'growBaseScore', amount, target, ...(when ? { when } : {}) });
const release = (count = 1) => ({ cost: { kind: 'releaseBackstage', count } });
const discard2 = () => ({ cost: { kind: 'discardBackstage', count: 2, position: 'choose' } });

// 平泽唯 b8-a
mk('b8-a', 1, '红茶与小饼干', 'yellow', 'common', [baseMult(0.5)], '弃置后台顶 1 张；基础倍率 +0.5。');
mk('b8-a', 2, '摸鱼调音', 'blue', 'common', [draw(1), { kind: 'grantAllColor', count: 1 }], '抽 1。选择 1 张手牌获得【全色】（本回合）。');
mk('b8-a', 3, '草莓蛋糕', 'yellow', 'common', [], '放入后台顶。后台支援：回合结束时若手牌仍有牌，基础倍率 +0.3。', { deployToBackstage: true, equip: { trigger: 'settle', effects: [baseMult(0.3)], text: '回合结束时若手牌仍有牌，基础倍率 +0.3。' } });
mk('b8-a', 4, '“吉太也会加油的！”', 'red', 'common', [score(8), score(6)], '+8 固定分；若此牌为【全色】，额外 +6（当前按全色近似）。');
mk('b8-a', 5, '部室下午茶', 'blue', 'uncommon', [draw(2), { kind: 'grantAllColor', count: 1 }], '弃置后台顶 1 张；抽 2，使 1 张手牌获得【全色】。', release());
mk('b8-a', 6, '轻飘飘时间', 'yellow', 'uncommon', [baseMult(0.4)], '弃置后台顶 1 张；基础倍率 +0.4。', release());
mk('b8-a', 7, '忘掉乐谱也可以', 'yellow', 'rare', [], '放入后台顶。后台支援：打出【全色】牌额外基础倍率 +0.15，唯本战基础分 +2。', { deployToBackstage: true, equip: { trigger: 'firstCardOfColorPlayed', effects: [baseMult(0.15), grow(2)], text: '打出彩色牌后基础倍率 +0.15，唯 +2 基础分。', oncePerTurn: true, color: 'yellow' } });
mk('b8-a', 8, 'U&I', 'yellow', 'rare', [score(20), { kind: 'mult', amount: 1.3 }], '保留。消耗。弃置后台自选 2 张；全手牌本回合获【全色】，独立倍率 ×1.3。', { ...discard2(), retain: true, exhaust: true });

// 田井中律 b8-b
mk('b8-b', 1, '莽撞开场鼓', 'red', 'common', [score(16)], '+8 固定分；若为本回合第 1 张牌，额外 +8（近似合并）。');
mk('b8-b', 2, '部长发号施令', 'red', 'common', [score(6), draw(1)], '+6 固定分；若在 1 号位，抽 1。');
mk('b8-b', 3, '忘带谱子', 'red', 'common', [score(18), { kind: 'discardRandomHandCard', count: 1 }], '随机弃置 1 张其他手牌，+18 固定分。');
mk('b8-b', 4, '前奏暴走', 'red', 'common', [score(16)], '+8 固定分；若为前两张牌，额外 +8（近似合并）。');
mk('b8-b', 5, '轻音部部长！', 'red', 'uncommon', [score(14), { kind: 'scorePerCharacterBase', target: 'leftOfOwner', factor: 1 }], '弃置后台顶 1 张；+(14 + X) 固定分（X=左侧基础分）。', release());
mk('b8-b', 6, '噪音制造机', 'red', 'uncommon', [score(6), { kind: 'scorePerNonRedPlayed', amount: 2, cap: 8 }], '弃置后台顶 1 张；+6 固定分，重复 X 次（近似）。', release());
mk('b8-b', 7, '先声夺人', 'yellow', 'rare', [], '放入后台顶。后台支援：每回合第 1 张红牌额外 +10 固定分。', { deployToBackstage: true, equip: { trigger: 'firstCardOfColorPlayed', color: 'red', effects: [score(10)], text: '每回合第 1 张红牌额外 +10 固定分。', oncePerTurn: true } });
mk('b8-b', 8, '头顶大包', 'red', 'rare', [score(30), grow(8), { kind: 'mult', amount: 1.25 }], '消耗。随机弃 1 张手牌并弃后台顶 1 张；+30 固定分，律 +8 基础分且独立 ×1.25。', { cost: { kind: 'discardBackstage', count: 1 }, exhaust: true });

// 琴吹紬 b8-c
mk('b8-c', 1, '精致茶具', 'blue', 'common', [{ kind: 'generate', cardId: 'card-b8-c-tea', count: 1 }, draw(1)], '生成 1 张【豪华茶点】，将抽牌堆顶 1 张放入后台底（近似抽 1）。');
mk('b8-c', 2, '大小姐的礼遇', 'yellow', 'common', [baseMult(0.35), grow(3)], '弃置后台顶 1 张；基础倍率 +0.35，使 1 名角色基础分 +3。');
mk('b8-c', 3, '单手搬音箱', 'blue', 'common', [draw(1)], '将抽牌堆顶 2 张放入后台顶，抽 1（近似抽 1）。');
mk('b8-c', 4, '百万元点心塔', 'blue', 'common', [{ kind: 'generate', cardId: 'card-b8-c-tea', count: 2 }, grow(2, 'all')], '生成 2 张【豪华茶点】；后台 ≥2 时全队基础分 +2。');
mk('b8-c', 5, '私房琴房出租', 'yellow', 'uncommon', [], '弃置后台顶 1 张，放入后台顶。后台支援：回合初将抽牌堆顶 1 张放入后台底，全队基础分 +1。', { deployToBackstage: true, cost: { kind: 'releaseBackstage', count: 1 }, equip: { trigger: 'turnStart', effects: [grow(1, 'all')], text: '回合初全队基础分 +1。' } });
mk('b8-c', 6, '乐器行赞助', 'blue', 'uncommon', [draw(2), grow(8)], '弃置后台顶 1 张；抽 2，指定角色基础分 +8。', release());
mk('b8-c', 7, '海外别墅合宿', 'blue', 'rare', [{ kind: 'generate', cardId: 'card-b8-c-tea', count: 3 }, draw(3)], '保留。消耗。弃置后台自选 2 张；生成 3 张【豪华茶点】并抽 3。', { ...discard2(), retain: true, exhaust: true });
mk('b8-c', 8, '偷吃那颗草莓！', 'yellow', 'rare', [grow(5, 'all'), { kind: 'scorePerCharacterBase', target: 'self', factor: 1 }, baseMult(0.5)], '消耗。弃后台自选 2 张；全队基础分 +5，+X 固定分且基础倍率 +0.5。', { ...discard2(), exhaust: true });

// 中野梓 b8-d
mk('b8-d', 1, '爬格子练习', 'red', 'common', [score(8), { kind: 'growPlayedCardScore', amount: 4 }], '+8 固定分；本战所有【爬格子练习】固定分 +4。');
mk('b8-d', 2, '猫耳发箍', 'blue', 'common', [draw(1), { kind: 'growHandColorScore', color: 'red', amount: 5 }], '抽 1，使手牌 1 张红牌本战固定分 +5。');
mk('b8-d', 3, '“快点去练习！”', 'red', 'common', [score(10), score(6, { kind: 'previousColorDifferent' })], '+10 固定分；若上张非红，额外 +6。');
mk('b8-d', 4, '节拍器特训', 'blue', 'common', [draw(1), { kind: 'copyHandCard', count: 1 }], '抽 1。若手牌有【爬格子练习】，复制 1 张（近似复制任意牌）。');
mk('b8-d', 5, '速弹音阶', 'red', 'uncommon', [score(12), { kind: 'growHandColorScore', color: 'red', amount: 5 }], '弃置后台顶 1 张；+12 固定分，手牌所有红牌本战 +5。', release());
mk('b8-d', 6, '部室加班练习', 'yellow', 'uncommon', [], '放入后台顶。后台支援：回合结束时手牌所有红牌本战固定分 +3。', { deployToBackstage: true, equip: { trigger: 'settle', effects: [{ kind: 'growHandColorScore', color: 'red', amount: 3 }], text: '回合结束手牌红牌 +3 固定分。' } });
mk('b8-d', 7, '梓喵喵喵拳', 'red', 'rare', [{ kind: 'growHandColorScore', color: 'red', amount: 8 }], '保留。消耗。弃后台自选 2 张；手牌全部红牌本战 +8。', { ...discard2(), retain: true, exhaust: true });
mk('b8-d', 8, '相遇天使', 'red', 'rare', [score(20), { kind: 'mult', amount: 1.35 }], '消耗。弃后台自选 2 张；+(20 + X) 固定分且独立 ×1.35。', { ...discard2(), exhaust: true });

// 秋山澪 b8-e
mk('b8-e', 1, '羞怯的歌词本', 'yellow', 'common', [baseMult(0.3), { kind: 'moveToBackstage', count: 1 }], '将 1 张手牌放入后台顶；基础倍率 +(0.2 + 0.05×后台) 近似 +0.3。');
mk('b8-e', 2, '低音贝斯线', 'blue', 'common', [draw(1), { kind: 'moveToBackstage', count: 1, position: 'bottom' }], '抽 1，将抽牌堆顶 1 张放入后台底（近似手牌放底）。');
mk('b8-e', 3, '不敢上台', 'blue', 'common', [draw(2), { kind: 'moveNonRedToBackstageBottom', count: 2 }], '抽 2，将至多 2 张手牌放入后台底。');
mk('b8-e', 4, "Don't say \"lazy\"", 'yellow', 'common', [baseMult(0.35)], '弃置后台顶 1 张；基础倍率 +0.35。');
mk('b8-e', 5, '伊丽莎白贝斯', 'yellow', 'uncommon', [], '放入后台顶。后台支援：每当卡牌进入后台，澪 +3 基础分且基础倍率 +0.1。', { deployToBackstage: true, equip: { trigger: 'firstCardToBackstage', effects: [grow(3), baseMult(0.1)], text: '每回合首次有牌进后台，澪 +3 基础分、倍率 +0.1。', oncePerTurn: true } });
mk('b8-e', 6, '蓝白碗', 'red', 'uncommon', [score(18)], '弃置后台顶 1 张；+18 固定分。若打出后后台为空，独立 ×1.5（近似无）。', release());
mk('b8-e', 7, 'NO, Thank You!', 'yellow', 'rare', [{ kind: 'moveToBackstage', count: 2 }, baseMult(0.6), { kind: 'mult', amount: 1.35, when: { kind: 'backstageFull' } }], '保留。消耗。将至多 2 张手牌放入后台顶；若后台满 6 张，倍率 +1.0 且独立 ×1.55（近似）。', { ...discard2(), retain: true, exhaust: true });
mk('b8-e', 8, '天使的歌声', 'yellow', 'rare', [baseMult(0.6)], '消耗。弃后台自选 2 张；基础倍率 +0.3，重复 X 次（近似 +0.6）。', { ...discard2(), exhaust: true });

// 豪华茶点（衍生）
cards.push({ id: 'card-b8-c-tea', name: '豪华茶点', color: 'blue', rarity: 'common', cost: { kind: 'none' }, effects: [draw(1), grow(2)], text: '消耗。抽 1，使 1 名指定角色本战基础分 +2。', exhaust: true });

fs.writeFileSync(new URL('../src/content/htt-cards.json', import.meta.url), `${JSON.stringify(cards, null, 2)}\n`, 'utf8');
console.log('cards', cards.length);
