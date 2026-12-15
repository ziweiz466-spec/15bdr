/**
 * UI-6 固定设计舞台：1920×1080，整体等比缩放居中（letterbox）。
 *
 * 设计：body > #stage(1920×1080, transform: translate+scale) > #app 与所有弹窗/浮层。
 * 为让既有代码零改动继续工作，这里安装“舞台坐标系”垫片，使下列 API 全部返回/接收舞台坐标：
 *  - Element.getBoundingClientRect / MouseEvent.clientX|clientY
 *  - window.innerWidth|innerHeight（恒为 1920×1080）
 *  - document.elementFromPoint（入参舞台坐标，内部换回视口坐标）
 * 新增浮层必须挂到 getStageHost()，不得再挂 document.body。
 */

export const STAGE_W = 1920;
export const STAGE_H = 1080;

interface StageMetrics {
  scale: number;
  ox: number;
  oy: number;
}

const metrics: StageMetrics = { scale: 1, ox: 0, oy: 0 };
let stageEl: HTMLElement | null = null;
let shimInstalled = false;

/** 纯函数：给定视口尺寸，算出等比缩放与居中偏移 */
export function computeStageMetrics(vw: number, vh: number): StageMetrics {
  const scale = Math.max(0.1, Math.min(vw / STAGE_W, vh / STAGE_H));
  return { scale, ox: (vw - STAGE_W * scale) / 2, oy: (vh - STAGE_H * scale) / 2 };
}

/** 视口坐标 → 舞台坐标 */
export function toStagePoint(vx: number, vy: number): { x: number; y: number } {
  return { x: (vx - metrics.ox) / metrics.scale, y: (vy - metrics.oy) / metrics.scale };
}

export function getStageScale(): number {
  return metrics.scale;
}

/** 浮层/飞行层/拖拽幽灵的统一挂载点（未初始化时回退 body，便于 Node/测试环境） */
export function getStageHost(): HTMLElement {
  return stageEl ?? document.body;
}

function applyMetrics(): void {
  if (!stageEl) return;
  const m = computeStageMetrics(document.documentElement.clientWidth, document.documentElement.clientHeight);
  metrics.scale = m.scale;
  metrics.ox = m.ox;
  metrics.oy = m.oy;
  stageEl.style.transform = `translate(${m.ox}px, ${m.oy}px) scale(${m.scale})`;
}

function installCoordinateShim(): void {
  if (shimInstalled) return;
  shimInstalled = true;

  const origRect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
    const r = origRect.call(this);
    if (!stageEl || !stageEl.contains(this)) return r;
    const p = toStagePoint(r.left, r.top);
    return new DOMRect(p.x, p.y, r.width / metrics.scale, r.height / metrics.scale);
  };

  for (const key of ['clientX', 'clientY'] as const) {
    const desc = Object.getOwnPropertyDescriptor(MouseEvent.prototype, key);
    const getter = desc?.get;
    if (!getter) continue;
    Object.defineProperty(MouseEvent.prototype, key, {
      configurable: true,
      enumerable: true,
      get(this: MouseEvent): number {
        const v = getter.call(this) as number;
        return key === 'clientX' ? (v - metrics.ox) / metrics.scale : (v - metrics.oy) / metrics.scale;
      },
    });
  }

  Object.defineProperty(window, 'innerWidth', { configurable: true, get: () => STAGE_W });
  Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => STAGE_H });

  const origFromPoint = document.elementFromPoint.bind(document);
  document.elementFromPoint = (x: number, y: number): Element | null =>
    origFromPoint(x * metrics.scale + metrics.ox, y * metrics.scale + metrics.oy);
}

/** 启动时调用一次：创建 #stage，把 #app 移入，并监听窗口尺寸 */
export function mountStage(app: HTMLElement): HTMLElement {
  const stage = document.createElement('div');
  stage.id = 'stage';
  app.parentElement?.insertBefore(stage, app);
  stage.appendChild(app);
  stageEl = stage;
  applyMetrics();
  installCoordinateShim();
  window.addEventListener('resize', applyMetrics);
  return stage;
}
