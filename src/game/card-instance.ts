/**
 * 战斗卡牌实例工厂与局内持久字段继承（从 battle-interactive.ts 拆分，严守 350 行红线）
 */
import type { CardDef } from '../content/types';
import type { CardInstance } from './battle-types';
import type { RunCardInstance } from './run-types';

let nextUidCounter = 1;

export function createCardInstance(def: CardDef, stacks = 1): CardInstance {
  const uid = `${def.id}#${nextUidCounter}`;
  nextUidCounter += 1;
  return {
    uid,
    defId: def.id,
    name: def.name,
    color: def.color,
    rarity: def.rarity,
    text: def.text,
    tooltip: def.tooltip,
    keywords: [...(def.keywords ?? [])],
    requiresTarget: def.requiresTarget,
    retain: def.retain,
    nativeRetain: Boolean(def.retain),
    innate: def.innate,
    exhaust: def.exhaust,
    backstageSupport: def.backstageSupport,
    backstagePerform: def.backstagePerform,
    destroyOnLeaveBackstage: def.destroyOnLeaveBackstage,
    unplayable: def.unplayable,
    autoPlayOnDraw: def.autoPlayOnDraw,
    playCountValue: def.playCountValue,
    backstageTrigger: def.backstageTrigger,
    costs: def.costs,
    playEffects: def.playEffects,
    onDiscarded: def.onDiscarded,
    performEffects: def.performEffects,
    stacks,
    counter: def.initialCounter,
    initialCountdown: def.initialCountdown,
    countdown: def.initialCountdown,
    cdType: def.cdType,
    cdAccelOn: def.cdAccelOn,
    countdownEffects: def.countdownEffects,
    zeroCountdownPerformEffects: def.zeroCountdownPerformEffects,
    countsAsThreeColors: def.countsAsThreeColors,
    brewSpec: def.brewSpec,
    handBrewPerTurn: def.handBrewPerTurn,
    supportAura: def.supportAura,
    questId: def.questId,
    negativeQuest: def.negativeQuest,
  };
}

/** 从局内持久卡牌实例创建战斗卡牌实例（继承跨战保留/加成/工艺状态） */
export function createCardInstanceFromRun(runCard: RunCardInstance, def: CardDef): CardInstance {
  const inst = createCardInstance(def, 1);
  inst.runCardUid = runCard.uid;
  if (runCard.permRetain) inst.retain = true;
  if (typeof runCard.permBonusScore === 'number' && runCard.permBonusScore !== 0) {
    inst.permBonusScore = runCard.permBonusScore;
  }
  if (runCard.craft) {
    inst.craft = runCard.craft;
    if (runCard.craft === 'emboss' && !def.retain) {
      inst.retain = true;
      if (!inst.keywords.includes('保留')) inst.keywords.unshift('保留');
    }
  }
  return inst;
}
