import { readFileSync, writeFileSync } from 'node:fs';

const pool = JSON.parse(readFileSync('docs/card-pool-v1.json', 'utf8'));
const cards = JSON.parse(readFileSync('src/content/cards.json', 'utf8'));
const existing = new Set(cards.map((card) => card.id));
const nameSet = new Set(cards.map((card) => card.name));

const colorName = { red: '红', yellow: '黄', blue: '蓝', colorless: '无色' };
const rarityMap = { common: 'common', rare: 'uncommon', legendary: 'rare' };
const poolMap = { common: 'common', rare: 'rare', legendary: 'legendary' };

function condText(when) {
  if (!when) return '';
  switch (when.kind) {
    case 'cardsPlayedAtLeast': return `若本回合已打出至少 ${when.count} 张牌`;
    case 'colorPlayed': return `若本回合打出过${colorName[when.color]}色卡牌`;
    case 'colorPlayedAtLeast': return `若本回合打出至少 ${when.count} 张${colorName[when.color]}色卡牌`;
    case 'colorsPlayedAtLeast': return `若本回合打出至少 ${when.count} 种颜色`;
    case 'backstageEnteredAtLeast': return `若本回合已有至少 ${when.count} 张牌进入后台`;
    case 'backstageLeftAtLeast': return `若本回合已有至少 ${when.count} 张牌离开后台`;
    case 'handAtLeast': return `若手牌不少于 ${when.count} 张`;
    case 'handAtMost': return `若手牌不多于 ${when.count} 张`;
    case 'backstageAtLeast': return `若后台不少于 ${when.count} 张`;
    case 'backstageHasAllColors': return '若后台同时有红黄蓝三色';
    case 'backstageTopColor': return `若后台顶部为${colorName[when.color]}色`;
    case 'drewAtLeast': return `若本回合已抽过至少 ${when.count} 张`;
    case 'movedToBackstageThisPlay': return '若本次成功置入后台';
    case 'releasedThisPlay': return '若本次成功释放后台';
    case 'all': return when.of.map(condText).join('，');
    case 'any': return when.of.map(condText).join('或');
    case 'not': return `若${condText(when.of)}不成立`;
    default: return '';
  }
}

function effectText(effect) {
  const cond = condText(effect.when);
  let base = '';
  switch (effect.kind) {
    case 'score': base = `本次演奏 +${effect.amount} 固定分`; break;
    case 'baseMult': base = `本次演奏基础倍率 +${effect.amount}`; break;
    case 'mult': base = `本次演奏获得独立倍率 ×${effect.amount}`; break;
    case 'draw': base = `抽 ${effect.count} 张牌`; break;
    case 'discard': base = `弃 ${effect.count} 张牌`; break;
    case 'moveToBackstage': base = `将 ${effect.count} 张手牌置入后台`; break;
    case 'releaseBackstage': base = `将后台顶部 ${effect.count} 张返回手牌`; break;
    case 'recoverFromDiscard': base = `从弃牌堆选择 ${effect.count} 张置入后台`; break;
    case 'nextCardScore': base = `本回合下一张${effect.colors.map((c) => colorName[c]).join('/')}色卡牌 +${effect.amount} 固定分`; break;
    case 'nextCardBaseMult': base = `本回合下一张${colorName[effect.color]}色卡牌基础倍率 +${effect.amount}`; break;
    case 'nextCardMult': base = `本回合下一张牌获得独立倍率 ×${effect.factor}`; break;
    case 'growPlayedCardScore': base = `本场战斗中这张牌固定分 +${effect.amount}`; break;
    case 'scorePerBackstage': base = `每张后台牌 +${effect.amount} 分（最多 +${effect.cap}）`; break;
    default: base = effect.kind;
  }
  return `${cond ? `${cond}，` : ''}${base}`;
}

function costText(cost) {
  if (cost.kind === 'discardBackstage') return `费用：弃置后台 ${cost.count} 张。`;
  if (cost.kind === 'moveHandToBackstage') return `费用：将 ${cost.count} 张其他手牌置入后台。`;
  return '';
}

const additions = [];
for (const card of pool.cards) {
  if (existing.has(card.id) || nameSet.has(card.name)) throw new Error(`duplicate ${card.id}/${card.name}`);
  const text = `${costText(card.cost)}${card.effects.map(effectText).join('；')}。`;
  additions.push({
    id: card.id,
    name: card.name,
    color: card.color,
    rarity: rarityMap[card.rarity],
    cost: card.cost,
    effects: card.effects,
    text,
    rewardPool: poolMap[card.rarity],
  });
}

writeFileSync('src/content/cards.json', `${JSON.stringify([...cards, ...additions], null, 2)}\n`);
console.log(`added ${additions.length}, total ${cards.length + additions.length}`);
