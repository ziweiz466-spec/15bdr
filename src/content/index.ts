/**
 * 内容加载入口。JSON 为唯一数据源，加载时不做任何规则改写。
 * 校验由 `validateContent` 负责，测试与 `npm run check` 会调用。
 */
import cardsJson from './cards.json' with { type: 'json' };
import mygoV3CardsJson from './mygo-v3-cards.json' with { type: 'json' };
import kessokuCardsJson from './kessoku-cards.json' with { type: 'json' };
import kessokuNijikaJson from './kessoku-nijika.json' with { type: 'json' };
import kessokuKitaJson from './kessoku-kita.json' with { type: 'json' };
import kessokuRanaJson from './kessoku-rana.json' with { type: 'json' };
import httCardsJson from './htt-cards.json' with { type: 'json' };
import gbcCardsJson from './gbc-cards.json' with { type: 'json' };
import charactersJson from './characters.json' with { type: 'json' };
import bandsJson from './bands.json' with { type: 'json' };
import fixedCardsJson from './fixed-cards.json' with { type: 'json' };
import enemiesJson from './enemies.json' with { type: 'json' };
import relicsJson from './relics.json' with { type: 'json' };
import eventsJson from './events.json' with { type: 'json' };
import type { ContentBundle } from '../game/data/types';

export const content: ContentBundle = {
  cards: [...cardsJson, ...mygoV3CardsJson, ...kessokuCardsJson, ...kessokuNijikaJson, ...kessokuKitaJson, ...kessokuRanaJson, ...httCardsJson, ...gbcCardsJson] as ContentBundle['cards'],
  characters: charactersJson as ContentBundle['characters'],
  bands: bandsJson as ContentBundle['bands'],
  fixedCards: fixedCardsJson as ContentBundle['fixedCards'],
  enemies: enemiesJson as ContentBundle['enemies'],
  relics: relicsJson as ContentBundle['relics'],
  events: eventsJson as ContentBundle['events'],
};
