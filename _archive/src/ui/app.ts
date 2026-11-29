/**
 * 战斗界面原型（M1）。仅通过引擎公开接口读取状态、发送命令。
 * 布局参考 docs/UI_DESIGN.md。
 */
import { createRng, hashSeed, normalizeMasterSeed, randomMasterSeed } from '../core/rng';
import { content } from '../content';
import { cardConditionGlow, characterConditionGlow, earlyWinBonus, endTurn, playBlockReason, playCard, previewScore, resolvePendingDiscard, resolvePendingMove, resolvePendingRecover } from '../game/combat/engine';
import { combatCardView, deckCardView, fixedScoreOf, pendingScore } from '../game/cards/view';
import { createCardInstanceEl } from './components/card-instance';
import { createStageMemberEl, hideStageMemberTooltip, setStageTooltipSuppressed } from './components/stage-member';
import { runCombatIntro } from './combat-intro';
import { isMuted, playCardSound, playClearSound, playBlockedSound, playSettleStep, playTickSound, playMultiplierSound, setMuted } from './audio';
import { renderOffer, revealPick } from './v2-draft';
import { coverTagsFor, draftMetaForName, qualityForPrice } from '../game/draft/draft-tags';
import { planAutoDraft } from '../game/draft/team';
import type { V2Band, V2RosterEntry } from '../game/v2/roster';
import { demoPresentation, isPresenting, playPresentation, takePresentation } from './presentation';
import { createBattleTop, createScoreStrip } from './views/combat-view';
import { clearHandHover, hoverHandCard, layoutHand } from './hand-layout';
import type { CombatEvent } from '../game/combat/types';
import type { CardInstance, CombatState, ScoreBreakdown } from '../game/combat/types';
import {
  allocateExp,
  availableNodes,
  chooseNode,
  chooseReward,
  claimRelic,
  resolveRelicChoice,
  chooseLv2Card,
  chooseLv3Option,
  createRun,
  currentCombat,
  currentNode,
  expToNextLevel,
  levelForExp,
  settleBattle,
} from '../game/run/run';
import type { MapNode } from '../game/run/map';
import type { RunState } from '../game/run/types';
import {
  chooseEventOption,
  closeEvent,
  currentEvent,
  eventDef,
  optionAvailable,
  resolveEventCard,
  resolveEventCharacter,
  resolveEventRemove,
  startEvent,
} from '../game/run/events';
import {
  cancelRestPick,
  chooseRestAction,
  closeRest,
  resolveRestCard,
  resolveRestCharacter,
  startRest,
  removableCards,
} from '../game/run/rest';
import { beginRemove, buyItem, cancelRemove, closeShop, continueShopping, removeCard, startShop } from '../game/run/shop';
import { buildStartingDeck, summarizeDeck } from '../game/draft/deck';
import { clearRun, loadRun, saveRun, type RunStorage } from '../game/run/save';
import {
  DRAFT_BUDGET,
  DRAFT_SIZE,
  draftCost,
  draftDeck,
  draftCharacters,
  fillDraftWithBand,
  toggleDraftCharacter,
} from '../game/draft/draft';
import type {
  BandDef,
  BandId,
  CardColor,
  CardDef,
  CharacterDef,
  PassiveDef,
  Color,
  EnemyDef,
} from '../game/data/types';

const cardById = new Map(content.cards.map((card) => [card.id, card]));
const charById = new Map(content.characters.map((char) => [char.id, char]));
const enemyById = new Map(content.enemies.map((enemy) => [enemy.id, enemy]));
const bandById = new Map(content.bands.map((band) => [band.id, band]));
const playableBands = content.bands.filter((band) => band.playable !== false);

const KIND_LABEL: Record<string, string> = {
  normal: '普通',
  elite: '精英',
  boss: '首领',
};

const RARITY_LABEL: Record<string, string> = {
  common: '普通',
  uncommon: '罕见',
  rare: '稀有',
  legendary: '传奇',
};

const COLOR_LABEL: Record<string, string> = {
  red: '红',
  yellow: '黄',
  blue: '蓝',
  colorless: '无色',
};

function card(id: string): CardDef {
  const found = cardById.get(id);
  if (!found) throw new Error(`未知卡牌 ${id}`);
  return found;
}

function character(id: string): CharacterDef {
  const found = charById.get(id);
  if (!found) throw new Error(`未知角色 ${id}`);
  return found;
}

function band(id: BandId): BandDef {
  const found = bandById.get(id);
  if (!found) throw new Error(`未知乐队 ${id}`);
  return found;
}

function enemy(id: string): EnemyDef {
  const found = enemyById.get(id);
  if (!found) throw new Error(`未知敌人 ${id}`);
  return found;
}

/** 关键词徽标：保留 / 装备。 */
function keywordBadges(def: CardDef): string {
  const out: string[] = [];
  if (def.retain) out.push('<i class="kw kw-retain">保留</i>');
  if (def.equip) out.push('<i class="kw kw-equip">装备</i>');
  return out.join('');
}

/** 卡面文本：颜色词按对应颜色显示，数值高亮。 */
function upgradedText(def: CardDef): string {
  if (def.color === 'red') return `${def.text}（强化：额外 +3 固定分）`;
  if (def.color === 'blue') return `${def.text}（强化：额外抽 1 张）`;
  return `${def.text}（强化：基础倍率额外 +0.1）`;
}

function formatCardText(text: string): string {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return escaped
    .replace(/([红黄蓝])(?=色|卡|牌|基础|调度|熟练|打磨|积累|练习)/g, '<span class="word-$1">$1</span>')
    .replace(/([+\-×]\d+(?:\.\d+)?|\d+(?:\.\d+)?)/g, '<span class="num">$1</span>');
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

let ruleCardPreview: HTMLElement | null = null;

function hideRuleCardPreview(): void {
  ruleCardPreview?.remove();
  ruleCardPreview = null;
}

function showRuleCardPreview(anchor: HTMLElement, def: CardDef): void {
  hideRuleCardPreview();
  const tip = el('div', 'rule-card-preview');
  const head = el('div', 'rule-card-preview-head');
  head.append(el('strong', '', def.name), el('span', '', `${def.cost} 费 · ${COLOR_LABEL[def.color] ?? def.color}`));
  const body = el('p', '', def.text);
  tip.append(head, body);
  document.body.append(tip);
  ruleCardPreview = tip;
  const rect = anchor.getBoundingClientRect();
  const width = 238;
  const left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.left - width - 14));
  const top = Math.max(12, Math.min(window.innerHeight - 150, rect.top - 8));
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

/** 敌人规则只留主干短句；【卡名】可悬停查看小卡预览。 */
function decorateEnemyRuleText(node: HTMLElement): void {
  const raw = (node.textContent ?? '').replace(/（[^）]{8,}）/g, '').trim();
  const fragment = document.createDocumentFragment();
  for (const part of raw.split(/(【[^】]+】)/g)) {
    if (!part) continue;
    const match = /^【([^】]+)】$/.exec(part);
    const def = match ? content.cards.find((item) => item.name === match[1]) : undefined;
    if (!def) {
      fragment.append(document.createTextNode(part));
      continue;
    }
    const token = el('span', 'rule-card-token', part);
    token.tabIndex = 0;
    token.addEventListener('pointerenter', () => showRuleCardPreview(token, def));
    token.addEventListener('pointerleave', hideRuleCardPreview);
    token.addEventListener('blur', hideRuleCardPreview);
    fragment.append(token);
  }
  node.replaceChildren(fragment);
}

let root: HTMLElement;
let run: RunState | null = null;
let combat: CombatState | null = null;
let selectedUid: string | null = null;
let stageDragChar: string | null = null;
let backstageRects = new Map<string, { rect: DOMRect; cardId: string; badge: string }>();
type ResolutionKind = 'move' | 'discard';
let resolution: { kind: ResolutionKind; chosen: string | null; layer: HTMLElement } | null = null;
let undoSnapshot: CombatState | null = null;
let battleBusy = false;
let targets: string[] = [];
let backstageCostUids: string[] | null = null;
let seed = 6;
let bandId: BandId = 'b1';
let draftSelected: string[] = [];
/** 选人页当前查看的乐队；'all' 显示全部。 */
let bandFilter = 'all';
let toastTimer: number | undefined;

/** 浏览器存档端口；隐私模式下不可用时退化为内存（仅本页有效）。 */
const storage: RunStorage = (() => {
  try {
    const probe = '__probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return {
      getItem: (key) => window.localStorage.getItem(key),
      setItem: (key, value) => window.localStorage.setItem(key, value),
      removeItem: (key) => window.localStorage.removeItem(key),
    };
  } catch {
    const map = new Map<string, string>();
    return {
      getItem: (key) => map.get(key) ?? null,
      setItem: (key, value) => {
        map.set(key, value);
      },
      removeItem: (key) => {
        map.delete(key);
      },
    };
  }
})();

function persist(): void {
  if (!run) return;
  if (run.phase === 'won' || run.phase === 'lost') {
    clearRun(storage);
    return;
  }
  if (run.phase === 'battle') return;
  saveRun(storage, run);
}

function resumeRun(): void {
  const saved = loadRun(storage);
  if (!saved) {
    renderSetup();
    return;
  }
  run = saved;
  combat = saved.combat;
  selectedUid = null;
  targets = [];
  if (saved.phase === 'map') renderMap();
  else if (saved.phase === 'battle') renderBattle();
  else if (saved.phase === 'reward') renderReward();
  else if (saved.phase === 'event') renderEvent();
  else if (saved.phase === 'rest') renderRest();
  else if (saved.phase === 'shop') renderShop();
  else if (saved.phase === 'levelup') renderLevelUp();
  else renderResult();
}

export function mountApp(container: HTMLElement): void {
  root = container;
  document.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    const overlay = document.querySelector('.overlay');
    if (event.key === 'Escape' && overlay) {
      if (overlay.classList.contains('play-resolution')) return;
      overlay.remove();
      return;
    }
    if (!combat || combat.phase !== 'player' || overlay || event.repeat) return;
    if (event.key === 'Enter') {
      if (selectedUid) {
        event.preventDefault();
        playSelected();
      }
      return;
    }
    if (event.key === ' ') {
      event.preventDefault();
      handleEndTurn();
      return;
    }
    const index = Number(event.key);
    if (Number.isInteger(index) && index >= 1 && index <= 9) {
      const picked = combat.hand[index - 1];
      if (picked) {
        event.preventDefault();
        onHandClick(picked.uid);
      }
    }
  });
  renderMenu();
  const scene = new URLSearchParams(window.location.search).get('scene');
  if (scene === 'levelup') {
    run = createRun({ seed: 6, bandId: 'b5', characterIds: fillDraftWithBand('b5') });
    run.phase = 'levelup';
    run.pendingLevel = { characterId: 'b5-a', level: 2 };
    run.lv2Offer = (content.characters.find((char) => char.id === 'b5-a')?.lv2Cards ?? []).slice(0, 3);
    run.levelupFrom = 'map';
    renderLevelUp();
  }
  if (scene === 'hand10') {
    run = createRun({ seed: 1, bandId: 'b1' });
    const first = availableNodes(run)[0];
    if (!first) return;
    chooseNode(run, first.id);
    const state = currentCombat(run);
    while (state && state.hand.length < 10 && state.drawPile.length > 0) {
      state.hand.push(state.drawPile.pop()!);
    }
    combat = state;
    renderBattle();
  }
  if (scene === 'glow') {
    run = createRun({ seed: 6, bandId: 'b5', characterIds: fillDraftWithBand('b5') });
    for (const id of run.characterIds) run.levels[id] = 1;
    const first = availableNodes(run)[0];
    if (!first) return;
    chooseNode(run, first.id);
    const state = currentCombat(run);
    if (state) {
      state.hand = [
        { uid: 'g0', cardId: 'card-v3-taki-drum' },
        { uid: 'g1', cardId: 'card-v3-anon-first' },
        { uid: 'g2', cardId: 'card-v3-taki-paper' },
        { uid: 'g3', cardId: 'card-basic-play' },
        { uid: 'g4', cardId: 'card-basic-schedule' },
      ];
      state.stats.cardsPlayed = 2;
    }
    combat = state;
    renderBattle();
  }
  if (scene === 'backstage-cost') {
    run = createRun({ seed: 6, bandId: 'b5', characterIds: fillDraftWithBand('b5') });
    const first = availableNodes(run)[0];
    if (!first) return;
    chooseNode(run, first.id);
    const state = currentCombat(run);
    if (state) {
      state.backstage = [
        { uid: 'bg0', cardId: 'card-basic-play' },
        { uid: 'bg1', cardId: 'card-basic-play' },
        { uid: 'bg2', cardId: 'card-basic-play' },
      ];
      state.hand = [
        { uid: 'c0', cardId: 'card-v3-tomori-poem' },
        { uid: 'c1', cardId: 'card-basic-play' },
        { uid: 'c2', cardId: 'card-basic-play' },
      ];
    }
    combat = state;
    renderBattle();
  }
  if (scene === 'morale') {
    run = createRun({ seed: 6, bandId: 'b5', characterIds: fillDraftWithBand('b5') });
    const first = availableNodes(run)[0];
    if (!first) return;
    chooseNode(run, first.id);
    const state = currentCombat(run);
    if (state) {
      state.morale = 3;
      state.backstage = [{ uid: 'morale-demo', cardId: 'card-status-morale', layers: 3 }];
      state.hand = [
        { uid: 'm0', cardId: 'card-basic-play' },
        { uid: 'm1', cardId: 'card-v3-taki-drum' },
      ];
    }
    combat = state;
    renderBattle();
  }
  if (scene?.startsWith('presentation')) {
    root.innerHTML = '';
    const note = el('div', 'scene-note', '演出层预览');
    note.style.cssText = 'position:fixed;left:24px;top:20px;color:#d7ab4d;font-size:13px;';
    root.append(note);
    demoPresentation(scene === 'presentation-enemy' ? 'enemy' : scene === 'presentation-passive' ? 'passive' : 'card');
    return;
  }
  if (scene === 'boss-factor') {
    run = createRun({ seed: 6, bandId: 'b5', characterIds: fillDraftWithBand('b5') });
    const first = availableNodes(run)[0];
    if (!first) return;
    const target = run.map.flat().find((node) => node.id === first.id);
    if (target) target.enemyId = new URLSearchParams(location.search).get('enemy') ?? 'enemy-cat';
    chooseNode(run, first.id);
    const state = currentCombat(run);
    if (state) {
      state.hand = Array.from({ length: 6 }, (_, index) => ({ uid: `bf${index}`, cardId: 'card-basic-play' }));
      if (state.enemyId === 'enemy-dingzhen') state.hand[0]!.locked = true;
      combat = state;
      renderBattle();
      return;
    }
  }
  if (scene === 'boost') {
    run = createRun({ seed: 6, bandId: 'b5', characterIds: fillDraftWithBand('b5') });
    const first = availableNodes(run)[0];
    if (!first) return;
    chooseNode(run, first.id);
    const state = currentCombat(run);
    if (state) {
      state.hand = [{ uid: 'boost', cardId: 'card-basic-boost' }, { uid: 'b1', cardId: 'card-basic-play' }];
      state.backstage = [{ uid: 'b0', cardId: 'card-basic-play' }];
    }
    combat = state;
    renderBattle();
  }
  if (scene === 'foresee') {
    run = createRun({ seed: 6, bandId: 'b5', characterIds: fillDraftWithBand('b5') });
    const first = availableNodes(run)[0];
    if (!first) return;
    chooseNode(run, first.id);
    const state = currentCombat(run);
    if (state) {
      state.hand = [
        { uid: 'f0', cardId: 'card-v3-rana-search' },
        { uid: 'f1', cardId: 'card-basic-play' },
      ];
      state.drawPile = [
        { uid: 'f2', cardId: 'card-basic-play' },
        { uid: 'f3', cardId: 'card-basic-schedule' },
        { uid: 'f4', cardId: 'card-basic-play' },
      ];
    }
    combat = state;
    renderBattle();
  }
  if (scene === 'hand3') {
    run = createRun({ seed: 1, bandId: 'b1' });
    const first = availableNodes(run)[0];
    if (!first) return;
    chooseNode(run, first.id);
    const state = currentCombat(run);
    if (state) state.hand.splice(3);
    combat = state;
    renderBattle();
  }
  if (scene === 'backstage') {
    run = createRun({ seed: 1, bandId: 'b1' });
    const first = availableNodes(run)[0];
    if (!first) return;
    chooseNode(run, first.id);
    const state = currentCombat(run);
    let debugIndex = 0;
    while (state && state.backstage.length < 6) {
      const card = state.drawPile.pop() ?? state.hand.pop() ?? {
        uid: `debug-backstage-${debugIndex}`,
        cardId: 'card-basic-play',
      };
      debugIndex += 1;
      state.backstage.push(card);
    }
    const dotDemo = state.backstage[0];
    if (dotDemo) {
      dotDemo.cardId = 'card-v3-amp';
      state.onceFlags[`equip:${dotDemo.uid}`] = true;
    }
    combat = state;
    renderBattle();
  }
  if (scene === 'burst') {
    run = createRun({ seed: 1, bandId: 'b5', characterIds: fillDraftWithBand('b5') });
    const first = availableNodes(run)[0];
    if (!first) return;
    chooseNode(run, first.id);
    combat = currentCombat(run);
    renderBattle();
    triggerBurst();
    window.setTimeout(() => markCleared(), 650);
  }
  if (scene === 'backstage-status') {
    run = createRun({ seed: 1, bandId: 'b1' });
    const first = availableNodes(run)[0];
    if (!first) return;
    chooseNode(run, first.id);
    const state = currentCombat(run);
    if (state) {
      state.backstage = [
        { uid: 'demo-status', cardId: 'card-status-morale', layers: 3 },
        ...Array.from({ length: 5 }, (_, index) => ({ uid: `demo-normal-${index}`, cardId: 'card-basic-play' })),
      ];
      state.morale = 3;
    }
    combat = state;
    renderBattle();
  }
  if (scene === 'recover') {
    run = createRun({ seed: 1, bandId: 'b1' });
    const first = availableNodes(run)[0];
    if (!first) return;
    chooseNode(run, first.id);
    const state = currentCombat(run);
    while (state && state.discard.length < 3 && state.drawPile.length > 0) {
      state.discard.push(state.drawPile.pop()!);
    }
    if (state) state.pendingRecover = 1;
    combat = state;
    renderBattle();
    if (state) openRecoverChooser(state);
  }
  if (scene === 'remove') {
    run = createRun({ seed: 1, bandId: 'b1' });
    run.phase = 'event';
    run.layer = 3;
    run.event = {
      defId: 'event-secondhand-gear',
      stage: 'pickRemove',
      optionId: 'remove',
      cardChoices: [],
      message: '',
      goldDelta: 0,
    };
    renderEvent();
  }
  if (scene === 'shop') {
    run = createRun({ seed: 6, bandId: 'b1' });
    run.gold = 200;
    run.layer = 4;
    startShop(run);
    renderShop();
  }
  if (scene === 'reward') {
    run = createRun({ seed: 6, bandId: 'b1' });
    run.phase = 'reward';
    run.layer = 0;
    run.gold = 35;
    run.lastGold = 35;
    run.lastExp = 2;
    run.expPool = 2;
    run.pendingRelic = content.relics[0]?.id ?? null;
    run.lastRelic = run.pendingRelic;
    run.relicResolved = false;
    run.rewardOptions = content.cards
      .filter((card) => card.rewardPool === 'common')
      .slice(0, 3)
      .map((card) => card.id);
    persist();
    renderReward();
  }
  if (scene === 'rest') {
    run = createRun({ seed: 6, bandId: 'b1' });
    startRest(run, { id: 'rest', layer: 3, column: 0, kind: 'rest', enemyId: '', next: [] });
    renderRest();
  }

  if (scene === 'event') {
    run = createRun({ seed: 6, bandId: 'b1' });
    run.gold = 60;
    run.phase = 'event';
    startEvent(run, {
      id: 'event',
      layer: 1,
      column: 0,
      kind: 'event',
      enemyId: '',
      eventId: 'event-street-encore',
      next: [],
    });
    renderEvent();
  }
}

/** ---- 主菜单 ---- */

/** 全局遗物条：主要场景右上角的简要展示。 */
function relicStrip(state: RunState): HTMLElement {
  const strip = el('div', 'relic-strip');
  if (state.relics.length === 0) {
    strip.innerHTML = '<span class="relic-empty">本局尚无遗物</span>';
    return strip;
  }
  for (const id of state.relics) {
    const relic = content.relics.find((entry) => entry.id === id);
    const chip = el('span', 'relic-chip');
    chip.textContent = relic?.name ?? id;
    chip.title = relic ? `${relic.name}：${relic.text}` : id;
    strip.append(chip);
  }
  return strip;
}

function renderMenu(): void {
  root.innerHTML = '';
  const wrap = el('main', 'menu-screen');
  const hasSave = Boolean(loadRun(storage));
  wrap.innerHTML = `
    <p class="eyebrow">ROGUELIKE DECKBUILDER</p>
    <h1>15块组乐队</h1>
    <p class="menu-sub">用十五块钱组一支五人乐队，在限定回合内演到目标分。</p>
    <div class="menu-actions">
      <button type="button" class="primary" data-action="v3">开始演出（V3）</button>
      <button type="button" class="secondary" data-action="start">旧版 M2</button>
      <button type="button" class="secondary" data-action="continue" ${hasSave ? '' : 'disabled'}>继续游戏</button>
      <button type="button" class="secondary" data-action="settings">设置</button>
    </div>
  `;
  wrap.querySelector<HTMLButtonElement>('[data-action="start"]')?.addEventListener('click', () => renderSetup());
  wrap.querySelector<HTMLButtonElement>('[data-action="v3"]')?.addEventListener('click', () => renderV3Setup());
  wrap.querySelector<HTMLButtonElement>('[data-action="v2"]')?.addEventListener('click', () => {
    window.location.href = '?v2=run&seed=1';
  });
  wrap.querySelector<HTMLButtonElement>('[data-action="continue"]')?.addEventListener('click', () => {
    if (!hasSave) {
      toast('没有可继续的存档');
      return;
    }
    resumeRun();
  });
  wrap.querySelector<HTMLButtonElement>('[data-action="settings"]')?.addEventListener('click', () => renderSettings(false));
  root.append(wrap);
}

