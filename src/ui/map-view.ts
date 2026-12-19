/**
 * V2 巡演地图视图：牛皮纸活页手账 + 左页深炭灰模压卡带收纳板（含加点）+ 右页亮白方格纸与夹页书签
 */
import { getSelectableNodeIds, MAP_FLOORS } from '../game/map-gen';
import type { RunMapNode, RunMapState, RunMemberState, RunNodeKind } from '../game/run-types';
import {
  bindCassetteTrayInteractions, renderBookmarkLegend, renderCassetteTray, renderSpiralRings,
} from './map-notebook-parts';
import { escapeHtml } from './tooltip';

const BOARD_W = 760;
const BOARD_H = 740;
const COL_START_X = 112;
const COL_STEP_X = 140;
const FLOOR_BOTTOM_Y = 696;
const FLOOR_STEP_Y = 71;

export interface NodeVisualMeta {
  icon: string; label: string; desc: string; cssClass: string; svgId: string;
}

export const NODE_KIND_META: Readonly<Record<RunNodeKind, NodeVisualMeta>> = {
  battle_easy: { icon: '🎸', label: '普通战', desc: '常规演出对决，胜利获得金币与白银卡包（小概率升黄金）', cssClass: 'node-battle-easy', svgId: 'v2-i-swords' },
  battle_hard: { icon: '⚔️', label: '困难战', desc: '高目标分演出对决，掉落 1+3 黄金卡包', cssClass: 'node-battle-hard', svgId: 'v2-i-swords' },
  elite: { icon: '🔥', label: '精英战', desc: '精英特质舞台，必掉遗物与 1+3 黄金卡包', cssClass: 'node-elite', svgId: 'v2-i-skull' },
  elite_headliner: { icon: '👑', label: '巡演头牌', desc: '强化精英舞台，必掉遗物与 1+3 黑金典藏包', cssClass: 'node-headliner', svgId: 'v2-i-skull' },
  boss: { icon: '💀', label: '本幕 Boss', desc: '第 10 层终极舞台大考，击败完成本幕巡演（必掉黑金典藏包）', cssClass: 'node-boss', svgId: 'v2-i-skull' },
  rehearsal: { icon: '🎵', label: '排练室', desc: '免费二选一：恢复 1 格电池体力 / 获得 1 点排练点', cssClass: 'node-rehearsal', svgId: 'v2-i-rehearsal' },
  shop: { icon: '🛍️', label: '乐器行', desc: '3 栏货架：卡包补货涨价 / 3 遗物 / 跨幕删卡', cssClass: 'node-shop', svgId: 'v2-i-cart' },
  event: { icon: '❓', label: '突发事件', desc: '随机触发特殊战、高风险赌约、痛包寻宝等奇遇', cssClass: 'node-event', svgId: 'v2-i-dice' },
  chest: { icon: '🎁', label: '赞助宝箱', desc: '第 6 层固定赞助宝箱：免费领取 1 件纯遗物', cssClass: 'node-chest', svgId: 'v2-i-gift' },
};

export interface MapViewOptions {
  readOnly?: boolean;
  members?: readonly RunMemberState[];
  rehearsalPoints?: number;
  relicIds?: readonly string[];
  onAllocatePoint?: (memberDefId: string) => void;
  onSwapSlots?: (fromIdx: number, toIdx: number) => void;
  act?: number;
  floor?: number;
}

function getNodePos(node: RunMapNode): { x: number; y: number } {
  if (node.kind === 'boss') return { x: BOARD_W / 2, y: FLOOR_BOTTOM_Y - (node.floor - 1) * FLOOR_STEP_Y };
  return { x: COL_START_X + node.col * COL_STEP_X, y: FLOOR_BOTTOM_Y - (node.floor - 1) * FLOOR_STEP_Y };
}

function nodeTilt(node: RunMapNode): string {
  const hash = (node.floor * 13 + node.col * 7) % 5;
  return node.kind === 'boss' ? '0deg' : `${[-2.2, 1.4, -0.8, 2.0, 0.5][hash]}deg`;
}

function computeReachableFutureSet(map: RunMapState, selectableIds: readonly string[]): Set<string> {
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const reachable = new Set<string>();
  const queue = [...selectableIds];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (reachable.has(cur)) continue;
    reachable.add(cur);
    const node = byId.get(cur);
    if (node) for (const nextId of node.nextIds) if (!reachable.has(nextId)) queue.push(nextId);
  }
  return reachable;
}

