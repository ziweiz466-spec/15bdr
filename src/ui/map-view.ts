/**
 * 第一幕（及三幕通用）5×10 拓扑路线图视图与顶部 Boss 公示组件
 * 严格使用与 SVG 相同的百分比坐标系，确保任意桌面分辨率下连线精准穿过节点中心。
 */
import { ENEMY_BY_ID } from '../content/catalog';
import { ACT_STAGE_THEMES } from '../game/battle-scaling';
import { getSelectableNodeIds, MAP_FLOORS } from '../game/map-gen';
import type { RunMapNode, RunMapState, RunNodeKind } from '../game/run-types';
import { escapeHtml } from './tooltip';

const BOARD_W = 760;
const BOARD_H = 740;
const COL_START_X = 132;
const COL_STEP_X = 132;
const FLOOR_BOTTOM_Y = 684;
const FLOOR_STEP_Y = 70;

export interface NodeVisualMeta {
  icon: string;
  label: string;
  desc: string;
  cssClass: string;
}

export const NODE_KIND_META: Readonly<Record<RunNodeKind, NodeVisualMeta>> = {
  battle_easy: { icon: '🎸', label: '普通战', desc: '基础演出对决，胜利获得金币与 1+3 白银卡包', cssClass: 'node-battle-easy' },
  battle_hard: { icon: '⚔️', label: '困难战', desc: '高目标分演出对决，掉落 1+3 黄金卡包', cssClass: 'node-battle-hard' },
  elite: { icon: '🔥', label: '精英战', desc: '精英特质舞台，必掉遗物与 1+3 黄金卡包', cssClass: 'node-elite' },
  elite_headliner: { icon: '👑', label: '巡演头牌', desc: '强化精英舞台，必掉遗物与 1+3 黑金典藏包', cssClass: 'node-headliner' },
  boss: { icon: '💀', label: '本幕 Boss', desc: '第 10 层终极舞台大考，击败完成本幕巡演', cssClass: 'node-boss' },
  rehearsal: { icon: '🎵', label: '排练室', desc: '免费二选一：恢复 1 格电池体力 / 获得 1 点排练点', cssClass: 'node-rehearsal' },
  shop: { icon: '🛍️', label: '乐器行', desc: '3 栏货架：卡包补货涨价 / 3 遗物 / 跨幕删卡', cssClass: 'node-shop' },
  event: { icon: '❓', label: '突发事件', desc: '随机触发特殊战、高风险赌约、痛包寻宝等奇遇', cssClass: 'node-event' },
  chest: { icon: '🎁', label: '赞助宝箱', desc: '第 6 层固定赞助宝箱：免费领取 1 件纯遗物', cssClass: 'node-chest' },
};

function getNodePos(node: RunMapNode): { x: number; y: number } {
  return {
    x: COL_START_X + node.col * COL_STEP_X,
    y: FLOOR_BOTTOM_Y - (node.floor - 1) * FLOOR_STEP_Y,
  };
}

function floorAnchorHint(floor: number): string {
  if (floor === 10) return 'BOSS';
  if (floor === 9) return '排练';
  if (floor === 6) return '宝箱';
  if (floor === 1) return '起点';
  return '';
}

function renderBossBanner(map: RunMapState): string {
  const boss = ENEMY_BY_ID.get(map.bossEnemyId);
  const bossName = boss?.name ?? map.bossEnemyId;
  const targetScore = boss?.targetScore ?? 1050;
  const traitTitle = boss?.traitTitle ?? '未知特质';
  const traitText = boss?.traitText ?? '进入第 10 层迎战本幕 Boss。';

  return `
    <section class="map-boss-banner" data-testid="boss-banner">
      <div class="map-boss-main">
        <span class="map-boss-tag">第 ${map.act} 幕 · ${ACT_STAGE_THEMES[map.act]} · 第 10 层 BOSS 公示</span>
        <div class="map-boss-title-row">
          <span class="map-boss-icon">💀</span>
          <strong class="map-boss-name">${escapeHtml(bossName)}</strong>
          <span class="map-boss-score">目标分 ${targetScore}</span>
        </div>
      </div>
      <div class="map-boss-trait">
        <span class="map-boss-trait-pill">特质：${escapeHtml(traitTitle)}</span>
        <p class="map-boss-trait-text">${escapeHtml(traitText)}</p>
      </div>
    </section>
  `;
}

