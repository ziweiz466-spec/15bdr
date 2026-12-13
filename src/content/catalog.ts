import cardsData from './cards.json';
import enemiesData from './enemies.json';
import eventsData from './events.json';
import membersData from './members.json';
import relicsData from './relics.json';
import starterBlessingsData from './starter-blessings.json';
import starterDeckIds from './starter-deck.json';
import type {
  CardDef,
  EnemyDef,
  EventDef,
  MemberDef,
  MemberRarity,
  MemberStar,
  MemberStarPassive,
  RelicDef,
  StarterBlessingDef,
} from './types';

export const PHASE1_CARDS: readonly CardDef[] = cardsData as CardDef[];
/** V5.0 全量角色池（6 名 N 卡路人 + 5 名 MyGO!!!!! 成员） */
export const ALL_MEMBERS: readonly MemberDef[] = membersData as MemberDef[];
export const NPC_MEMBERS: readonly MemberDef[] = ALL_MEMBERS.filter((m) => m.rarity === 'N');
export const MYGO_MEMBERS: readonly MemberDef[] = ALL_MEMBERS.filter((m) => m.bandId === 'mygo');
export const KESSOKU_MEMBERS: readonly MemberDef[] = ALL_MEMBERS.filter((m) => m.bandId === 'kessoku');
export const HTT_MEMBERS: readonly MemberDef[] = ALL_MEMBERS.filter((m) => m.bandId === 'htt');
export const GBC_MEMBERS: readonly MemberDef[] = ALL_MEMBERS.filter((m) => m.bandId === 'gbc');
export const AVEMUJICA_MEMBERS: readonly MemberDef[] = ALL_MEMBERS.filter((m) => m.bandId === 'avemujica');
/** 兼容默认 5 人标准阵容（MyGO!!!!! 5 人），供沙盒与过渡期单测使用 */
export const PHASE1_MEMBERS: readonly MemberDef[] = MYGO_MEMBERS;

export const ALL_ENEMIES: readonly EnemyDef[] = enemiesData as EnemyDef[];
export const ACT1_ENEMIES: readonly EnemyDef[] = ALL_ENEMIES.filter((e) => e.act === 1);
export const ACT2_ENEMIES: readonly EnemyDef[] = ALL_ENEMIES.filter((e) => e.act === 2);
export const ACT3_ENEMIES: readonly EnemyDef[] = ALL_ENEMIES.filter((e) => e.act === 3);
/** 兼容导出：全量三幕敌人列表（供沙盒/调试器及全量查找） */
export const PHASE1_ENEMIES: readonly EnemyDef[] = ALL_ENEMIES;

export function getEnemiesByAct(act: 1 | 2 | 3): readonly EnemyDef[] {
  if (act === 2) return ACT2_ENEMIES;
  if (act === 3) return ACT3_ENEMIES;
  return ACT1_ENEMIES;
}
export const ACT1_RELICS: readonly RelicDef[] = relicsData as RelicDef[];
export const ALL_RELICS: readonly RelicDef[] = ACT1_RELICS;
export const STARTER_BLESSINGS: readonly StarterBlessingDef[] = starterBlessingsData as StarterBlessingDef[];
export const ALL_EVENTS: readonly EventDef[] = eventsData as EventDef[];
export const ACT1_EVENTS: readonly EventDef[] = ALL_EVENTS.filter((e) => e.act === 1);
export const ACT2_EVENTS: readonly EventDef[] = ALL_EVENTS.filter((e) => e.act === 2);
export const ACT3_EVENTS: readonly EventDef[] = ALL_EVENTS.filter((e) => e.act === 3);
export const STARTER_DECK_IDS: readonly string[] = starterDeckIds as string[];

export function getEventsByAct(act: 1 | 2 | 3): readonly EventDef[] {
  if (act === 2) return ACT2_EVENTS;
  if (act === 3) return ACT3_EVENTS;
  return ACT1_EVENTS;
}

