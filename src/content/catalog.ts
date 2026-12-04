import cardsData from './cards.json';
import enemiesData from './enemies.json';
import eventsData from './events.json';
import membersData from './members.json';
import relicsData from './relics.json';
import starterDeckIds from './starter-deck.json';
import type { CardDef, EnemyDef, EventDef, MemberDef, RelicDef } from './types';

export const PHASE1_CARDS: readonly CardDef[] = cardsData as CardDef[];
export const PHASE1_MEMBERS: readonly MemberDef[] = membersData as MemberDef[];
export const PHASE1_ENEMIES: readonly EnemyDef[] = enemiesData as EnemyDef[];
export const ACT1_RELICS: readonly RelicDef[] = relicsData as RelicDef[];
export const ACT1_EVENTS: readonly EventDef[] = eventsData as EventDef[];
export const STARTER_DECK_IDS: readonly string[] = starterDeckIds as string[];

export const CARD_BY_ID: ReadonlyMap<string, CardDef> = new Map(
  PHASE1_CARDS.map((card) => [card.id, card]),
);

export const MEMBER_BY_ID: ReadonlyMap<string, MemberDef> = new Map(
  PHASE1_MEMBERS.map((member) => [member.id, member]),
);

export const ENEMY_BY_ID: ReadonlyMap<string, EnemyDef> = new Map(
  PHASE1_ENEMIES.map((enemy) => [enemy.id, enemy]),
);

export const RELIC_BY_ID: ReadonlyMap<string, RelicDef> = new Map(
  ACT1_RELICS.map((relic) => [relic.id, relic]),
);

export const EVENT_BY_ID: ReadonlyMap<string, EventDef> = new Map(
  ACT1_EVENTS.map((event) => [event.id, event]),
);

/** 根据 starter-deck.json 构建通用初始 9 张卡组 */
export function buildStarterDeck(): CardDef[] {
  return STARTER_DECK_IDS.map((id) => {
    const def = CARD_BY_ID.get(id);
    if (!def) {
      throw new Error(`Starter card not found: ${id}`);
    }
    return def;
  });
}

/** LV1 升阶时加入主牌组的角色初始卡张数（V4.5 定稿：×2 枚） */
export const MEMBER_STARTER_CARD_COPIES = 2;

/** 根据成员等级，构建包含 LV1+ 成员初始卡（每人 ×2）的开局卡组 */
export function buildDeckWithMemberStarters(
  members: readonly { def: MemberDef; level: 0 | 1 | 2 | 3 }[],
): CardDef[] {
  const deck = buildStarterDeck();
  for (const m of members) {
    if (m.level >= 1) {
      const starter = CARD_BY_ID.get(m.def.starterCardId);
      if (!starter) {
        throw new Error(`Member starter card not found: ${m.def.starterCardId}`);
      }
      for (let i = 0; i < MEMBER_STARTER_CARD_COPIES; i += 1) {
        deck.push(starter);
      }
    }
  }
  return deck;
}