/** ---- 设置 ---- */

type AnimSpeed = 'normal' | 'fast' | 'turbo';

const ANIM_SPEED_LABEL: Record<AnimSpeed, string> = {
  normal: '正常',
  fast: '快速',
  turbo: '极速',
};

function readAnimSpeed(): AnimSpeed {
  const saved = window.localStorage.getItem('fifteen-yuan-band.anim');
  return saved === 'fast' || saved === 'turbo' ? saved : 'normal';
}

let animSpeed: AnimSpeed = readAnimSpeed();

function renderSettings(fromRun: boolean, fromBattle = false): void {
  root.innerHTML = '';
  const wrap = el('main', 'menu-screen settings-screen');
  wrap.innerHTML = `
    <p class="eyebrow">设置</p>
    <h1>演出偏好</h1>
    <div class="settings-list">
      <div class="settings-row">
        <div><strong>动画速度</strong><p>影响得分滚动与结算逐条反馈的速度；暂不影响规则。</p></div>
        <div class="segmented">${(['normal', 'fast', 'turbo'] as AnimSpeed[])
          .map(
            (speed) =>
              `<button type="button" data-speed="${speed}" class="${speed === animSpeed ? 'active' : ''}">${ANIM_SPEED_LABEL[speed]}</button>`,
          )
          .join('')}</div>
      </div>
      <div class="settings-row">
        <div><strong>音效</strong><p>出牌、结算与清场提示音。关闭后不会影响游戏规则。</p></div>
        <button type="button" class="secondary" data-action="audio">${isMuted() ? '已静音' : '开启'}</button>
      </div>
      <div class="settings-row">
        <div><strong>本局存档</strong><p>${fromRun ? '当前进度已自动保存。清除后无法恢复。' : '没有进行中的演出时无需清除。'}</p></div>
        <button type="button" class="secondary" data-action="clear">清除存档</button>
      </div>
    </div>
    <div class="menu-actions">
      <button type="button" class="primary" data-action="back">返回</button>
    </div>
  `;
  for (const button of wrap.querySelectorAll<HTMLButtonElement>('[data-speed]')) {
    button.addEventListener('click', () => {
      animSpeed = button.dataset.speed as AnimSpeed;
      window.localStorage.setItem('fifteen-yuan-band.anim', animSpeed);
      renderSettings(fromRun);
    });
  }
  wrap.querySelector<HTMLButtonElement>('[data-action="audio"]')?.addEventListener('click', () => {
    setMuted(!isMuted());
    renderSettings(fromRun, fromBattle);
  });
  wrap.querySelector<HTMLButtonElement>('[data-action="clear"]')?.addEventListener('click', () => {
    clearRun(storage);
    toast('存档已清除');
    renderSettings(fromRun, fromBattle);
  });
  wrap.querySelector<HTMLButtonElement>('[data-action="back"]')?.addEventListener('click', () => {
    if (fromBattle && combat) renderBattle();
    else if (fromRun && run) renderMap();
    else renderMenu();
  });
  root.append(wrap);
}

/** ---- 开始界面 ---- */

/** V3 五轮盲选：每轮展示 5 名暗牌，点击一人即锁定并进入下一轮。 */
function draftDimensionFor(char: CharacterDef): V2RosterEntry['color'] {
  const roleName = char.displayName === '琴吹紬' ? '琴吹䌷' : char.displayName;
  const meta = draftMetaForName(roleName);
  if (meta) return meta.dimension;
  return char.attrs.red >= char.attrs.yellow && char.attrs.red >= char.attrs.blue
    ? 'red'
    : char.attrs.yellow >= char.attrs.blue
      ? 'yellow'
      : 'blue';
}

function v3RevealEntry(char: CharacterDef, masterSeed: string): V2RosterEntry {
  const bandMap: Partial<Record<BandId, V2Band>> = {
    b5: 'mygo',
    b6: 'bocchi',
    b7: 'gbc',
    b8: 'keion',
  };
  const roleName = char.displayName === '琴吹紬' ? '琴吹䌷' : char.displayName;
  const meta = draftMetaForName(roleName);
  const color = draftDimensionFor(char);
  return {
    id: char.id,
    band: bandMap[char.bandId] ?? 'mygo',
    name: char.displayName,
    price: char.price,
    color,
    keywords: [],
    roleText: undefined,
    baseScore: char.baseScore,
    passiveText: char.passive.text,
    quality: qualityForPrice(char.price),
    coverTags: meta ? coverTagsFor(roleName, meta.tags, masterSeed) : undefined,
    hideColor: true,
  };
}

function renderV3Setup(): void {
  let order: string[] = [];
  let round = 0;
  let busy = false;
  let justAdded = -1;
  let masterSeed = randomMasterSeed();
  let draftSeed = hashSeed(masterSeed);
  const all = content.characters.filter((char) => ['b5', 'b6', 'b7', 'b8'].includes(char.bandId));
  let offers: typeof all = [];
  const spent = (): number =>
    order.reduce((sum, id) => sum + (all.find((char) => char.id === id)?.price ?? 0), 0);

  const generate = (): void => {
    const picked = new Set(order);
    const slotsLeft = 5 - order.length;
    const budget = 15 - spent();
    const limit = budget - (slotsLeft - 1);
    const pool = all.filter((char) => !picked.has(char.id) && char.price <= limit);
    const rng = createRng(draftSeed + round * 131);
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng.next() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
    }
    offers = shuffled.slice(0, 5);
  };

  const draw = (): void => {
    root.innerHTML = '';
    const screen = el('main', 'v2-draft v3-draft');
    const budget = 15 - spent();
    const arrivedSlot = justAdded;
    justAdded = -1;
    const head = el('header', 'v2-draft-header');
    head.innerHTML = `<p class="v2-eyebrow">V3 · 五轮盲选</p>
      <h1>${order.length >= 5 ? '五轮完成' : `第 ${order.length + 1} / 5 轮`}</h1>
      <p class="v2-draft-meta">每轮 5 张暗牌，只公开价格与 2 个线索标签。点击一张即锁定本轮成员；五人按点击顺序站 1–5 号位。余钱按 1 元 = 25 金币带入本局。</p>
      <div class="v3-budget"><span>预算 15</span><span>已用 ${spent()}</span><span>余钱 ${budget} → ${budget * 25} 金币</span><span>已选 ${order.length}/5</span></div>`;
    screen.append(head);

    const seedRow = el('div', 'v3-seed-row');
    seedRow.append(el('span', '', '种子'));
    const seedInput = el('input', 'v3-seed-input') as HTMLInputElement;
    seedInput.value = masterSeed;
    seedInput.maxLength = 8;
    seedInput.spellcheck = false;
    seedInput.setAttribute('aria-label', '主种子');
    const reroll = el('button', 'secondary small', '随机') as HTMLButtonElement;
    reroll.type = 'button';
    const applySeed = (value: string): void => {
      const normalized = normalizeMasterSeed(value);
      if (!normalized) {
        toast('种子需为 6–8 位，只含 2–9 与 A–Z（不含 0/O/1/I/L）');
        seedInput.value = masterSeed;
        return;
      }
      masterSeed = normalized;
      seedInput.value = normalized;
      draftSeed = hashSeed(normalized);
      order = [];
      round = 0;
      justAdded = -1;
      generate();
      draw();
    };
    seedInput.addEventListener('change', () => applySeed(seedInput.value));
    seedInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') applySeed(seedInput.value);
    });
    reroll.addEventListener('click', () => applySeed(randomMasterSeed()));
    seedRow.append(seedInput, reroll);
    screen.append(seedRow);

    if (order.length < 5) {
      const section = el('section', 'v2-draft-section');
      section.append(el('h2', '', '本轮候选'));
      const grid = el('div', 'v2-offer-grid');
      for (const char of offers) {
        const entry = v3RevealEntry(char, masterSeed);
        const card = renderOffer(entry, true, (_id, source) => {
          if (busy || order.length >= 5) return;
          busy = true;
          const slotIndex = order.length;
          const commit = () => {
            order = [...order, char.id];
            round += 1;
            justAdded = slotIndex;
            busy = false;
            if (order.length < 5) generate();
            draw();
          };
          revealPick(source, entry, slotIndex, commit, '.v2-selected-slot');
        });
        grid.append(card);
      }
      section.append(grid);
      screen.append(section);
    } else {
      const done = el('section', 'v2-draft-section');
      done.append(el('p', 'v2-draft-note', '五轮盲选完成。'));
      screen.append(done);
    }

    const selectedSection = el('section', 'v2-draft-section');
    selectedSection.append(el('h2', '', `已选 ${order.length} / 5`));
    const selectedRow = el('div', 'v2-selected-row');
    for (let i = 0; i < 5; i += 1) {
      const char = all.find((item) => item.id === order[i]);
      if (char) {
        const entry = v3RevealEntry(char, masterSeed);
        const card = el('article', `v2-selected is-quality-${entry.quality}${arrivedSlot === i ? ' is-arrived' : ''}`);
        card.dataset.slot = String(i);
        card.innerHTML = `<strong>${char.displayName}</strong>
          <span>${char.price} 元</span>
          <p class="v2-selected-tags">${(entry.coverTags ?? []).join(' / ')}</p>`;
        selectedRow.append(card);
      } else {
        const slot = el('article', 'v2-selected-slot');
        slot.dataset.slot = String(i);
        slot.append(el('span', '', `空位 ${i + 1}`));
        selectedRow.append(slot);
      }
    }
    selectedSection.append(selectedRow);
    screen.append(selectedSection);

    const actions = el('div', 'v3-setup-actions');
    const back = el('button', 'secondary', '返回主菜单') as HTMLButtonElement;
    back.type = 'button';
    back.addEventListener('click', renderMenu);
    const reset = el('button', 'secondary', '重新盲选') as HTMLButtonElement;
    reset.type = 'button';
    reset.addEventListener('click', () => {
      order = [];
      round = 0;
      masterSeed = randomMasterSeed();
      draftSeed = hashSeed(masterSeed);
      generate();
      draw();
    });
    const auto = el('button', 'secondary', '一键配队') as HTMLButtonElement;
    auto.type = 'button';
    auto.disabled = order.length >= 5;
    auto.addEventListener('click', () => {
      const plan = planAutoDraft(
        order,
        all.map((char) => ({ id: char.id, price: char.price, dimension: draftDimensionFor(char) })),
      );
      if (!plan) {
        toast('无法在 15 元内补出覆盖红黄蓝的 5 人队伍');
        return;
      }
      order = plan;
      round = plan.length;
      justAdded = -1;
      draw();
    });
    const start = el('button', 'primary', order.length === 5 ? '开始演出' : `还需选择 ${5 - order.length} 人`) as HTMLButtonElement;
    start.type = 'button';
    start.disabled = order.length !== 5;
    start.addEventListener('click', () => {
      if (order.length !== 5) return;
      const gold = (15 - spent()) * 25;
      const leader = all.find((char) => char.id === order[0]);
      run = createRun({ seed: hashSeed(masterSeed), masterSeed, bandId: leader?.bandId ?? 'b5', characterIds: order });
      run.gold = gold;
      persist();
      renderV3Prelude();
    });
    actions.append(back, reset, auto, start);
    screen.append(actions);
    root.append(screen);
  };

  generate();
  draw();
}

/** 开局 1 点排练点：先给玩家一次分配机会，也可保留。 */
function renderV3Prelude(): void {
  if (!run) return renderMenu();
  root.innerHTML = '';
  const screen = el('main', 'v3-prelude');
  const head = el('header', 'v3-setup-head');
  head.innerHTML = `<p class="eyebrow">开演前 · 排练</p>
    <h1>先练哪一项？</h1>
    <p class="menu-sub">开局有 1 点排练点。给任一成员可解锁其 LV1 被动与两张入队卡；首战目标较高，建议先训练一人，也可以保留到战后。</p>
    <div class="v3-budget"><span>剩余排练点 ${run.expPool}</span></div>`;
  screen.append(head);

  const list = el('div', 'v3-prelude-list');
  for (const charId of run.characterIds) {
    const char = content.characters.find((item) => item.id === charId);
    if (!char) continue;
    const exp = run.charExp[charId] ?? 0;
    const level = levelForExp(exp);
    const row = el('div', 'v3-prelude-row');
    row.innerHTML = `<div><strong>${char.displayName}</strong><span>Lv.${level} · ${exp}/${expToNextLevel(level)}</span>
      <p>${char.passive.text}</p></div>`;
    const plus = el('button', 'primary', '训练 +1') as HTMLButtonElement;
    plus.type = 'button';
    plus.disabled = run.expPool <= 0;
    plus.addEventListener('click', () => {
      if (!run) return;
      const result = allocateExp(run, charId, 1);
      if (!result.ok) return toast(result.error ?? '无法分配');
      const levelAfter = levelForExp(run.charExp[charId] ?? 0);
      if (levelAfter > level) toast(`${char.displayName} 升到 Lv.${levelAfter}`);
      persist();
      renderV3Prelude();
    });
    row.append(plus);
    list.append(row);
  }
  screen.append(list);

  const go = el('button', 'primary', '进入路线图') as HTMLButtonElement;
  go.type = 'button';
  go.addEventListener('click', () => {
    if (run && run.expPool > 0) {
      const ok = window.confirm('还有排练点未分配。首战目标较高，保留点数会明显更难，确定直接出发？');
      if (!ok) return;
    }
    persist();
    renderMap();
  });
  screen.append(go);
  root.append(screen);
}

function renderSetup(): void {
  root.innerHTML = '';
  const wrap = el('main', 'setup');

  const header = el('header', 'setup-head');
  header.append(
    el('p', 'eyebrow', 'ROGUELIKE DECKBUILDER · 原型 M1'),
    el('h1', 'setup-title', '15块组乐队'),
    el('p', 'setup-sub', '用十五块钱组一支五人乐队，在限定回合内演到目标分。'),
  );

  const controls = el('section', 'setup-controls');
  const saved = loadRun(storage);
  if (saved) {
    const banner = el('div', 'save-banner');
    const label = el(
      'span',
      '',
      `有未完成的演出：第 ${saved.layer + 1} / ${saved.map.length} 层 · 种子 ${saved.seed}`,
    );
    const cont = el('button', 'primary', '继续演出') as HTMLButtonElement;
    cont.type = 'button';
    cont.addEventListener('click', resumeRun);
    const drop = el('button', 'secondary', '放弃存档') as HTMLButtonElement;
    drop.type = 'button';
    drop.addEventListener('click', () => {
      clearRun(storage);
      renderSetup();
    });
    banner.append(label, cont, drop);
    controls.append(banner);
  }
  const seedLabel = el('label', 'field', '种子');
  const seedInput = el('input', 'seed-input') as HTMLInputElement;
  seedInput.type = 'number';
  seedInput.value = String(seed);
  seedInput.addEventListener('change', () => {
    seed = Number(seedInput.value) || 0;
  });
  const rollSeed = el('button', 'secondary small', '随机') as HTMLButtonElement;
  rollSeed.type = 'button';
  rollSeed.addEventListener('click', () => {
    const buffer = new Uint32Array(1);
    crypto.getRandomValues(buffer);
    seed = 1 + ((buffer[0] ?? 0) % 999999);
    seedInput.value = String(seed);
  });
  seedLabel.append(seedInput, rollSeed);

  const cost = draftCost(draftSelected);
  const deck = draftDeck(draftSelected);
  const summary = summarizeDeck(deck, content.cards);
  const bandLabel = el(
    'div',
    'field field-wide draft-summary',
    `组建乐队：${draftSelected.length} / ${DRAFT_SIZE} 人 · ${cost} / ${DRAFT_BUDGET} 块 · 卡组 ${summary.total} 张（红${summary.byColor.red} 黄${summary.byColor.yellow} 蓝${summary.byColor.blue}）`,
  );

  const filters = el('div', 'band-filters');
  const allBtn = el('button', `band-filter${bandFilter === 'all' ? ' active' : ''}`, `全部 ${playableBands.reduce((n, b) => n + b.characterIds.length, 0)}`) as HTMLButtonElement;
  allBtn.type = 'button';
  allBtn.addEventListener('click', () => {
    bandFilter = 'all';
    renderSetup();
  });
  filters.append(allBtn);
  for (const b of playableBands) {
    const btn = el('button', `band-filter${bandFilter === b.id ? ' active' : ''}`, `${b.name} ${b.characterIds.length}`) as HTMLButtonElement;
    btn.type = 'button';
    btn.addEventListener('click', () => {
      bandFilter = b.id;
      renderSetup();
    });
    filters.append(btn);
  }

  const quick = el('div', 'team-quick');
  for (const b of playableBands) {
    const btn = el('button', 'secondary small', `整队：${b.name}`) as HTMLButtonElement;
    btn.type = 'button';
    const bandIds = content.characters.filter((c) => c.bandId === b.id).map((c) => c.id);
    if (bandIds.length === draftSelected.length && bandIds.every((id) => draftSelected.includes(id))) {
      btn.classList.add('active');
    }
    btn.addEventListener('click', () => {
      draftSelected = fillDraftWithBand(b.id);
      bandId = b.id;
      renderSetup();
    });
    quick.append(btn);
  }
  const clear = el('button', 'secondary small', '清空') as HTMLButtonElement;
  clear.type = 'button';
  clear.addEventListener('click', () => {
    draftSelected = [];
    renderSetup();
  });
  quick.append(clear);

  const grid = el('div', 'char-grid');
  for (const b of playableBands) {
    if (bandFilter !== 'all' && bandFilter !== b.id) continue;
    const group = el('div', 'char-group');
    group.append(el('h3', 'char-group-title', b.name));
    for (const id of b.characterIds) {
      const c = character(id);
      const chosen = draftSelected.includes(id);
      const button = el('button', `char-pick${chosen ? ' active' : ''}`) as HTMLButtonElement;
      button.type = 'button';
      button.dataset.char = id;
      button.innerHTML = `
        <span class="pick-top"><b>${c.letter}</b><span>${c.price} 块</span></span>
        <span class="pick-name">${c.displayName}</span>
        <span class="pick-meta">基础 ${c.baseScore} · 红${c.attrs.red} 黄${c.attrs.yellow} 蓝${c.attrs.blue}</span>
        <span class="pick-passive">${c.passive.text}</span>
      `;
      button.addEventListener('click', () => {
        const result = toggleDraftCharacter(draftSelected, id);
        if (!result.ok) {
          toast(result.error ?? '无法选择');
          return;
        }
        draftSelected = result.selected;
        renderSetup();
      });
      group.append(button);
    }
    grid.append(group);
  }
  bandLabel.append(filters, quick, grid);

  const pathLabel = el('div', 'field field-wide', '第一幕 · 路线图（原型）');
  const pathText = el('p', 'setup-note');
  pathText.textContent = '7 层路线：普通战、精英战与最终 Boss；精英/Boss 掉落遗物，层间可分配经验。';
  pathLabel.append(pathText);

  const start = el(
    'button',
    'primary big',
    draftSelected.length === DRAFT_SIZE ? '开始第一幕' : `还需选择 ${DRAFT_SIZE - draftSelected.length} 人`,
  ) as HTMLButtonElement;
  start.type = 'button';
  start.disabled = draftSelected.length !== DRAFT_SIZE;
  bandLabel.insertBefore(start, null);
  start.addEventListener('click', () => {
    if (draftSelected.length !== DRAFT_SIZE) return;
    const chars = draftCharacters(draftSelected);
    bandId = chars[0]?.bandId ?? 'b1';
    run = createRun({ seed, bandId, characterIds: [...draftSelected] });
    combat = null;
    selectedUid = null;
    targets = [];
    persist();
    renderMap();
  });

  controls.append(seedLabel, pathLabel, bandLabel);
  wrap.append(header, controls);
  root.append(wrap);
}

/** ---- 战前预览 ---- */

function startNode(run: RunState, nodeId: string): void {
  const result = chooseNode(run, nodeId);
  if (!result.ok) {
    toast(result.error ?? '无法进入该节点');
    return;
  }
  combat = currentCombat(run);
  selectedUid = null;
  targets = [];
  // 战前静态快照：战斗中不再落盘，刷新后从第 1 回合重开。
  saveRun(storage, run);
  renderBattle();
}

function openNodeModal(run: RunState, node: MapNode): void {
  const e = enemy(node.enemyId);
  const overlay = el('div', 'overlay');
  const panel = el('div', 'deck-panel node-panel');

  const close = el('button', 'secondary small', '取消') as HTMLButtonElement;
  close.type = 'button';
  close.addEventListener('click', () => overlay.remove());

  const head = el('div', 'deck-head');
  head.innerHTML = `
    <div>
      <p class="eyebrow">第 ${node.layer + 1} 层 · ${NODE_LABEL[node.kind]}</p>
      <h2>${e.name}</h2>
    </div>
  `;
  head.append(close);

  const meta = el('p', 'node-meta');
  meta.innerHTML = `目标分 <strong>${e.targetScore}</strong> · ${e.turnLimit} 回合 · 基础金币 <strong>${e.rewardGold}</strong> · 经验 <strong>${node.kind === 'normal' ? 1 : 2}</strong>`;

  const text = el('p', 'node-text', e.text);

  const actions = el('div', 'map-actions');
  const go = el('button', 'primary', '开始战斗') as HTMLButtonElement;
  go.type = 'button';
  go.addEventListener('click', () => {
    overlay.remove();
    startNode(run, node.id);
  });
  actions.append(go);

  panel.append(head, meta, text, actions);
  overlay.append(panel);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) overlay.remove();
  });
  document.body.append(overlay);
}

/** ---- 第一幕路线图 ---- */

const NODE_LABEL: Record<MapNode['kind'], string> = {
  normal: '普通战',
  elite: '精英战',
  boss: 'Boss',
  event: '事件',
  chest: '问号箱',
  rest: '休整',
  shop: '商店',
};

const MAP_TOPS: Record<number, number[]> = { 1: [48], 2: [28, 70], 3: [20, 48, 76] };

const NODE_ICON: Record<MapNode['kind'], string> = {
  normal: '♪',
  elite: '☠',
  boss: '✦',
  event: '?',
  chest: '▣',
  rest: '⚒',
  shop: '◈',
};

