import { content } from '../content';
import { playEnemySound } from './audio';
import { createCardInstanceEl } from './components/card-instance';
import { fixedScoreOf, type CardView } from '../game/cards/view';
import type { CombatState, PresentationEvent } from '../game/combat/types';

type Speed = 'normal' | 'fast' | 'turbo' | 'instant';

function speed(): Speed {
  const param = new URLSearchParams(location.search).get('anim');
  if (param === 'normal' || param === 'fast' || param === 'instant') return param;
  const stored = localStorage.getItem('fifteen-yuan-band.anim');
  if (stored === 'fast' || stored === 'turbo') return stored;
  return navigator.webdriver ? 'instant' : 'normal';
}

function scale(): number {
  const value = speed();
  if (value === 'instant') return 0;
  if (value === 'turbo') return 0.25;
  return value === 'fast' ? 0.55 : 1;
}

const delay = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms * scale()));

function showcaseCard(cardId: string): HTMLElement | null {
  const def = content.cards.find((item) => item.id === cardId);
  if (!def) return null;
  const view: CardView = {
    uid: `showcase-${cardId}`,
    cardId,
    name: def.name,
    color: def.color,
    rarity: def.rarity,
    upgraded: false,
    battleBonus: 0,
    pendingBonus: 0,
    currentScore: def.effects.some((effect) => effect.kind === 'score') ? fixedScoreOf(def) : null,
    badges: [],
    growthSources: [],
    text: def.text,
  };
  const mount = document.createElement('div');
  mount.className = 'showcase-card-mount';
  const cardNode = createCardInstanceEl(view, { def });
  cardNode.classList.add('showcase-card');
  mount.append(cardNode);
  return mount;
}

function stage(): HTMLElement {
  let node = document.querySelector<HTMLElement>('.showcase-stage');
  if (!node) {
    node = document.createElement('div');
    node.className = 'showcase-stage';
    node.setAttribute('aria-live', 'polite');
    document.body.append(node);
  }
  return node;
}

let presenting = false;
export const isPresenting = (): boolean => presenting;

function lock(on: boolean): void {
  presenting = on;
  document.body.classList.toggle('presentation-lock', on);
  document.querySelectorAll<HTMLButtonElement>('.battle-bottom button').forEach((button) => {
    button.disabled = on;
  });
}

async function playCardMove(event: Extract<PresentationEvent, { kind: 'CARD_AUTO_PLAY' | 'CARD_FORCE_MOVE' }>): Promise<void> {
  const node = stage();
  node.innerHTML = '';
  const pill = document.createElement('div');
  pill.className = 'showcase-pill';
  pill.textContent = event.sourceLabel;
  const body = document.createElement('div');
  body.className = `showcase-body is-in ${event.kind === 'CARD_AUTO_PLAY' ? 'TO_DISCARD' : event.direction}`;
  const fullCard = showcaseCard(event.cardId);
  if (fullCard) body.append(fullCard);
  else body.textContent = event.cardId;
  node.append(pill, body);
  await delay(120);
  body.classList.add('is-hold');
  await delay(360);
  body.classList.add('is-out');
  await delay(180);
  node.innerHTML = '';
}

async function playEnemy(event: Extract<PresentationEvent, { kind: 'ENEMY_TRIGGER' }>): Promise<void> {
  const box = document.querySelector('.enemy-box');
  box?.classList.add('enemy-alert-shake');
  window.setTimeout(() => box?.classList.remove('enemy-alert-shake'), 360 * scale());
  playEnemySound();
  const banner = document.createElement('div');
  banner.className = 'enemy-banner';
  banner.innerHTML = `<strong>【${event.enemyName} · ${event.ruleTitle}】</strong><span>${event.detailText}</span>`;
  document.body.append(banner);
  await delay(800);
  banner.remove();
}

async function playPassive(event: Extract<PresentationEvent, { kind: 'PASSIVE_TRIGGER' }>): Promise<void> {
  const cards = document.querySelectorAll('.stage-member-card, .mini-card');
  const target = event.targetType === 'ROLE'
    ? cards[Math.max(0, event.targetIndex - 1)]
    : document.querySelectorAll('.backstage .mini-card')[event.targetIndex];
  target?.classList.add('trigger-pulse');
  const float = document.createElement('div');
  float.className = 'trigger-float';
  const rect = target?.getBoundingClientRect();
  float.style.left = `${rect ? rect.left + rect.width / 2 : window.innerWidth / 2}px`;
  float.style.top = `${rect ? rect.top : window.innerHeight / 2}px`;
  float.textContent = event.floatText;
  document.body.append(float);
  await delay(620);
  target?.classList.remove('trigger-pulse');
  float.remove();
}