function resolveActiveFloor(map: RunMapState, selectableIds: readonly string[]): number {
  if (selectableIds.length > 0) {
    const first = map.nodes.find((n) => n.id === selectableIds[0]);
    if (first) return first.floor;
  }
  const cur = map.currentNodeId ? map.nodes.find((n) => n.id === map.currentNodeId) : null;
  return cur ? Math.min(MAP_FLOORS, cur.floor) : 1;
}

function renderSvgEdges(
  map: RunMapState,
  selectableSet: Set<string>,
  reachableSet: Set<string>,
  hoverId: string | null = null,
): string {
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const visitedOrder = new Map(map.visitedNodeIds.map((id, idx) => [id, idx]));
  const lines: string[] = [];

  for (const node of map.nodes) {
    const p1 = getNodePos(node);
    for (const nextId of node.nextIds) {
      const target = byId.get(nextId);
      if (!target) continue;
      const p2 = getNodePos(target);
      const uIdx = visitedOrder.get(node.id);
      const vIdx = visitedOrder.get(target.id);
      const isTraveled = uIdx !== undefined && vIdx !== undefined && vIdx === uIdx + 1;
      const isAvailable = map.currentNodeId === node.id && selectableSet.has(target.id);
      const isFuture = reachableSet.has(node.id) && reachableSet.has(target.id);
      const isPreview = Boolean(hoverId && node.id === hoverId && isFuture);

      if (isTraveled) {
        lines.push(`<line class="v2-edge-traveled-glow" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" />`);
        lines.push(`<line class="v2-edge-traveled-core" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" />`);
        lines.push(`<line class="v2-edge-traveled-ink" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" />`);
      } else if (isAvailable) {
        lines.push(`<line class="v2-edge-avail-glow" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" />`);
        lines.push(`<line class="v2-edge-avail-ink" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" />`);
      } else if (isPreview) {
        lines.push(`<line class="v2-edge-preview" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" />`);
      } else if (isFuture) {
        lines.push(`<line class="v2-edge-future" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" />`);
      } else {
        lines.push(`<line class="v2-edge-dim" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" />`);
      }
    }
  }

  if (map.currentNodeId) {
    const curNode = byId.get(map.currentNodeId);
    if (curNode) {
      const cp = getNodePos(curNode);
      lines.push(`<ellipse class="v2-current-hand-ring" cx="${cp.x}" cy="${cp.y}" rx="54" ry="26" transform="rotate(-3 ${cp.x} ${cp.y})" />`);
    }
  }

  return `<svg class="v2-map-svg" viewBox="0 0 ${BOARD_W} ${BOARD_H}" preserveAspectRatio="none" aria-hidden="true">${lines.join('')}</svg>`;
}

function renderFloorTicks(activeFloor: number): string {
  const rows: string[] = [];
  for (let floor = MAP_FLOORS; floor >= 1; floor -= 1) {
    const yPct = ((FLOOR_BOTTOM_Y - (floor - 1) * FLOOR_STEP_Y) / BOARD_H) * 100;
    rows.push(`<div class="v2-floor-tick ${floor === activeFloor ? 'is-active' : ''}" style="top:${yPct.toFixed(2)}%">F${floor}</div>`);
  }
  return `<div class="v2-floor-ticks" aria-hidden="true">${rows.join('')}</div>`;
}

function renderNodes(map: RunMapState, selectableSet: Set<string>, reachableSet: Set<string>): string {
  const visitedSet = new Set(map.visitedNodeIds);
  return map.nodes.map((node) => {
    const pos = getNodePos(node);
    const meta = NODE_KIND_META[node.kind];
    const isSelectable = selectableSet.has(node.id);
    const isCurrent = map.currentNodeId === node.id;
    const isVisited = visitedSet.has(node.id) && !isCurrent;
    const isReachable = reachableSet.has(node.id);
    const classes = [
      'v2-node', `kind-${node.kind}`,
      isSelectable ? 'is-selectable' : '', isCurrent ? 'is-current' : '',
      isVisited ? 'is-visited' : '',
      !isSelectable && !isCurrent && !isVisited && isReachable ? 'is-future' : '',
      !isSelectable && !isCurrent && !isVisited && !isReachable ? 'is-unreachable' : '',
    ].filter(Boolean).join(' ');

    const innerHtml = node.kind === 'event'
      ? `<span class="v2-node-q">?</span><span>事件</span>`
      : node.kind === 'rehearsal'
        ? `<svg width="16" height="16"><use href="#${meta.svgId}"/></svg><span>排练</span>`
        : `<svg width="15" height="15"><use href="#${meta.svgId}"/></svg><span>${meta.label}</span>`;

    return `
      <button type="button" class="${classes}"
        style="left:${((pos.x / BOARD_W) * 100).toFixed(2)}%;top:${((pos.y / BOARD_H) * 100).toFixed(2)}%;--tilt:${nodeTilt(node)};"
        data-node-id="${node.id}" data-node-kind="${node.kind}" data-floor="${node.floor}"
        data-selectable="${isSelectable ? 'true' : 'false'}" ${isSelectable ? '' : 'disabled'}
        title="${escapeHtml(`第 ${node.floor} 层 · ${meta.label} — ${meta.desc}`)}">
        <div class="v2-node-body">${innerHtml}</div>
      </button>
    `;
  }).join('');
}