const NODE_HINT: Record<MapNode['kind'], string> = {
  normal: '低风险演出练习，完成后获得金币与选牌。',
  elite: '高风险对邦，掉落排练点与稀有遗物。',
  boss: '本幕终极舞台，通关后进入下一幕。',
  event: '未知奇遇，可能改变卡组或资源。',
  chest: '问号箱：小箱、上锁箱或宝箱怪。',
  rest: '排练室或休息区，恢复与整备。',
  shop: '乐器行，购买卡牌、遗物或删牌服务。',
};

let mapSelectedId: string | null = null;

function renderMap(host: HTMLElement = root, readOnly = false): void {
  if (!run) {
    if (!readOnly) renderSetup();
    return;
  }
  host.innerHTML = '';
  if (!readOnly) window.scrollTo(0, 0);
  const state = run;
  const wrap = el('main', 'map-screen');

  let top: HTMLElement | null = null;
  if (!readOnly) {
    top = el('header', 'map-top');
    top.innerHTML = `
      <div class="map-title">
        <span class="eyebrow">ACT I: TOKYO UNDERGROUND</span>
        <h1>第一幕 <em>关卡进度</em></h1>
      </div>
      <div class="map-stats">
        <span>推进 <strong>${Math.max(0, state.layer + 1)} / ${state.map.length}</strong></span>
        <span class="gold">金币 <strong>${state.gold}</strong></span>
      </div>
      <div class="map-header-actions">
        <button type="button" class="secondary" data-action="menu">主菜单</button>
        <button type="button" class="secondary" data-action="settings">设置</button>
      </div>
    `;
    top.querySelector('.map-header-actions')?.prepend(relicStrip(state));
    top.querySelector<HTMLButtonElement>('[data-action="menu"]')?.addEventListener('click', () => renderMenu());
    top.querySelector<HTMLButtonElement>('[data-action="settings"]')?.addEventListener('click', () => renderSettings(true));
  }

  const board = el('section', 'map-board');
  const canvas = el('div', 'map-canvas');
  const columns = el('div', 'map-columns');
  columns.style.gridTemplateColumns = `repeat(${state.map.length}, minmax(0, 1fr))`;
  const available = readOnly ? new Set<string>() : new Set(availableNodes(state).map((node) => node.id));
  const visited = new Set(state.visitedPath ?? []);
  if (!readOnly && mapSelectedId && !available.has(mapSelectedId)) mapSelectedId = null;

  const choose = (nodeId: string) => {
    if (readOnly) return;
    const result = chooseNode(state, nodeId);
    if (!result.ok) {
      toast(result.error ?? '无法前往');
      return;
    }
    mapSelectedId = null;
    if (state.phase === 'battle') {
      combat = currentCombat(state);
      // 战前静态快照：战斗中不写档，刷新后从第 1 回合重开。
      saveRun(storage, state);
      renderBattle();
      return;
    }
    persist();
    if (state.phase === 'event') renderEvent();
    else if (state.phase === 'rest') renderRest();
    else if (state.phase === 'shop') renderShop();
    else renderMap();
  };

  state.map.forEach((layer, layerIndex) => {
    const column = el('div', 'map-col');
    column.dataset.layer = String(layerIndex);
    const tops = MAP_TOPS[layer.length] ?? [48];
    layer.forEach((node, index) => {
      const selectable = available.has(node.id);
      const nodeEl = el(selectable ? 'button' : 'div', 'map-node') as HTMLElement;
      nodeEl.dataset.node = node.id;
      nodeEl.classList.add(node.kind);
      if (visited.has(node.id) && layerIndex < state.layer) nodeEl.classList.add('done');
      if (!visited.has(node.id) && layerIndex < state.layer) nodeEl.classList.add('passed');
      if (layerIndex === state.layer && node.id === state.nodeId) nodeEl.classList.add('current');
      if (selectable) {
        nodeEl.classList.add('selectable');
        (nodeEl as HTMLButtonElement).type = 'button';
        if (node.id === mapSelectedId) nodeEl.classList.add('selected');
        nodeEl.addEventListener('click', (event) => {
          event.stopPropagation();
          mapSelectedId = mapSelectedId === node.id ? null : node.id;
          renderMap();
        });
      } else {
        nodeEl.classList.add('locked');
        nodeEl.setAttribute('aria-disabled', 'true');
      }
      nodeEl.style.top = `${tops[index] ?? 48}%`;
      const enemyName = content.enemies.find((enemy) => enemy.id === node.enemyId)?.name ?? '';
      const bossName = node.kind === 'boss' ? enemyName || '最终舞台' : '';
      const known = selectable || layerIndex <= state.layer || node.kind === 'boss';
      const title = node.kind === 'boss' ? bossName : known ? enemyName || NODE_LABEL[node.kind] : '未探索路线';
      const hint = node.kind === 'boss' ? '本幕终极舞台' : known ? NODE_HINT[node.kind] : '继续推进以揭示这条巡演路线。';
      nodeEl.setAttribute('aria-label', `${title} · ${hint}`);
      nodeEl.innerHTML = `
        <span class="node-icon">${NODE_ICON[node.kind]}</span>
        <span class="node-tooltip">
          <b>${title}</b>
          <em>${node.kind === 'boss' ? 'Boss' : known ? (enemyName || NODE_LABEL[node.kind]) : '未知节点'}</em>
          <span>${hint}</span>
        </span>
        ${node.kind === 'boss' ? `<span class="node-boss-name">${bossName}</span>` : ''}
      `;
      column.append(nodeEl);
    });
    columns.append(column);
  });

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'map-lines');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  const xOf = (layer: number) => 4 + ((layer + 0.5) / state.map.length) * 92;
  const yOf = (layerLength: number, index: number) => (MAP_TOPS[layerLength] ?? [48])[index] ?? 48;
  for (const layer of state.map) {
    for (const node of layer) {
      for (const nextId of node.next ?? []) {
        const target = state.map.flat().find((item) => item.id === nextId);
        if (!target) continue;
        const nextLayer = state.map[target.layer];
        if (!nextLayer) continue;
        const x1 = xOf(node.layer);
        const y1 = yOf(layer.length, node.column);
        const x2 = xOf(target.layer);
        const y2 = yOf(nextLayer.length, target.column);
        const mx = (x1 + x2) / 2;
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`);
        const legacyWalked = !(state.visitedPath?.length) && node.layer < state.layer && target.layer <= state.layer;
        const walked = (visited.has(node.id) && visited.has(target.id)) || legacyWalked;
        const live = node.id === state.nodeId && available.has(target.id);
        path.setAttribute('class', `map-edge ${walked ? 'is-walked' : live ? 'is-live' : 'is-locked'}`);
        svg.append(path);
      }
    }
  }
  canvas.append(svg, columns);
  canvas.addEventListener('click', () => {
    if (mapSelectedId) {
      mapSelectedId = null;
      renderMap();
    }
  });
  board.append(canvas);

  const party = el('footer', 'map-party');
  const chars = state.characterIds.map(character);
  party.innerHTML = `
    <div class="map-party-list">
      ${chars
        .map(
          (c, index) =>
            `<button type="button" class="party-chip" draggable="true" data-index="${index}" data-team-char="${c.id}" title="${c.displayName} · Lv${state.levels[c.id] ?? 0} · ${c.passive.text}">
              <span class="party-avatar">${c.letter}</span>
              <span class="party-name">${c.displayName}</span>
              <span class="party-level">Lv${state.levels[c.id] ?? 0}</span>
            </button>`,
        )
        .join('')}
    </div>
    <div class="map-party-actions">
      <button type="button" class="secondary" data-action="view-deck">查看卡组</button>
      <button type="button" class="primary map-go" data-action="go" ${mapSelectedId ? '' : 'disabled'}>前往该地点</button>
    </div>
  `;
  let dragCharIndex: number | null = null;
  for (const button of party.querySelectorAll<HTMLButtonElement>('[data-team-char]')) {
    button.addEventListener('dragstart', (event) => {
      dragCharIndex = Number(button.dataset.index ?? -1);
      button.classList.add('dragging');
      event.dataTransfer?.setData('text/plain', String(dragCharIndex));
    });
    button.addEventListener('dragend', () => {
      dragCharIndex = null;
      button.classList.remove('dragging');
    });
    button.addEventListener('dragover', (event) => {
      if (dragCharIndex !== null) event.preventDefault();
    });
    button.addEventListener('drop', (event) => {
      event.preventDefault();
      const target = Number(button.dataset.index ?? -1);
      if (dragCharIndex === null || target < 0 || dragCharIndex === target) return;
      const [moved] = state.characterIds.splice(dragCharIndex, 1);
      state.characterIds.splice(target, 0, moved!);
      dragCharIndex = null;
      persist();
      renderMap();
    });
    button.addEventListener('click', () => {
      const id = button.dataset.teamChar;
      if (id) openCharacterModal(state, id);
    });
  }
  party.querySelector<HTMLButtonElement>('[data-action="view-deck"]')?.addEventListener('click', () => openDeckModal(state));
  party.querySelector<HTMLButtonElement>('[data-action="go"]')?.addEventListener('click', () => {
    if (mapSelectedId) choose(mapSelectedId);
  });

  const selected = mapSelectedId ? state.map.flat().find((node) => node.id === mapSelectedId) : undefined;
  const status = el('p', 'map-statusline', selected
    ? `${NODE_LABEL[selected.kind]}${selected.enemyId ? ` · ${content.enemies.find((enemy) => enemy.id === selected.enemyId)?.name ?? ''}` : ''}`
    : '选择一个地点，然后点「前往该地点」。');

  if (top) wrap.append(top);
  if (readOnly) {
    wrap.append(board);
    host.append(wrap);
    return;
  }
  if (state.phase === 'map' && state.expPool > 0) {
    const alert = el(
      'button',
      'point-alert',
      `还有 ${state.expPool} 点排练点未分配 · 点击分配`,
    ) as HTMLButtonElement;
    alert.type = 'button';
    alert.addEventListener('click', () => {
      wrap.querySelector('.exp-panel')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    wrap.append(alert);
  }
  if (state.phase === 'map' && state.expPool > 0) {
    wrap.append(buildExpPanel(state, state.characterIds));
  }
  if (new URLSearchParams(window.location.search).has('debug')) {
    const tools = el('div', 'debug-tools');
    const add = el('button', 'debug-btn', '+3 排练点') as HTMLButtonElement;
    add.type = 'button';
    add.addEventListener('click', () => {
      state.expPool += 3;
      toast('调试：+3 排练点');
      renderMap();
    });
    const cardSelect = el('select', 'debug-select') as HTMLSelectElement;
    for (const item of content.cards.filter((entry) => entry.id.startsWith('card-v3-'))) {
      const option = document.createElement('option');
      option.value = item.id;
      option.textContent = item.name;
      cardSelect.append(option);
    }
    const cardBtn = el('button', 'debug-btn', '加入所选卡') as HTMLButtonElement;
    cardBtn.type = 'button';
    cardBtn.addEventListener('click', () => {
      const cardDef = content.cards.find((item) => item.id === cardSelect.value);
      if (!cardDef) return;
      state.deck.push({ uid: `debug-${cardDef.id}-${Date.now()}`, cardId: cardDef.id, upgraded: false });
      toast(`调试：加入 ${cardDef.name}`);
      renderMap();
    });
    const enemySelect = el('select', 'debug-select') as HTMLSelectElement;
    for (const item of content.enemies) {
      const option = document.createElement('option');
      option.value = item.id;
      option.textContent = item.name;
      enemySelect.append(option);
    }
    const enemyBtn = el('button', 'debug-btn', '打所选敌人') as HTMLButtonElement;
    enemyBtn.type = 'button';
    enemyBtn.addEventListener('click', () => {
      const next = availableNodes(state)[0];
      if (!next) return;
      const targetNode = state.map.flat().find((node) => node.id === next.id);
      if (!targetNode) return;
      targetNode.enemyId = enemySelect.value;
      targetNode.kind = 'normal';
      try {
        const res = chooseNode(state, next.id);
        if (!res.ok) return toast(res.error ?? '无法开始');
        if (state.phase === 'battle') {
          combat = state.combat;
          renderBattle();
        }
        else renderMap();
      } catch (error) {
        console.error(error);
        toast(String(error));
      }
    });
    const boss = el('button', 'debug-btn', '跳到最后层') as HTMLButtonElement;
    boss.type = 'button';
    boss.addEventListener('click', () => {
      state.layer = state.map.length - 1;
      state.phase = 'map';
      mapSelectedId = null;
      toast('调试：已跳到第 10 层');
      renderMap();
    });
    tools.append(add, cardSelect, cardBtn, enemySelect, enemyBtn, boss);
    wrap.append(tools);
  }
  wrap.append(board, status, party);
  host.append(wrap);
}

function renderMapDetail(state: RunState, panel: HTMLElement): void {
  panel.innerHTML = '';
  const node = mapSelectedId
    ? state.map.flat().find((item) => item.id === mapSelectedId)
    : null;
  if (!node) {
    panel.innerHTML = `<p class="eyebrow">地点详情</p><h2>选择一个地点</h2>
      <p class="map-detail-hint">点击左侧可前往的节点，查看敌人、目标分与奖励，再确认进入。</p>`;
    return;
  }
  const enemy = content.enemies.find((item) => item.id === node.enemyId);
  const def = node.eventId ? eventDef(node.eventId) : undefined;
  if (node.kind === 'event' && def) {
    panel.innerHTML = `
      <p class="eyebrow">地点详情</p>
      <span class="detail-kind event">${def.tag}</span>
      <h2>${def.title}</h2>
      <p class="map-detail-text">${def.text}</p>
      <dl class="map-detail-list">
        <div><dt>类型</dt><dd>事件</dd></div>
        <div><dt>选项</dt><dd>${def.options.length}</dd></div>
      </dl>
      <button type="button" class="primary map-go">前往该地点</button>
    `;
    panel.querySelector<HTMLButtonElement>('.map-go')?.addEventListener('click', () => {
      const result = chooseNode(state, node.id);
      if (!result.ok) {
        toast(result.error ?? '无法前往');
        return;
      }
      mapSelectedId = null;
      persist();
      renderEvent();
    });
    return;
  }
  const relicText = node.kind === 'normal' ? '无' : '1 件遗物';
  if (node.kind === 'rest') {
    panel.innerHTML = `
      <p class="eyebrow">地点详情</p>
      <span class="detail-kind rest">休整</span>
      <h2>休整区域</h2>
      <p class="map-detail-text">队伍抵达休整区域，可以选择一种方式为下一场演出做准备。</p>
      <dl class="map-detail-list">
        <div><dt>可选</dt><dd>成员特训 / 卡牌精简</dd></div>
        <div><dt>消耗</dt><dd>免费</dd></div>
      </dl>
      <button type="button" class="primary map-go">前往该地点</button>
    `;
    panel.querySelector<HTMLButtonElement>('.map-go')?.addEventListener('click', () => {
      const result = chooseNode(state, node.id);
      if (!result.ok) {
        toast(result.error ?? '无法前往');
        return;
      }
      mapSelectedId = null;
      persist();
      renderRest();
    });
    return;
  }
  if (node.kind === 'shop') {
    panel.innerHTML = `
      <p class="eyebrow">地点详情</p>
      <span class="detail-kind shop">商店</span>
      <h2>街角唱片行</h2>
      <p class="map-detail-text">用金币购买卡牌、遗物，或支付费用精简卡组。</p>
      <dl class="map-detail-list">
        <div><dt>商品</dt><dd>卡牌 4 件 / 遗物 2 件</dd></div>
        <div><dt>服务</dt><dd>移除卡牌 1 次</dd></div>
      </dl>
      <button type="button" class="primary map-go">前往该地点</button>
    `;
    panel.querySelector<HTMLButtonElement>('.map-go')?.addEventListener('click', () => {
      const result = chooseNode(state, node.id);
      if (!result.ok) {
        toast(result.error ?? '无法前往');
        return;
      }
      mapSelectedId = null;
      persist();
      renderShop();
    });
    return;
  }
  panel.innerHTML = `
    <p class="eyebrow">地点详情</p>
    <span class="detail-kind ${node.kind}">${NODE_LABEL[node.kind]}</span>
    <h2>${enemy?.name ?? node.enemyId}</h2>
    <p class="map-detail-text">${enemy?.text ?? '敌人信息未知。'}</p>
    <dl class="map-detail-list">
      <div><dt>目标分</dt><dd>${enemy?.targetScore ?? '—'}</dd></div>
      <div><dt>回合上限</dt><dd>${enemy?.turnLimit ?? '—'}</dd></div>
      <div><dt>金币</dt><dd>${enemy?.rewardGold ?? 0} + 提前奖励</dd></div>
      <div><dt>经验</dt><dd>${node.kind === 'boss' ? 2 : node.kind === 'elite' ? 1 : 0}</dd></div>
      <div><dt>遗物</dt><dd>${relicText}</dd></div>
    </dl>
    <button type="button" class="primary map-go">前往该地点</button>
  `;
  const go = panel.querySelector<HTMLButtonElement>('.map-go');
  go?.addEventListener('click', () => {
    const result = chooseNode(state, node.id);
    if (!result.ok) {
      toast(result.error ?? '无法前往');
      return;
    }
    mapSelectedId = null;
    combat = currentCombat(state);
    // 战前静态快照：战斗中不写档，刷新后从第 1 回合重开。
    saveRun(storage, state);
    renderBattle();
  });
}

/** ---- 事件 ---- */

function renderEvent(): void {
  if (!run) {
    renderSetup();
    return;
  }
  const state = run;
  const ev = currentEvent(state);
  const def = ev ? eventDef(ev.defId) : undefined;
  if (!ev || !def) {
    state.phase = 'map';
    renderMap();
    return;
  }

  root.innerHTML = '';
  const screen = el('div', 'event-screen');
  const top = el('div', 'event-top');
  top.innerHTML = `<div><p class="eyebrow">第一幕 · 巡演途中</p><h1>${def.title}</h1></div>
    <div class="event-wallet"><span>金币</span><strong>${state.gold}</strong></div>`;
  screen.append(top);
  screen.append(relicStrip(state));

  const panel = el('div', 'event-panel');
  const head = el('div', 'event-head');
  head.innerHTML = `<span class="detail-kind event">${def.tag}</span>
    <p class="event-text">${def.text}</p>`;
  panel.append(head);

  const body = el('div', 'event-body');
  if (ev.stage === 'choice') {
    const list = el('div', 'event-options');
    for (const option of def.options) {
      const available = optionAvailable(state, option);
      const button = el('button', `event-option${available ? '' : ' disabled'}`) as HTMLButtonElement;
      button.type = 'button';
      button.disabled = !available;
      button.innerHTML = `<span class="event-option-label">${option.label}${
        option.cost ? `<em>${option.cost} 金币</em>` : ''
      }</span><span class="event-option-text">${option.text}</span>`;
      button.addEventListener('click', () => {
        const result = chooseEventOption(state, option.id);
        if (!result.ok) {
          toast(result.error ?? '无法选择');
          return;
        }
        persist();
        renderEvent();
      });
      list.append(button);
    }
    body.append(list);
  } else if (ev.stage === 'pickCard') {
    body.append(el('p', 'event-hint', '选择一张乐谱加入卡组：'));
    const list = el('div', 'event-cards');
    for (const cardId of ev.cardChoices) {
      const card = cardById.get(cardId);
      if (!card) continue;
      const view = deckCardView(state, { uid: 'choice-' + cardId, cardId });
      const button = createCardInstanceEl(view, {
        def: card,
        currentScore: view.currentScore,
      });
      button.classList.add('event-card');
      button.addEventListener('click', () => {
        const result = resolveEventCard(state, cardId);
        if (!result.ok) {
          toast(result.error ?? '无法选择');
          return;
        }
        persist();
        renderEvent();
      });
      list.append(button);
    }
    body.append(list);
  } else if (ev.stage === 'pickCharacter') {
    const byExp = ev.characterEffect !== 'base' && ev.characterEffect !== 'adjacent';
    body.append(
      el(
        'p',
        'event-hint',
        byExp
          ? '选择一名角色获得经验：'
          : ev.characterEffect === 'adjacent'
            ? `选择一名角色基础分 ${ev.characterAmount ?? 0}，相邻队友 ${ev.characterAdjacentAmount ?? -2}：`
            : `选择一名角色永久调整基础分 ${ev.characterAmount ?? 0}：`,
      ),
    );
    const list = el('div', 'event-chars');
    for (const charId of state.characterIds) {
      const char = charById.get(charId);
      if (!char) continue;
      const exp = state.charExp[charId] ?? 0;
      const bonus = state.characterBaseBonus?.[charId] ?? 0;
      const button = el('button', 'event-card') as HTMLButtonElement;
      button.type = 'button';
      button.disabled = byExp && exp >= 6;
      button.innerHTML = byExp
        ? `<strong>${char.displayName}</strong>
        <small>Lv${levelForExp(exp)} · 经验 ${exp} / 6</small>`
        : `<strong>${char.displayName}</strong>
        <small>基础分 ${char.baseScore + bonus} · 永久修正 ${bonus >= 0 ? '+' : ''}${bonus}</small>`;
      button.addEventListener('click', () => {
        const result = resolveEventCharacter(state, charId);
        if (!result.ok) {
          toast(result.error ?? '无法选择');
          return;
        }
        persist();
        renderEvent();
      });
      list.append(button);
    }
    body.append(list);
  } else if (ev.stage === 'pickRemove') {
    body.append(el('p', 'event-hint', '选择一张要移除的卡牌：'));
    const list = el('div', 'event-cards');
    const removable = ev.cardChoices.length > 0
      ? state.deck.filter((ref) => ev.cardChoices.includes(ref.uid))
      : state.deck;
    for (const ref of removable) {
      const card = cardById.get(ref.cardId);
      if (!card) continue;
      const view = deckCardView(state, ref);
      const button = createCardInstanceEl(view, {
        def: card,
        currentScore: view.currentScore,
        badges: view.badges,
      });
      button.classList.add('remove-card', 'event-card');
      button.addEventListener('click', () => {
        const result = resolveEventRemove(state, ref.uid);
        if (!result.ok) {
          toast(result.error ?? '无法移除');
          return;
        }
        persist();
        renderEvent();
      });
      list.append(button);
    }
    body.append(list);
  } else if (ev.stage === 'allocate') {
    body.append(buildExpPanel(state, state.characterIds, () => renderEvent()));
    const done = el('button', 'primary event-done', '完成分配') as HTMLButtonElement;
    done.type = 'button';
    done.disabled = state.expPool > 0;
    done.title = done.disabled ? '还有经验未分配' : '';
    done.addEventListener('click', () => {
      if (state.expPool > 0) return;
      ev.stage = 'result';
      persist();
      renderEvent();
    });
    body.append(done);
  } else {
    const result = el('div', 'event-result');
    result.innerHTML = `<strong>${ev.message}</strong>
      ${ev.goldDelta !== 0 ? `<p>金币 ${ev.goldDelta > 0 ? '+' : ''}${ev.goldDelta}（当前 ${state.gold}）</p>` : ''}`;
    const done = el('button', 'primary event-done', '返回路线图') as HTMLButtonElement;
    done.type = 'button';
    done.addEventListener('click', () => {
      closeEvent(state);
      persist();
      renderMap();
    });
    result.append(done);
    body.append(result);
  }

  panel.append(body);
  screen.append(panel);
  root.append(screen);
}

/** ---- 休整 ---- */

const UPGRADE_TEXT: Record<CardColor, string> = {
  red: '强化：本次演奏 +3 固定分',
  yellow: '强化：本次演奏基础倍率 +0.1',
  blue: '强化：额外抽 1 张牌',
  colorless: '',
};

function appendRestBack(body: HTMLElement, state: RunState): void {
  const back = el('button', 'secondary', '返回选择') as HTMLButtonElement;
  back.type = 'button';
  back.addEventListener('click', () => {
    cancelRestPick(state);
    persist();
    renderRest();
  });
  body.append(back);
}

function renderRest(): void {
  if (!run) {
    renderSetup();
    return;
  }
  const state = run;
  if (!state.rest) {
    state.phase = 'map';
    renderMap();
    return;
  }

  root.innerHTML = '';
  const screen = el('div', 'reward-screen rest-screen');
  const top = el('div', 'reward-top');
  top.innerHTML = `<div><p class="eyebrow">第一幕 · 巡演途中</p><h1>休整区域</h1></div>
    <div class="reward-wallet"><span>金币</span><strong>${state.gold}</strong></div>`;
  const bodyRow = el('div', 'reward-body');

  const team = el('section', 'reward-team');
  team.innerHTML = `<p class="eyebrow">队伍</p>` +
    state.characterIds
      .map((charId) => {
        const member = character(charId);
        const memberExp = state.charExp[charId] ?? 0;
        return `<div class="reward-member">
          <span class="reward-member-letter">${member.letter}</span>
          <span class="reward-member-name">${member.displayName}</span>
          <span class="reward-member-meta">Lv${levelForExp(memberExp)} · ${memberExp} 经验</span>
        </div>`;
      })
      .join('');

  const panel = el('div', 'reward-main rest-main');
  const head = el('div', 'event-head');
  head.innerHTML = `<span class="detail-kind rest">休整</span>
    <p class="event-text">队伍抵达休整区域，可以选择一种方式为下一场演出做准备。只能选择一种，完成后不能撤销。</p>`;
  panel.append(head);

  const body = el('div', 'event-body');
  const stage = state.rest.stage;
  if (stage === 'choice') {
    const list = el('div', 'event-options');
    const train = el('button', 'event-option') as HTMLButtonElement;
    train.type = 'button';
    train.innerHTML = `<span class="event-option-label">成员特训</span>
      <span class="event-option-text">选择一名角色，获得 1 点经验；不消耗金币。</span>`;
    train.addEventListener('click', () => {
      const result = chooseRestAction(state, 'train');
      if (!result.ok) return toast(result.error ?? '无法选择');
      persist();
      renderRest();
    });
    const cards = removableCards(state);
    const upgrade = el('button', `event-option${cards.length ? '' : ' disabled'}`) as HTMLButtonElement;
    upgrade.type = 'button';
    upgrade.disabled = cards.length === 0;
    upgrade.innerHTML = `<span class="event-option-label">卡牌精简</span>
      <span class="event-option-text">${
        cards.length ? '从卡组移除一张牌；移除后本局不再出现。' : '没有可移除的卡牌。'
      }</span>`;
    upgrade.addEventListener('click', () => {
      const result = chooseRestAction(state, 'remove');
      if (!result.ok) return toast(result.error ?? '无法选择');
      persist();
      renderRest();
    });
    list.append(train, upgrade);
    body.append(list);
  } else if (stage === 'pickCharacter') {
    body.append(el('p', 'event-hint', '选择一名角色获得 1 点经验；经验达到门槛会自动升级。'));
    const list = el('div', 'exp-list rest-exp-list');
    for (const charId of state.characterIds) {
      const char = charById.get(charId);
      if (!char) continue;
      const exp = state.charExp[charId] ?? 0;
      const level = levelForExp(exp);
      const need = expToNextLevel(exp);
      const nextLevel = level >= 3
        ? '已满级'
        : level === 0
          ? '升到 Lv1：解锁被动，基础表演分 +1'
          : `升到 Lv${level + 1}：基础表演分 +1`;
      const button = el('button', 'exp-row rest-exp-row') as HTMLButtonElement;
      button.type = 'button';
      button.disabled = need === 0;
      button.innerHTML = `<span class="exp-name"><b>${char.displayName}</b>
          <small class="exp-passive">${char.passive.text}</small>
          <small class="exp-next">${nextLevel}</small></span>
        <span class="exp-level">Lv${level}</span>
        <span class="exp-progress">${
          need === 0 ? '已满级' : `<span class="exp-bar"><i style="width:${Math.min(100, (exp / (exp + need)) * 100)}%"></i></span>${exp}/${exp + need}`
        }</span>
        <span class="exp-plus">${need === 0 ? 'MAX' : '+1'}</span>`;
      button.addEventListener('click', () => {
        const result = resolveRestCharacter(state, charId);
        if (!result.ok) return toast(result.error ?? '无法选择');
        persist();
        if (run?.phase === 'levelup') renderLevelUp();
        else renderRest();
      });
      list.append(button);
    }
    body.append(list);
    appendRestBack(body, state);
  } else if (stage === 'pickCard') {
    body.append(el('p', 'event-hint', '选择一张要移出卡组的牌。移除后本局不再出现：'));
    const list = el('div', 'event-cards');
    for (const ref of removableCards(state)) {
      const card = cardById.get(ref.cardId);
      if (!card) continue;
      const view = deckCardView(state, ref);
      const button = createCardInstanceEl(view, {
        def: card,
        currentScore: view.currentScore,
        badges: ['remove'],
      });
      button.classList.add('upgrade-card');
      const preview = document.createElement('span');
      preview.className = 'upgrade-preview';
      preview.innerHTML = `<span>移除后</span><b>本局不再出现</b>`;
      button.append(preview);
      button.addEventListener('click', () => openUpgradeConfirm(state, ref.uid));
      list.append(button);
    }
    body.append(list);
    appendRestBack(body, state);
  } else {
    const result = el('div', 'event-result');
    result.innerHTML = `<strong>${state.rest.message}</strong>`;
    const done = el('button', 'primary event-done', '返回路线图') as HTMLButtonElement;
    done.type = 'button';
    done.addEventListener('click', () => {
      closeRest(state);
      persist();
      renderMap();
    });
    result.append(done);
    body.append(result);
  }

  panel.append(body);
  const side = el('section', 'reward-side');
  side.innerHTML = `<h3>休整说明</h3>
    <p class="side-note">特训让一名角色获得 1 点经验；卡牌精简从本局卡组移除一张牌。休整只能选择一次，完成后不可撤销。</p>`;
  bodyRow.append(team, panel, side);
  screen.append(top, bodyRow);
  root.append(screen);
}

function upgradeGain(color: string): string {
  if (color === 'red') return '+3 分';
  if (color === 'yellow') return '+0.1 倍率';
  if (color === 'blue') return '+1 抽牌';
  return '效果提升';
}

/** 强化确认：展示当前文本与强化增量，避免误点后不可撤销。 */
function openUpgradeConfirm(state: RunState, uid: string): void {
  const ref = state.deck.find((entry) => entry.uid === uid);
  if (!ref) return;
  const def = cardById.get(ref.cardId);
  if (!def) return;
  const overlay = el('div', 'overlay');
  const panel = el('div', 'upgrade-confirm');
  panel.innerHTML = `<p class="eyebrow">卡牌精简</p>
    <h2>${def.name}</h2>
    <p class="upgrade-current">${def.text}</p>
    <div class="upgrade-diff"><span>移除后</span><strong>本局不再出现</strong></div>
    <p class="upgrade-note">只移除这一张实例，操作不可撤销。</p>`;
  const actions = el('div', 'upgrade-actions');
  const cancel = el('button', 'secondary', '取消') as HTMLButtonElement;
  cancel.type = 'button';
  cancel.addEventListener('click', () => overlay.remove());
  const confirm = el('button', 'primary', '确认移除') as HTMLButtonElement;
  confirm.type = 'button';
  confirm.addEventListener('click', () => {
    const result = resolveRestCard(state, uid);
    if (!result.ok) {
      toast(result.error ?? '无法移除');
      return;
    }
    overlay.remove();
    persist();
    renderRest();
  });
  actions.append(cancel, confirm);
  panel.append(actions);
  overlay.append(panel);
  root.append(overlay);
}

function openCharacterModal(state: RunState, characterId: string): void {
  const char = charById.get(characterId);
  if (!char) return;
  const overlay = el('div', 'overlay');
  const panel = el('div', 'char-panel');
  const close = el('button', 'secondary small', '关闭') as HTMLButtonElement;
  close.type = 'button';
  close.addEventListener('click', () => overlay.remove());
  const level = state.levels[char.id] ?? 0;
  panel.innerHTML = `
    <p class="eyebrow">${char.displayName}</p>
    <h2>${char.displayName} <small>Lv${level}</small></h2>
    <p class="char-panel-passive">${char.passive.text}</p>
    <div class="char-panel-attrs">
      <span class="red">表现力 ${char.attrs.red}</span>
      <span class="yellow">节奏感 ${char.attrs.yellow}</span>
      <span class="blue">协调性 ${char.attrs.blue}</span>
    </div>
    <p class="char-panel-meta">基础表演分 ${char.baseScore + level} · 价格 ${char.price}</p>
  `;
  panel.append(close);
  overlay.append(panel);
  root.append(overlay);
}

/** ---- 卡组查看 ---- */

function openDeckModal(run: RunState): void {
  const overlay = el('div', 'overlay');
  const panel = el('div', 'deck-panel');
  const close = el('button', 'secondary small', '关闭') as HTMLButtonElement;
  close.type = 'button';

  const chars = run.characterIds.map(character);
  const deck = run.deck ?? run.deckCardIds.map((cardId) => ({ uid: cardId, cardId }));

  const head = el('div', 'deck-head');
  head.innerHTML = `<div><p class="eyebrow">本局乐队</p><h2>卡组 ${deck.length} 张</h2></div>`;
  head.append(close);

  const team = el('div', 'deck-team');
  team.innerHTML = chars
    .map(
      (c) =>
        `<span class="deck-char"><b>${c.letter}</b> ${c.displayName} · 基础 ${c.baseScore} · ${c.passive.text}</span>`,
    )
    .join('');

  const relicLine = el('p', 'deck-relics');
  relicLine.textContent = run.relics.length
    ? `遗物：${run.relics
        .map((id) => content.relics.find((relic) => relic.id === id)?.name ?? id)
        .join('、')}`
    : '遗物：暂无';

  const list = el('div', 'deck-list');
  for (const ref of deck) {
    const view = deckCardView(run, ref);
    const row = el('div', `deck-row${view.upgraded ? ' upgraded' : ''}`);
    row.innerHTML = `
      <span class="reward-color ${view.color}">${COLOR_LABEL[view.color] ?? view.color}</span>
      <span class="deck-card-name">${view.name}${view.upgraded ? ' · 强化' : ''}</span>
      <span class="deck-card-text">${formatCardText(view.text)}</span>
    `;
    list.append(row);
  }

  panel.append(head, team, relicLine, list);
  overlay.append(panel);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) overlay.remove();
  });
  close.addEventListener('click', () => overlay.remove());
  document.body.append(overlay);
}

/** ---- 战斗界面 ---- */

function nextThreats(e: ReturnType<typeof enemy>, nextTurn: number): string[] {
  const parts: string[] = [];
  for (const effect of e.effects) {
    if (effect.kind === 'addCurseToHand' && (effect.turns ?? []).includes(nextTurn)) {
      const def = content.cards.find((item) => item.id === effect.cardId);
      parts.push(`下回合抽牌前加入「${def?.name ?? '干扰牌'}」`);
    } else if (effect.kind === 'addObstacleToBackstage' && effect.trigger === 'turnStart') {
      parts.push(`下回合后台加入 ${effect.count} 张「设备障碍」`);
    } else if (
      effect.kind === 'discardRandomHandCard' &&
      effect.trigger === 'turnStart' &&
      (!effect.turns || effect.turns.includes(nextTurn))
    ) {
      parts.push('下回合开始时随机弃 1 张手牌');
    }
  }
  return parts;
}

/** 升级选择：Lv2 三选一专属卡，Lv3 二选一被动。 */
function renderLevelUp(): void {
  if (!run) {
    renderMenu();
    return;
  }
  const pending = run.pendingLevel;
  if (!pending) {
    if (run.phase === 'map') renderMap();
    else renderReward();
    return;
  }
  const char = charById.get(pending.characterId);
  root.innerHTML = '';
  const wrap = el('main', 'levelup-screen');
  const head = el('div', 'levelup-head');
  head.innerHTML = `<p class="eyebrow">乐队成长 · ${pending.level === 2 ? 'LV2' : 'LV3'}</p>
    <h1>${char?.displayName ?? pending.characterId} 的${pending.level === 2 ? '新曲' : '进阶'}</h1>
    <p>${pending.level === 2 ? '从三张专属卡中选择一张，加入本局卡组。' : ((char?.lv3Options?.length ?? 0) > 1 ? '从两个被动升级中选择一个，替换基础被动。' : '解锁这条质变，替换基础被动。')}</p>`;
  wrap.append(head);

  if (pending.level === 2) {
    const grid = el('div', 'levelup-grid');
    for (const cardId of run.lv2Offer) {
      const def = card(cardId);
      const button = el('button', 'levelup-card') as HTMLButtonElement;
      button.type = 'button';
      button.innerHTML = `<span class="color-tag ${def.color}">${COLOR_LABEL[def.color] ?? def.color}</span>
        <strong>${def.name}</strong>${keywordBadges(def)}
        <span class="levelup-text">${formatCardText(def.text)}</span>
        <span class="levelup-take">选择这张</span>`;
      button.addEventListener('click', () => {
        button.classList.add('picked');
        button.disabled = true;
        window.setTimeout(() => {
          const result = chooseLv2Card(run!, cardId);
          if (!result.ok) return toast(result.error ?? '无法选择');
          toast(`新卡加入卡组：${def.name}`);
          persist();
          afterLevelChoice();
        }, 180);
      });
      grid.append(button);
    }
    wrap.append(grid);
  } else {
    const options = char?.lv3Options ?? [];
    const grid = el('div', `levelup-grid${options.length > 1 ? ' two' : ''}`);
    for (const option of char?.lv3Options ?? []) {
      const button = el('button', 'levelup-card') as HTMLButtonElement;
      button.type = 'button';
      const optionPassives = option.passives?.length ? option.passives : option.passive ? [option.passive] : [];
      button.innerHTML = `<strong>${option.name}</strong>
        <span class="levelup-text">${option.description}<br />${optionPassives.map((passive) => formatCardText(passive.text)).join('<br />')}</span>
        <span class="levelup-take">选择这个升级</span>`;
      button.addEventListener('click', () => {
        button.classList.add('picked');
        button.disabled = true;
        window.setTimeout(() => {
          const result = chooseLv3Option(run!, option.id);
          if (!result.ok) return toast(result.error ?? '无法选择');
          toast(`被动升级：${option.name}`);
          persist();
          afterLevelChoice();
        }, 180);
      });
      grid.append(button);
    }
    wrap.append(grid);
  }
  root.append(wrap);
}

function afterLevelChoice(): void {
  if (!run) return renderMenu();
  if (run.phase === 'levelup') return renderLevelUp();
  const from = run.phase;
  if (from === 'map') renderMap();
  else if (from === 'rest') renderRest();
  else if (from === 'event') renderEvent();
  else renderReward();
}

function renderShop(): void {
  const state = run;
  if (!state || state.phase !== 'shop' || !state.shop) return;
  const shop = state.shop;
  root.innerHTML = '';

  const screen = el('div', 'event-screen');
  const top = el('div', 'event-top');
  top.innerHTML = `<div><p class="eyebrow">第一幕 · 巡演途中</p><h1>街角唱片行</h1></div>
    <div class="event-wallet"><span>金币</span><strong>${state.gold}</strong></div>`;
  const leave = el('button', 'secondary', '离开商店') as HTMLButtonElement;
  leave.type = 'button';
  leave.addEventListener('click', () => {
    closeShop(state);
    persist();
    renderMap();
  });
  top.append(leave);
  screen.append(top);
  screen.append(relicStrip(state));

  const panel = el('div', 'shop-panel');

  if (shop.stage === 'pickRemove') {
    panel.innerHTML = `<p class="eyebrow">卡组精简</p><h2>选择一张要移除的卡牌</h2>
      <p class="event-hint">支付 ${shop.removePrice} 金币后永久移除；本次访问只能使用一次。</p>`;
    const list = el('div', 'event-cards');
    for (const ref of state.deck) {
      const card = cardById.get(ref.cardId);
      if (!card) continue;
      const view = deckCardView(state, ref);
      const button = createCardInstanceEl(view, {
        def: card,
        currentScore: view.currentScore,
        badges: view.badges,
      });
      button.classList.add('remove-card', 'event-card');
      button.addEventListener('click', () => {
        const result = removeCard(state, ref.uid);
        if (!result.ok) {
          toast(result.error ?? '无法移除');
          return;
        }
        persist();
        renderShop();
      });
      list.append(button);
    }
    panel.append(list);
    const back = el('button', 'secondary', '返回货架') as HTMLButtonElement;
    back.type = 'button';
    back.addEventListener('click', () => {
      cancelRemove(state);
      persist();
      renderShop();
    });
    panel.append(back);
    screen.append(panel);
    root.append(screen);
    return;
  }

  if (shop.stage === 'result') {
    panel.innerHTML = `<p class="eyebrow">交易完成</p><h2>${shop.message}</h2>
      <p class="event-hint">当前金币 ${state.gold} · 卡组 ${state.deckCardIds.length} 张。</p>`;
    const actions = el('div', 'event-actions');
    const more = el('button', 'primary', '继续选购') as HTMLButtonElement;
    more.type = 'button';
    more.addEventListener('click', () => {
      continueShopping(state);
      persist();
      renderShop();
    });
    const done = el('button', 'secondary', '离开商店') as HTMLButtonElement;
    done.type = 'button';
    done.addEventListener('click', () => {
      closeShop(state);
      persist();
      renderMap();
    });
    actions.append(more, done);
    panel.append(actions);
    screen.append(panel);
    root.append(screen);
    return;
  }

  panel.innerHTML = `<p class="eyebrow">货架</p><h2>本次巡演补给</h2>
    <p class="event-hint">商品在本次访问期间保持不变；已购买的商品会下架。</p>`;
  const cards = shop.items.filter((item) => item.kind === 'card');
  const relics = shop.items.filter((item) => item.kind === 'relic');

  const section = (title: string) => {
    const heading = el('h3', 'shop-section', title);
    panel.append(heading);
  };
  const grid = el('div', 'shop-grid');

  section('卡牌');
  for (const item of cards) {
    const cardDef = cardById.get(item.refId);
    const box = el('div', `shop-item${item.sold ? ' sold' : ''}`);
    if (cardDef) {
      const view = deckCardView(state, { uid: `shop-${item.id}`, cardId: item.refId });
      const node = createCardInstanceEl(view, {
        def: cardDef,
        currentScore: view.currentScore,
        badges: view.badges,
        disabled: item.sold || state.gold < item.price,
      });
      node.classList.add('shop-card');
      box.append(node);
    }
    const buyRow = el('div', 'shop-buy');
    buyRow.innerHTML = `<span class="shop-price">${item.price} 金币</span>
      <button type="button" class="primary" ${item.sold || state.gold < item.price ? 'disabled' : ''}>${item.sold ? '已售出' : '购买'}</button>`;
    box.append(buyRow);
    buyRow.querySelector<HTMLButtonElement>('button')?.addEventListener('click', () => {
      const result = buyItem(state, item.id);
      if (!result.ok) {
        toast(result.error ?? '无法购买');
        return;
      }
      persist();
      renderShop();
    });
    grid.append(box);
  }
  panel.append(grid);
  section('遗物');
  const relicGrid = el('div', 'shop-grid');
  for (const item of relics) {
    const box = el('div', `shop-item${item.sold ? ' sold' : ''}`);
    const relic = content.relics.find((entry) => entry.id === item.refId);
    box.innerHTML = `<span class="shop-color c-relic">遗物</span>
      <strong>${relic?.name ?? item.refId}</strong>
      <span class="shop-text">${relic?.text ?? ''}</span>
      <div class="shop-buy"><span class="shop-price">${item.price} 金币</span>
      <button type="button" class="primary" ${item.sold || state.gold < item.price ? 'disabled' : ''}>${item.sold ? '已售出' : '购买'}</button></div>`;
    box.querySelector<HTMLButtonElement>('button')?.addEventListener('click', () => {
      const result = buyItem(state, item.id);
      if (!result.ok) {
        toast(result.error ?? '无法购买');
        return;
      }
      persist();
      renderShop();
    });
    relicGrid.append(box);
  }
  panel.append(relicGrid);

  section('服务');
  const service = el('div', 'shop-item');
  const canRemove = !shop.removeUsed && state.gold >= shop.removePrice && state.deckCardIds.length > 1;
  service.innerHTML = `<span class="shop-color c-service">服务</span>
    <strong>卡组精简</strong>
    <span class="shop-text">支付 ${shop.removePrice} 金币，永久移除一张卡牌；每次访问限一次。</span>
    <div class="shop-buy"><span class="shop-price">${shop.removePrice} 金币</span>
    <button type="button" class="primary" ${canRemove ? '' : 'disabled'}>${shop.removeUsed ? '已使用' : '移除卡牌'}</button></div>`;
  service.querySelector<HTMLButtonElement>('button')?.addEventListener('click', () => {
    const result = beginRemove(state);
    if (!result.ok) {
      toast(result.error ?? '无法使用');
      return;
    }
    persist();
    renderShop();
  });
  panel.append(service);

  screen.append(panel);
  root.append(screen);
}

function renderBattle(): void {
  document.querySelectorAll('.drag-ghost').forEach((node) => node.remove());
  const state = combat;
  if (!state) {
    renderSetup();
    return;
  }
  const e = enemy(state.enemyId);
  const chars = state.characterIds.map(character);

  root.innerHTML = '';
  bindStageTooltipPointer();
  const app = el('div', 'battle-app combat-scene-layout');
  app.id = 'combat-scene';
  app.dataset.animSpeed = animSpeed;
  document.documentElement.dataset.animSpeed = animSpeed;

  // 顶部：敌人与进度
  const threats = e && state.phase === 'player' ? nextThreats(e, state.turn + 1) : [];
  const enemyKind = e?.kind ?? 'normal';
  const remaining = Math.max(0, state.turnLimit - state.turn);
  const earlyText =
    remaining > 0
      ? `现在达成：额外 +${earlyWinBonus(remaining, enemyKind)} 金币`
      : '最后一回合：无提前奖励';
  const top = createBattleTop({
    kindLabel: e ? KIND_LABEL[e.kind] ?? e.kind : '普通',
    kind: enemyKind,
    name: e?.name ?? '未知演出',
    text: e?.text ?? '',
    threats,
    turn: state.turn,
    turnLimit: state.turnLimit,
    layer: run?.layer ?? 0,
    layerCount: run?.map.length ?? 1,
    totalScore: state.totalScore,
    targetScore: state.targetScore,
    earlyText,
  });

  const enemyRuleText = top.querySelector<HTMLElement>('.enemy-text');
  if (enemyRuleText) decorateEnemyRuleText(enemyRuleText);

  const seenLogs = combatLogSeen.get(state) ?? 0;
  const freshLogs = state.log.slice(seenLogs);
  combatLogSeen.set(state, state.log.length);
  const showcaseLog = freshLogs.find((line) => /自动打出|强制|弃置|埋入|归零|触发/.test(line) && /【[^】]+】/.test(line));
  const foreseeLog = freshLogs.find((line) => line.includes('预见 '));
  if (foreseeLog) showForesee(foreseeLog);
  const enemyLog = freshLogs.find((line) =>
    /敌方干扰|敌人干扰|谢幕|弹射|归零|减半|封锁|连续同色|单色演出|出牌不足|首张牌/.test(line),
  );
  if (enemyLog) {
    const flash = () => {
      const box = top.querySelector<HTMLElement>('.enemy-box');
      toast(enemyLog);
    };
    if (showcaseLog) window.setTimeout(flash, 300);
    else flash();
  }

  // 遗物栏
  const relicBar = el('div', 'relic-bar');
  if (state.relics.length === 0) {
    relicBar.innerHTML = '<span class="relic-empty">本局尚未获得遗物</span>';
  } else {
    for (const relicId of state.relics) {
      const relic = content.relics.find((item) => item.id === relicId);
      if (!relic) continue;
      const chip = el('span', `relic-chip ${relic.rarity}`);
      chip.title = relic.text;
      chip.textContent = relic.name;
      relicBar.append(chip);
    }
  }

  // 顶部资源条：遗物、进度、金币、地图/卡组/设置
  const hud = el('header', 'battle-hud');
  const hudRelics = el('div', 'hud-relics');
  hudRelics.append(relicBar);
  const hudMeta = el('div', 'hud-meta');
  hudMeta.innerHTML = `
    <span class="hud-chip"><em>层数</em><b>${run?.layer ?? 0}/${run?.map.length ?? 1}</b></span>
    <span class="hud-chip"><em>金币</em><b>${run?.gold ?? 0}</b></span>
  `;
  const hudActions = el('div', 'hud-actions');
  const mapButton = el('button', 'secondary icon-button', '地图') as HTMLButtonElement;
  mapButton.type = 'button';
  mapButton.dataset.action = 'map';
  mapButton.addEventListener('click', () => openBattleMap());
  const deckButton = el('button', 'secondary icon-button', '卡组') as HTMLButtonElement;
  deckButton.type = 'button';
  deckButton.dataset.action = 'deck';
  deckButton.addEventListener('click', () => {
    if (run) openDeckModal(run);
  });
  const settingsButton = el('button', 'secondary icon-button', '设置') as HTMLButtonElement;
  settingsButton.type = 'button';
  settingsButton.dataset.action = 'settings';
  settingsButton.addEventListener('click', () => renderSettings(true, true));
  hudActions.append(mapButton, deckButton, settingsButton);
  hud.append(hudRelics, hudMeta, hudActions);

  // 右侧：敌方限制、目标分与回合数
  const side = el('aside', 'battle-side');
  side.append(top);

  // 记分板
  const board = el('section', 'scoreboard scoreboard-dock');
  const pool = state.scoreCard + state.scorePassive - state.scorePenalty;
  const hint = createScoreStrip({
    pool,
    baseMultiplier: state.baseMultiplier,
    multipliers: state.multipliers,
    bossMultFactor: state.bossMultFactor ?? 1,
  });
  board.append(hint);
  animatePlayScore(hint, pool, state);

  // 中央舞台
  const tryPlayDrop = (uid: string): void => {
    const blocked = playBlockReason(state, uid);
    if (blocked) {
      const cardEl = document.querySelector<HTMLElement>(`.hand-zone .card-instance[data-uid="${CSS.escape(uid)}"]`);
      cardEl?.classList.add('card-blocked');
      window.setTimeout(() => cardEl?.classList.remove('card-blocked'), 360);
      return;
    }
    selectedUid = uid;
    targets = [];
    playSelected();
  };
  const stage = el('section', 'stage band-stage-dock');
  stage.id = 'stage-members-container';
  stage.addEventListener('dragover', (event) => {
    if (!dragUid) return;
    event.preventDefault();
    const blocked = Boolean(playBlockReason(state, dragUid));
    stage.classList.toggle('drag-blocked', blocked);
    stage.classList.toggle('drag-over', !blocked);
  });
  stage.addEventListener('dragleave', () => stage.classList.remove('drag-over', 'drag-blocked'));
  stage.addEventListener('drop', (event) => {
    event.preventDefault();
    stage.classList.remove('drag-over', 'drag-blocked');
    const uid = dragUid;
    dragUid = null;
    if (!uid) return;
    stage.classList.add('card-landed');
    window.setTimeout(() => stage.classList.remove('card-landed'), 380);
    tryPlayDrop(uid);
  });
  for (const c of chars) {
    const seat = chars.indexOf(c);
    const level = state.levels[c.id] ?? 0;
    const effective = effectivePassives(state, c);
    const passiveDots =
      level >= 1
        ? effective
            .filter((passive) => passive.oncePerTurn || passive.maxPerTurn)
            .flatMap((passive) => {
              const total = passive.maxPerTurn ?? 1;
              const used = passive.maxPerTurn
                ? state.triggerCounts?.[passive.id] ?? 0
                : state.onceFlags[passive.id]
                  ? 1
                  : 0;
              return Array.from({ length: total }, (_, index) => index < used);
            })
        : [];
    const meta = draftMetaForName(c.displayName);
    const instrument =
      meta?.tags.find((tag) => ['主唱', '吉他', '贝斯', '鼓手', '键盘'].includes(tag)) ?? '乐手';
    const initialBase = state.baseScoreInitial?.[c.id] ?? c.baseScore + level;
    const member = createStageMemberEl(
      {
        id: c.id,
        name: c.displayName,
        level,
        baseScore: baseOf(state, c),
        initialBaseScore: initialBase,
        instrument,
        quality: qualityForPrice(c.price),
        passiveText: passiveTextOf(state, c),
        passiveLocked: level < 1,
        ready: level >= 1,
        passiveDots,
        conditionLabel: conditionPillFor(state, c, seat),
        isLocked: (state.lockedSeats ?? []).includes(seat),
        glow: characterConditionGlow(state, c.id, seat),
        tooltip: {
          lv1: c.passive.text,
          lv3: lv3PassiveText(c),
          nextLevel: level >= 3 ? '' : '升至 LV.3 需累计 6 点排练点；LV2 升级时三选一。',
        },
      },
      seat,
    );
    stage.append(member);
  }

  stage.querySelectorAll<HTMLElement>('.stage-member-card').forEach((member) => {
    const charId = member.dataset.char ?? '';
    const seatIndex = state.characterIds.indexOf(charId);
    const locked = (state.lockedSeats ?? []).includes(seatIndex);
    member.draggable = !locked;
    member.addEventListener('dragstart', (event) => {
      if (locked) {
        event.preventDefault();
        toast('该座位被遗物固定，无法拖动。');
        return;
      }
      stageDragChar = charId;
      document.body.classList.add('stage-dragging');
      setStageTooltipSuppressed(true);
      event.dataTransfer?.setData('text/plain', stageDragChar);
      member.classList.add('dragging');
    });
    member.addEventListener('dragend', () => {
      stageDragChar = null;
      document.body.classList.remove('stage-dragging');
      setStageTooltipSuppressed(false);
      member.classList.remove('dragging');
    });
    member.addEventListener('dragover', (event) => event.preventDefault());
    member.addEventListener('drop', (event) => {
      event.preventDefault();
      const from = stageDragChar;
      const to = member.dataset.char;
      stageDragChar = null;
      if (!from || !to || from === to) return;
      const order = [...state.characterIds];
      const fromIndex = order.indexOf(from);
      const toIndex = order.indexOf(to);
      const lockedSeats = state.lockedSeats ?? [];
      if (fromIndex < 0 || toIndex < 0) return;
      if (lockedSeats.includes(fromIndex) || lockedSeats.includes(toIndex)) {
        toast('该座位被遗物固定，无法换位。');
        return;
      }
      order.splice(toIndex, 0, order.splice(fromIndex, 1)[0]!);
      state.characterIds = order;
      if (run) run.characterIds = [...order];
      persist();
      renderBattle();
    });
  });

  // 底部：后台 + 手牌 + 牌堆
  const bottom = el('div', 'battle-bottom combat-bottom-bar');
  const backstage = el('aside', 'backstage-zone backstage-dock');
  backstage.id = 'backstage-stack';
  const bsCount = el('div', 'zone-head');
  bsCount.innerHTML = `<span>后台</span><span>${state.backstage.length} / ${state.backstageCap} · 普通牌顶部可取回</span>`;
  const stack = el('div', 'backstage-stack');
  const statusCards = state.backstage.filter((item) => {
    const def = card(item.cardId);
    return Boolean(def.statusCard || def.statusMorale);
  });
  const normalCards = state.backstage.filter((item) => {
    const def = card(item.cardId);
    return !def.statusCard && !def.statusMorale;
  });
  const statusZone = el('div', 'backstage-status-zone');
  const normalZone = el('div', 'backstage-normal-zone');
  if (statusCards.length > 0) {
    statusZone.append(el('div', 'backstage-subhead', '状态区'));
  }
  if (normalCards.length > 0) {
    normalZone.append(el('div', 'backstage-subhead', '普通牌栈'));
  }
  const renderMini = (inst: CardInstance, isTop: boolean, isStatus: boolean): HTMLButtonElement => {
    const def = card(inst.cardId);
    const mini = el('button', 'mini-card') as HTMLButtonElement;
    mini.type = 'button';
    mini.dataset.uid = inst.uid;
    mini.style.left = '0px';
    mini.style.top = 'auto';
    mini.style.bottom = 'auto';
    mini.classList.toggle('top', isTop);
    mini.classList.toggle('is-status', isStatus);
    const onceDot = def.equip
      ? `<em class="mini-dot${state.onceFlags[`equip:${inst.uid}`] ? ' is-used' : ''}">●</em>`
      : '';
    mini.innerHTML = `<span class="mini-color ${def.color}"></span><span>${def.name}</span>${onceDot}
      <em class="mini-tag">${isStatus ? '状态' : def.equip ? '装备' : ''}${isTop ? ' · 顶部' : ''}</em>`;
    if (def.equip) mini.title = `装备：${def.equip.text}`;
    const countdown = inst.countdown ?? def.countdown;
    if (countdown !== undefined) {
      mini.insertAdjacentHTML('beforeend', `<em class="mini-countdown">${countdown}</em>`);
    }
    if (inst.layers !== undefined) {
      mini.insertAdjacentHTML('beforeend', `<em class="mini-countdown">×${inst.layers}</em>`);
    }
    if (def.equip?.oncePerTurn) {
      const used = Boolean(state.onceFlags[`equip:${inst.uid}`]);
      mini.insertAdjacentHTML(
        'beforeend',
        `<em class="mini-dot${used ? ' is-used' : ''}" title="${used ? '本回合已触发' : '本回合可用'}">●</em>`,
      );
    }
    mini.addEventListener('click', () =>
      openPiles(state, 'backstage'),
    );
    return mini;
  };
  for (const inst of statusCards) statusZone.append(renderMini(inst, false, true));
  normalCards
    .slice()
    .reverse()
    .forEach((inst, index) => normalZone.append(renderMini(inst, index === 0, false)));
  if (statusCards.length > 0) stack.append(statusZone);
  if (normalCards.length > 0) stack.append(normalZone);
  if (state.backstage.length === 0) {
    stack.append(el('p', 'empty-hint', '空'));
  }
  backstage.append(bsCount, stack);

  const handZone = el('section', 'hand-zone');
  const handHead = el('div', 'hand-head');
  const pending = pendingScore(state);
  handHead.innerHTML = `<span>手牌 ${state.hand.length} / ${state.handLimit}</span><span>${pending > 0 ? `待触发：下一张固定分 +${pending} · ` : ''}出牌 ${state.stats.cardsPlayed}${state.maxPlaysPerTurn === null ? '' : ` / ${state.maxPlaysPerTurn}`}</span>`;
  const hand = el('div', `hand hand-cards-dock${state.hand.length > 6 ? ' hand-dense' : ''}`);
  hand.id = 'hand-cards-dock';
  const newDeal = state.turn !== dealTurn || state.enemyId !== dealCombatKey;
  dealTurn = state.turn;
  dealCombatKey = state.enemyId;
  const selectedInst = selectedUid
    ? state.hand.find((item) => item.uid === selectedUid)
    : undefined;
  const selectedDef = selectedInst ? card(selectedInst.cardId) : null;
  for (const inst of state.hand) {
    const def = card(inst.cardId);
    const upgraded = Boolean(inst.upgraded) || state.upgradedCardIds.includes(def.id);
    const view = combatCardView(state, inst);
    const selectedNeed = selectedDef ? targetDemand(selectedDef) : 0;
    const cardButton = createCardInstanceEl(view, {
      def,
      currentScore: view.currentScore,
      badges: view.badges,
      selected: inst.uid === selectedUid,
      targetable:
        selectedDef !== null &&
        targetDemand(selectedDef) > 0 &&
        inst.uid !== selectedUid &&
        !targets.includes(inst.uid),
    });
    if (cardConditionGlow(state, def)) cardButton.classList.add('condition-glow');
    cardButton.classList.add('card', `color-${def.color}`, `rarity-${def.rarity}`);
    if (upgraded) cardButton.classList.add('upgraded');
    cardButton.dataset.uid = inst.uid;
    if (targets.includes(inst.uid)) cardButton.classList.add('target');
    if (selectedNeed > 0 && selectedUid === inst.uid) {
      cardButton.insertAdjacentHTML(
        'beforeend',
        `<span class="target-count">${targets.filter((t) => t !== inst.uid).length} / ${selectedNeed}</span>`,
      );
    }
    cardButton.draggable = true;
    cardButton.addEventListener('dragstart', (event) => {
      dragUid = inst.uid;
      document.body.classList.add('hand-dragging');
      setStageTooltipSuppressed(true);
      cardButton.classList.add('dragging');
      event.dataTransfer?.setData('text/plain', inst.uid);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    });
    cardButton.addEventListener('dragend', () => {
        cardButton.classList.remove('dragging');
      dragUid = null;
      document.body.classList.remove('hand-dragging');
      setStageTooltipSuppressed(false);
    });
    cardButton.addEventListener('click', () => onHandClick(inst.uid));
    if (inst.locked) {
      cardButton.classList.add('is-locked');
      cardButton.insertAdjacentHTML('beforeend', `<span class="appraisal-tag is-fake">雪豹封锁</span>`);
    }
    if (inst.appraisal) {
      cardButton.insertAdjacentHTML('beforeend', `<span class="appraisal-tag is-${inst.appraisal}">${inst.appraisal === 'real' ? '开门真品' : '一眼假'}</span>`);
    }
    hand.append(cardButton);
  }
  const handCards = hand.querySelectorAll<HTMLElement>('.card.card-instance');
  const shouldDeal = newDeal && animSpeed !== 'turbo' && introShown.has(state);
  if (state.hand.length === 0) {
    hand.append(el('p', 'empty-hint', '手牌已空，结束回合抽新牌。'));
  }
  hand.style.width = '100%';
  requestAnimationFrame(() => {
    layoutHand(hand);
    if (shouldDeal) playDealAnimation(hand);
  });
  hand.onpointerover = (event) => {
    const target = event.target as Element | null;
    const node = target?.closest<HTMLElement>('.card.card-instance');
    if (node && hand.contains(node)) hoverHandCard(hand, node);
  };
  hand.onpointerleave = () => clearHandHover(hand);
  const presentation = takePresentation(state);
  if (presentation.length > 0) void playPresentation(presentation);
  for (const node of handCards) {
    node.addEventListener('animationend', () => layoutHand(hand));
  }

  const detail = el('div', 'card-detail');
  if (selectedDef) {
    const need = targetDemand(selectedDef);
    const chosen = targets.filter((t) => t !== selectedUid).length;
    const extra =
      need > 0
        ? chosen >= need
          ? ` · 目标已选好（${chosen} / ${need}），可以打出`
          : ` · 还需选择 ${need - chosen} 张手牌作为费用/目标（${chosen} / ${need}）`
        : '';
    const blocked = playBlockReason(state, selectedUid ?? '');
    detail.textContent = `${selectedDef.name}：${selectedDef.text}${extra}`;
  } else {
    detail.textContent = '';
  }

  const playRow = el('div', 'play-row');
  const play = el('button', 'primary', '打出卡牌 (Enter)') as HTMLButtonElement;
  play.type = 'button';
  const need = selectedDef ? moveCost(selectedDef) : 0;
  const selectedTargets = targets.filter((uid) => uid !== selectedUid).length;
  play.disabled = !selectedDef || selectedTargets < need;
  play.addEventListener('click', () => {
    const def = selectedDef;
    if (!def) return;
    if (selectedTargets < need) {
      toast(`还需要选择 ${need - selectedTargets} 张手牌作为费用`);
      return;
    }
    playSelected();
  });

  const end = el('button', 'secondary', '结束回合 (Space)') as HTMLButtonElement;
  end.type = 'button';
  end.addEventListener('click', handleEndTurn);

  playRow.append(play);
  const endDock = el('div', 'end-turn-dock');
  endDock.append(end);
  handZone.append(handHead, hand, detail, playRow);

  const piles = el('aside', 'piles bottom-right-controls');
  const drawButton = el('button', 'pile') as HTMLButtonElement;
  drawButton.type = 'button';
  drawButton.innerHTML = `<span class="pile-count">${state.drawPile.length}</span><span>抽牌堆</span>`;
  drawButton.addEventListener('click', () => openPiles(state, 'draw'));
  const discardButton = el('button', 'pile') as HTMLButtonElement;
  discardButton.type = 'button';
  discardButton.innerHTML = `<span class="pile-count">${state.discard.length}</span><span>弃牌堆</span>`;
  discardButton.dataset.pile = 'discard';
  discardButton.addEventListener('click', () => openPiles(state, 'discard'));
  const exhaustButton = el('button', 'pile') as HTMLButtonElement;
  exhaustButton.type = 'button';
  exhaustButton.innerHTML = `<span class="pile-count">${state.exhaust.length}</span><span>消耗堆</span>`;
  exhaustButton.dataset.pile = 'exhaust';
  exhaustButton.addEventListener('click', () => openPiles(state, 'exhaust'));
  const pileStack = el('div', 'pile-stack');
  pileStack.append(discardButton, exhaustButton);
  piles.append(pileStack, endDock);
  const drawDock = el('div', 'draw-dock');
  const logButton = el('button', 'secondary small log-btn', '战斗记录') as HTMLButtonElement;
  logButton.type = 'button';
  logButton.addEventListener('click', () => openLog(state));
  drawDock.append(drawButton, logButton);

  bottom.append(drawDock, handZone, piles);
  const resolutionZone = el('div', 'play-resolution-zone');
  resolutionZone.id = 'play-resolution-zone';
  const dropZone = el('div', 'play-drop-zone');
  dropZone.setAttribute('aria-hidden', 'true');
  dropZone.addEventListener('dragover', (event) => {
    if (!dragUid) return;
    event.preventDefault();
    document.body.classList.toggle('hand-cancel', event.clientY >= window.innerHeight - 240);
  });
  dropZone.addEventListener('dragleave', () => {
    document.body.classList.remove('hand-cancel');
  });
  dropZone.addEventListener('drop', (event) => {
    event.preventDefault();
    const cancel = event.clientY >= window.innerHeight - 240;
    document.body.classList.remove('hand-cancel');
    const uid = dragUid;
    dragUid = null;
    document.body.classList.remove('hand-dragging');
    setStageTooltipSuppressed(false);
    if (!uid || cancel) return;
    tryPlayDrop(uid);
  });
  app.append(hud, board, stage, side, backstage, dropZone, resolutionZone, bottom);
  app.querySelector<HTMLElement>('.play-row .primary')?.setAttribute('id', 'btn-play-card');
  app.querySelector<HTMLElement>('.end-turn-dock .secondary')?.setAttribute('id', 'btn-end-turn');
  root.append(app);
  animateBattleTransitions(state);
}

let stageTooltipPointerBound = false;
function bindStageTooltipPointer(): void {
  if (stageTooltipPointerBound) return;
  stageTooltipPointerBound = true;
  document.addEventListener('pointermove', (event) => {
    const target = event.target as Element | null;
    if (!target?.closest('.stage-member-card')) hideStageMemberTooltip();
  });
}

/** 战斗入场与卡牌移动的视觉反馈；不改变任何游戏状态。 */
const introShown = new WeakSet<CombatState>();
const combatLogSeen = new WeakMap<CombatState, number>();
let seenCombat: CombatState | null = null;
let seenHand = new Set<string>();
let seenBackstage = new Set<string>();

function animateBattleTransitions(state: CombatState): void {
  const freshCombat = seenCombat !== state;
  if (freshCombat) {
    seenCombat = state;
    seenHand = new Set(state.hand.map((item) => item.uid));
    seenBackstage = new Set(state.backstage.map((item) => item.uid));
    if (state.turn === 1 && !introShown.has(state)) {
      introShown.add(state);
      showBattleIntro(state);
    }
    if (animSpeed !== 'turbo') {
      for (const inst of state.backstage) {
        const target = document.querySelector<HTMLElement>(`.mini-card[data-uid="${inst.uid}"]`);
        const enemyBox = document.querySelector<HTMLElement>('.enemy-intro, .battle-top');
        if (target && enemyBox) {
          flyGhost(enemyBox, target, card(inst.cardId), '加入后台');
          target.classList.add('mini-arrive');
        }
      }
    }
    captureBackstageRects(state);
    return;
  }

  const newBackstage = state.backstage.filter((item) => !seenBackstage.has(item.uid));
  for (const inst of newBackstage) {
    const target = document.querySelector<HTMLElement>(`.mini-card[data-uid="${inst.uid}"]`);
    const source = document.querySelector<HTMLElement>('.hand-zone');
    if (target && source && animSpeed !== 'turbo') {
      flyGhost(source, target, card(inst.cardId), '加入后台');
      target.classList.add('mini-arrive');
    }
  }
  if (animSpeed !== 'turbo') {
    for (const [uid, entry] of backstageRects) {
      if (state.backstage.some((item) => item.uid === uid)) {
        const node = document.querySelector<HTMLElement>(`.mini-card[data-uid="${uid}"]`);
        const badge = node?.querySelector<HTMLElement>('.mini-countdown')?.textContent ?? '';
        if (badge && badge !== entry.badge) {
          const pill = node?.querySelector<HTMLElement>('.mini-countdown');
          if (pill) {
            pill.classList.remove('badge-bump');
            void pill.offsetWidth;
            pill.classList.add('badge-bump');
          }
        }
        continue;
      }
      const exhausted = state.exhaust.some((item) => item.uid === uid);
      const status = Boolean(card(entry.cardId).statusCard || card(entry.cardId).statusMorale);
      const proxy = el('div', `mini-card mini-exit${status ? ' is-status' : ''}${exhausted ? ' is-exhaust' : ''}`);
      proxy.style.cssText = `position:fixed;left:${entry.rect.left}px;top:${entry.rect.top}px;width:${entry.rect.width}px;height:${entry.rect.height}px;pointer-events:none;z-index:80;`;
      proxy.innerHTML = `<span class="mini-color ${card(entry.cardId).color}"></span><span>${card(entry.cardId).name}</span>`;
      document.body.append(proxy);
      const anim = proxy.animate(
        [
          { opacity: 1, transform: 'translateX(0) scale(1)', borderColor: exhausted ? 'rgba(160,110,255,.9)' : 'rgba(255,90,90,.95)' },
          { opacity: 1, offset: 0.28, transform: 'translateX(6px) scale(1)', borderColor: exhausted ? 'rgba(160,110,255,.9)' : 'rgba(255,90,90,.95)' },
          { opacity: 0, transform: `translate(${exhausted ? '26px' : '32px'}, -10px) scaleY(.25)`, borderColor: 'rgba(0,0,0,0)' },
        ],
        { duration: 280, easing: 'ease-out', fill: 'forwards' },
      );
      anim.addEventListener('finish', () => proxy.remove());
      anim.addEventListener('cancel', () => proxy.remove());
    }
  }

  const newHand = state.hand.filter((item) => !seenHand.has(item.uid));
  for (const inst of newHand) {
    const target = document.querySelector<HTMLElement>(`.hand .card[data-uid="${inst.uid}"]`);
    const source = document.querySelector<HTMLElement>('.enemy-intro, .battle-top');
    if (target && source && animSpeed !== 'turbo') {
      flyGhost(source, target, card(inst.cardId), '');
      target.classList.add('card-arrive');
    }
  }
  seenHand = new Set(state.hand.map((item) => item.uid));
  seenBackstage = new Set(state.backstage.map((item) => item.uid));
  captureBackstageRects(state);
}

function captureBackstageRects(state: CombatState): void {
  backstageRects = new Map();
  for (const inst of state.backstage) {
    const node = document.querySelector<HTMLElement>(`.mini-card[data-uid="${inst.uid}"]`);
    if (node) {
      backstageRects.set(inst.uid, {
        rect: node.getBoundingClientRect(),
        cardId: inst.cardId,
        badge: node.querySelector<HTMLElement>('.mini-countdown')?.textContent ?? '',
      });
    }
  }
}

function flyGhost(fromEl: HTMLElement, toEl: HTMLElement, def: CardDef, label: string): void {
  const from = fromEl.getBoundingClientRect();
  const to = toEl.getBoundingClientRect();
  const ghost = el('div', `card-ghost ${def.color}`);
  ghost.innerHTML = `<span>${def.name}</span>${label ? `<em>${label}</em>` : ''}`;
  ghost.style.left = `${from.left + from.width / 2 - 46}px`;
  ghost.style.top = `${from.top + from.height / 2 - 30}px`;
  document.body.append(ghost);
  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const duration = animSpeed === 'fast' ? 260 : 420;
  const anim = ghost.animate(
    [
      { transform: 'translate(0,0) scale(1)', opacity: 0.95 },
      { transform: `translate(${dx}px, ${dy}px) scale(0.42)`, opacity: 0.2 },
    ],
    { duration, easing: 'cubic-bezier(.2,.7,.2,1)' },
  );
  anim.onfinish = () => ghost.remove();
}

function animateBandEntrance(): void {
  const members = document.querySelectorAll<HTMLElement>('.stage-member-card');
  members.forEach((member, index) => {
    member.style.animationDelay = `${index * 70}ms`;
    member.classList.add('band-enter');
    window.setTimeout(() => {
      member.style.animationDelay = '';
      member.classList.remove('band-enter');
    }, 420 + index * 70);
  });
}

function playDealAnimation(scope: ParentNode = document): void {
  if (animSpeed === 'turbo') return;
  const cards = Array.from(scope.querySelectorAll<HTMLElement>('.card.card-instance')).filter(
    (card) => card.closest('.hand'),
  );
  cards.forEach((card, index) => {
    const target = card.style.transform;
    const delay = index * 45;
    const clear = (): void => {
      card.style.opacity = '';
    };
    try {
      card.style.opacity = '0';
      const animation = card.animate(
        [
          { transform: `translate(300px, 60px) ${target}`, opacity: 0 },
          { transform: target, opacity: 1 },
        ],
        { duration: 260, delay, easing: 'cubic-bezier(.22,.9,.3,1)', fill: 'both' },
      );
      animation.addEventListener('finish', () => {
        animation.cancel();
        clear();
      });
      animation.addEventListener('cancel', clear);
    } catch {
      clear();
    }
    window.setTimeout(clear, 320 + delay);
  });
}

function replayDealAnimation(): void {
  playDealAnimation();
}

function showBattleIntro(state: CombatState): void {
  const enemy = content.enemies.find((item) => item.id === state.enemyId);
  if (!enemy) return;
  const effectLines = enemy.text
    .split(/[；;。]/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `· ${line}`);
  void runCombatIntro(
    {
      kind: enemy.kind,
      name: enemy.name,
      targetScore: state.targetScore,
      turnLimit: state.turnLimit,
      effectLines,
    },
    animSpeed,
    { onBandEnter: () => animateBandEntrance(), onDealCards: () => replayDealAnimation() },
  );
}

const CONDITION_PILL: Record<string, string> = {
  'b5-a': '弃牌 +3',
  'b5-b': '×1.2',
  'b5-c': '×1.25',
  'b5-d': '+12 分',
  'b5-e': '红牌免费',
};

function conditionPillFor(state: CombatState, c: CharacterDef, seat: number): string | null {
  if (!characterConditionGlow(state, c.id, seat)) return null;
  return CONDITION_PILL[c.id] ?? '条件满足';
}

function lv3PassiveText(c: CharacterDef): string {
  const option = c.lv3Options?.[c.lv3Options.length - 1];
  const passives = option?.passives ?? (option?.passive ? [option.passive] : []);
  if (passives.length === 0) return 'LV3 质变未配置。';
  return passives.map((passive) => passive.text).join('；');
}

function baseOf(state: CombatState, c: CharacterDef): number {
  return c.baseScore + (state.levels[c.id] ?? 0) + (state.heroBonus[c.id] ?? 0);
}

function effectivePassives(state: CombatState, c: CharacterDef): PassiveDef[] {
  return state.passiveOverrides[c.id] ?? [c.passive, ...(c.extraPassives ?? [])];
}

function passiveTextOf(state: CombatState, c: CharacterDef): string {
  return effectivePassives(state, c)
    .map((passive) => passive.text)
    .join('；');
}

function moveCost(def: CardDef): number {
  return def.cost.kind === 'moveHandToBackstage' ? def.cost.count : 0;
}

/** 这张牌需要玩家预先指定多少张其他手牌（费用 + 置入后台）。弃牌在结算后另选。 */
function targetDemand(def: CardDef): number {
  return moveCost(def);
}

function costLabel(def: CardDef): string {
  if (def.cost.kind === 'moveHandToBackstage') return `移${def.cost.count}`;
  if (def.cost.kind === 'discardBackstage') return `解放${def.cost.count}`;
  return '—';
}

function shakeHandCard(uid: string): void {
  const node = document.querySelector<HTMLElement>(`.hand .card[data-uid="${uid}"]`);
  if (!node) return;
  node.classList.remove('card-denied');
  void node.offsetWidth;
  node.classList.add('card-denied');
  window.setTimeout(() => node.classList.remove('card-denied'), 220);
}

function onHandClick(uid: string): void {
  if (!combat) return;
  if (resolution) {
    resolution.chosen = resolution.chosen === uid ? null : uid;
    document.querySelectorAll('.hand .card').forEach((node) => {
      node.classList.toggle('selected', (node as HTMLElement).dataset.uid === resolution?.chosen);
    });
    const confirm = document.querySelector<HTMLButtonElement>('.resolution-actions .primary');
    if (confirm) confirm.disabled = resolution.chosen === null;
    return;
  }
  if (!selectedUid) {
    const blocked = playBlockReason(combat, uid);
    if (blocked) {
      playBlockedSound();
      shakeHandCard(uid);
      toast(blocked);
    }
  }
  if (selectedUid === uid) {
    selectedUid = null;
    targets = [];
    renderBattle();
    return;
  }
  if (selectedUid) {
    const selectedCard = combat.hand.find((item) => item.uid === selectedUid);
    const def = selectedCard ? card(selectedCard.cardId) : null;
    const need = def ? targetDemand(def) : 0;
    if (need > 0 && !targets.includes(uid)) {
      const chosen = targets.filter((t) => t !== selectedUid);
      if (chosen.length >= need) {
        toast(`这张牌需要 ${need} 张其他手牌作为目标`);
        return;
      }
      targets = [...targets, uid];
      renderBattle();
      return;
    }
    if (targets.includes(uid)) {
      targets = targets.filter((t) => t !== uid);
      renderBattle();
      return;
    }
  }
  selectedUid = uid;
  targets = [];
  const picked = combat.hand.find((item) => item.uid === uid);
  const pickedDef = picked ? card(picked.cardId) : null;
  const demand = pickedDef ? moveCost(pickedDef) : 0;
  if (demand > 0) {
    // 自动用当前固定分最低的其他手牌垫付费用，玩家仍可点击替换。
    const pool = combat.hand
      .filter((item) => item.uid !== uid)
      .sort((a, b) => fixedScoreOf(card(a.cardId)) - fixedScoreOf(card(b.cardId)));
    targets = pool.slice(0, demand).map((item) => item.uid);
  }
  renderBattle();
}

/** 出牌后在舞台中央短暂展示，帮助玩家确认刚打出的牌。 */
/** 把出牌瞬间的手牌克隆飞向弃牌堆；仅动画，不改状态。 */
function flyCardToDiscard(uid: string): void {
  if (animSpeed === 'turbo') return;
  const source = document.querySelector<HTMLElement>(`.hand .card[data-uid="${uid}"]`);
  const target = document.querySelector<HTMLElement>('[data-pile="discard"]');
  if (!source || !target) return;
  const from = source.getBoundingClientRect();
  const to = target.getBoundingClientRect();
  const ghost = source.cloneNode(true) as HTMLElement;
  ghost.className = 'card card-ghost';
  ghost.style.left = from.left + 'px';
  ghost.style.top = from.top + 'px';
  ghost.style.width = from.width + 'px';
  ghost.style.height = from.height + 'px';
  document.body.append(ghost);
  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const duration = animSpeed === 'fast' ? 180 : 260;
  ghost
    .animate(
      [
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) scale(0.32)`, opacity: 0.15 },
      ],
      { duration, easing: 'cubic-bezier(.4,0,.7,1)', fill: 'forwards' },
    )
    .addEventListener('finish', () => ghost.remove());
}

