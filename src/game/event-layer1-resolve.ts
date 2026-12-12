/**
 * 正式版事件系统（Layer 1）动态选项结算（从 event-layer1-choices.ts 拆分，严守 ≤ 350 行红线）
 */
import {
  CARD_BY_ID,
  getMemberAllBoundCardIds,
  getMemberBoundCardId,
  MEMBER_BY_ID,
  NPC_MEMBERS,
} from '../content/catalog';
import type { EventDef } from '../content/types';
import {
  applyDirectRehearsalPointToMember,
  grantEventRelicWithMutex,
  recruitRandomReplaceNOrPoints,
} from './event-member-effects';
import { enterQuarrelTryoutBattle } from './event-special';
import { markMemberShunned } from './member-roster';
import type { RunController } from './run-state';
import type { EventPayload } from './run-types';

function payGoldOrStamina(run: RunController, payload: EventPayload, goldCost: number): boolean {
  if (run.state.gold >= goldCost) {
    run.spendGold(goldCost);
    payload.goldDelta -= goldCost;
    payload.resultLines.push(`支付 ${goldCost} 金币`);
    return true;
  }
  if (run.consumeStamina(1)) {
    payload.resultLines.push('金币不足，改为扣除 1 点体力');
    return true;
  }
  return false;
}