const DOODLES_HTML = `
  <div class="v2-doodle-layer" aria-hidden="true">
    <div class="v2-doodle-halftone"></div>
    <div class="v2-doodle-bleed" style="right:-10px;bottom:-18px;font-size:132px;transform:rotate(-6deg);">LIVE</div>
    <div class="v2-doodle-bleed" style="left:6px;top:38%;font-size:80px;transform:rotate(-90deg);transform-origin:left top;">PUNK</div>
    <div class="v2-doodle-tag" style="left:18px;top:44px;font-size:15px;transform:rotate(-10deg);color:rgba(255,42,109,0.28);">FINAL!! ★</div>
    <div class="v2-doodle-tag" style="right:20px;top:24%;font-size:13px;transform:rotate(8deg);">15¥ BAND</div>
    <div class="v2-doodle-tag" style="left:18px;bottom:16px;font-size:15px;transform:rotate(-5deg);color:rgba(17,17,20,0.28);">START ↑</div>
    <div class="v2-doodle-tag" style="right:18px;top:58%;font-size:12px;transform:rotate(-12deg);">KEEP ROCKIN'</div>
    <svg style="position:absolute;left:22px;top:16%;width:44px;height:44px;color:rgba(17,17,20,0.14);transform:rotate(-14deg);" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3"><path d="M32 6L39 24L58 24L43 36L49 56L32 44L15 56L21 36L6 24L25 24Z"/></svg>
    <svg style="position:absolute;right:16px;bottom:18%;width:74px;height:48px;color:rgba(17,17,20,0.14);transform:rotate(11deg);" viewBox="0 0 90 60" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="6" y="8" width="78" height="44" rx="4"/><rect x="16" y="16" width="58" height="20"/><circle cx="31" cy="26" r="5"/><circle cx="59" cy="26" r="5"/></svg>
    <svg style="position:absolute;right:22px;top:10%;width:34px;height:48px;color:rgba(255,42,109,0.2);transform:rotate(16deg);" viewBox="0 0 40 60" fill="none" stroke="currentColor" stroke-width="3.5"><path d="M24 4L8 30H21L15 56L34 25H20Z"/></svg>
  </div>
`;