/** 结算效果点击反查：高亮对应角色/手牌/遗物，仅视觉反馈。 */
function flashSource(name: string): void {
  const char = content.characters.find((item) => item.displayName === name);
  const targets: HTMLElement[] = [];
  if (char) {
    const node = document.querySelector<HTMLElement>(`.char-card[data-char="${char.id}"]`);
    if (node) targets.push(node);
  }
  for (const node of document.querySelectorAll<HTMLElement>('.hand .card')) {
    if (node.querySelector('.card-name')?.textContent === name) targets.push(node);
  }
  for (const node of document.querySelectorAll<HTMLElement>('.source-chip')) {
    if ((node.textContent ?? '').includes(name)) targets.push(node);
  }
  for (const node of document.querySelectorAll<HTMLElement>('.relic-chip')) {
    if ((node.textContent ?? '').includes(name) || (node.title ?? '').includes(name)) targets.push(node);
  }
  for (const node of targets) {
    node.classList.add('source-flash');
    window.setTimeout(() => node.classList.remove('source-flash'), 700);
  }
}

function showPlayedCard(def: CardDef, scoreDelta: number): void {
  const node = el('div', `played-float ${def.color}`);
  node.innerHTML = `<span class="played-color">${COLOR_LABEL[def.color] ?? def.color}</span>
    <strong>${def.name}</strong>${scoreDelta !== 0 ? `<em>${scoreDelta > 0 ? '+' : ''}${scoreDelta} 分</em>` : ''}`;
  document.body.append(node);
  window.setTimeout(() => node.remove(), animSpeed === 'turbo' ? 350 : 900);
}

