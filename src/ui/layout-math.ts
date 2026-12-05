/**
 * P2-5d 纯几何布局算法（无 DOM 依赖，可直接在 Node/Vitest 单元测试）
 * 1. 扇形手牌动态间距与邻牌让位参数
 * 2. Tooltip 候选位评分避让（不遮挡锚点、取消/确认横幅与视口边界）
 */

export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export type TooltipSide = 'right' | 'left' | 'top' | 'bottom';

export interface HandFanCardLayout {
  marginLeft: number;
  rotDeg: number;
  offsetY: number;
}

export interface HandFanLayout {
  cardWidth: number;
  overlapPx: number;
  neighborSpreadPx: number;
  cards: HandFanCardLayout[];
}

export interface TooltipPositionInput {
  tipWidth: number;
  tipHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  anchorRect: RectLike;
  avoidRects?: readonly RectLike[];
  preferSide?: TooltipSide;
  gap?: number;
  pad?: number;
}

export interface TooltipPositionResult {
  left: number;
  top: number;
  side: TooltipSide;
  anchorOverlapArea: number;
  avoidOverlapArea: number;
}

export function makeRect(left: number, top: number, width: number, height: number): RectLike {
  return { left, top, right: left + width, bottom: top + height, width, height };
}

export function rectIntersectionArea(a: RectLike, b: RectLike): number {
  const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  if (x <= 0) return 0;
  const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return y <= 0 ? 0 : x * y;
}

/**
 * 计算扇形手牌的动态间距、弧度与悬停邻牌让位距离：
 * - 牌少（1~4 张且宽度充裕）自动展开正间距，彻底消除无意义重叠
 * - 牌多（5~10 张）平滑收紧至容器安全宽度内，绝不溢出左列后台或右列按钮
 */
export function computeHandFanLayout(
  count: number,
  containerWidth: number,
  cardWidth = 148,
): HandFanLayout {
  if (count <= 0) {
    return { cardWidth, overlapPx: 0, neighborSpreadPx: 0, cards: [] };
  }

  const safeW = Math.max(260, containerWidth - 36);
  const comfortableGap = count <= 3 ? 12 : count === 4 ? 6 : 2;
  let overlapPx = 0;

  if (count > 1) {
    const naturalTotal = count * cardWidth + (count - 1) * comfortableGap;
    if (naturalTotal <= safeW) {
      overlapPx = comfortableGap;
    } else if (count * cardWidth <= safeW) {
      overlapPx = Math.floor((safeW - count * cardWidth) / (count - 1));
    } else {
      const needed = -Math.ceil((count * cardWidth - safeW) / (count - 1));
      const minGap = -Math.floor(cardWidth * 0.64);
      overlapPx = Math.max(minGap, needed);
    }
  }

  const halfSpan = (count - 1) / 2;
  const stepDeg = count <= 1 ? 0 : Math.min(2.1, 7.2 / halfSpan);
  const maxDrop = count <= 1 ? 0 : Math.min(15, (count - 1) * 2.1);

  const cards: HandFanCardLayout[] = [];
  for (let i = 0; i < count; i += 1) {
    const offset = i - halfSpan;
    const norm = halfSpan > 0 ? offset / halfSpan : 0;
    const rotDeg = Math.round(offset * stepDeg * 100) / 100;
    const offsetY = Math.round(norm * norm * maxDrop * 10) / 10;
    cards.push({
      marginLeft: i === 0 ? 0 : overlapPx,
      rotDeg,
      offsetY,
    });
  }

  const neighborSpreadPx =
    overlapPx < 0 ? Math.min(24, Math.max(8, Math.round(Math.abs(overlapPx) * 0.44))) : 0;

  return { cardWidth, overlapPx, neighborSpreadPx, cards };
}

/**
 * 候选位评分法定位 Tooltip：
 * 优先级：0 遮挡保护区（取消/确认栏、Toast 等） > 0 遮挡锚点本体 > 不挤出视口 > 贴近首选侧
 */