/** 渲染完整的 V2 活页手账巡演地图 */
export function renderActMapView(
  container: HTMLElement,
  map: RunMapState,
  onSelectNode: (nodeId: string) => void,
  readOnlyOrOpts: boolean | MapViewOptions = false,
): void {
  const opts: MapViewOptions = typeof readOnlyOrOpts === 'boolean' ? { readOnly: readOnlyOrOpts } : readOnlyOrOpts;
  const readOnly = Boolean(opts.readOnly);
  const members = opts.members ?? [];
  const realSelectableIds = getSelectableNodeIds(map);
  const selectableIds = readOnly ? [] : realSelectableIds;
  const selectableSet = new Set(selectableIds);
  const reachableSet = computeReachableFutureSet(map, realSelectableIds);
  const activeFloor = resolveActiveFloor(map, realSelectableIds);
  const guideText = readOnly
    ? '巡演日程 & 阵容卡带 · 按 ESC 关闭'
    : !map.currentNodeId
      ? `从底部 F1 选择出发站（${selectableIds.length} 选 1）`
      : selectableIds.length > 0
        ? `选择下一站演出节点（${selectableIds.length} 个可选分支）`
        : '本幕巡演终点！';

  container.innerHTML = `
    <div class="v2-map-stage ${readOnly ? 'is-readonly' : ''}" data-testid="act-map-view">
      <div class="v2-cardboard-cover">
        <div class="v2-cardboard-emboss">15¥ BAND // MIXTAPE TOUR NOTEBOOK</div>
        ${renderCassetteTray(map, members, {
          rehearsalPoints: opts.rehearsalPoints,
          relicIds: opts.relicIds,
          canAllocate: Boolean(opts.onAllocatePoint),
          canReorder: Boolean(opts.onSwapSlots),
        })}
        ${renderSpiralRings()}
        <div class="v2-page-block right-block">
          ${renderBookmarkLegend()}
          <section class="v2-page-right">
            ${DOODLES_HTML}
            <div class="v2-map-guide-strip">
              <span class="v2-map-guide-text" data-testid="map-guide">${escapeHtml(guideText)}</span>
              <span class="v2-map-floor-badge">ACT 0${map.act} · F${activeFloor} / F${MAP_FLOORS}</span>
            </div>
            <div class="v2-map-canvas">
              ${renderFloorTicks(activeFloor)}
              <div class="v2-map-edges-host">${renderSvgEdges(map, selectableSet, reachableSet)}</div>
              <div class="v2-nodes-layer">${renderNodes(map, selectableSet, reachableSet)}</div>
            </div>
          </section>
        </div>
      </div>
    </div>
  `;

  bindCassetteTrayInteractions(container, opts.onAllocatePoint, opts.onSwapSlots);

  container.querySelectorAll<HTMLElement>('[data-bm-kind]').forEach((bm) => {
    const kind = bm.dataset.bmKind ?? '';
    const matchSel = kind === 'battle_easy'
      ? '.v2-node.kind-battle_easy, .v2-node.kind-battle_hard'
      : kind === 'elite' ? '.v2-node.kind-elite, .v2-node.kind-elite_headliner' : `.v2-node.kind-${kind}`;
    bm.addEventListener('mouseenter', () => container.querySelectorAll(matchSel).forEach((n) => n.classList.add('is-bm-focus')));
    bm.addEventListener('mouseleave', () => container.querySelectorAll('.v2-node.is-bm-focus').forEach((n) => n.classList.remove('is-bm-focus')));
  });

  if (readOnly) return;
  const edgesHost = container.querySelector<HTMLElement>('.v2-map-edges-host');
  container.querySelectorAll<HTMLButtonElement>('.v2-node.is-selectable').forEach((btn) => {
    btn.addEventListener('click', () => { if (btn.dataset.nodeId) onSelectNode(btn.dataset.nodeId); });
    btn.addEventListener('mouseenter', () => {
      if (edgesHost && btn.dataset.nodeId) edgesHost.innerHTML = renderSvgEdges(map, selectableSet, reachableSet, btn.dataset.nodeId);
    });
    btn.addEventListener('mouseleave', () => {
      if (edgesHost) edgesHost.innerHTML = renderSvgEdges(map, selectableSet, reachableSet, null);
    });
  });
}

/** 局内任意节点打开放大版只读路线图 + 阵容加点合并弹窗 */
export function openMapViewerModal(
  hostRoot: HTMLElement,
  map: RunMapState,
  opts: Omit<MapViewOptions, 'readOnly'> = {},
): void {
  hostRoot.querySelector('.map-viewer-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay map-viewer-overlay';
  overlay.dataset.testid = 'map-viewer-modal';
  const close = () => {
    document.querySelector('.v2-member-tooltip')?.classList.remove('is-show');
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };
  const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  overlay.innerHTML = `
    <div class="modal-card wide v2-map-modal-card" role="dialog" aria-modal="true" aria-label="巡演路线图与阵容">
      <div class="modal-head" style="margin:0;flex-shrink:0;">
        <h3 style="margin:0;color:var(--v2-acid);">🗺 第 ${map.act} 幕 · 巡演地图 &amp; 阵容卡带</h3>
        <button type="button" class="shell-btn shell-btn-ghost" id="btn-close-map-modal">关闭 (ESC)</button>
      </div>
      <div id="map-modal-body"></div>
    </div>
  `;
  const body = overlay.querySelector<HTMLElement>('#map-modal-body');
  const rerender = () => {
    if (body) {
      renderActMapView(body, map, () => {}, {
        readOnly: true,
        members: opts.members,
        rehearsalPoints: opts.rehearsalPoints,
        relicIds: opts.relicIds,
        onAllocatePoint: opts.onAllocatePoint
          ? (id) => {
              opts.onAllocatePoint?.(id);
              rerender();
            }
          : undefined,
        onSwapSlots: opts.onSwapSlots
          ? (a, b) => {
              opts.onSwapSlots?.(a, b);
              rerender();
            }
          : undefined,
      });
    }
  };
  rerender();
  overlay.querySelector('#btn-close-map-modal')?.addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  window.addEventListener('keydown', onKeyDown);
  hostRoot.appendChild(overlay);
}
