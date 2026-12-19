/**
 * V5.3 开包三大潜规则纯逻辑模块：
 * 1. 流派机制亲和微加权（当前阵容持有对应机制标签角色时，同标签通用卡权重 ×1.6）
 * 2. 白银包 N 卡连败保护（连 2 包仅 N 卡 → 第 3 包必出 ≥1 名 R+，触发清零）
 * 3. 同卡去重（前包普通/进阶通用卡下一包权重 0×）与满 3★ 核心降权（0.1×）
 * 严禁依赖 DOM / 浏览器 API / Math.random。
 */
import { MEMBER_BY_ID } from '../content/catalog';
import type { CardDef, MemberDef, MemberRarity } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import { RARITY_ORDER, RARITY_RANK, SHUNNED_MEMBER_WEIGHT } from './member-roster';
import type { RunMemberState } from './run-types';

/** 流派机制亲和微加权倍率 */
export const PACK_AFFINITY_WEIGHT = 1.6;
/** 队内已满 3★ 核心角色在后续所有卡包内的权重缩放 */
export const MAX_STAR_MEMBER_WEIGHT = 0.1;
/** 白银包连续全 N 卡触发 R+ 保底的连败阈值 */
export const SILVER_PACK_N_STREAK_PITY = 2;

export type MechanismTag =
  | 'purple'
  | 'retain'
  | 'exhaust'
  | 'backstage'
  | 'discard'
  | 'position'
  | 'rainbow';

/** 全部 25 名核心角色的流派机制标签映射 */
export const MEMBER_MECHANISM_TAGS: Readonly<Record<string, readonly MechanismTag[]>> = {
  // MyGO!!!!!
  member_anon: ['position', 'backstage'],
  member_taki: ['discard'],
  member_soyo: ['backstage'],
  member_tomori: ['retain', 'exhaust'],
  member_rana: ['exhaust', 'discard'],
  // 孤独摇滚 / 结束乐队
  member_bocchi: ['purple', 'position'],
  member_kita: ['rainbow', 'backstage'],
  member_nijika: ['backstage'],
  member_ryo: ['discard'],
  member_kikuri: ['purple', 'backstage'],
  // 轻音少女 / HTT
  member_yui: ['exhaust'],
  member_mugi: ['exhaust', 'backstage'],
  member_mio: ['retain', 'backstage'],
  member_ritsu: ['backstage'],
  member_azusa: ['position'],
  // 哭泣少女 / GBC
  member_nina: ['purple', 'exhaust'],
  member_momoka: ['discard'],
  member_subaru: ['position'],
  member_tomo: ['discard'],
  member_rupa: ['purple', 'backstage'],
  // Ave Mujica
  member_sakiko: ['exhaust', 'backstage'],
  member_mutsumi: ['position', 'backstage'],
  member_uika: ['retain', 'exhaust', 'purple'],
  member_umiri: ['rainbow', 'backstage'],
  member_nyamu: ['discard'],
};

const EXTRA_DISCARD_CARD_IDS = new Set([
  'yellow_dense_arrange',
  'blue_pay_to_win',
  'quest_card_speed_beat',
]);

const EXTRA_BACKSTAGE_CARD_IDS = new Set([
  'blue_bottom_draw',
  'blue_beat_fast_forward',
  'blue_deep_tidy',
  'blue_plant_mines',
  'yellow_full_mic',
  'yellow_old_dreams',
  'yellow_human_wave',
  'prism_total_chaos',
  'yellow_dual_deck_dub',
  'blue_master_remaster',
  'blue_sustain_pedal',
  'red_pickup_cutin',
]);

const EXTRA_PURPLE_CARD_IDS = new Set([
  'yellow_deep_breath',
  'quest_card_middle_finger',
  'blue_soundfield_filter',
  'prism_breath_rest',
  'yellow_scandal_traffic',
  'blue_pr_delete_post',
]);

/** 根据卡牌定义推导其流派机制标签 */
export function getCardMechanismTags(card: CardDef): MechanismTag[] {
  const tags = new Set<MechanismTag>();
  const kw = new Set(card.keywords ?? []);
  const text = card.text ?? '';

  if (
    card.color === 'purple' ||
    EXTRA_PURPLE_CARD_IDS.has(card.id) ||
    kw.has('紧张') ||
    kw.has('破音') ||
    kw.has('走神') ||
    text.includes('紫牌') ||
    text.includes('紧张') ||
    text.includes('破音')
  ) {
    tags.add('purple');
  }

  if (kw.has('保留') || text.includes('保留')) {
    tags.add('retain');
  }

  if (
    kw.has('消耗') ||
    kw.has('消耗后台') ||
    kw.has('衍生') ||
    text.includes('消耗') ||
    text.includes('白牌') ||
    text.includes('衍生')
  ) {
    tags.add('exhaust');
  }

  if (
    EXTRA_BACKSTAGE_CARD_IDS.has(card.id) ||
    kw.has('解放') ||
    kw.has('取回') ||
    kw.has('驻场') ||
    kw.has('酝酿') ||
    kw.has('倒计时')
  ) {
    tags.add('backstage');
  }

  if (
    EXTRA_DISCARD_CARD_IDS.has(card.id) ||
    kw.has('弃置') ||
    kw.has('弃置触发')
  ) {
    tags.add('discard');
  }

  if (
    kw.has('锁位') ||
    text.includes('1/5号位') ||
    text.includes('2/4号位') ||
    text.includes('3号位')
  ) {
    tags.add('position');
  }

  if (
    card.color === 'prism' ||
    kw.has('和声') ||
    text.includes('种颜色') ||
    text.includes('种不同颜色') ||
    text.includes('4种颜色')
  ) {
    tags.add('rainbow');
  }

  return [...tags];
}

