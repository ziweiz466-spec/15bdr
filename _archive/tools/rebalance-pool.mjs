import { readFileSync, writeFileSync } from 'node:fs';

const path = 'docs/card-pool-v1.json';
const data = JSON.parse(readFileSync(path, 'utf8'));

let changed = 0;
for (const card of data.cards) {
  for (const effect of card.effects) {
    if (effect.kind === 'score') {
      const next = Math.max(effect.amount + 2, Math.round(effect.amount * 1.5));
      if (next !== effect.amount) { effect.amount = next; changed++; }
    } else if (effect.kind === 'baseMult') {
      effect.amount = Number((effect.amount + 0.1).toFixed(2)); changed++;
    } else if (effect.kind === 'mult') {
      effect.amount = Number((effect.amount + 0.1).toFixed(2)); changed++;
    } else if (effect.kind === 'nextCardScore') {
      effect.amount += 3; changed++;
    } else if (effect.kind === 'scorePerBackstage') {
      effect.amount += 1; changed++;
    } else if (effect.kind === 'growPlayedCardScore' || effect.kind === 'growHandCardScore') {
      effect.amount += 1; changed++;
    }
  }
}
writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
console.log(`buffed ${changed} effects`);

const cardsPath = 'src/content/cards.json';
const cards = JSON.parse(readFileSync(cardsPath, 'utf8'));
const keep = cards.filter((card) => !card.id.startsWith('pool-'));
writeFileSync(cardsPath, `${JSON.stringify(keep, null, 2)}\n`);
console.log(`removed ${cards.length - keep.length} pool cards`);
