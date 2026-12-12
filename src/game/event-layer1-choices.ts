/**
 * 正式版事件系统（Layer 1）动态选项构建（严守 ≤ 350 行红线）
 */
import { MEMBER_BY_ID } from '../content/catalog';
import type { EventDef } from '../content/types';
import type { RunController } from './run-state';
import type { DynamicEventChoiceView, EventPayload } from './run-types';

export function buildLayer1DynamicChoices(
  run: RunController,
  def: EventDef,
  payload: EventPayload,
): DynamicEventChoiceView[] | undefined {
  const s = run.state;
  const owned = new Set(s.relicIds);

  if (def.id === 'evt_act1_crazy_thursday') {
    const lowGold = s.gold <= 50;
    const relicLabel = lowGold ? '疯狂星期四收据' : '便利店集点卡';
    const relicId = lowGold ? 'relic_crazy_thursday' : 'relic_konbini_stamp';
    return [
      {
        id: 'thursday_pocket',
        label: lowGold ? '翻找口袋（金币 ≤50 · 免费）' : '翻找口袋（-45 金）',
        resultHint: owned.has(relicId)
          ? `已持有【${relicLabel}】→ 替代为 +55 金币`
          : lowGold ? '免费获得遗物【疯狂星期四收据】' : '花 45 金币购买【便利店集点卡】',
      },
      {
        id: 'thursday_bento',
        label: '顺手买份夜宵（-20 金）',
        resultHint: '获得白衍生【深夜便当】（保留消耗，抽1全队+4）',
        disabled: s.gold < 20,
        disabledReason: '金币不足（需要 20 金币）',
      },
      { id: 'thursday_leave', label: '无视离开', resultHint: '无事发生（+0 金）' },
    ];
  }

  if (def.id === 'evt_act1_chain_score') {
    const useGold = s.gold >= 30;
    return [
      {
        id: 'chain1_buy',
        label: useGold ? '买下带走（-30 金）' : '抵押体力带走（-1 体力）',
        resultHint: '获得占位白牌【残破总谱】（开启 Act 2–3 后续）',
        disabled: !useGold && s.stamina < 1,
        disabledReason: '金币与体力均不足',
      },
      { id: 'chain1_leave', label: '无视离开', resultHint: '无事发生（+0 金）' },
    ];
  }

  if (def.id === 'evt_act2_pedal_workshop') {
    const useGold = s.gold >= 70;
    return [
      {
        id: 'workshop_pedal',
        label: useGold ? '购置改装件（-70 金）' : '抵押体力购置改装件（-1 体力）',
        resultHint: '二选一【旧款效果器踏板】或【过载改装失真器】',
        disabled: !useGold && s.stamina < 1,
        disabledReason: '金币与体力均不足',
      },
      {
        id: 'workshop_craft',
        label: '高级镀膜（-50 金）',
        resultHint: '指定 1 张牌贴「❖全息」或「★出框」工艺',
        disabled: s.gold < 50,
        disabledReason: '金币不足（需要 50 金币）',
      },
      { id: 'workshop_leave', label: '无视离开', resultHint: '无事发生（+0 金）' },
    ];
  }

  if (def.id === 'evt_act2_auntie_advice') {
    const useGold = s.gold >= 60;
    return [
      {
        id: 'auntie_fan',
        label: useGold ? '花钱买武器（-60 金）' : '抵押体力换武器（-1 体力）',
        resultHint: owned.has('relic_tui_fan') ? '已持有【退！退！退！大妈扇】→ 替代为 +55 金币' : '获得遗物【退！退！退！大妈扇】',
        disabled: !useGold && s.stamina < 1,
        disabledReason: '金币与体力均不足',
      },
      { id: 'auntie_breathe', label: '听劝深呼吸', resultHint: '恢复 1 点体力并免费删除 1 张初始卡' },
      { id: 'auntie_leave', label: '无视离开', resultHint: '无事发生（+0 金）' },
    ];
  }

  if (def.id === 'evt_act2_stray_pro') {
    const cost = Math.min(s.gold, 35);
    const hasN = s.members.some((m) => MEMBER_BY_ID.get(m.defId)?.rarity === 'N');
    return [
      {
        id: 'stray_ramen',
        label: cost > 0 ? `拉来吃拉面入伙（-${cost} 金）` : '拉来吃拉面入伙（低金免费！）',
        resultHint: hasN ? '随机替换 1 名 N 级路人为 R/SR/SSR 核心' : '已无 N 路人，改为 +2 点排练点',
      },
      { id: 'stray_leave', label: '无视离开', resultHint: '无事发生（+0 金）' },
    ];
  }

  if (def.id === 'evt_act3_scalper_stall') {
    const useGold = s.gold >= 90;
    return [
      {
        id: 'scalper_ticket',
        label: useGold ? '换购保命票（-90 金）' : '赊账换保命票（收下【忘词卡壳】）',
        resultHint: owned.has('relic_miracle_ticket') ? '已持有【奇迹安可券】→ 替代为 +55 金币' : '获得遗物【奇迹安可券】',
      },
      {
        id: 'scalper_drink',
        label: '买功能饮料（-55 金）',
        resultHint: '失去 55 金币，恢复 2 点体力',
        disabled: s.gold < 55,
        disabledReason: '金币不足（需要 55 金币）',
      },
      { id: 'scalper_leave', label: '无视离开', resultHint: '无事发生（+0 金）' },
    ];
  }

  if (def.kind === 'dynamic_night_gig') {
    const sorted = [...s.members].sort((a, b) => a.slotIndex - b.slotIndex);
    const list: DynamicEventChoiceView[] = sorted.map((m) => {
      const mDef = MEMBER_BY_ID.get(m.defId);
      const rar = mDef?.rarity ?? 'N';
      const name = mDef?.name ?? m.defId;
      const hint =
        m.star >= 3 || rar === 'SSR' || rar === 'UR'
          ? `大获全胜：+100 金 + ${name} 永久基础分 +1`
          : rar === 'R' || rar === 'SR'
            ? '勉强完成：+45 金，但下场前 2 回合「锁位」'
            : '高风险砸场：-30 金并塞入【忘词卡壳】';
      return { id: `dispatch_${m.slotIndex}_${m.defId}`, memberDefId: m.defId, label: `派遣【${name}】（${rar} · ${m.star}★）`, resultHint: hint };
    });
    list.push({ id: 'decline_night_gig', label: '拒绝邀约', resultHint: '无事发生（+0 金）' });
    return list;
  }

  if (def.kind === 'dynamic_member_crisis') {
    const nonN = s.members.filter((m) => MEMBER_BY_ID.get(m.defId)?.rarity !== 'N');
    const target =
      (payload.targetMemberDefId ? nonN.find((m) => m.defId === payload.targetMemberDefId) : undefined) ??
      (nonN.length > 0 ? run.rng.stream('event').pick(nonN) : s.members[0]);
    if (target) payload.targetMemberDefId = target.defId;
    const tName = MEMBER_BY_ID.get(payload.targetMemberDefId ?? '')?.name ?? '核心成员';
    const useGold = s.gold >= 75;
    return [
      {
        id: 'crisis_persuade',
        memberDefId: payload.targetMemberDefId,
        label: useGold ? `诚恳挽留【${tName}】（-75 金）` : `诚恳挽留【${tName}】（收下【怯场诅咒】）`,
        resultHint: `全队回 1 体力且【${tName}】获得 +1 排练点`,
      },
      { id: 'crisis_tryout', label: '打一场磨合试音（限 4 回合）', resultHint: '低门槛 480 分试音小考，打赢无伤和解' },
      {
        id: 'crisis_kick',
        memberDefId: payload.targetMemberDefId,
        label: `狠心放手（【${tName}】决裂出走）`,
        resultHint: `${tName} 永久离队补入 N 路人，+140 金 + 其余全队永久 +3 + 删 2 牌`,
      },
    ];
  }
  return undefined;
}