/** 收集当前阵容所有非 N 角色的机制标签集合 */
export function getTeamMechanismTags(
  members: readonly Pick<RunMemberState, 'defId'>[],
): Set<MechanismTag> {
  const result = new Set<MechanismTag>();
  for (const m of members) {
    const tags = MEMBER_MECHANISM_TAGS[m.defId];
    if (!tags) continue;
    for (const t of tags) result.add(t);
  }
  return result;
}

/** 收集队内已达 3★ 满星的非 N 核心角色 ID 集合 */
export function getMaxStarMemberIds(
  members: readonly Pick<RunMemberState, 'defId' | 'star'>[],
): Set<string> {
  const result = new Set<string>();
  for (const m of members) {
    if (m.star < 3) continue;
    const def = MEMBER_BY_ID.get(m.defId);
    if (def && def.rarity !== 'N') result.add(m.defId);
  }
  return result;
}

/**
 * 计算单张通用卡在混搭包中的权重：
 * - 前一包出现过的普通/进阶通用卡 → 0×（连续 2 包不去重回刷）
 * - 命中当前阵容任意机制标签 → 1.6×（软引导）
 * - 其余 → 1.0×
 */
export function getPackCardWeight(
  card: CardDef,
  teamTags: ReadonlySet<MechanismTag>,
  prevPackGeneralCardIds: ReadonlySet<string>,
): number {
  if (
    (card.rarity === 'common' || card.rarity === 'uncommon') &&
    prevPackGeneralCardIds.has(card.id)
  ) {
    return 0;
  }
  let weight = 1;
  if (teamTags.size > 0) {
    const cardTags = getCardMechanismTags(card);
    if (cardTags.some((t) => teamTags.has(t))) weight = PACK_AFFINITY_WEIGHT;
  }
  if (card.color === 'prism') weight = Number((weight * 0.6).toFixed(4));
  return weight;
}

/** 按冷落（0.2×）与满 3★ 核心（0.1×）权重从候选列表加权抽取 1 名角色 */
export function pickWeightedMember(
  candidates: readonly MemberDef[],
  shunnedIds: ReadonlySet<string>,
  maxStarIds: ReadonlySet<string>,
  rng: SeededRngStream,
): MemberDef | null {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0]!;
  let total = 0;
  const weights = candidates.map((m) => {
    let w = 1;
    if (shunnedIds.has(m.id)) w *= SHUNNED_MEMBER_WEIGHT;
    if (maxStarIds.has(m.id)) w *= MAX_STAR_MEMBER_WEIGHT;
    total += w;
    return w;
  });
  if (total <= 0) return rng.pick(candidates);
  let roll = rng.next() * total;
  for (let i = 0; i < candidates.length; i += 1) {
    roll -= weights[i]!;
    if (roll <= 0) return candidates[i]!;
  }
  return candidates[candidates.length - 1]!;
}

/** 按目标稀有度优先向下/向上回退，并结合冷落（0.2×）与满 3★（0.1×）权重抽取 1 名角色 */
export function pickMemberWithFallback(
  targetRarity: MemberRarity,
  minRarity: MemberRarity,
  pool: readonly MemberDef[],
  usedIds: ReadonlySet<string>,
  shunnedIds: ReadonlySet<string>,
  maxStarIds: ReadonlySet<string>,
  rng: SeededRngStream,
): MemberDef | null {
  const minRank = RARITY_RANK[minRarity];
  const targetRank = Math.max(minRank, RARITY_RANK[targetRarity]);
  for (let rank = targetRank; rank >= minRank; rank -= 1) {
    const r = RARITY_ORDER[rank]!;
    const candidates = pool.filter((m) => m.rarity === r && !usedIds.has(m.id));
    if (candidates.length > 0) return pickWeightedMember(candidates, shunnedIds, maxStarIds, rng);
  }
  for (let rank = targetRank + 1; rank < RARITY_ORDER.length; rank += 1) {
    const r = RARITY_ORDER[rank]!;
    const candidates = pool.filter((m) => m.rarity === r && !usedIds.has(m.id));
    if (candidates.length > 0) return pickWeightedMember(candidates, shunnedIds, maxStarIds, rng);
  }
  const anyUnused = pool.filter((m) => !usedIds.has(m.id));
  if (anyUnused.length > 0) return pickWeightedMember(anyUnused, shunnedIds, maxStarIds, rng);
  return pickWeightedMember(pool, shunnedIds, maxStarIds, rng);
}
