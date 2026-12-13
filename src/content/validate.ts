/**
 * 内容 JSON Schema 校验器（V5.0 扩展）
 * 确保所有数据表字段合法、ID 唯一、成员星级与招牌卡/工具牌映射完备。
 */
import {
  ALL_ENEMY_TRAIT_IDS,
  type CardColor,
  type CardDef,
  type EnemyDef,
  type EventDef,
  type MemberDef,
  type MemberRarity,
  type RelicDef,
  type StarterBlessingDef,
} from './types';

const VALID_COLORS = new Set<CardColor>([
  'red',
  'blue',
  'yellow',
  'green',
  'purple',
  'black',
  'white',
  'prism',
]);

const VALID_CARD_RARITIES = new Set([
  'starter',
  'common',
  'uncommon',
  'rare',
  'status',
  'token',
  'signature',
  'npc_tool',
]);
const VALID_MEMBER_RARITIES = new Set<MemberRarity>(['N', 'R', 'SR', 'SSR', 'UR']);
const VALID_RELIC_RARITIES = new Set(['common', 'uncommon', 'rare', 'boss']);
const VALID_RELIC_POOLS = new Set(['common', 'elite', 'boss', 'event']);
const VALID_TRAITS = new Set<string>(ALL_ENEMY_TRAIT_IDS);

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
    if (!VALID_CARD_RARITIES.has(card.rarity)) {
      errors.push(`Card ${card.id} has invalid rarity: ${String(card.rarity)}`);
    }
    if (!card.text.trim()) {
      errors.push(`Card ${card.id} has empty text`);
    }
    if (card.backstagePerform && card.backstageSupport) {
      errors.push(`Card ${card.id} cannot be both backstagePerform and backstageSupport`);
    }
    if (card.backstagePerform && (!card.performEffects || card.performEffects.length === 0)) {
      errors.push(`Card ${card.id} has backstagePerform=true without performEffects`);
    }
    if (card.initialCountdown !== undefined) {
      if (!Number.isInteger(card.initialCountdown) || card.initialCountdown < 1) {
        errors.push(`Card ${card.id} initialCountdown must be integer >= 1`);
      }
      if (!card.countdownEffects?.length && !card.performEffects?.length) {
        errors.push(`Card ${card.id} has initialCountdown without countdownEffects or performEffects`);
      }
    }
    if (card.handBrewPerTurn !== undefined && !(card.handBrewPerTurn > 0)) {
      errors.push(`Card ${card.id} handBrewPerTurn must be > 0`);
    }
    if (card.negativeQuest) {
      if (!Number.isInteger(card.negativeQuest.target) || card.negativeQuest.target < 1) {
        errors.push(`Card ${card.id} negativeQuest.target must be integer >= 1`);
      }
      if (!card.negativeQuest.penaltyEffects || card.negativeQuest.penaltyEffects.length === 0) {
        errors.push(`Card ${card.id} negativeQuest must define penaltyEffects`);
      }
    }
    if (card.rarity === 'signature') {
      if (!card.ownerMemberId) {
        errors.push(`Signature card ${card.id} must specify ownerMemberId`);
      }
      if (card.signatureStar !== 1 && card.signatureStar !== 2 && card.signatureStar !== 3) {
        errors.push(`Signature card ${card.id} must specify signatureStar 1, 2, or 3`);
      }
    } else if (card.rarity === 'npc_tool') {
      if (!card.ownerMemberId) {
        errors.push(`NPC tool card ${card.id} must specify ownerMemberId`);
      }
    } else if (card.ownerMemberId && card.unlockLevel !== 2 && card.unlockLevel !== 3) {
      errors.push(`Exclusive card ${card.id} must specify unlockLevel 2 or 3`);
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

    if (!VALID_MEMBER_RARITIES.has(m.rarity)) {
      errors.push(`Member ${m.id} has invalid rarity: ${String(m.rarity)}`);
    }
    if (m.cost < 1 || m.cost > 5) {
      errors.push(`Member ${m.id} cost must be 1..5, got ${m.cost}`);
    }
    if (m.baseScore < 0) {
      errors.push(`Member ${m.id} baseScore must be >= 0`);
    }
    if (!Array.isArray(m.starScores) || m.starScores.length !== 3 || m.starScores.some((s) => s < 0)) {
      errors.push(`Member ${m.id} must have 3 non-negative starScores`);
    } else {
      if (m.starScores[0] !== m.baseScore) {
        errors.push(`Member ${m.id} baseScore (${m.baseScore}) must match 1★ starScore (${m.starScores[0]})`);
      }
      if (m.starScores[0] !== m.starScores[1] || m.starScores[1] !== m.starScores[2]) {
        errors.push(`Member ${m.id} starScores must remain decoupled (equal across 1★/2★/3★)`);
      }
    }
    if (!Array.isArray(m.starPassives) || m.starPassives.length !== 3) {
      errors.push(`Member ${m.id} must define 3 starPassives entries`);
    } else if (m.starPassives.some((p) => !p.title.trim() || !p.desc.trim())) {
      errors.push(`Member ${m.id} has empty title or desc in starPassives`);
    }
    if (m.rarity === 'N') {
      if (!m.toolCardId?.trim()) {
        errors.push(`N-rank member ${m.id} must specify toolCardId`);
      }
      if (m.signatureCardIds) {
        errors.push(`N-rank member ${m.id} must not define signatureCardIds`);
      }
    } else {
      if (!Array.isArray(m.signatureCardIds) || m.signatureCardIds.length !== 3) {
        errors.push(`Non-N member ${m.id} must specify 3 signatureCardIds [1★, 2★, 3★]`);
      }
      if (m.toolCardId) {
        errors.push(`Non-N member ${m.id} must not define toolCardId`);
      }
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

    const expectedMaxTurns = e.traitId === 'act3_coffin' ? 3 : 6;
    if (e.maxTurns !== expectedMaxTurns) {
      errors.push(`Enemy ${e.id} maxTurns must be ${expectedMaxTurns}, got ${e.maxTurns}`);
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
    if (!VALID_RELIC_RARITIES.has(r.rarity)) {
      errors.push(`Relic ${r.id} has invalid rarity: ${String(r.rarity)}`);
    }
    if (!r.relicPool || !VALID_RELIC_POOLS.has(r.relicPool)) {
      errors.push(`Relic ${r.id} has invalid or missing relicPool: ${String(r.relicPool)}`);
    }
    if (r.minAct !== undefined && r.minAct !== 1 && r.minAct !== 2 && r.minAct !== 3) {
      errors.push(`Relic ${r.id} has invalid minAct: ${String(r.minAct)}`);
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

/** 校验成员绑定招牌卡 / N 卡工具牌与初始卡引用完备 */
export function validateMemberStarters(members: readonly MemberDef[], cards: readonly CardDef[]): string[] {
  const errors: string[] = [];
  const cardMap = new Map(cards.map((c) => [c.id, c]));
  for (const m of members) {
    if (!cardMap.has(m.starterCardId)) {
      errors.push(`Member ${m.id} references missing starter card: ${m.starterCardId}`);
    }
    if (m.rarity === 'N') {
      const tool = m.toolCardId ? cardMap.get(m.toolCardId) : undefined;
      if (!tool) {
        errors.push(`N-rank member ${m.id} references missing tool card: ${String(m.toolCardId)}`);
      } else {
        if (tool.rarity !== 'npc_tool' || tool.ownerMemberId !== m.id) {
          errors.push(`N-rank member ${m.id} tool card ${tool.id} must be rarity='npc_tool' owned by ${m.id}`);
        }
        if (m.starterCardId !== tool.id) {
          errors.push(`N-rank member ${m.id} starterCardId must match toolCardId`);
        }
      }
    } else if (m.signatureCardIds) {
      if (m.starterCardId !== m.signatureCardIds[0]) {
        errors.push(`Member ${m.id} starterCardId must match 1★ signature card`);
      }
      m.signatureCardIds.forEach((cid, idx) => {
        const expectedStar = (idx + 1) as 1 | 2 | 3;
        const card = cardMap.get(cid);
        if (!card) {
          errors.push(`Member ${m.id} references missing ${expectedStar}★ signature card: ${cid}`);
          return;
        }
        if (card.rarity !== 'signature' || card.ownerMemberId !== m.id || card.signatureStar !== expectedStar) {
          errors.push(`Member ${m.id} ${expectedStar}★ card ${cid} has mismatched rarity/owner/signatureStar`);
        }
        if (expectedStar === 3 && !card.defaultCraft) {
          errors.push(`Member ${m.id} 3★ signature card ${cid} must declare defaultCraft`);
        }
      });
    }
  }
  return errors;
}

/** 校验突发事件数据表 */
export function validateEvents(events: readonly EventDef[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();

  for (const ev of events) {
    if (!ev.id.trim()) {
      errors.push('Event has empty id');
    } else if (seen.has(ev.id)) {
      errors.push(`Duplicate event id: ${ev.id}`);
    }
    seen.add(ev.id);

    if (!ev.title.trim()) {
      errors.push(`Event ${ev.id} has empty title`);
    }
    if (!ev.narrative.trim()) {
      errors.push(`Event ${ev.id} has empty narrative`);
    }
    const isInteractiveOrDynamic = Boolean(ev.kind && ev.kind !== 'standard');
    if (!isInteractiveOrDynamic && (!Array.isArray(ev.choices) || ev.choices.length < 2)) {
      errors.push(`Event ${ev.id} must have at least 2 choices`);
      continue;
    }

    const choiceIds = new Set<string>();
    for (const c of ev.choices ?? []) {
      if (!c.id.trim() || choiceIds.has(c.id)) {
        errors.push(`Event ${ev.id} has invalid or duplicate choice id: ${c.id}`);
      }
      choiceIds.add(c.id);
      if (!c.label.trim() || !c.resultHint.trim()) {
        errors.push(`Event ${ev.id} choice ${c.id} must have label and resultHint`);
      }
      if (!Array.isArray(c.effects) || c.effects.length === 0) {
        errors.push(`Event ${ev.id} choice ${c.id} must have at least 1 effect`);
      }
    }
  }

  return errors;
}

/** 校验 12 件启程祝福数据表（独立于常规遗物池） */
export function validateStarterBlessings(
  blessings: readonly StarterBlessingDef[],
  existingRelics: readonly RelicDef[] = [],
): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  const relicIds = new Set(existingRelics.map((r) => r.id));
  for (const b of blessings) {
    if (!b.id.trim()) errors.push('Blessing has empty id');
    else if (seen.has(b.id)) errors.push(`Duplicate blessing id: ${b.id}`);
    if (relicIds.has(b.id)) errors.push(`Blessing id collides with regular relic pool: ${b.id}`);
    seen.add(b.id);
    if (b.slot !== 'A' && b.slot !== 'B' && b.slot !== 'C') errors.push(`Blessing ${b.id} invalid slot`);
    if (!b.name.trim() || !b.text.trim()) errors.push(`Blessing ${b.id} empty name or text`);
    if (!VALID_RELIC_RARITIES.has(b.rarity)) errors.push(`Blessing ${b.id} invalid rarity`);
  }
  return errors;
}
