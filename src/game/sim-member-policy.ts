/**
 * 全 25 核心角色流派协同、排练点选择与紫牌流派识别辅助（纯逻辑，严禁 DOM / Math.random）
 */
import { CARD_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import type { StorageAdapter } from '../core/save';
import { allocateRehearsalPointInRun } from './member-roster';
import { getCardMechanismTags, MEMBER_MECHANISM_TAGS } from './pack-affinity';
import { chooseRehearsalGainPoint, chooseRehearsalRestStamina, ensureRehearsalRoom, leaveRehearsalRoom } from './rehearsal';
import type { RunController } from './run-state';
import type { RunState } from './run-types';

const PURPLE_MEMBERS = new Set(['member_bocchi', 'member_kikuri', 'member_nina', 'member_rupa', 'member_uika']);
const PURPLE_CARDS = new Set([
  'red_out_of_control',
  'red_getting_louder',
  'blue_tank_pressure',
  'yellow_deep_breath',
  'yellow_distortion_wave',
  'quest_middle_finger',
]);
const PURPLE_RELICS = new Set(['relic_feedback_suppressor', 'relic_soul_gem']);

/** 判定整局是否属于「紫牌流」构筑（供模式 B 监控紫牌流胜率） */
export function isPurpleArchetypeRun(state: RunState): boolean {
  if (state.relicIds.some((id) => PURPLE_RELICS.has(id))) return true;
  if (state.members.some((m) => PURPLE_MEMBERS.has(m.defId))) return true;
  const purpleCardCount = state.deck.filter((c) => PURPLE_CARDS.has(c.defId)).length;
  return purpleCardCount >= 2;
}

/** 面向全 5 乐队 25 核心角色的排练点优先分配目标（含 3★ 双倍与协同优先级） */
export function pickBestRehearsalTargetAllBands(state: RunState): string | null {
  const nonN = state.members
    .map((m) => ({ m, def: MEMBER_BY_ID.get(m.defId) }))
    .filter((x) => x.def && x.def.rarity !== 'N');
  if (nonN.length === 0) return null;

  const hasAnon = nonN.some((x) => x.m.defId === 'member_anon');
  const priorityBonus: Readonly<Record<string, number>> = {
    member_rana: 26,
    member_tomori: 24,
    member_bocchi: 24,
    member_yui: 24,
    member_momoka: 24,
    member_sakiko: 22,
    member_mutsumi: 20,
    member_nina: 20,
    member_taki: 16,
    member_soyo: 15,
    member_mio: 16,
    member_nyamu: 16,
    member_kikuri: 16,
  };

  const ranked = [...nonN].sort((a, b) => {
    const scoreOf = (x: (typeof nonN)[number]): number => {
      let s = x.m.star >= 3 ? 200 : x.m.star * 24 + (x.m.starPoints ?? 0) * 8;
      if (hasAnon && x.m.defId === 'member_anon' && nonN.length >= 2) s -= 45;
      s += priorityBonus[x.m.defId] ?? 10;
      s += x.def?.baseScore ?? 0;
      return s;
    };
    return scoreOf(b) - scoreOf(a);
  });
  return ranked[0]?.m.defId ?? null;
}

/** 根据 25 名核心角色的机制标签计算模式 B 抓牌流派亲和加成 */
export function getFullPoolSynergyBonus(state: RunState, cardId: string): number {
  const card = CARD_BY_ID.get(cardId);
  if (!card) return 0;
  const cardTags = new Set(getCardMechanismTags(card));
  if (cardTags.size === 0) return 0;

  let bonus = 0;
  for (const m of state.members) {
    const tags = MEMBER_MECHANISM_TAGS[m.defId];
    if (!tags) continue;
    for (const tag of tags) {
      if (cardTags.has(tag)) bonus += 6;
    }
  }
  return Math.min(24, bonus);
}

export function createNoopStorage(): StorageAdapter {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => { store.set(k, v); },
    removeItem: (k) => { store.delete(k); },
  };
}

export function handleModeBRehearsal(run: RunController): void {
  const room = ensureRehearsalRoom(run);
  if (!room) { leaveRehearsalRoom(run); return; }
  const s = run.state;
  const targetId = pickBestRehearsalTargetAllBands(s);
  const needBossStamina = s.floor >= 9 && s.stamina <= 2;
  const shouldRest = s.stamina < s.maxStamina && (s.stamina <= 1 || needBossStamina || !targetId);
  if (shouldRest) {
    chooseRehearsalRestStamina(run);
  } else {
    chooseRehearsalGainPoint(run);
    while (run.state.rehearsalPoints > 0) {
      const nextTarget = pickBestRehearsalTargetAllBands(run.state);
      if (!nextTarget || !allocateRehearsalPointInRun(run, nextTarget).ok) break;
    }
  }
  leaveRehearsalRoom(run);
}
