/**
 * 第一幕（及三幕通用）5×10 拓扑路线图视图与顶部 Boss 公示组件
 * 严格使用与 SVG 相同的百分比坐标系，确保任意桌面分辨率下连线精准穿过节点中心。
 */
import { ENEMY_BY_ID } from '../content/catalog';
import { getSelectableNodeIds, MAP_FLOORS } from '../game/map-gen';
import type { RunMapNode, RunMapState, RunNodeKind } from '../game/run-types';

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
  battle_easy: {
    icon: '🎸',
    label: '普通战',
    desc: '简单普通战：基础演出对决，胜利获得金币与战后三选一抓牌',
    cssClass: 'node-battle-easy',
  },
  battle_hard: {
    icon: '⚔️',
    label: '困难战',
    desc: '困难普通战：更高目标分的演出对决，适合检验成型构筑',
    cssClass: 'node-battle-hard',
  },
  elite: {
    icon: '🔥',
    label: '精英战',
    desc: '精英演出：高难度特质敌人，胜利额外获得 +1 排练点与丰厚奖励',
    cssClass: 'node-elite',
  },
  elite_headliner: {
    icon: '👑',
    label: '巡演头牌',
    desc: '强化精英「巡演头牌」：本幕最具威胁的精英舞台，击败回报极高',
    cssClass: 'node-headliner',
  },
  boss: {
    icon: '💀',
    label: '本幕 Boss',
    desc: '本幕终极舞台大考，通关获得 +2 排练点与遗物',
    cssClass: 'node-boss',
  },
  rehearsal: {
    icon: '🎵',
    label: '排练室',
    desc: '休整节点：获得 +2 排练点（升级角色 LV）或永久移除 1 张牌',
    cssClass: 'node-rehearsal',
  },
  shop: {
    icon: '🛍️',
    label: '乐器行',
    desc: '商店节点：消耗金币购买卡牌、遗物或精简卡组',
    cssClass: 'node-shop',
  },
  event: {
    icon: '❓',
    label: '突发事件',
    desc: '未知节点：按 85/10/3/2 动态保底池触发随机事件、战斗、商店或宝箱',
    cssClass: 'node-event',
  },
  chest: {
    icon: '🎁',
    label: '赞助宝箱',
    desc: '第 6 层固定赞助宝箱：免费领取一件强力遗物',
    cssClass: 'node-chest',
  },
};

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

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
        <span class="map-boss-tag">第 ${map.act} 幕 · 第 10 层 BOSS 公示</span>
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
    ? '当前巡演路线图总览（仅预览 · 按 ESC 或点击关闭返回）'
    : !map.currentNodeId
      ? `请从底部第 1 层的 ${selectableCount} 个起点中任选 1 个出发`
      : selectableCount > 0
        ? `请点击上方高亮的下一层节点继续巡演（可选 ${selectableCount} 个分支）`
        : '本幕路线已到达终点！';

  const legendKinds: RunNodeKind[] = [
    'battle_easy',
    'battle_hard',
    'elite',
    'elite_headliner',
    'rehearsal',
    'shop',
    'event',
    'chest',
    'boss',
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

function renderSvgEdges(map: RunMapState, selectableSet: Set<string>): string {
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

      const cls = isTraveled
        ? 'map-edge map-edge-traveled'
        : isAvailable
          ? 'map-edge map-edge-available'
          : 'map-edge';

      lines.push(
        `<line class="${cls}" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" />`,
      );
    }
  }
  return `<svg class="map-edges-svg" viewBox="0 0 ${BOARD_W} ${BOARD_H}" preserveAspectRatio="none" aria-hidden="true">${lines.join('')}</svg>`;
}

function renderFloorRuler(): string {
  const rows: string[] = [];
  for (let floor = MAP_FLOORS; floor >= 1; floor -= 1) {
    const yPct = ((FLOOR_BOTTOM_Y - (floor - 1) * FLOOR_STEP_Y) / BOARD_H) * 100;
    const hint = floorAnchorHint(floor);
    rows.push(`
      <div class="map-floor-tick" style="top: ${yPct.toFixed(3)}%">
        <span class="map-floor-num">F${floor}</span>
        ${hint ? `<span class="map-floor-hint">${hint}</span>` : ''}
      </div>
    `);
  }
  return `<div class="map-floor-ruler" aria-hidden="true">${rows.join('')}</div>`;
}

function renderNodes(map: RunMapState, selectableSet: Set<string>): string {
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

      const classes = [
        'map-node',
        meta.cssClass,
        isSelectable ? 'is-selectable' : '',
        isCurrent ? 'is-current' : '',
        isVisited ? 'is-visited' : '',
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

/** 将完整的 5×10 路线图与 Boss 公示渲染到指定容器，并绑定节点点击回调 */
export function renderActMapView(
  container: HTMLElement,
  map: RunMapState,
  onSelectNode: (nodeId: string) => void,
  readOnly = false,
): void {
  const selectableIds = readOnly ? [] : getSelectableNodeIds(map);
  const selectableSet = new Set(selectableIds);

  container.innerHTML = `
    <div class="map-view" data-testid="act-map-view">
      ${renderBossBanner(map)}
      ${renderLegendBar(map, selectableIds.length, readOnly)}
      <div class="map-canvas-scroll">
        <div class="map-board" style="aspect-ratio: ${BOARD_W} / ${BOARD_H};">
          ${renderFloorRuler()}
          ${renderSvgEdges(map, selectableSet)}
          <div class="map-nodes-layer">
            ${renderNodes(map, selectableSet)}
          </div>
        </div>
      </div>
    </div>
  `;

  if (readOnly) return;
  const clickableNodes = container.querySelectorAll<HTMLButtonElement>('.map-node.is-selectable');
  for (const btn of clickableNodes) {
    btn.addEventListener('click', () => {
      const nodeId = btn.dataset.nodeId;
      if (nodeId) {
        onSelectNode(nodeId);
      }
    });
  }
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