async function playScore(event: Extract<PresentationEvent, { kind: 'SCORE_DELTA' }>): Promise<void> {
  const base = document.querySelector<HTMLElement>('#board-base-score');
  const mult = document.querySelector<HTMLElement>('#board-mult-score');
  const turn = document.querySelector<HTMLElement>('#board-round-score');
  if (base) base.textContent = String(event.base);
  if (mult) mult.textContent = `×${event.mult.toFixed(2).replace(/0$/, '')}`;
  if (turn) turn.textContent = String(event.turnTotal);
  document.querySelectorAll('.score-block').forEach((node) => node.classList.add('score-pulse'));
  await delay(180);
  document.querySelectorAll('.score-block').forEach((node) => node.classList.remove('score-pulse'));
}

export async function playPresentation(events: PresentationEvent[]): Promise<void> {
  if (!events.length) return;
  if (speed() === 'instant') {
    const last = [...events].reverse().find((event) => event.kind === 'SCORE_DELTA');
    if (last && last.kind === 'SCORE_DELTA') {
      const base = document.querySelector<HTMLElement>('#board-base-score');
      const mult = document.querySelector<HTMLElement>('#board-mult-score');
      const turn = document.querySelector<HTMLElement>('#board-round-score');
      if (base) base.textContent = String(last.base);
      if (mult) mult.textContent = `×${last.mult.toFixed(2).replace(/0$/, '')}`;
      if (turn) turn.textContent = String(last.turnTotal);
    }
    return;
  }
  lock(true);
  try {
    for (const event of events) {
      if (event.kind === 'CARD_AUTO_PLAY' || event.kind === 'CARD_FORCE_MOVE') await playCardMove(event);
      else if (event.kind === 'ENEMY_TRIGGER') await playEnemy(event);
      else if (event.kind === 'PASSIVE_TRIGGER') await playPassive(event);
      else if (event.kind === 'SCORE_DELTA') await playScore(event);
    }
  } finally {
    lock(false);
    stage().innerHTML = '';
  }
}

export function takePresentation(state: CombatState): PresentationEvent[] {
  const events = state.presentation ?? [];
  state.presentation = [];
  return events;
}

export function demoPresentation(kind: 'card' | 'enemy' | 'passive' = 'card'): void {
  const all = [
    { kind: 'CARD_AUTO_PLAY', cardId: 'card-v3-rana-pluck', sourceLabel: '【神出鬼没】从牌库顶免费打出！' },
    { kind: 'ENEMY_TRIGGER', enemyName: '虎先锋', ruleTitle: '铜头铁臂', detailText: '连续同色，固定分归零！' },
    { kind: 'PASSIVE_TRIGGER', targetType: 'ROLE', targetIndex: 1, floatText: '+12 固定分' },
    { kind: 'SCORE_DELTA', base: 48, mult: 1.35, turnTotal: 64 },
  ] as const;
  if (kind === 'enemy') {
    const banner = document.createElement('div');
    banner.className = 'enemy-banner';
    banner.innerHTML = '<strong>【虎先锋 · 铜头铁臂】</strong><span>连续同色，固定分归零！</span>';
    document.body.append(banner);
    return;
  }
  if (kind === 'passive') {
    const float = document.createElement('div');
    float.className = 'trigger-float';
    float.style.left = '50%';
    float.style.top = '48%';
    float.textContent = '+12 固定分';
    document.body.append(float);
    return;
  }
  const event = all.find((item) => item.kind === 'CARD_AUTO_PLAY');
  if (event && event.kind === 'CARD_AUTO_PLAY') {
    const node = stage();
    node.innerHTML = '';
    const pill = document.createElement('div');
    pill.className = 'showcase-pill';
    pill.textContent = event.sourceLabel;
    const body = document.createElement('div');
    body.className = 'showcase-body is-in is-hold TO_DISCARD';
    const fullCard = showcaseCard(event.cardId);
    if (fullCard) body.append(fullCard);
    node.append(pill, body);
  }
}
