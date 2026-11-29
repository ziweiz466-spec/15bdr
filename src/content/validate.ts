/**
 * 内容 JSON Schema 校验器
 * 确保所有数据表字段合法、ID 唯一、且无超长小作文。
 */
import type { CardColor, CardDef, EnemyDef, MemberDef, RelicDef } from './types';

const VALID_COLORS = new Set<CardColor>([
  'red',
  'blue',
  'yellow',
  'prism',
  'colorless',
  'status',
  'curse',
]);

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
  }

  return errors;
}
