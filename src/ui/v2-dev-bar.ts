/**
 * ?dev=1 全局悬浮测试工具条：挂载于非战斗 run 场景，便于快速测试各场景 UI 与数值
 */
import type { RunController } from '../game/run-state';
import type { RunPhase } from '../game/run-types';

const DEV_BAR_ID = 'v2-global-dev-bar';
let isCollapsed = false;

export function clearGlobalDevBar(): void {
  document.getElementById(DEV_BAR_ID)?.remove();
}

export function mountGlobalDevBar(
  run: RunController,
  onMutated: (msg: string) => void,
  onOpenSandbox?: () => void,
): void {
  clearGlobalDevBar();
  const s = run.state;
  if (!s.devMode || s.phase === 'battle') return;

  const bar = document.createElement('div');
  bar.id = DEV_BAR_ID;
  bar.className = `v2-dev-bar ${isCollapsed ? 'is-collapsed' : ''}`;
  bar.dataset.testid = 'v2-dev-bar';
  bar.innerHTML = `
    <button type="button" class="v2-dev-toggle" data-dev-toggle>🛠 DEV ${isCollapsed ? '▸' : '▾'}</button>
    <div class="v2-dev-actions">
      <button type="button" class="v2-dev-btn" data-dev-phase="map">地图</button>
      <button type="button" class="v2-dev-btn" data-dev-phase="shop">商店</button>
      <button type="button" class="v2-dev-btn" data-dev-phase="event">事件</button>
      <button type="button" class="v2-dev-btn" data-dev-phase="rehearsal">排练</button>
      <button type="button" class="v2-dev-btn" data-dev-phase="chest">宝箱</button>
      <span class="v2-dev-sep"></span>
      <button type="button" class="v2-dev-btn" data-dev-act="gold">+50金</button>
      <button type="button" class="v2-dev-btn" data-dev-act="rp">+1排练点</button>
      <button type="button" class="v2-dev-btn" data-dev-act="stamina">满体力</button>
      ${onOpenSandbox ? '<button type="button" class="v2-dev-btn" data-dev-act="sandbox">战斗沙盒</button>' : ''}
    </div>
  `;

  bar.querySelector('[data-dev-toggle]')?.addEventListener('click', () => {
    isCollapsed = !isCollapsed;
    bar.classList.toggle('is-collapsed', isCollapsed);
    const t = bar.querySelector('[data-dev-toggle]');
    if (t) t.textContent = `🛠 DEV ${isCollapsed ? '▸' : '▾'}`;
  });

  bar.querySelectorAll<HTMLButtonElement>('[data-dev-phase]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.devPhase as RunPhase;
      run.state.currentRoom = { nodeKind: target === 'map' ? 'battle_easy' : (target as 'shop' | 'event' | 'rehearsal' | 'chest') };
      run.transitionTo(target);
      onMutated(`DEV：已跳转至 ${btn.textContent}`);
    });
  });

  bar.querySelector('[data-dev-act="gold"]')?.addEventListener('click', () => {
    run.state.gold += 50;
    run.saveCheckpoint('DEV_GOLD');
    onMutated('DEV：金币 +50');
  });

  bar.querySelector('[data-dev-act="rp"]')?.addEventListener('click', () => {
    run.state.rehearsalPoints = (run.state.rehearsalPoints ?? 0) + 1;
    run.saveCheckpoint('DEV_RP');
    onMutated('DEV：排练点 +1');
  });

  bar.querySelector('[data-dev-act="stamina"]')?.addEventListener('click', () => {
    run.state.stamina = run.state.maxStamina;
    run.saveCheckpoint('DEV_STAMINA');
    onMutated('DEV：电池体力已回满');
  });

  bar.querySelector('[data-dev-act="sandbox"]')?.addEventListener('click', () => onOpenSandbox?.());

  document.body.appendChild(bar);
}