export function computeTooltipPosition(input: TooltipPositionInput): TooltipPositionResult {
  const {
    tipWidth: tw,
    tipHeight: th,
    viewportWidth: vw,
    viewportHeight: vh,
    anchorRect: a,
    avoidRects = [],
    preferSide = 'right',
    gap = 12,
    pad = 12,
  } = input;

  const anchorCx = (a.left + a.right) / 2;
  const anchorCy = (a.top + a.bottom) / 2;

  const candidates: Array<{ left: number; top: number; side: TooltipSide }> = [
    // 右侧（顶对齐 / 居中 / 底对齐）
    { left: a.right + gap, top: a.top, side: 'right' },
    { left: a.right + gap, top: anchorCy - th / 2, side: 'right' },
    { left: a.right + gap, top: a.bottom - th, side: 'right' },
    // 左侧（顶对齐 / 居中 / 底对齐）
    { left: a.left - tw - gap, top: a.top, side: 'left' },
    { left: a.left - tw - gap, top: anchorCy - th / 2, side: 'left' },
    { left: a.left - tw - gap, top: a.bottom - th, side: 'left' },
    // 上方（居中 / 左对齐 / 右对齐）
    { left: anchorCx - tw / 2, top: a.top - th - gap, side: 'top' },
    { left: a.left, top: a.top - th - gap, side: 'top' },
    { left: a.right - tw, top: a.top - th - gap, side: 'top' },
    // 下方（居中 / 左对齐 / 右对齐）
    { left: anchorCx - tw / 2, top: a.bottom + gap, side: 'bottom' },
    { left: a.left, top: a.bottom + gap, side: 'bottom' },
    { left: a.right - tw, top: a.bottom + gap, side: 'bottom' },
  ];

  // 针对可见保护区（例如取消按钮横幅），额外生成明确避开的侧边/上方逃生位
  for (const av of avoidRects) {
    candidates.push(
      { left: a.right + gap, top: av.bottom + gap, side: 'right' },
      { left: a.left - tw - gap, top: av.bottom + gap, side: 'left' },
      { left: a.right + gap, top: av.top - th - gap, side: 'right' },
      { left: a.left - tw - gap, top: av.top - th - gap, side: 'left' },
      { left: av.right + gap, top: a.top - th - gap, side: 'top' },
      { left: av.left - tw - gap, top: a.top - th - gap, side: 'top' },
    );
  }

  const maxLeft = Math.max(pad, vw - tw - pad);
  const maxTop = Math.max(pad, vh - th - pad);

  let best: TooltipPositionResult | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const cand of candidates) {
    const clampedLeft = Math.min(maxLeft, Math.max(pad, cand.left));
    const clampedTop = Math.min(maxTop, Math.max(pad, cand.top));
    const clampShift = Math.abs(clampedLeft - cand.left) + Math.abs(clampedTop - cand.top);
    const tipRect = makeRect(clampedLeft, clampedTop, tw, th);

    const anchorOverlap = rectIntersectionArea(tipRect, a);
    let avoidOverlap = 0;
    for (const av of avoidRects) {
      avoidOverlap += rectIntersectionArea(tipRect, av);
    }

    const tipCx = clampedLeft + tw / 2;
    const tipCy = clampedTop + th / 2;
    const dist = Math.hypot(tipCx - anchorCx, tipCy - anchorCy);
    const oppositeSide: TooltipSide =
      preferSide === 'right' ? 'left' : preferSide === 'left' ? 'right' : preferSide === 'top' ? 'bottom' : 'top';
    const sideBonus = cand.side === preferSide ? -80 : cand.side === oppositeSide ? -40 : 0;

    const score =
      avoidOverlap * 160 +
      anchorOverlap * 120 +
      clampShift * 14 +
      dist * 0.25 +
      sideBonus;

    if (score < bestScore) {
      bestScore = score;
      best = {
        left: Math.round(clampedLeft),
        top: Math.round(clampedTop),
        side: cand.side,
        anchorOverlapArea: anchorOverlap,
        avoidOverlapArea: avoidOverlap,
      };
    }
  }

  return (
    best ?? {
      left: pad,
      top: pad,
      side: preferSide,
      anchorOverlapArea: 0,
      avoidOverlapArea: 0,
    }
  );
}