function canUndoPlay(def: CardDef): boolean {
  const choiceIndex = def.effects.findIndex(
    (effect) => effect.kind === 'discard' || effect.kind === 'moveToBackstage' || effect.kind === 'recoverFromDiscard',
  );
  if (choiceIndex < 0) return false;
  const infoIndex = def.effects.findIndex(
    (effect) =>
      effect.kind === 'draw' ||
      effect.kind === 'generate' ||
      effect.kind === 'shuffleDiscardDraw' ||
      effect.kind === 'discardThenDrawSame',
  );
  return infoIndex < 0 || choiceIndex < infoIndex;
}

function cancelResolution(state: CombatState): boolean {
  if (!undoSnapshot) return false;
  Object.assign(state, undoSnapshot);
  undoSnapshot = null;
  closeResolution();
  persist();
  renderBattle();
  return true;
}

function openBackstageCostChooser(state: CombatState, need: number): void {
  const valid = state.backstage.filter((inst) => {
    const def = card(inst.cardId);
    return !def.statusCard && !def.statusMorale;
  });
  const layer = el('div', 'resolution-layer discard-layer');
  layer.innerHTML = '<div class="resolution-backdrop"></div><div class="discard-window"><p class="discard-window-title">选择后台费用</p><p class="discard-window-hint">选择 ' + need + ' 张后台牌，点击确定后打出。</p><div class="discard-pick"></div><div class="resolution-actions"><button type="button" class="secondary" data-cost="cancel">取消</button><button type="button" class="primary" data-cost="confirm" disabled>确定</button></div></div>';
  const grid = layer.querySelector<HTMLElement>('.discard-pick');
  const confirm = layer.querySelector<HTMLButtonElement>('[data-cost="confirm"]');
  const chosen: string[] = [];
  for (const inst of valid) {
    const view = combatCardView(state, inst);
    const node = createCardInstanceEl(view, { def: card(inst.cardId), currentScore: view.currentScore });
    node.classList.add('discard-choice');
    node.addEventListener('click', () => {
      const at = chosen.indexOf(inst.uid);
      if (at >= 0) chosen.splice(at, 1);
      else if (chosen.length < need) chosen.push(inst.uid);
      node.classList.toggle('selected', at < 0);
      if (confirm) confirm.disabled = chosen.length !== need;
    });
    grid?.append(node);
  }
  layer.querySelector('[data-cost="cancel"]')?.addEventListener('click', () => layer.remove());
  layer.querySelector('[data-cost="confirm"]')?.addEventListener('click', () => {
    if (chosen.length !== need) return;
    backstageCostUids = [...chosen];
    layer.remove();
    playSelected();
  });
  root.append(layer);
}

