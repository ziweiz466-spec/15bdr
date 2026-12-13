import { describe, expect, it } from 'vitest';
import { createInitialBattleState } from '../src/game/battle-play';
import { MultiStreamRng } from '../src/core/rng';
import { PHASE1_ENEMIES, PHASE1_MEMBERS, CARD_BY_ID } from '../src/content/catalog';
import { createCardInstance } from '../src/game/battle-interactive';
import {
  buildInPlaceChoiceView,
  detectPreCommitPicker,
  stepConfirmInPlace,
  stepPickInPlaceCard,
} from '../src/ui/in-place-choice';
import {
  computeHandFanLayout,
  computeTooltipPosition,
  makeRect,
  rectIntersectionArea,
} from '../src/ui/layout-math';

describe('P2-5d 扇形手牌动态间距计算', () => {
  it('手牌少（1~4 张）且空间充足时采用正间距展开且不产生邻牌挤压', () => {
    const one = computeHandFanLayout(1, 760, 148);
    expect(one.cards).toHaveLength(1);
    expect(one.cards[0]!.marginLeft).toBe(0);
    expect(one.cards[0]!.rotDeg).toBe(0);

    const three = computeHandFanLayout(3, 760, 148);
    expect(three.overlapPx).toBeGreaterThan(0);
    expect(three.neighborSpreadPx).toBe(0);
    expect(three.cards[1]!.marginLeft).toBe(three.overlapPx);

    const four = computeHandFanLayout(4, 760, 148);
    expect(four.overlapPx).toBeGreaterThan(0);
  });

  it('手牌较多（8~10 张）时平滑收紧不超出容器宽度并开启悬停邻牌让位', () => {
    const containerW = 740;
    const cardW = 148;
    const ten = computeHandFanLayout(10, containerW, cardW);
    expect(ten.overlapPx).toBeLessThan(0);
    expect(ten.neighborSpreadPx).toBeGreaterThan(0);

    const totalWidth = cardW + 9 * (cardW + ten.overlapPx);
    expect(totalWidth).toBeLessThanOrEqual(containerW - 36);
    expect(Math.abs(ten.cards[0]!.rotDeg)).toBeLessThanOrEqual(7.5);
    expect(ten.cards[0]!.offsetY).toBeLessThanOrEqual(15);
  });
});

describe('P2-5d Tooltip 定位避让算法', () => {
  it('悬停手牌时同时避开卡牌锚点与上方取消/确认横幅', () => {
    const vw = 1280;
    const vh = 720;
    const handCard = makeRect(540, 490, 150, 210);
    const cancelBanner = makeRect(390, 430, 500, 52);

    const pos = computeTooltipPosition({
      tipWidth: 312,
      tipHeight: 160,
      viewportWidth: vw,
      viewportHeight: vh,
      anchorRect: handCard,
      avoidRects: [cancelBanner],
      preferSide: 'right',
    });

    const tipRect = makeRect(pos.left, pos.top, 312, 160);
    expect(rectIntersectionArea(tipRect, handCard)).toBe(0);
    expect(rectIntersectionArea(tipRect, cancelBanner)).toBe(0);
    expect(pos.left).toBeGreaterThanOrEqual(12);
    expect(pos.left + 312).toBeLessThanOrEqual(vw - 12);
    expect(pos.top).toBeGreaterThanOrEqual(12);
    expect(pos.top + 160).toBeLessThanOrEqual(vh - 12);
  });

  it('悬停最右侧卡牌时自动向左翻折且不遮挡锚点与横幅', () => {
    const vw = 1280;
    const vh = 720;
    const rightCard = makeRect(1080, 490, 150, 210);
    const cancelBanner = makeRect(390, 430, 500, 52);

    const pos = computeTooltipPosition({
      tipWidth: 312,
      tipHeight: 160,
      viewportWidth: vw,
      viewportHeight: vh,
      anchorRect: rightCard,
      avoidRects: [cancelBanner],
      preferSide: 'right',
    });

    const tipRect = makeRect(pos.left, pos.top, 312, 160);
    expect(pos.side).toBe('left');
    expect(rectIntersectionArea(tipRect, rightCard)).toBe(0);
    expect(rectIntersectionArea(tipRect, cancelBanner)).toBe(0);
  });

  it('悬停左侧后台挂袋槽位时稳定贴右侧展示且不遮挡后台槽', () => {
    const vw = 1280;
    const vh = 720;
    const pocketSlot = makeRect(16, 260, 200, 44);

    const pos = computeTooltipPosition({
      tipWidth: 312,
      tipHeight: 150,
      viewportWidth: vw,
      viewportHeight: vh,
      anchorRect: pocketSlot,
      avoidRects: [],
      preferSide: 'right',
    });

    const tipRect = makeRect(pos.left, pos.top, 312, 150);
    expect(pos.side).toBe('right');
    expect(pos.left).toBeGreaterThanOrEqual(pocketSlot.right);
    expect(rectIntersectionArea(tipRect, pocketSlot)).toBe(0);
  });
});