function renderLegendBar(map: RunMapState, selectableCount: number, readOnly = false): string {
  const guideText = readOnly
    ? '巡演日程预览 · 按 ESC 关闭'
    : !map.currentNodeId
      ? `从底部第 1 层选择出发站（${selectableCount} 选 1）`
      : selectableCount > 0
        ? `选择下一站演出节点（${selectableCount} 个可选分支）`
        : '本幕巡演终点！';

  const legendKinds: RunNodeKind[] = [
    'battle_easy', 'battle_hard', 'elite', 'elite_headliner', 'rehearsal', 'shop', 'event', 'chest', 'boss',
  ];
  const items = legendKinds
    .map((k) => {
      const m = NODE_KIND_META[k];
      return `<span class="map-legend-item ${m.cssClass}"><i>${m.icon}</i>${m.label}</span>`;
    })
    .join('');

  return `
    <div class="map-meta-bar">
      <div class="map-guide-text" data-testid="map-guide">${escapeHtml(guideText)}</div>
      <div class="map-legend-list">${items}</div>
    </div>
  `;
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
    if (!node) continue;
    for (const nextId of node.nextIds) {
      if (!reachable.has(nextId)) queue.push(nextId);
    }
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
      const isFutureReachable = reachableSet.has(node.id) && reachableSet.has(target.id);

      const cls = isTraveled
        ? 'map-edge map-edge-traveled'
        : isAvailable
          ? 'map-edge map-edge-available'
          : isFutureReachable
            ? 'map-edge map-edge-future'
            : 'map-edge map-edge-dim';

      lines.push(
        `<line class="${cls}" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" />`,
      );
    }
  }
  return `<svg class="map-edges-svg" viewBox="0 0 ${BOARD_W} ${BOARD_H}" preserveAspectRatio="none" aria-hidden="true">${lines.join('')}</svg>`;
}

function renderFloorRuler(activeFloor: number): string {
  const rows: string[] = [];
  for (let floor = MAP_FLOORS; floor >= 1; floor -= 1) {
    const yPct = ((FLOOR_BOTTOM_Y - (floor - 1) * FLOOR_STEP_Y) / BOARD_H) * 100;
    const hint = floorAnchorHint(floor);
    const isActive = floor === activeFloor;
    rows.push(`
      <div class="map-floor-tick ${isActive ? 'is-active-floor' : floor > activeFloor + 1 ? 'is-far-floor' : ''}" style="top: ${yPct.toFixed(3)}%">
        <span class="map-floor-num">F${floor}</span>
        ${hint ? `<span class="map-floor-hint">${hint}</span>` : ''}
      </div>
    `);
  }
  return `<div class="map-floor-ruler" aria-hidden="true">${rows.join('')}</div>`;
}

function renderActiveFloorBand(activeFloor: number, readOnly: boolean): string {
  const yPct = ((FLOOR_BOTTOM_Y - (activeFloor - 1) * FLOOR_STEP_Y) / BOARD_H) * 100;
  return `
    <div class="map-active-floor-band" style="top: ${yPct.toFixed(3)}%" aria-hidden="true">
      <span class="map-active-band-tag">${readOnly ? `F${activeFloor}` : `▶ F${activeFloor} 可选`}</span>
    </div>
  `;
}

