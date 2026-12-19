import { describe, expect, it } from 'vitest';
import { ALL_EVENTS, EVENT_BY_ID } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { generateMixedPack } from '../src/game/mixed-pack';
import { RunController } from '../src/game/run-state';
import { generateStarterSrPack } from '../src/game/starter-pack';
import { renderEventInlineRefsHtml, buildChoiceTooltipPayload } from '../src/ui/event-tooltips';
import { renderMixedPackStageHtml } from '../src/ui/mixed-pack-view';
import { renderCardPackStageHtml, renderCharPackStageHtml } from '../src/ui/pack-stage-modal';

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
  };
}

describe('V6.4-A1: 全屏开包舞台卡组/阵容按钮 + 事件选项悬停预览', () => {
  it('全屏开包舞台已移除冗余查看阵容/查看卡组按钮（统一由顶部 HUD 访问）', () => {
    const rng = new MultiStreamRng('V64-A1-PACK');
    const mixed = generateMixedPack(
      { members: [], relicIds: [], shunnedMemberIds: [], lastMixedPackGeneralCardIds: [], charPity: { packsSinceSrPlus: 0, packsSinceSsrPlus: 0 } },
      'common',
      rng.stream('reward'),
    );
    const mixedSealed = renderMixedPackStageHtml(mixed, [], [], {
      hasDeckAction: true,
      hasRosterAction: true,
      deckCount: 15,
    });
    expect(mixedSealed).not.toContain('data-testid="pack-stage-roster-btn"');
    expect(mixedSealed).not.toContain('data-testid="pack-stage-deck-btn"');

    mixed.opened = true;
    const mixedOpened = renderMixedPackStageHtml(mixed, [], [], {
      hasDeckAction: true,
      hasRosterAction: true,
      deckCount: 15,
    });
    expect(mixedOpened).not.toContain('data-testid="pack-stage-roster-btn"');
    expect(mixedOpened).not.toContain('data-testid="pack-stage-deck-btn"');

    const cardPackHtml = renderCardPackStageHtml(
      {
        tier: 'select',
        opened: false,
        confirmed: false,
        cards: [{ slotIndex: 0, slotKind: 'general', cardId: 'red_full_play', decision: 'keep' }],
        recycledGoldTotal: 0,
        keptCardIds: [],
      },
      { hasDeckAction: true, hasRosterAction: true, deckCount: 12 },
    );
    expect(cardPackHtml).not.toContain('data-testid="pack-stage-roster-btn"');
    expect(cardPackHtml).not.toContain('data-testid="pack-stage-deck-btn"');

    const charPack = generateStarterSrPack(rng.stream('char'));
    const charStageHtml = renderCharPackStageHtml(charPack, [], {
      hasDeckAction: true,
      hasRosterAction: true,
      deckCount: 10,
    });
    expect(charStageHtml).not.toContain('data-testid="pack-stage-roster-btn"');
    expect(charStageHtml).not.toContain('data-testid="pack-stage-deck-btn"');
  });

  it('renderEventInlineRefsHtml 准确转换文本内嵌【卡名】【遗物名】及别名，不误伤普通括号', () => {
    const html = renderEventInlineRefsHtml(
      '获得【未拆封的应援花篮】（已持有改【探测器】），代价：塞入 1 张【黑粉应援】；【联动·起】',
    );
    expect(html).toContain('data-event-relic-tip="relic_fan_basket"');
    expect(html).toContain('data-event-relic-tip="relic_scouter"');
    expect(html).toContain('data-event-card-tip="curse_anti_fan"');
    expect(html).not.toContain('data-event-card-tip="联动·起"');
    expect(html).toContain('【联动·起】');

    const cardHtml = renderEventInlineRefsHtml('获得【深夜便当】与【忘词卡壳】');
    expect(cardHtml).toContain('data-event-card-tip="event_late_bento"');
    expect(cardHtml).toContain('data-event-card-tip="curse_lyric_freeze"');
  });

  it('buildChoiceTooltipPayload 为静态/动态/惩罚/成员事件选项生成准确悬停预览并跳过无事离开', () => {
    const run = RunController.startNew(createMemoryStorage(), { seed: 'V64-EVT-TIP' });
    const state = run.state;

    const thursday = EVENT_BY_ID.get('evt_act1_crazy_thursday')!;
    state.gold = 30;
    const freeTip = buildChoiceTooltipPayload(thursday, state, {
      id: 'thursday_pocket',
      label: '翻找口袋（金币 ≤50 · 免费）',
      resultHint: '免费获得遗物【疯狂星期四收据】',
    });
    expect(freeTip?.title).toContain('疯狂星期四收据');

    state.gold = 120;
    const paidTip = buildChoiceTooltipPayload(thursday, state, {
      id: 'thursday_pocket',
      label: '翻找口袋（-45 金）',
      resultHint: '花 45 金币购买【便利店集点卡】',
    });
    expect(paidTip?.title).toContain('便利店集点卡');

    const leaveTip = buildChoiceTooltipPayload(thursday, state, {
      id: 'thursday_leave',
      label: '无视离开',
      resultHint: '无事发生（+0 金）',
    });
    expect(leaveTip).toBeNull();

    const flatTire = EVENT_BY_ID.get('evt_act2_flat_tire')!;
    const tireChoice = flatTire.choices.find((c) => c.id === 'tire_dump')!;
    const tireTip = buildChoiceTooltipPayload(flatTire, state, {
      id: tireChoice.id,
      label: tireChoice.label,
      resultHint: tireChoice.resultHint,
    });
    expect(tireTip?.title).toContain('紧张');

    const scalper = EVENT_BY_ID.get('evt_act3_scalper_stall')!;
    state.gold = 20;
    const scalperTip = buildChoiceTooltipPayload(scalper, state, {
      id: 'scalper_ticket',
      label: '赊账换保命票（收下【忘词卡壳】）',
      resultHint: '获得遗物【奇迹安可券】',
    });
    expect(scalperTip?.entries?.some((e) => e.term.includes('奇迹安可券'))).toBe(true);
    expect(scalperTip?.entries?.some((e) => e.term.includes('忘词卡壳'))).toBe(true);

    const nightGig = ALL_EVENTS.find((e) => e.kind === 'dynamic_night_gig')!;
    const memberId = state.members[0]!.defId;
    const memberTip = buildChoiceTooltipPayload(nightGig, state, {
      id: `dispatch_0_${memberId}`,
      label: '派遣成员',
      resultHint: '测试提示',
      memberDefId: memberId,
    });
    expect(memberTip?.entries?.some((e) => e.term.includes('绑定牌'))).toBe(true);
  });
});