function playSelected(): void {
  const state = combat;
  if (!state || !selectedUid || battleBusy || isPresenting()) return;
  if (state.phase !== 'player' || document.querySelector('.settlement-overlay')) return;
  const beforeLog = state.log.length;
  const uid = selectedUid;
  const selected = state.hand.find((item) => item.uid === uid);
  const def = selected ? card(selected.cardId) : null;
  const need = def ? moveCost(def) : 0;
  const effectDiscards = def
    ? def.effects.reduce(
        (sum, effect) =>
          sum +
          (effect.kind === 'discard' ? effect.count : effect.kind === 'discardThenDrawSame' ? effect.max : 0),
        0,
      )
    : 0;
  const required = need;
  if (required > 0 && targets.filter((t) => t !== uid).length < required) {
    toast(`需要先选择 ${required} 张其他手牌作为费用`);
    return;
  }
  if (
    def &&
    (def.cost.kind === 'discardBackstage' || def.cost.kind === 'exhaustBackstage') &&
    def.cost.position === 'choose' &&
    !backstageCostUids
  ) {
    openBackstageCostChooser(state, def.cost.count);
    return;
  }
  const poolBefore = state.scoreCard + state.scorePassive - state.scorePenalty;
  const multBefore = state.baseMultiplier * state.multipliers.reduce((product, value) => product * value, 1);
  const costUids = targets.slice(0, need);
  undoSnapshot = def && canUndoPlay(def) ? structuredClone(state) : null;
  const result = playCard(state, uid, {
    costUids,
    backstageCostUids: backstageCostUids ?? undefined,
    deferDiscard: effectDiscards > 0,
  });
  backstageCostUids = null;
  if (!result.ok) {
    undoSnapshot = null;
    toast(result.error ?? '无法打出');
    return;
  }
  if (def) playCardSound(def.color);
  selectedUid = null;
  targets = [];
  battleBusy = true;
  flyCardToDiscard(uid);
  persist();
  const playedEntry = state.playedThisTurn.at(-1);
  if (def) showPlayedCard(def, playedEntry?.scoreDelta ?? 0);
  document.querySelector('.hand .card.selected')?.classList.add('card-leaving');
  const delay = animSpeed === 'turbo' ? 0 : animSpeed === 'fast' ? 90 : 160;
  window.setTimeout(() => {
    renderBattle();
    const poolAfter = state.scoreCard + state.scorePassive - state.scorePenalty;
    const multAfter = state.baseMultiplier * state.multipliers.reduce((product, value) => product * value, 1);
    if (poolAfter !== poolBefore) floatDelta(`${poolAfter > poolBefore ? '+' : ''}${poolAfter - poolBefore} 分`, 'pool', poolAfter > poolBefore);
    if (multAfter !== multBefore) floatDelta(`×${multAfter.toFixed(2)}`, 'mult', true);
    if ((playedEntry?.scoreDelta ?? 0) >= state.targetScore * 0.3 || multAfter >= 2.5) triggerBurst();
    if (state.totalScore >= state.targetScore) markCleared();
    openNextChoice(state);
    if (state.pendingQueue.length === 0 && state.pendingDiscard === 0 && state.pendingMove === 0 && state.pendingRecover === 0) {
      undoSnapshot = null;
    }
    flashPassives(state, beforeLog);
    flashEquips(state, beforeLog);
    flashNotices(state, beforeLog);
    battleBusy = false;
  }, delay);
}

/** 按队列顺序打开下一个待选请求。 */
function openNextChoice(state: CombatState): void {
  const next = state.pendingQueue[0];
  const kind = next?.kind ?? (state.pendingRecover > 0 ? 'recover' : state.pendingDiscard > 0 ? 'discard' : null);
  if (kind === 'discard' && state.hand.length === 0) {
    resolvePendingDiscard(state);
    persist();
    renderBattle();
    openNextChoice(state);
    return;
  }
  if (kind === 'recover') openRecoverChooser(state);
  else if (kind === 'discard') openDiscardChooser(state);
  else if (kind === 'move') openMoveChooser(state);
}

/** 基础回收：从弃牌堆选择指定张数置入后台。 */
/** 置入后台：从手牌中选择指定张数放入后台。 */
function openMoveChooser(state: CombatState): void {
  beginResolution(state, 'move', '选择 1 张手牌加入后台顶');
}