export const CARD_BY_ID: ReadonlyMap<string, CardDef> = new Map(
  PHASE1_CARDS.map((card) => [card.id, card]),
);

export const MEMBER_BY_ID: ReadonlyMap<string, MemberDef> = new Map(
  ALL_MEMBERS.map((member) => [member.id, member]),
);

export const ENEMY_BY_ID: ReadonlyMap<string, EnemyDef> = new Map(
  PHASE1_ENEMIES.map((enemy) => [enemy.id, enemy]),
);

export const RELIC_BY_ID: ReadonlyMap<string, RelicDef> = new Map(
  ACT1_RELICS.map((relic) => [relic.id, relic]),
);

export const BLESSING_BY_ID: ReadonlyMap<string, StarterBlessingDef> = new Map(
  STARTER_BLESSINGS.map((b) => [b.id, b]),
);

export const EVENT_BY_ID: ReadonlyMap<string, EventDef> = new Map(
  ALL_EVENTS.map((event) => [event.id, event]),
);

/** V5.0：按稀有度筛选可招募成员 */
export function getMembersByRarity(rarity: MemberRarity): MemberDef[] {
  return ALL_MEMBERS.filter((m) => m.rarity === rarity);
}

/** V5.2：升星与能力值彻底解耦，所有星级统一取 1★ 基础能力值 */
export function getMemberBaseScore(def: MemberDef, _star: MemberStar = 1): number {
  return def.starScores[0] ?? def.baseScore;
}

/** V5.0：获取角色在指定星级对应的被动文案 */
export function getMemberPassive(def: MemberDef, star: MemberStar = 1): MemberStarPassive {
  const idx = def.rarity === 'N' ? 0 : Math.max(0, Math.min(2, star - 1));
  return def.starPassives[idx] ?? { title: def.passiveTitle, desc: def.lv1Desc };
}

/** V5.0：获取角色入队/升星时绑定的招牌卡或 N 卡工具牌 ID */
export function getMemberBoundCardId(def: MemberDef, star: MemberStar = 1): string {
  if (def.rarity === 'N') {
    return def.toolCardId ?? def.starterCardId;
  }
  const idx = Math.max(0, Math.min(2, star - 1));
  return def.signatureCardIds?.[idx] ?? def.starterCardId;
}

/** V5.0：查询某张招牌卡/工具牌是否属于指定角色 */
export function getMemberAllBoundCardIds(def: MemberDef): string[] {
  if (def.rarity === 'N') {
    return [def.toolCardId ?? def.starterCardId];
  }
  return def.signatureCardIds ? [...def.signatureCardIds] : [def.starterCardId];
}

/** 根据 starter-deck.json 构建通用初始 12 张卡组 */
export function buildStarterDeck(): CardDef[] {
  return STARTER_DECK_IDS.map((id) => {
    const def = CARD_BY_ID.get(id);
    if (!def) {
      throw new Error(`Starter card not found: ${id}`);
    }
    return def;
  });
}

/** V5.0：构建 12 张通用初始卡组 + 队伍当前星级绑定卡（每人 1 张招牌卡或 N 工具牌） */
export function buildDeckWithMemberSignatures(
  members: readonly { def: MemberDef; star: MemberStar }[],
): CardDef[] {
  const deck = buildStarterDeck();
  for (const m of members) {
    const boundId = getMemberBoundCardId(m.def, m.star);
    const boundCard = CARD_BY_ID.get(boundId);
    if (!boundCard) {
      throw new Error(`Member bound card not found: ${boundId}`);
    }
    deck.push(boundCard);
  }
  return deck;
}

/** 兼容过渡期旧调用：LV1 升阶时加入主牌组的角色初始卡张数 */
export const MEMBER_STARTER_CARD_COPIES = 2;

/** 兼容过渡期旧调用（P3-3 切至 buildDeckWithMemberSignatures） */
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