describe('原地选牌弃置流程回归（单张/多张前置弃牌与抽牌后弃置）', () => {
  it('单张弃置前置代价与抽牌后弃置均可正常点选并触发提交', () => {
    const state = createInitialBattleState({
      enemy: PHASE1_ENEMIES[0]!,
      members: PHASE1_MEMBERS,
      deck: [],
      rng: new MultiStreamRng('in-place-discard-test'),
    });
    const strike = createCardInstance(CARD_BY_ID.get('starter_full_strike')!);
    const other = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    state.hand = [strike, other];

    const picker = detectPreCommitPicker(state, strike, 2);
    expect(picker).not.toBeNull();
    const view = buildInPlaceChoiceView(state, picker, []);
    expect(view.showBackdrop).toBe(true);
    expect(view.handChoice?.candidateUids.has(other.uid)).toBe(true);

    const outcome = stepPickInPlaceCard(other.uid, picker, undefined, []);
    expect(outcome).toEqual({
      action: 'commit_play',
      cardUid: strike.uid,
      target: { memberSlot: 2, preCostDiscardUids: [other.uid] },
    });

    // 抽牌后弃置（discard_hand）多选点选与确认
    state.pendingChoice = { kind: 'discard_hand', card: strike, count: 1 };
    const picked: string[] = [];
    const toggle = stepPickInPlaceCard(other.uid, null, state.pendingChoice, picked);
    expect(toggle.action).toBe('toggle');
    expect(picked).toEqual([other.uid]);
    const confirm = stepConfirmInPlace(null, state.pendingChoice, picked);
    expect(confirm).toEqual({
      action: 'resolve_pending',
      input: { kind: 'discard_hand', discardHandUids: [other.uid] },
    });
  });

  it('5 类可取消卡牌（选弃牌/选保留/选投入后台/选复制/选消耗）均生成可取消 preCostPicker 且允许选高音啸叫', () => {
    const state = createInitialBattleState({
      enemy: PHASE1_ENEMIES[0]!,
      members: PHASE1_MEMBERS,
      deck: [],
      rng: new MultiStreamRng('in-place-5-cancellable'),
    });
    const curse = createCardInstance(CARD_BY_ID.get('curse_high_pitch')!);
    const discard2 = createCardInstance(CARD_BY_ID.get('red_brute_force')!);
    const retainCard = createCardInstance(CARD_BY_ID.get('blue_lyrics_sticky')!);
    const putBsCard = createCardInstance(CARD_BY_ID.get('npc_tool_freeze_shot')!);
    const copyCard = createCardInstance(CARD_BY_ID.get('blue_mirror_track')!);
    const exhaustCard = createCardInstance(CARD_BY_ID.get('blue_trim_setlist')!);
    state.hand = [curse, discard2, retainCard, putBsCard, copyCard, exhaustCard];

    for (const [card, expectedMode] of [
      [discard2, 'discard'],
      [retainCard, 'grant_retain'],
      [putBsCard, 'put_backstage'],
      [copyCard, 'copy_hand'],
      [exhaustCard, 'exhaust_hand'],
    ] as const) {
      const picker = detectPreCommitPicker(state, card, 0);
      expect(picker?.mode).toBe(expectedMode);
      const view = buildInPlaceChoiceView(state, picker, []);
      expect(view.showBackdrop).toBe(true);
      expect(view.banner?.cancellable).toBe(true);
      expect(view.handChoice?.candidateUids.has(curse.uid)).toBe(true);
    }

    // 多选弃牌 & 选消耗：点击选中 1 次高音啸叫后停留选择态并保持可取消
    const exPicker = detectPreCommitPicker(state, exhaustCard)!;
    expect(stepPickInPlaceCard(curse.uid, exPicker, undefined, [])).toEqual({ action: 'toggle' });
    const exPickedView = buildInPlaceChoiceView(state, exPicker, []);
    expect(exPickedView.handChoice?.pickedUids.has(curse.uid)).toBe(true);
    expect(exPickedView.banner?.cancellable).toBe(true);
    expect(exPickedView.banner?.canConfirm).toBe(true);
    expect(stepConfirmInPlace(exPicker, undefined, [])).toEqual({
      action: 'commit_play',
      cardUid: exhaustCard.uid,
      target: { exhaustHandUids: [curse.uid] },
    });
  });
});