function renderNodes(
  map: RunMapState,
  selectableSet: Set<string>,
  reachableSet: Set<string>,
  activeFloor: number,
): string {
  const visitedSet = new Set(map.visitedNodeIds);
  return map.nodes
    .map((node) => {
      const pos = getNodePos(node);
      const leftPct = (pos.x / BOARD_W) * 100;
      const topPct = (pos.y / BOARD_H) * 100;
      const meta = NODE_KIND_META[node.kind];
      const isSelectable = selectableSet.has(node.id);
      const isCurrent = map.currentNodeId === node.id;
      const isVisited = visitedSet.has(node.id) && !isCurrent;
      const isReachable = reachableSet.has(node.id);
      const floorDelta = node.floor - activeFloor;
      const isFutureNear = !isSelectable && !isCurrent && !isVisited && isReachable && floorDelta > 0 && floorDelta <= 2;
      const isFutureFar = !isSelectable && !isCurrent && !isVisited && isReachable && floorDelta > 2;
      const isUnreachable = !isSelectable && !isCurrent && !isVisited && !isReachable;

      const classes = [
        'map-node',
        meta.cssClass,
        isSelectable ? 'is-selectable' : '',
        isCurrent ? 'is-current' : '',
        isVisited ? 'is-visited' : '',
        isFutureNear ? 'is-future-near' : '',
        isFutureFar ? 'is-future-far' : '',
        isUnreachable ? 'is-unreachable' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const badge = isCurrent
        ? '<span class="map-node-badge badge-current">当前</span>'
        : isVisited
          ? '<span class="map-node-badge badge-visited">✓</span>'
          : node.kind === 'elite_headliner'
            ? '<span class="map-node-badge badge-headliner">头牌</span>'
            : '';

      const title = `第 ${node.floor} 层 · ${meta.label} — ${meta.desc}`;
      return `
        <button
          type="button"
          class="${classes}"
          style="left: ${leftPct.toFixed(3)}%; top: ${topPct.toFixed(3)}%;"
          data-node-id="${node.id}"
          data-node-kind="${node.kind}"
          data-floor="${node.floor}"
          data-selectable="${isSelectable ? 'true' : 'false'}"
          ${isSelectable ? '' : 'disabled'}
          title="${escapeHtml(title)}"
        >
          ${badge}
          <span class="map-node-icon">${meta.icon}</span>
          <span class="map-node-label">${meta.label}</span>
        </button>
      `;
    })
    .join('');
}

/** 将完整的 5×10 路线图与 Boss 公示渲染到指定容器，并自动内置滚动聚焦当前可选层 */
export function renderActMapView(
  container: HTMLElement,
  map: RunMapState,
  onSelectNode: (nodeId: string) => void,
  readOnly = false,
): void {
  const realSelectableIds = getSelectableNodeIds(map);
  const selectableIds = readOnly ? [] : realSelectableIds;
  const selectableSet = new Set(selectableIds);
  const reachableSet = computeReachableFutureSet(map, realSelectableIds);
  const activeFloor = resolveActiveFloor(map, realSelectableIds);

  container.innerHTML = `
    <div class="map-view ${readOnly ? 'is-readonly' : ''}" data-testid="act-map-view">
      ${renderBossBanner(map)}
      ${renderLegendBar(map, selectableIds.length, readOnly)}
      <div class="map-canvas-scroll" data-testid="map-canvas-scroll">
        <div class="map-board" style="aspect-ratio: ${BOARD_W} / ${BOARD_H};">
          ${renderActiveFloorBand(activeFloor, readOnly)}
          ${renderFloorRuler(activeFloor)}
          ${renderSvgEdges(map, selectableSet, reachableSet)}
          <div class="map-nodes-layer">
            ${renderNodes(map, selectableSet, reachableSet, activeFloor)}
          </div>
        </div>
      </div>
    </div>
  `;

  // 自动将内置滚动区定位到当前可选层级居中偏下位置，一眼聚焦当前抉择
  const scroller = container.querySelector<HTMLElement>('.map-canvas-scroll');
  const board = container.querySelector<HTMLElement>('.map-board');
  if (scroller && board) {
    const focusRatio = (FLOOR_BOTTOM_Y - (activeFloor - 1) * FLOOR_STEP_Y) / BOARD_H;
    requestAnimationFrame(() => {
      const targetY = board.offsetHeight * focusRatio - scroller.clientHeight * 0.62;
      scroller.scrollTop = Math.max(0, Math.round(targetY));
    });
  }

  if (readOnly) return;
  container.querySelectorAll<HTMLButtonElement>('.map-node.is-selectable').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.nodeId) onSelectNode(btn.dataset.nodeId);
    });
  });
}

/** 局内任意节点打开只读路线图弹窗（杀戮尖塔式随时查看地图） */
export function openMapViewerModal(hostRoot: HTMLElement, map: RunMapState): void {
  hostRoot.querySelector('.map-viewer-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay map-viewer-overlay';
  overlay.dataset.testid = 'map-viewer-modal';

  const close = () => {
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };

  overlay.innerHTML = `
    <div class="modal-card wide" role="dialog" aria-modal="true" aria-label="巡演路线图">
      <div class="modal-head">
        <h3>🗺 第 ${map.act} 幕 · 巡演路线图</h3>
        <button type="button" class="shell-btn shell-btn-ghost" id="btn-close-map-modal">关闭</button>
      </div>
      <div id="map-modal-body"></div>
    </div>
  `;

  const body = overlay.querySelector<HTMLElement>('#map-modal-body');
  if (body) renderActMapView(body, map, () => {}, true);

  overlay.querySelector('#btn-close-map-modal')?.addEventListener('click', close);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  window.addEventListener('keydown', onKeyDown);
  hostRoot.appendChild(overlay);
}
