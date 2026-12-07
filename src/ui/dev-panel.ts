/**
 * 开发者调试面板（?dev=1 开启：发牌/抽牌/加遗物/同步局内金币与排练点/调等级/快捷胜负/复制排错包）
 */
import { ACT1_RELICS, CARD_BY_ID, PHASE1_CARDS, PHASE1_ENEMIES, RELIC_BY_ID } from '../content/catalog';
import { ACT_STAGE_THEMES } from '../game/battle-scaling';
import { pushToBackstage } from '../game/backstage';
import { type BattleSession, createCardInstance, MAX_HAND_SIZE } from '../game/battle';
import { getBackstageCapacity } from '../game/enemy-traits';
import { getRelicBackstageCapacityBonus } from '../game/relics';
import type { GameEngine } from '../game/engine';
import type { BattleRunConfig } from './run-battle-bridge';
import { escapeHtml } from './tooltip';

export interface DevPanelCallbacks {
  getEngine: () => GameEngine;
  getSession: () => BattleSession;
  runConfig?: BattleRunConfig;
  onSwitchEnemy: (enemyId: string) => void;
  onForceWin: () => void;
  onForceLose: () => void;
  onStateMutated: (msg: string) => void;
}

export function renderDevPanel(container: HTMLElement, cb: DevPanelCallbacks): void {
  const engine = cb.getEngine();
  if (!engine.state.devMode) {
    container.innerHTML = '';
    container.classList.add('hidden');
    return;
  }

  container.classList.remove('hidden');
  const cardOptions = PHASE1_CARDS.filter((c) => c.rarity !== 'status')
    .map((c) => `<option value="${escapeHtml(c.id)}">[${c.color}] ${escapeHtml(c.name)}</option>`)
    .join('');

  const relicOptions = ACT1_RELICS
    .map((r) => `<option value="${escapeHtml(r.id)}">${escapeHtml(r.name)}</option>`)
    .join('');

  const enemyPickerGroup = cb.runConfig
    ? ''
    : `
      <div class="dev-group">
        <select class="dev-select" data-dev="enemy-select">
          ${([1, 2, 3] as const)
            .map((act) => {
              const opts = PHASE1_ENEMIES.filter((e) => e.act === act)
                .map(
                  (e) =>
                    `<option value="${escapeHtml(e.id)}" ${cb.getSession().state.enemy.id === e.id ? 'selected' : ''}>${escapeHtml(e.name)} (${e.tier})</option>`,
                )
                .join('');
              return `<optgroup label="Act ${act} · ${ACT_STAGE_THEMES[act]}">${opts}</optgroup>`;
            })
            .join('')}
        </select>
        <button class="btn-dev" data-dev="jump-enemy">跳敌</button>
      </div>
    `;

  container.innerHTML = `
    <div class="dev-bar">
      <span class="dev-badge">🛠 DEV (${cb.runConfig ? '局内' : '沙盒'})</span>
      <div class="dev-group">
        <select class="dev-select" data-dev="card-select">${cardOptions}</select>
        <button class="btn-dev" data-dev="spawn-card">发牌</button>
        <button class="btn-dev" data-dev="draw-one">+1抽牌</button>
      </div>
      ${enemyPickerGroup}
      <div class="dev-group">
        <select class="dev-select" data-dev="relic-select">${relicOptions}</select>
        <button class="btn-dev" data-dev="add-relic">+遗物</button>
      </div>
      <div class="dev-group">
        <button class="btn-dev" data-dev="add-gold">+50金</button>
        <button class="btn-dev" data-dev="add-rp">+2排练点</button>
        <button class="btn-dev" data-dev="add-momentum">+1气势</button>
        <button class="btn-dev" data-dev="add-nervous">+1紧张</button>
      </div>
      <div class="dev-group">
        <button class="btn-dev" data-dev="lv-0">LV0</button>
        <button class="btn-dev" data-dev="lv-1">LV1</button>
        <button class="btn-dev" data-dev="lv-3">LV3</button>
      </div>
      <div class="dev-group">
        <button class="btn-dev accent" data-dev="force-win">⚡ 达标胜利</button>
        <button class="btn-dev" data-dev="force-lose">💀 演出失败</button>
      </div>
      <button class="btn-dev accent" data-dev="copy-replay">复制排错包</button>
    </div>
    <textarea class="dev-replay-box hidden" readonly></textarea>
  `;

  container.querySelector('[data-dev="spawn-card"]')?.addEventListener('click', () => {
    const sel = container.querySelector<HTMLSelectElement>('[data-dev="card-select"]');
    const def = sel ? CARD_BY_ID.get(sel.value) : undefined;
    const session = cb.getSession();
    if (!def) return;
    if (session.state.hand.length >= MAX_HAND_SIZE) {
      cb.onStateMutated(`手牌已达上限 ${MAX_HAND_SIZE} 张，无法继续发牌`);
      return;
    }
    session.state.hand.push(createCardInstance(def));
    cb.getEngine().replay.record('DEV_SPAWN_CARD', { cardId: def.id }, session.state.turn);
    cb.onStateMutated(`已发牌：${def.name}`);
  });

  container.querySelector('[data-dev="draw-one"]')?.addEventListener('click', () => {
    const drawn = cb.getSession().drawCards(1);
    cb.onStateMutated(drawn.length > 0 ? `已抽取：${drawn[0]!.name}` : '牌库与弃牌堆已空或手牌已满');
  });

  container.querySelector('[data-dev="jump-enemy"]')?.addEventListener('click', () => {
    const sel = container.querySelector<HTMLSelectElement>('[data-dev="enemy-select"]');
    if (sel) cb.onSwitchEnemy(sel.value);
  });

  container.querySelector('[data-dev="add-relic"]')?.addEventListener('click', () => {
    const sel = container.querySelector<HTMLSelectElement>('[data-dev="relic-select"]');
    const relic = sel ? RELIC_BY_ID.get(sel.value) : undefined;
    if (!relic) return;
    const session = cb.getSession();
    if (!session.state.relicIds.includes(relic.id)) {
      session.state.relicIds.push(relic.id);
      session.state.backstageCapacity =
        getBackstageCapacity(session.state.enemy) + getRelicBackstageCapacityBonus(session.state.relicIds);
    }
    if (cb.runConfig) {
      cb.runConfig.run.addRelic(relic.id);
      cb.runConfig.run.saveCheckpoint('DEV_ADD_RELIC');
      cb.runConfig.onRunStateUpdated();
    }
    cb.onStateMutated(`已注入遗物：${relic.name}`);
  });

  container.querySelector('[data-dev="add-gold"]')?.addEventListener('click', () => {
    if (cb.runConfig) {
      cb.runConfig.run.addGold(50);
      cb.runConfig.run.saveCheckpoint('DEV_ADD_GOLD');
      cb.runConfig.onRunStateUpdated();
      cb.onStateMutated(`局内金币 +50（当前 ${cb.runConfig.run.state.gold}）`);
    } else {
      cb.getEngine().state.gold += 50;
      cb.onStateMutated(`金币 +50（当前 ${cb.getEngine().state.gold}）`);
    }
  });

  container.querySelector('[data-dev="add-rp"]')?.addEventListener('click', () => {
    if (cb.runConfig) {
      cb.runConfig.run.state.rehearsalPoints += 2;
      cb.runConfig.run.saveCheckpoint('DEV_ADD_RP');
      cb.runConfig.onRunStateUpdated();
      cb.onStateMutated(`局内排练点 +2（当前 ${cb.runConfig.run.state.rehearsalPoints}）`);
    } else {
      cb.getEngine().state.rehearsalPoints += 2;
      cb.onStateMutated(`排练点 +2（当前 ${cb.getEngine().state.rehearsalPoints}）`);
    }
  });

  const pushStatus = (id: string, name: string) => {
    const session = cb.getSession();
    const def = CARD_BY_ID.get(id);
    if (!def) return;
    const res = pushToBackstage(session.state.backstage, createCardInstance(def, 1), 'top', session.state.discardPile, session.state.backstageCapacity);
    cb.onStateMutated(res.pushed ? `已向后台投入 1 层「${name}」` : `后台已满，无法投入「${name}」`);
  };

  container.querySelector('[data-dev="add-momentum"]')?.addEventListener('click', () => pushStatus('status_momentum', '气势'));
  container.querySelector('[data-dev="add-nervous"]')?.addEventListener('click', () => pushStatus('status_nervous', '紧张'));

  const setLevels = (lv: 0 | 1 | 3) => {
    for (const m of cb.getSession().state.members) m.level = lv;
    if (cb.runConfig) {
      for (const rm of cb.runConfig.run.state.members) rm.level = lv;
      cb.runConfig.run.saveCheckpoint('DEV_SET_LV');
      cb.runConfig.onRunStateUpdated();
    }
    cb.onStateMutated(`已将全员等级设为 LV${lv}`);
  };
  container.querySelector('[data-dev="lv-0"]')?.addEventListener('click', () => setLevels(0));
  container.querySelector('[data-dev="lv-1"]')?.addEventListener('click', () => setLevels(1));
  container.querySelector('[data-dev="lv-3"]')?.addEventListener('click', () => setLevels(3));

  container.querySelector('[data-dev="force-win"]')?.addEventListener('click', cb.onForceWin);
  container.querySelector('[data-dev="force-lose"]')?.addEventListener('click', cb.onForceLose);

  container.querySelector('[data-dev="copy-replay"]')?.addEventListener('click', async () => {
    const bundle = cb.getEngine().replay.serialize();
    const box = container.querySelector<HTMLTextAreaElement>('.dev-replay-box');
    if (box) {
      box.value = bundle;
      box.classList.remove('hidden');
    }
    try {
      await navigator.clipboard.writeText(bundle);
      cb.onStateMutated('已复制“种子 + 操作回放”排错包到剪贴板');
    } catch {
      cb.onStateMutated('已在下方展开排错包 JSON，请手动全选复制');
    }
  });
}