function openDiscardWindow(state: CombatState, hint: string): void {
  const layer = el('div', 'resolution-layer discard-layer');
  layer.innerHTML = `
    <div class="resolution-backdrop"></div>
    <div class="discard-window">
      <p class="discard-window-title">选择 1 张弃牌</p>
      <p class="discard-window-hint">${hint} · 点击下方卡牌实例选择</p>
      <div class="discard-pick"></div>
      <div class="resolution-actions">
        <button type="button" class="secondary" data-discard="cancel">取消</button>
        <button type="button" class="primary" data-discard="confirm" disabled>确定</button>
      </div>
    </div>`;
  const grid = layer.querySelector<HTMLElement>('.discard-pick');
  const confirm = layer.querySelector<HTMLButtonElement>('[data-discard="confirm"]');
  const chosen = { uid: null as string | null };
  for (const inst of state.hand) {
    const view = combatCardView(state, inst);
    const node = createCardInstanceEl(view, {
      def: card(inst.cardId),
      currentScore: view.currentScore,
    });
    node.classList.add('discard-choice');
    node.addEventListener('click', () => {
      chosen.uid = inst.uid;
      grid?.querySelectorAll('.card').forEach((item) => item.classList.toggle('selected', item === node));
      if (confirm) confirm.disabled = false;
    });
    grid?.append(node);
  }
  layer.querySelector('[data-discard="cancel"]')?.addEventListener('click', () => {
    if (cancelResolution(state)) return;
    chosen.uid = null;
    grid?.querySelectorAll('.card').forEach((item) => item.classList.remove('selected'));
    if (confirm) confirm.disabled = true;
  });
  layer.querySelector('[data-discard="confirm"]')?.addEventListener('click', () => {
    if (!chosen.uid) return;
    undoSnapshot = null;
    resolvePendingDiscard(state, [chosen.uid]);
    persist();
    resolution = null;
    layer.remove();
    document.getElementById('combat-scene')?.classList.remove('resolution-active', 'recover-mode');
    renderBattle();
    openNextChoice(state);
  });
  resolution = { kind: 'discard', chosen: null, layer };
  root.append(layer);
  document.getElementById('combat-scene')?.classList.add('resolution-active');
  document.getElementById('combat-scene')?.classList.remove('recover-mode');
}

function beginResolution(state: CombatState, kind: ResolutionKind, hint: string): void {
  closeResolution();
  if (kind === 'discard') {
    openDiscardWindow(state, hint);
    return;
  }
  const held = state.effectCursor?.card;
  const def = held ? card(held.cardId) : null;
  const layer = el('div', 'resolution-layer');
  layer.innerHTML = `
    <div class="resolution-backdrop"></div>
    <div class="resolution-focus">
      <div class="held-card ${def?.color ?? ''}">
        <span class="held-cost">${def ? (def.color === 'red' ? '红' : def.color === 'yellow' ? '黄' : '蓝') : ''}</span>
        <strong>${def?.name ?? '演奏中'}</strong>
        <p>${def?.text ?? ''}</p>
      </div>
      <p class="resolution-hint">${hint} · 点击手牌选择</p>
      <div class="resolution-actions">
        <button type="button" class="secondary" data-resolve="cancel">取消</button>
        <button type="button" class="primary" data-resolve="confirm" disabled>确定</button>
      </div>
    </div>`;
  layer.querySelector('[data-resolve="cancel"]')?.addEventListener('click', () => {
    if (cancelResolution(state)) return;
    if (!resolution) return;
    resolution.chosen = null;
    document.querySelectorAll('.hand .card').forEach((node) => node.classList.remove('selected'));
    const confirm = layer.querySelector<HTMLButtonElement>('[data-resolve="confirm"]');
    if (confirm) confirm.disabled = true;
  });
  layer.querySelector('[data-resolve="confirm"]')?.addEventListener('click', () => {
    const uid = resolution?.chosen;
    if (!uid) return;
    undoSnapshot = null;
    if (kind === 'move') resolvePendingMove(state, uid);
    else resolvePendingDiscard(state, [uid]);
    persist();
    resolution = null;
    layer.remove();
    document.getElementById('combat-scene')?.classList.remove('resolution-active', 'recover-mode');
    renderBattle();
    openNextChoice(state);
  });
  resolution = { kind, chosen: null, layer };
  mountResolutionLayer(layer);
  document.getElementById('combat-scene')?.classList.add('resolution-active');
  document.getElementById('combat-scene')?.classList.remove('recover-mode');
}

function mountResolutionLayer(layer: HTMLElement): void {
  const zone = document.getElementById('play-resolution-zone');
  if (zone) {
    zone.style.display = 'block';
    layer.classList.add('slotted');
    zone.append(layer);
    return;
  }
  root.append(layer);
}

function closeResolution(): void {
  if (resolution) resolution.layer.remove();
  const zone = document.getElementById('play-resolution-zone');
  if (zone) zone.style.display = 'none';
  resolution = null;
  document.getElementById('combat-scene')?.classList.remove('resolution-active');
}

function openRecoverChooser(state: CombatState): void {
  document.querySelector('.toast')?.remove();
  const held = state.effectCursor?.card;
  const def = held ? card(held.cardId) : null;
  const layer = el('div', 'resolution-layer recover-layer');
  const chosen = { uid: null as string | null };
  layer.innerHTML = `
    <div class="resolution-backdrop"></div>
    <div class="resolution-focus recover-focus">
      <div class="held-card ${def?.color ?? ''}">
        <span class="held-cost">回收</span>
        <strong>${def?.name ?? '演奏中'}</strong>
        <p>${def?.text ?? ''}</p>
      </div>
      <p class="resolution-hint">从弃牌堆选择 1 张加入后台顶</p>
      <div class="recover-strip"></div>
      <div class="resolution-actions">
        <button type="button" class="secondary" data-resolve="cancel">取消</button>
        <button type="button" class="primary" data-resolve="confirm" disabled>确定</button>
      </div>
    </div>`;
  const strip = layer.querySelector<HTMLElement>('.recover-strip')!;
  const confirm = layer.querySelector<HTMLButtonElement>('[data-resolve="confirm"]')!;
  if (state.discard.length === 0) {
    strip.append(el('p', 'settle-effect-empty', '弃牌堆为空'));
  }
  for (const inst of [...state.discard].reverse()) {
    const cardDef = card(inst.cardId);
    const view = combatCardView(state, inst);
    const button = createCardInstanceEl(view, {
      def: cardDef,
      currentScore: view.currentScore,
    });
    button.classList.add('recover-card');
    button.addEventListener('click', () => {
      strip.querySelectorAll('.card').forEach((node) => node.classList.remove('selected'));
      button.classList.add('selected');
      chosen.uid = inst.uid;
      confirm.disabled = false;
    });
    strip.append(button);
  }
  layer.querySelector('[data-resolve="cancel"]')?.addEventListener('click', () => {
    if (cancelResolution(state)) return;
    chosen.uid = null;
    strip.querySelectorAll('.card').forEach((node) => node.classList.remove('selected'));
    confirm.disabled = true;
  });
  layer.querySelector('[data-resolve="confirm"]')?.addEventListener('click', () => {
    if (!chosen.uid) return;
    undoSnapshot = null;
    resolvePendingRecover(state, chosen.uid);
    persist();
    layer.remove();
    document.getElementById('combat-scene')?.classList.remove('resolution-active');
    renderBattle();
    openNextChoice(state);
  });
  document.getElementById('combat-scene')?.classList.add('resolution-active', 'recover-mode');
  root.append(layer);
}

function openDiscardChooser(state: CombatState): void {
  beginResolution(state, 'discard', `选择 ${state.pendingDiscard} 张手牌弃置`);
}

function flashPassives(state: CombatState, from: number): void {
  const names = new Set<string>();
  for (const line of state.log.slice(from)) {
    const match = /被动(?:触发|结算)：(.+?)「/.exec(line);
    if (match?.[1]) names.add(match[1]);
  }
  if (names.size === 0) return;
  for (const node of root.querySelectorAll<HTMLElement>('[data-char]')) {
    const id = node.dataset.char;
    if (!id) continue;
    const c = charById.get(id);
    if (c && names.has(c.displayName)) {
      node.classList.add('flash');
      const pop = el('span', 'passive-pop', '被动');
      node.append(pop);
      window.setTimeout(() => {
        node.classList.remove('flash');
        pop.remove();
      }, 1300);
    }
  }
}

function flashNotices(state: CombatState, from: number): void {
  const line = state.log.slice(from).find((entry) => /手牌已满|后台已满/.test(entry));
  if (line) toast(line);
}

function flashEquips(state: CombatState, from: number): void {
  const names = new Set<string>();
  for (const line of state.log.slice(from)) {
    const match = /装备生效：(.+?)「/.exec(line);
    if (match?.[1]) names.add(match[1]);
  }
  if (names.size === 0) return;
  for (const node of root.querySelectorAll<HTMLElement>('.mini-card')) {
    const text = node.textContent ?? '';
    if ([...names].some((name) => text.includes(name))) {
      node.classList.add('flash');
      window.setTimeout(() => node.classList.remove('flash'), 1100);
    }
  }
}

/** ---- 回合结束与结算动画 ---- */

function handleEndTurn(): void {
  const state = combat;
  if (!state || state.phase !== 'player' || battleBusy || isPresenting()) return;
  if (document.querySelector('.settlement-overlay')) return;
  battleBusy = true;
  selectedUid = null;
  targets = [];
  const beforeTotal = state.totalScore;
  const beforeLog = state.log.length;
  endTurn(state);
  flashEquips(state, beforeLog);
  flashNotices(state, beforeLog);
  persist();
  const breakdown = state.lastBreakdown;
  if (!breakdown) {
    battleBusy = false;
    renderBattle();
    return;
  }
  animateTurnSettlement(breakdown, beforeTotal, afterCombat);
}

/** 战斗动作用完后：推进单局状态并切换界面。 */
function afterCombat(): void {
  battleBusy = false;
  if (!run) {
    renderResult();
    return;
  }
  settleBattle(run);
  persist();
  if (run.phase === 'reward') {
    renderReward();
  } else if (run.phase === 'won' || run.phase === 'lost') {
    renderResult();
  } else {
    combat = run.combat;
    renderBattle();
  }
}

let lastPlayPool = 0;
let lastPlayMult = 1;

/** 出牌阶段计分板随每次结算平滑滚动。 */
let burstTimer = 0;

/** 高热爆发：单次得分达到目标 30% 或总倍率 ≥2.5 时短暂点亮倍率框与屏幕暗角。 */
function triggerBurst(): void {
  const block = document.querySelector<HTMLElement>('.score-block[data-mult]');
  if (block) {
    block.classList.remove('burst-hot');
    void block.offsetWidth;
    block.classList.add('burst-hot');
    window.setTimeout(() => block.classList.remove('burst-hot'), 900);
  }
  document.body.classList.remove('burst-screen');
  void document.body.offsetWidth;
  document.body.classList.add('burst-screen');
  window.clearTimeout(burstTimer);
  burstTimer = window.setTimeout(() => document.body.classList.remove('burst-screen'), 760);
}

function markCleared(): void {
  const bar = document.querySelector<HTMLElement>('#score-bar');
  bar?.classList.add('is-cleared');
  if (bar && !bar.querySelector('.clear-mark')) {
    const mark = el('b', 'clear-mark', 'CLEAR!');
    bar.append(mark);
  }
}

function animatePlayScore(strip: HTMLElement, pool: number, state: CombatState): void {  const mult = state.baseMultiplier * state.multipliers.reduce((product, value) => product * value, 1) * (state.bossMultFactor ?? 1);
  const poolNode = strip.querySelector<HTMLElement>('#board-base-score');
  const multNode = strip.querySelector<HTMLElement>('#board-mult-score');
  if (state.phase !== 'player' || pool < lastPlayPool || pool === 0) {
    lastPlayPool = pool;
    lastPlayMult = mult;
    return;
  }
  if (poolNode && pool > lastPlayPool) {
    poolNode.textContent = String(lastPlayPool);
    animateNumberText(poolNode, lastPlayPool, pool, animSpeed === 'turbo' ? 0 : 260, (value) => String(Math.round(value)));
    poolNode.classList.remove('score-pulse');
    void poolNode.offsetWidth;
    poolNode.classList.add('score-pulse');
  }
  if (multNode && mult !== lastPlayMult) {
    multNode.textContent = `×${lastPlayMult.toFixed(2)}`;
    animateNumberText(multNode, lastPlayMult, mult, animSpeed === 'turbo' ? 0 : 260, (value) => `×${value.toFixed(2)}`);
    multNode.classList.remove('score-pulse');
    void multNode.offsetWidth;
    multNode.classList.add('score-pulse');
  }
  lastPlayPool = pool;
  lastPlayMult = mult;
}

function animateNumberText(
  node: HTMLElement,
  from: number,
  to: number,
  ms: number,
  format: (value: number) => string,
  onStep?: (value: number) => void,
): void {
  if (ms <= 0) {
    node.textContent = format(to);
    onStep?.(to);
    return;
  }
  const start = performance.now();
  let lastStep = Number.NaN;
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / ms);
    const eased = 1 - (1 - t) ** 3;
    const value = t >= 1 ? to : from + (to - from) * eased;
    node.textContent = format(value);
    const stepped = Math.round(value);
    if (stepped !== lastStep) {
      lastStep = stepped;
      onStep?.(stepped);
    }
    if (t < 1) window.requestAnimationFrame(tick);
  };
  window.requestAnimationFrame(tick);
}

/** 本回合得分的老虎机式滚动：高频随机数字后落到最终值。 */
function slotRoll(node: HTMLElement, to: number, ms: number): void {
  if (ms <= 0) {
    node.textContent = String(to);
    return;
  }
  const end = performance.now() + ms;
  const timer = window.setInterval(() => {
    if (performance.now() >= end) {
      window.clearInterval(timer);
      node.textContent = String(to);
      return;
    }
    node.textContent = String(Math.floor(Math.random() * Math.max(1, to) * 1.35));
  }, 38);
}

/** 在计分条旁飘出本次变化，纯表现。 */
function floatDelta(text: string, kind: 'pool' | 'mult', up: boolean): void {
  const strip = document.querySelector('.score-strip');
  const host = strip?.querySelector(kind === 'mult' ? '[data-mult]' : '[data-pool]');
  if (!host) return;
  const node = el('span', `delta-pop ${kind} ${up ? 'up' : 'down'}`, text);
  host.append(node);
  window.setTimeout(() => node.remove(), 950);
}

/** 不弹结算窗：分数条依次滚动基础分、倍率、总分，并做放大反馈。 */
function animateTurnSettlement(breakdown: ScoreBreakdown, beforeTotal: number, done: () => void): void {
  const strip = document.querySelector('.score-strip');
  const poolNode = strip?.querySelector<HTMLElement>('[data-pool] strong') ?? null;
  const multNode = strip?.querySelector<HTMLElement>('[data-mult] strong') ?? null;
  const turnNode = strip?.querySelector<HTMLElement>('[data-turn] strong') ?? null;
  const turnBlock = strip?.querySelector<HTMLElement>('[data-turn]') ?? null;
  const totalNode = document.querySelector<HTMLElement>('[data-total]');
  const barFill = document.querySelector<HTMLElement>('#score-bar i');
  const duration = animSpeed === 'turbo' ? 0 : animSpeed === 'fast' ? 220 : 380;
  const gap = duration === 0 ? 40 : 120;
  const multProduct = breakdown.baseMultiplier * breakdown.multipliers.reduce((product, value) => product * value, 1);

  const pulse = (node: HTMLElement | null) => {
    if (!node) return;
    node.classList.remove('score-pop');
    void node.offsetWidth;
    node.classList.add('score-pop');
  };

  document.querySelector('.settle-effects')?.remove();
  const effectRows: { row: HTMLButtonElement; source: string; type: CombatEvent['type'] }[] = [];
  {
    const panel = el('aside', 'settle-effects');
    panel.append(el('p', 'eyebrow', '本次演奏效果'));
    const entries = (() => {
      const merged = new Map<string, { source: string; label: string; type: CombatEvent['type']; change: number; count: number }>();
      for (const item of combat?.lastEvents ?? []) {
        const key = `${item.source}|${item.type}`;
        const existing = merged.get(key);
        if (existing) {
          existing.change += item.change;
          existing.count += 1;
        } else {
          merged.set(key, { source: item.source, label: item.label, type: item.type, change: item.change, count: 1 });
        }
      }
      return [...merged.values()].slice(0, 6);
    })();
    if (entries.length === 0) {
      panel.append(el('p', 'settle-effect-empty', '本回合没有额外数值变化'));
    } else {
      for (const item of entries) {
        const row = el('button', 'settle-effect') as HTMLButtonElement;
        row.type = 'button';
        row.addEventListener('click', () => {
          row.classList.add('source-flash');
          window.setTimeout(() => row.classList.remove('source-flash'), 900);
          flashSource(item.source);
        });
        row.append(el('span', '', item.source));
        const sign = item.change >= 0 ? '+' : '';
        const suffix = item.type === 'score' ? '' : item.type === 'mult' ? '×' : '';
        const times = item.count > 1 ? ` ×${item.count}` : '';
        row.append(el('em', '', `${item.label}${times} ${sign}${item.change.toFixed(item.type === 'score' ? 0 : 2)}${suffix}`));
        panel.append(row);
        effectRows.push({ row, source: item.source, type: item.type });
      }
    }
    document.body.append(panel);
    window.setTimeout(() => panel.remove(), 2400);
  }
  const per = breakdown.perCharacter;
  let poolValue = breakdown.cardPool ?? Math.max(0, breakdown.addPool - breakdown.base);
  if (poolNode) poolNode.textContent = String(poolValue);
  const step = animSpeed === 'turbo' ? 0 : animSpeed === 'fast' ? 170 : 340;
  let turnValue = 0;
  if (turnNode) turnNode.textContent = '0';
  let multShown = false;
  let finished = false;
  let tickTimer: number | null = null;
  const flashNeighbor = (index: number, amount: number): void => {
    if (index < 0 || index >= per.length) return;
    const node = document.querySelectorAll<HTMLElement>('.stage-member-card')[index];
    if (!node) return;
    node.classList.add('neighbor-buff');
    window.setTimeout(() => node.classList.remove('neighbor-buff'), 650);
    const float = el('div', 'trigger-float neighbor-float');
    const rect = node.getBoundingClientRect();
    float.style.left = `${rect.left + rect.width / 2}px`;
    float.style.top = `${rect.top}px`;
    float.textContent = `+${amount} 基础分`;
    document.body.append(float);
    window.setTimeout(() => float.remove(), 900);
  };
  const timers: number[] = [];
  const later = (fn: () => void, ms: number): void => {
    timers.push(window.setTimeout(fn, ms));
  };
  const skip = el('button', 'settle-skip', '跳过') as HTMLButtonElement;
  skip.type = 'button';
  const finish = (): void => {
    if (finished) return;
    finished = true;
    timers.forEach((timer) => window.clearTimeout(timer));
    skip.remove();
    clearActive();
    if (poolNode) poolNode.textContent = String(breakdown.addPool);
    if (multNode) multNode.textContent = '×' + multProduct.toFixed(2);
    if (turnNode) turnNode.textContent = String(breakdown.total);
    if (totalNode) totalNode.textContent = String(beforeTotal + breakdown.total);
    if (beforeTotal + breakdown.total >= (combat?.targetScore ?? Infinity)) {
      markCleared();
      playClearSound();
    }
    done();
  };
  skip.addEventListener('click', finish);
  document.body.append(skip);
  const clearActive = (): void => {
    document.querySelectorAll('.char-settle-tip').forEach((node) => node.remove());
    document.querySelectorAll('.stage-member-card.active').forEach((node) => node.classList.remove('active'));
    effectRows.forEach(({ row }) => row.classList.remove('source-active'));
  };
  const activateRows = (match: (item: { source: string; type: CombatEvent['type'] }) => boolean): void => {
    effectRows.forEach(({ row, source, type }) => row.classList.toggle('source-active', match({ source, type })));
  };
  const runCharacters = (index: number): void => {
    if (index >= per.length) {
      clearActive();
      startNumbers();
      return;
    }
    const entry = per[index]!;
    clearActive();
    const cardNode = document.querySelector<HTMLElement>(`.stage-member-card[data-char="${entry.characterId}"]`);
    cardNode?.classList.add('active', 'firing');
    if (cardNode) window.setTimeout(() => cardNode.classList.remove('firing'), 360);
    activateRows((item) => item.source === character(entry.characterId).displayName);
    const nextPool = poolValue + entry.baseScore;
    if (poolNode) {
      animateNumberText(poolNode, poolValue, nextPool, Math.max(160, duration * 0.6), (value) => String(Math.round(value)), () => playTickSound());
      pulse(poolNode);
    }
    poolValue = nextPool;
    const turnGain = Math.round(entry.baseScore * multProduct);
    if (turnNode) {
      animateNumberText(turnNode, turnValue, turnValue + turnGain, Math.max(140, duration * 0.55), (value) => String(Math.round(value)), () => playTickSound());
      pulse(turnNode);
    }
    turnValue += turnGain;
    if (!multShown && multNode && multProduct > 1) {
      multShown = true;
      const from = Number((multNode.textContent ?? '×1').replace('×', '')) || 1;
      animateNumberText(multNode, from, multProduct, Math.max(180, duration * 0.7), (value) => '×' + value.toFixed(2));
      pulse(multNode);
    }
    playSettleStep(index, multProduct);
    if (entry.baseScore * multProduct >= (combat?.targetScore ?? Infinity) * 0.3) triggerBurst();
    if (cardNode) {
      const ch = character(entry.characterId);
      const passiveFired = (combat?.lastEvents ?? []).some((event) => event.source === ch.displayName);
      const tip = el('span', 'char-settle-tip');
      tip.innerHTML = `<b>+${entry.baseScore} 基础分${passiveFired ? ' · 被动触发' : ''}</b>${
        passiveFired ? `<span>${combat ? passiveTextOf(combat, ch) : ch.passive.text}</span>` : ''
      }`;
      cardNode.append(tip);
      if (entry.characterId === 'b5-b' && index === 2 && (combat?.levels['b5-b'] ?? 0) >= 1) {
        const bonus = (combat?.levels['b5-b'] ?? 0) >= 3 ? 4 : 2;
        flashNeighbor(index - 1, bonus);
        flashNeighbor(index + 1, bonus);
      }
    }
    later(() => runCharacters(index + 1), step);
  };
  const startNumbers = (): void => {
    activateRows((item) => item.type === 'score');
    if (poolNode) {
      animateNumberText(poolNode, poolValue, breakdown.addPool, duration, (value) => String(Math.round(value)), () => playTickSound());
      pulse(poolNode);
    }
    const multStart = Number((multNode?.textContent ?? '×1').replace('×', '')) || 1;
    later(() => {
      activateRows((item) => item.type !== 'score');
      if (multNode) {
        playMultiplierSound();
        animateNumberText(multNode, multStart, multProduct, duration, (value) => '×' + value.toFixed(2));
        pulse(multNode);
      }
      later(() => {
        if (turnNode) {
          slotRoll(turnNode, breakdown.total, duration);
          turnBlock?.classList.add('hit');
          window.setTimeout(() => turnBlock?.classList.remove('hit'), 520);
        }
        later(() => {
          if (totalNode) {
            animateNumberText(totalNode, beforeTotal, beforeTotal + breakdown.total, duration, (value) => String(Math.round(value)), () => playTickSound());
            if (barFill) {
              barFill.style.width = Math.min(100, ((beforeTotal + breakdown.total) / (combat?.targetScore || 1)) * 100) + '%';
            }
            pulse(totalNode);
          }
          later(finish, duration + 320);
        }, duration + gap);
      }, duration + gap);
    }, duration + gap);
  };
  runCharacters(0);
}


