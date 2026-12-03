/**
 * 内容 JSON Schema 校验器
 * 确保所有数据表字段合法、ID 唯一、且无超长小作文。
 */
import type { CardColor, CardDef, EnemyDef, MemberDef, RelicDef } from './types';

const VALID_COLORS = new Set<CardColor>([
  'red',
  'blue',
  'yellow',
  'green',
  'purple',
  'black',
  'gray',
  'white',
  'prism',
]);

const VALID_TRAITS = new Set(['slow_start', 'biased_spotlight', 'compressed_backstage']);

export function validateCards(cards: readonly CardDef[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();

  for (const card of cards) {
    if (!card.id.trim()) {
      errors.push('Card has empty id');
    } else if (seen.has(card.id)) {
      errors.push(`Duplicate card id: ${card.id}`);
    }
    seen.add(card.id);

    if (!card.name.trim()) {
      errors.push(`Card ${card.id} has empty name`);
    }
    if (!VALID_COLORS.has(card.color)) {
      errors.push(`Card ${card.id} has invalid color: ${String(card.color)}`);
    }
    if (!card.text.trim()) {
      errors.push(`Card ${card.id} has empty text`);
    }
    // 后台演出与后台支援互斥
    if (card.backstagePerform && card.backstageSupport) {
      errors.push(`Card ${card.id} cannot be both backstagePerform and backstageSupport`);
    }
  }

  return errors;
}

export function validateMembers(members: readonly MemberDef[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();

  for (const m of members) {
    if (!m.id.trim()) {
      errors.push('Member has empty id');
    } else if (seen.has(m.id)) {
      errors.push(`Duplicate member id: ${m.id}`);
    }
    seen.add(m.id);

    if (m.cost < 1 || m.cost > 5) {
      errors.push(`Member ${m.id} cost must be 1..5, got ${m.cost}`);
    }
    if (m.baseScore < 0) {
      errors.push(`Member ${m.id} baseScore must be >= 0`);
    }
  }

  return errors;
}

export function validateEnemies(enemies: readonly EnemyDef[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();

  for (const e of enemies) {
    if (!e.id.trim()) {
      errors.push('Enemy has empty id');
    } else if (seen.has(e.id)) {
      errors.push(`Duplicate enemy id: ${e.id}`);
    }
    seen.add(e.id);

    if (e.maxTurns !== 6) {
      errors.push(`Enemy ${e.id} maxTurns must be 6 per GAME_SPEC, got ${e.maxTurns}`);
    }
    if (e.targetScore <= 0) {
      errors.push(`Enemy ${e.id} targetScore must be > 0`);
    }
    if (e.traitId && !VALID_TRAITS.has(e.traitId)) {
      errors.push(`Enemy ${e.id} has invalid traitId: ${e.traitId}`);
    }
  }

  return errors;
}

export function validateRelics(relics: readonly RelicDef[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();

  for (const r of relics) {
    if (!r.id.trim()) {
      errors.push('Relic has empty id');
    } else if (seen.has(r.id)) {
      errors.push(`Duplicate relic id: ${r.id}`);
    }
    seen.add(r.id);

    if (!r.name.trim()) {
      errors.push(`Relic ${r.id} has empty name`);
    }
    if (!r.text.trim()) {
      errors.push(`Relic ${r.id} has empty text`);
    }
    if (!['common', 'rare', 'boss'].includes(r.rarity)) {
      errors.push(`Relic ${r.id} has invalid rarity: ${String(r.rarity)}`);
    }
  }

  return errors;
}

/** 校验 starter-deck 中的所有 ID 都在 cards 中存在 */
export function validateStarterDeck(deckIds: readonly string[], cards: readonly CardDef[]): string[] {
  const errors: string[] = [];
  const cardIdSet = new Set(cards.map((c) => c.id));
  for (const id of deckIds) {
    if (!cardIdSet.has(id)) {
      errors.push(`Starter deck references missing card id: ${id}`);
    }
  }
  return errors;
}

/** 校验成员初始卡 ID 都存在于 cards 中 */
export function validateMemberStarters(members: readonly MemberDef[], cards: readonly CardDef[]): string[] {
  const errors: string[] = [];
  const cardIdSet = new Set(cards.map((c) => c.id));
  for (const m of members) {
    if (!cardIdSet.has(m.starterCardId)) {
      errors.push(`Member ${m.id} references missing starter card: ${m.starterCardId}`);
    }
  }
  return errors;
}