export function resolveLayer1DynamicChoice(
  run: RunController,
  def: EventDef,
  payload: EventPayload,
  choiceId: string,
): { handled: boolean; enteredBattle?: boolean } {
  const rng = run.rng.stream('event');

  if (def.id === 'evt_act1_crazy_thursday') {
    if (choiceId === 'thursday_pocket') {
      if (run.state.gold <= 50) {
        grantEventRelicWithMutex(run, 'relic_crazy_thursday', payload, { fallbackGold: 55 });
      } else {
        run.spendGold(45);
        payload.goldDelta -= 45;
        payload.resultLines.push('花费 45 金币');
        grantEventRelicWithMutex(run, 'relic_konbini_stamp', payload, { fallbackGold: 55 });
      }
      return { handled: true };
    }
    if (choiceId === 'thursday_bento') {
      if (!run.spendGold(20)) return { handled: true };
      payload.goldDelta -= 20;
      run.addCardToDeck('event_late_bento', { origin: 'event', acquiredFloor: run.state.floor });
      payload.addedCardIds.push('event_late_bento');
      payload.resultLines.push('失去 20 金币，获得【深夜便当】');
      return { handled: true };
    }
    payload.resultLines.push('无视离开，无事发生。');
    return { handled: true };
  }

  if (def.id === 'evt_act1_chain_score' && choiceId === 'chain1_buy') {
    if (!payGoldOrStamina(run, payload, 30)) return { handled: true };
    run.addCardToDeck('event_tattered_score', { origin: 'event', acquiredFloor: run.state.floor });
    payload.addedCardIds.push('event_tattered_score');
    run.state.eventFlags = run.state.eventFlags ?? {};
    run.state.eventFlags.hasTatteredScore = true;
    payload.resultLines.push('获得占位白牌【残破总谱】（已开启总谱联动链）');
    return { handled: true };
  }

  if (def.id === 'evt_act2_pedal_workshop') {
    if (choiceId === 'workshop_pedal') {
      if (!payGoldOrStamina(run, payload, 70)) return { handled: true };
      payload.pendingRelicChoice = ['relic_vintage_pedal', 'relic_modded_distortion'];
      payload.resultLines.push('请选择 1 件改装效果器遗物');
      return { handled: true };
    }
    if (choiceId === 'workshop_craft') {
      if (!run.spendGold(50)) return { handled: true };
      payload.goldDelta -= 50;
      payload.pendingCraftPool = ['holo', 'full_art'];
      payload.resultLines.push('支付 50 金币，请选择 1 张牌进行高级镀膜');
      return { handled: true };
    }
    payload.resultLines.push('无视离开，无事发生。');
    return { handled: true };
  }

  if (def.id === 'evt_act2_auntie_advice') {
    if (choiceId === 'auntie_fan') {
      if (!payGoldOrStamina(run, payload, 60)) return { handled: true };
      grantEventRelicWithMutex(run, 'relic_tui_fan', payload, { fallbackGold: 55 });
      return { handled: true };
    }
    if (choiceId === 'auntie_breathe') {
      const gained = run.restoreStamina(1);
      payload.resultLines.push(gained > 0 ? '恢复 1 点体力' : '体力已满（+0 体力）');
      if (run.state.deck.some((c) => CARD_BY_ID.get(c.defId)?.rarity === 'starter') && run.state.deck.length > 1) {
        payload.pendingRemoveCount += 1;
        payload.pendingRemoveFilter = 'starter';
      }
      return { handled: true };
    }
    payload.resultLines.push('无视离开，无事发生。');
    return { handled: true };
  }

  if (def.id === 'evt_act2_stray_pro') {
    if (choiceId === 'stray_ramen') {
      const cost = Math.min(run.state.gold, 35);
      if (cost > 0) {
        run.spendGold(cost);
        payload.goldDelta -= cost;
        payload.resultLines.push(`请吃拉面花费 ${cost} 金币`);
      } else payload.resultLines.push('低金币免费请客拉面');
      recruitRandomReplaceNOrPoints(run, payload, 0.12, 2);
      return { handled: true };
    }
    payload.resultLines.push('无视离开，无事发生。');
    return { handled: true };
  }

  if (def.id === 'evt_act3_scalper_stall') {
    if (choiceId === 'scalper_ticket') {
      if (run.state.gold >= 90) {
        run.spendGold(90);
        payload.goldDelta -= 90;
        payload.resultLines.push('支付 90 金币');
      } else {
        run.addCardToDeck('curse_lyric_freeze', { origin: 'event', acquiredFloor: run.state.floor });
        payload.addedCardIds.push('curse_lyric_freeze');
        payload.resultLines.push('金币不足，收下黑牌【忘词卡壳】作抵押');
      }
      grantEventRelicWithMutex(run, 'relic_miracle_ticket', payload, { fallbackGold: 55 });
      return { handled: true };
    }
    if (choiceId === 'scalper_drink') {
      if (!run.spendGold(55)) return { handled: true };
      payload.goldDelta -= 55;
      payload.resultLines.push(`花费 55 金币，恢复 ${run.restoreStamina(2)} 点体力`);
      return { handled: true };
    }
    payload.resultLines.push('无视离开，无事发生。');
    return { handled: true };
  }

  if (def.kind === 'dynamic_night_gig') {
    if (choiceId === 'decline_night_gig') { payload.resultLines.push('拒绝邀约，无事发生。'); return { handled: true }; }
    if (!choiceId.startsWith('dispatch_')) return { handled: false };
    const rest = choiceId.slice('dispatch_'.length);
    const memberDefId = rest.indexOf('_') >= 0 ? rest.slice(rest.indexOf('_') + 1) : rest;
    const member = run.state.members.find((m) => m.defId === memberDefId);
    const mDef = MEMBER_BY_ID.get(memberDefId);
    if (!member || !mDef) return { handled: false };
    if (member.star >= 3 || mDef.rarity === 'SSR' || mDef.rarity === 'UR') {
      run.addGold(100);
      payload.goldDelta += 100;
      member.permBaseScoreBonus = (member.permBaseScoreBonus ?? 0) + 1;
      payload.resultLines.push(`【${mDef.name}】大获全胜！+100 金币，且永久基础分 +1`);
    } else if (mDef.rarity === 'R' || mDef.rarity === 'SR') {
      run.addGold(45);
      payload.goldDelta += 45;
      run.state.eventFlags = run.state.eventFlags ?? {};
      const prev = String(run.state.eventFlags.nextBattleLockedMemberIds ?? '');
      const ids = prev ? prev.split(',').filter(Boolean) : [];
      if (!ids.includes(memberDefId)) ids.push(memberDefId);
      run.state.eventFlags.nextBattleLockedMemberIds = ids.join(',');
      payload.resultLines.push(`【${mDef.name}】勉强完成救场：+45 金币，下场战斗前 2 回合「锁位」`);
    } else {
      const lost = Math.min(run.state.gold, 30);
      if (lost > 0) run.spendGold(lost);
      payload.goldDelta -= lost;
      run.addCardToDeck('curse_lyric_freeze', { origin: 'event', acquiredFloor: run.state.floor });
      payload.addedCardIds.push('curse_lyric_freeze');
      payload.resultLines.push(`【${mDef.name}】意外砸场！失去 ${lost} 金币并塞入【忘词卡壳】`);
    }
    return { handled: true };
  }

  if (def.kind === 'dynamic_member_crisis') {
    const targetMember = run.state.members.find((m) => m.defId === payload.targetMemberDefId);
    const targetDef = targetMember ? MEMBER_BY_ID.get(targetMember.defId) : undefined;
    if (choiceId === 'crisis_persuade' && targetMember) {
      if (run.state.gold >= 75) {
        run.spendGold(75);
        payload.goldDelta -= 75;
        payload.resultLines.push('支付 75 金币诚恳挽留');
      } else {
        run.state.eventFlags = run.state.eventFlags ?? {};
        const prev = String(run.state.eventFlags.nextBattleBackstageCardIds ?? '');
        run.state.eventFlags.nextBattleBackstageCardIds = [...prev.split(',').filter(Boolean), 'token_stage_fright'].join(',');
        payload.resultLines.push('金币不足，下场战斗开场后台将多出 1 张【怯场诅咒】');
      }
      if (run.restoreStamina(1) > 0) payload.resultLines.push('全队恢复 1 点体力');
      applyDirectRehearsalPointToMember(run, targetMember.defId, payload);
      return { handled: true };
    }
    if (choiceId === 'crisis_kick' && targetMember && targetDef) {
      const idx = run.state.members.indexOf(targetMember);
      const ownedSet = new Set(run.state.members.map((m) => m.defId));
      const npcCands = NPC_MEMBERS.filter((n) => !ownedSet.has(n.id));
      const npc = rng.pick(npcCands.length > 0 ? npcCands : NPC_MEMBERS);
      run.removeCardsByDefIds(getMemberAllBoundCardIds(targetDef));
      markMemberShunned(run.state, targetDef.id);
      run.state.members[idx] = { defId: npc.id, level: 1, star: 1, starPoints: 0, slotIndex: targetMember.slotIndex };
      const toolId = getMemberBoundCardId(npc, 1);
      run.addCardToDeck(toolId, { origin: 'member_tool', acquiredFloor: run.state.floor });
      payload.addedCardIds.push(toolId);
      run.addGold(140);
      payload.goldDelta += 140;
      for (const m of run.state.members) if (m.defId !== npc.id) m.permBaseScoreBonus = (m.permBaseScoreBonus ?? 0) + 3;
      const rmCount = Math.min(2, Math.max(0, run.state.deck.length - 1));
      payload.pendingRemoveCount += rmCount;
      payload.resultLines.push(`【${targetDef.name}】离队（【${npc.name}】补位），+140 金、其余全队永久 +3、删 ${rmCount} 牌`);
      return { handled: true };
    }
    if (choiceId === 'crisis_tryout') {
      enterQuarrelTryoutBattle(run, def);
      return { handled: true, enteredBattle: true };
    }
  }
  return { handled: false };
}