/** 战斗中只读路线图：展示已走/当前/后续，不允许跳转。 */
function openBattleMap(): void {
  if (!run) return;
  const overlay = el('div', 'overlay battle-map-overlay');
  const panel = el('div', 'battle-map-panel');
  const head = el('div', 'battle-map-head');
  const title = el('div', '');
  title.innerHTML = '<p class="eyebrow">第一幕 · 只读路线</p><h2>演出路线图</h2>';
  const back = el('button', 'primary battle-map-back', '返回演出') as HTMLButtonElement;
  back.type = 'button';
  back.addEventListener('click', () => overlay.remove());
  head.append(title, back);
  const body = el('div', 'battle-map-body');
  renderMap(body, true);
  panel.append(head, body);
  overlay.append(panel);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) overlay.remove();
  });
  document.body.append(overlay);
}

function buildExpPanel(
  run: RunState,
  characterIds: readonly string[],
  onChange?: () => void,
): HTMLElement {
  const section = el('section', 'exp-panel');
  const head = el('div', 'exp-head');
  head.innerHTML = `<h2>经验分配</h2><span>剩余经验 <strong>${run.expPool}</strong></span>`;
  const list = el('div', 'exp-list');

  for (const charId of characterIds) {
    const char = charById.get(charId);
    if (!char) continue;
    const exp = run.charExp[charId] ?? 0;
    const level = levelForExp(exp);
    const need = expToNextLevel(exp);
    const target = exp + need;

    const row = el('div', 'exp-row');
    const nextLevel = level >= 3
      ? '已满级'
      : level === 0
        ? '升到 Lv1：解锁被动，基础表演分 +1'
        : `升到 Lv${level + 1}：基础表演分 +1`;
    const label = el('span', 'exp-name');
    label.innerHTML = `<b>${char.displayName}</b>
      <small class="exp-passive">${char.passive.text}</small>
      <small class="exp-next">${nextLevel}</small>`;
    label.title = `${char.displayName}\n被动：${char.passive.text}\n${nextLevel}`;
    const lv = el('span', 'exp-level', `Lv${level}`);
    const progress = el('span', 'exp-progress');
    progress.innerHTML = need === 0
      ? '已满级'
      : `<span class="exp-bar"><i style="width:${Math.min(100, (exp / target) * 100)}%"></i></span>${exp}/${target}`;

    const plus = el('button', 'exp-plus', need === 0 ? 'MAX' : '+1') as HTMLButtonElement;
    plus.type = 'button';
    plus.dataset.char = charId;
    plus.disabled = need === 0 || run.expPool <= 0;
    plus.addEventListener('click', () => {
      const levelBefore = levelForExp(run.charExp[charId] ?? 0);
      const result = allocateExp(run as RunState, charId, 1);
      if (result.ok) {
        const levelAfter = levelForExp(run.charExp[charId] ?? 0);
        if (levelAfter > levelBefore) toast(`${char.displayName} 升到 Lv${levelAfter}`);
        persist();
        if (run.phase === 'levelup') {
          renderLevelUp();
          return;
        }
        if (onChange) onChange();
        else if (run.phase === 'map') renderMap();
        else renderReward();
      }
    });

    row.append(label, lv, progress, plus);
    list.append(row);
  }

  section.append(head, list);
  return section;
}

/** 金币数字滚动；不影响真实数值。 */
function animateValue(node: HTMLElement | null, target: number, duration: number): void {
  if (!node) return;
  if (duration <= 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    node.textContent = String(target);
    return;
  }
  const start = performance.now();
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - (1 - t) ** 3;
    node.textContent = String(Math.round(target * eased));
    if (t < 1) window.requestAnimationFrame(tick);
  };
  window.requestAnimationFrame(tick);
}

function animateGold(node: HTMLElement | null, target: number): void {
  if (!node) return;
  const duration = animSpeed === 'turbo' ? 0 : animSpeed === 'fast' ? 220 : 420;
  if (duration === 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    node.textContent = String(target);
    return;
  }
  const start = performance.now();
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - (1 - t) ** 3;
    node.textContent = String(Math.round(target * eased));
    if (t < 1) window.requestAnimationFrame(tick);
  };
  window.requestAnimationFrame(tick);
}

let dealTurn = -1;
let dealCombatKey = '';
let rewardChoice: string | null | undefined;
let dragUid: string | null = null;

function renderReward(): void {
  if (!run) {
    renderSetup();
    return;
  }
  root.innerHTML = '';
  const wrap = el('main', 'reward-screen');
  const top = el('header', 'reward-top');
  top.innerHTML = `
    <div><p class="eyebrow">演出成功 · 第 ${run.layer + 1} / ${run.map.length} 层</p><h1 class="win">演出奖励</h1></div>
    <div class="reward-wallet"><span>金币</span><strong data-gold>0</strong></div>
  `;
  wrap.append(top);
  animateGold(top.querySelector<HTMLElement>('[data-gold]'), run.gold);

  const body = el('div', 'reward-body');

  const team = el('aside', 'reward-team');
  team.innerHTML = `<p class="eyebrow">队伍</p>${run.characterIds
    .map((id) => {
      const c = character(id);
      const exp = run?.charExp[id] ?? 0;
      return `<div class="reward-member"><span class="letter">${c.letter}</span><span>${c.displayName}</span>
        <em>Lv${run?.levels[id] ?? 0} · ${exp} 经验</em></div>`;
    })
    .join('')}`;
  body.append(team);

  const main = el('section', 'reward-main');
  main.append(buildExpPanel(run, run.characterIds));

  const ready = run.expPool === 0 && !run.pendingRelic && !run.relicChoice;
  const grid = el('div', 'reward-grid');
  for (const [index, cardId] of run.rewardOptions.entries()) {
    const def = card(cardId);
    const view = deckCardView(run, { uid: `reward-${cardId}`, cardId });
    const exclusive =
      index === 2 &&
      run.characterIds.some((id) =>
        content.characters.find((char) => char.id === id)?.lv2Cards?.includes(cardId),
      );
    const button = createCardInstanceEl(view, {
      def,
      currentScore: view.currentScore,
      badges: exclusive ? [...view.badges, 'exclusive'] : view.badges,
      selected: rewardChoice === cardId,
      disabled: !ready,
    });
    button.classList.add('reward-card');
    if (rewardChoice === cardId) button.classList.add('selected');
    button.dataset.card = cardId;
    button.addEventListener('click', () => {
      rewardChoice = rewardChoice === cardId ? undefined : cardId;
      renderReward();
    });
    grid.append(button);
  }
  main.append(grid);

  const hint = el('p', 'reward-hint', ready
    ? '选择一张卡牌，或跳过；然后点「继续冒险」。'
    : run.pendingRelic
      ? '先领取或跳过本场遗物，再继续。'
      : `还有 ${run.expPool} 点经验未分配，分配完才能继续。`);
  main.append(hint);

  const actions = el('div', 'reward-actions');
  const skip = el('button', 'secondary', `跳过卡牌${rewardChoice === null ? ' ✓' : ''}`) as HTMLButtonElement;
  skip.type = 'button';
  skip.disabled = !ready;
  skip.addEventListener('click', () => {
    rewardChoice = null;
    renderReward();
  });
  const cont = el('button', 'primary', '继续冒险') as HTMLButtonElement;
  cont.type = 'button';
  cont.disabled = !ready || rewardChoice === undefined;
  cont.addEventListener('click', () => {
    chooseReward(run as RunState, rewardChoice ?? null);
    rewardChoice = undefined;
    combat = null;
    persist();
    renderMap();
  });
  actions.append(skip, cont);
  main.append(actions);
  body.append(main);

  const side = el('aside', 'reward-side');
  const relic = run.lastRelic ? content.relics.find((entry) => entry.id === run?.lastRelic) : null;
  side.innerHTML = `<p class="eyebrow">本次获得</p>
    <div class="reward-gain"><span>金币</span><strong>+${run.lastGold}</strong></div>
    <div class="reward-gain"><span>经验</span><strong>+${run.lastExp}</strong></div>
    <div class="reward-gain"><span>遗物</span><strong>${relic ? relic.name : '无'}</strong></div>
    ${relic ? `<p class="reward-side-note">${relic.text}</p>` : '<p class="reward-side-note">本场没有遗物奖励。</p>'}
    ${run.pendingRelic ? '<div class="relic-claim"><button type="button" class="primary" data-claim="1">领取遗物</button><button type="button" class="secondary" data-claim="0">跳过遗物</button></div>' : ''}
    ${run.relicChoice
      ? `<div class="relic-choice"><p class="eyebrow">${run.relicChoice.kind === 'remove' ? '选择 1 张移除' : '选择 1 张红牌永久 +6'}</p>${run.relicChoice.uids
          .map((uid) => {
            const ref = run?.deck.find((item) => item.uid === uid);
            if (!ref) return '';
            return `<button type="button" class="secondary" data-relic-choice="${uid}">${card(ref.cardId).name}</button>`;
          })
          .join('')}</div>`
      : ''}`;
  for (const button of side.querySelectorAll<HTMLButtonElement>('[data-claim]')) {
    button.addEventListener('click', () => {
      claimRelic(run as RunState, button.dataset.claim === '1');
      persist();
      renderReward();
    });
  }
  for (const button of side.querySelectorAll<HTMLButtonElement>('[data-relic-choice]')) {
    button.addEventListener('click', () => {
      resolveRelicChoice(run as RunState, button.dataset.relicChoice ?? null);
      persist();
      renderReward();
    });
  }
  body.append(side);

  wrap.append(body);
  root.append(wrap);
}

function renderResult(): void {
  if (run && (run.phase === 'won' || run.phase === 'lost')) clearRun(storage);
  const state = run?.combat ?? combat;
  if (!state) {
    renderSetup();
    return;
  }
  const won = run ? run.phase === 'won' : state.phase === 'won';
  const totalGold = run?.gold ?? state.gold;
  const deckSize = run?.deckCardIds.length ?? 0;
  root.innerHTML = '';
  const wrap = el('main', 'result-screen');
  const levelRows = run
    ? run.characterIds
        .map((id) => {
          const c = character(id);
          return `<div class="result-member"><span class="letter">${c.letter}</span><span>${c.displayName}</span>
            <em>Lv${run?.levels[id] ?? 0} · ${run?.charExp[id] ?? 0} 经验</em></div>`;
        })
        .join('')
    : '';
  wrap.innerHTML = `
    <header class="result-top">
      <div><p class="eyebrow">第一幕 · 巡演结束</p><h1 class="${won ? 'win' : 'lose'}">${won ? '第一幕通关' : '演出失败'}</h1></div>
      <div class="result-seed">种子 <strong>${run?.masterSeed ?? state.seed}</strong></div>
    </header>
    <div class="result-body">
      <section class="result-summary">
        <p class="eyebrow">${won ? '最终演出' : '终止于'}</p>
        <p class="result-score">${state.totalScore} <span>/ ${state.targetScore}</span></p>
        <p class="result-meta">${enemy(state.enemyId).name} · 第 ${state.turn} 回合 · ${won ? '达成目标' : '未能达标'}</p>
        <p class="result-reason">${won ? '全员撑过了第一幕的城市街区巡演。' : `在「${enemy(state.enemyId).name}」停下了脚步；调整卡组与出牌顺序后再来。`}</p>
      </section>
      <section class="result-stats">
        <dl>
          <div><dt>抵达层数</dt><dd>${(run?.layer ?? 0) + 1} / ${run?.map.length ?? 6}</dd></div>
          <div><dt>累计金币</dt><dd>${totalGold}</dd></div>
          <div><dt>最终卡组</dt><dd>${deckSize} 张</dd></div>
          <div><dt>遗物</dt><dd>${run?.relics.length ?? 0} 件</dd></div>
          <div><dt>未分配经验</dt><dd>${run?.expPool ?? 0}</dd></div>
        </dl>
        <p class="eyebrow">队伍</p>
        <div class="result-team">${levelRows}</div>
      </section>
    </div>
  `;
  const actions = el('div', 'result-actions');
  const again = el('button', 'primary', '相同种子再来一局') as HTMLButtonElement;
  again.type = 'button';
  again.addEventListener('click', () => {
    const seed = run?.masterSeed ?? '';
    run = createRun({
      seed: seed ? hashSeed(seed) : state.seed,
      masterSeed: seed || undefined,
      bandId: state.bandId,
      characterIds: [...state.characterIds],
    });
    combat = null;
    selectedUid = null;
    targets = [];
    persist();
    renderMap();
  });
  const deckBtn = el('button', 'secondary', '查看最终卡组') as HTMLButtonElement;
  deckBtn.type = 'button';
  deckBtn.addEventListener('click', () => {
    if (run) openDeckModal(run);
  });
  const menu = el('button', 'secondary', '返回主菜单') as HTMLButtonElement;
  menu.type = 'button';
  menu.addEventListener('click', renderMenu);
  actions.append(again, deckBtn, menu);
  wrap.append(actions);
  root.append(wrap);
}

/** ---- 通用：牌堆/后台列表 ---- */

function openPiles(
  state: CombatState,
  initial: 'draw' | 'discard' | 'backstage' | 'deck' | 'exhaust',
): void {
  const overlay = el('div', 'overlay');
  const panel = el('div', 'pile-panel');
  const all = [
    ...state.drawPile,
    ...state.hand,
    ...state.discard,
    ...state.backstage,
    ...state.exhaust,
    ...state.spent,
  ];
  const tabs: {
    id: typeof initial;
    label: string;
    cards: { cardId: string; uid?: string; upgraded?: boolean }[];
  }[] = [
    { id: 'draw', label: `抽牌堆 ${state.drawPile.length}`, cards: state.drawPile },
    { id: 'discard', label: `弃牌堆 ${state.discard.length}`, cards: state.discard },
    { id: 'backstage', label: `后台 ${state.backstage.length}`, cards: [...state.backstage].reverse() },
    { id: 'exhaust', label: `消耗 ${state.exhaust.length}`, cards: state.exhaust },
    { id: 'deck', label: `完整卡组 ${all.length}`, cards: all },
  ];
  let active = initial;
  let sortByScore = false;

  const head = el('div', 'pile-head');
  head.innerHTML = `<h2>卡组查看</h2><span class="pile-note">查看不会改变牌序或状态</span>`;
  const tabBar = el('div', 'pile-tabs');
  const toolbar = el('div', 'pile-toolbar');
  const sortButton = el('button', 'secondary pile-sort', '排序：颜色') as HTMLButtonElement;
  sortButton.type = 'button';
  toolbar.append(sortButton);
  const body = el('div', 'pile-body');

  const draw = () => {
    const current = tabs.find((tab) => tab.id === active)!;
    for (const button of tabBar.querySelectorAll('.pile-tab')) {
      button.classList.toggle('active', (button as HTMLElement).dataset.tab === active);
    }
    body.innerHTML = '';
    if (current.cards.length === 0) {
      body.append(el('p', 'empty-hint', '这里没有卡牌'));
      return;
    }
    const groups: Record<string, { cardId: string; uid?: string; upgraded?: boolean }[]> = { red: [], yellow: [], blue: [], colorless: [] };
    for (const entry of current.cards) {
      const def = card(entry.cardId);
      const bucket = groups[def.color];
      if (bucket) bucket.push(entry);
    }
    for (const color of ['red', 'yellow', 'blue', 'colorless'] as const) {
      const bucket = groups[color] ?? [];
      if (bucket.length === 0) continue;
      const section = el('section', 'pile-group');
      section.innerHTML = `<h4><span class="mini-color ${color}"></span>${COLOR_LABEL[color] ?? color} · ${bucket.length}</h4>`;
      if (sortByScore) {
        bucket.sort((a, b) => (Number(card(b.cardId).cost) || 0) - (Number(card(a.cardId).cost) || 0));
      }
      for (const entry of bucket) {
        const view = combatCardView(state, entry as CardInstance);
        const node = createCardInstanceEl(view, {
          def: card(view.cardId),
          currentScore: view.currentScore,
          badges: view.badges,
          disabled: true,
        });
        node.classList.add('pile-instance');
        section.append(node);
      }
      body.append(section);
    }
  };

  sortButton.addEventListener('click', () => {
    sortByScore = !sortByScore;
    sortButton.textContent = sortByScore ? '排序：分值' : '排序：颜色';
    draw();
  });

  for (const tab of tabs) {
    const button = el('button', 'pile-tab', tab.label) as HTMLButtonElement;
    button.type = 'button';
    button.dataset.tab = tab.id;
    button.addEventListener('click', () => {
      active = tab.id;
      draw();
    });
    tabBar.append(button);
  }
  const close = el('button', 'primary', '关闭') as HTMLButtonElement;
  close.type = 'button';
  close.addEventListener('click', () => overlay.remove());
  panel.append(head, tabBar, body, close);
  overlay.append(panel);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) overlay.remove();
  });
  document.body.append(overlay);
  draw();
}

function openList(title: string, cards: { cardId: string }[]): void {
  const overlay = el('div', 'overlay');
  const panel = el('div', 'list-panel');
  const head = el('div', 'list-head');
  head.innerHTML = `<h2>${title}</h2><span>${cards.length} 张</span>`;
  const body = el('div', 'list-body');
  if (cards.length === 0) body.append(el('p', 'empty-hint', '空'));
  for (const inst of cards) {
    const def = card(inst.cardId);
    const row = el('div', 'list-row');
    row.innerHTML = `<span class="mini-color ${def.color}"></span><span class="list-name">${def.name}</span><span class="list-text">${def.text}</span>`;
    body.append(row);
  }
  const close = el('button', 'primary', '关闭') as HTMLButtonElement;
  close.type = 'button';
  close.addEventListener('click', () => overlay.remove());
  panel.append(head, body, close);
  overlay.append(panel);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) overlay.remove();
  });
  document.body.append(overlay);
}

function openRules(): void {
  const overlay = el('div', 'overlay');
  const panel = el('div', 'rules-panel');
  panel.innerHTML = `
    <h2>规则速查</h2>
    <h3>目标</h3>
    <p>在回合上限内把累计得分推到目标分。提前达成时，普通/精英战按剩余回合追加金币；Boss 没有提前奖励。</p>
    <h3>一回合</h3>
    <p>抽牌 → 出牌（不限张数）→ 结束回合，依次结算五名角色的基础分与被动，再结算本次演奏，最后弃掉手牌。</p>
    <h3>得分</h3>
    <p><code>floor(max(0, 基础分 + 卡牌加算 + 被动加算 - 惩罚) × 基础倍率 × 独立倍率)</code>。基础倍率从 1.0 开始，黄卡可增加；独立倍率之间相乘。</p>
    <h3>四个区域</h3>
    <ul>
      <li>抽牌堆：抽完时洗回弃牌堆。</li>
      <li>手牌：上限 10 张。</li>
      <li>弃牌堆：回合结束弃掉手牌。</li>
      <li>后台：上限 6 张，后进先出；只有顶部牌可取回。普通牌进入后台不触发效果，装备牌持续生效；离开后台会触发离场效果。</li>
    </ul>
    <h3>颜色与费用</h3>
    <p>红卡偏固定分，黄卡偏倍率，蓝卡偏抽弃调度。带费用的牌需要把指定数量的其他手牌移入后台，移入不算消耗。</p>
  `;
  const close = el('button', 'primary', '关闭') as HTMLButtonElement;
  close.type = 'button';
  close.addEventListener('click', () => overlay.remove());
  panel.append(close);
  overlay.append(panel);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) overlay.remove();
  });
  document.body.append(overlay);
}

function openLog(state: CombatState): void {
  const overlay = el('div', 'overlay');
  const panel = el('div', 'list-panel log-panel');
  const head = el('div', 'list-head');
  head.innerHTML = `<h2>战斗记录</h2><span>${state.log.length} 条</span>`;
  const body = el('div', 'list-body log-body');
  const entries = state.log.slice(-120);
  if (entries.length === 0) body.append(el('p', 'empty-hint', '还没有记录'));
  for (const line of entries) {
    body.append(el('div', 'log-line', line));
  }
  const close = el('button', 'primary', '关闭') as HTMLButtonElement;
  close.type = 'button';
  close.addEventListener('click', () => overlay.remove());
  panel.append(head, body, close);
  overlay.append(panel);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) overlay.remove();
  });
  document.body.append(overlay);
  body.scrollTop = body.scrollHeight;
}

function showForesee(line: string): void {
  const head = line.split('；')[0] ?? line;
  const names = [...head.matchAll(/「([^」]+)」/g)].map((match) => match[1]);
  if (names.length === 0) return;
  document.querySelector('.foresee-show')?.remove();
  const box = el('div', 'foresee-show');
  box.innerHTML = `<div class="foresee-title">预见</div><div class="foresee-cards">${names
    .map((name) => `<span>${name}</span>`)
    .join('')}</div><p>${line}</p>`;
  document.body.append(box);
  window.setTimeout(() => box.remove(), 1600);
}

function toast(message: string): void {
  const existing = document.querySelector('.toast');
  existing?.remove();
  const node = el('div', 'toast', message);
  document.body.append(node);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => node.remove(), 2200);
}
