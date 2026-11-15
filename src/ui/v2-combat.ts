/**
 * V2 战斗竖切片 UI：MyGO 10 张初始卡、6 回合。
 * 规则全部在 V2Combat，UI 只读快照并发送 play/endRound。
 */
import { V2Combat, type V2CombatSnapshot } from '../game/v2/combat';
import type { V2CardDef } from '../game/v2/combat-cards';

const COLOR_CLASS: Record<V2CardDef['color'], string> = {
  red: 'is-red',
  yellow: 'is-yellow',
  blue: 'is-blue',
};

export interface V2CombatOptions {
  seed?: string;
  target?: number;
  combat?: V2Combat;
  onExit?: (status: V2CombatSnapshot['status']) => void;
}

export function mountV2Combat(root: HTMLElement, options: V2CombatOptions = {}): void {
  const params = new URLSearchParams(location.search);
  const seed = options.seed ?? params.get('seed') ?? '1';
  let combat = options.combat ?? new V2Combat(seed, options.target ?? 420);
  let pending: { uid: string; needed: number; chosen: string[] } | null = null;

  const render = (): void => {
    const snapshot = combat.snapshot();
    root.innerHTML = '';
    const view = document.createElement('div');
    view.className = 'v2-combat';
    view.append(
      renderTop(snapshot, options.onExit ? '返回路线' : '重开', reset),
      renderMembers(snapshot, swap),
      renderHand(snapshot, chooseCard),
      renderFooter(snapshot, endRound),
    );
    if (pending) view.append(renderChoice(combat.snapshot(), pending, confirmChoice, cancelChoice));
    if (snapshot.status !== 'playing') {
      view.append(renderResult(snapshot, options.onExit ? '返回路线' : '再演一场', reset));
    }
    root.append(view);
  };

  const swap = (id: string, direction: -1 | 1): void => {
    if (combat.swapPositions(id, direction)) render();
  };

  const chooseCard = (uid: string): void => {
    const needed = combat.requiredChoices(uid);
    if (needed === 0) {
      const result = combat.play(uid);
      if (!result.ok) showToast(result.error ?? '无法打出');
      render();
      return;
    }
    pending = { uid, needed, chosen: [] };
    render();
  };

  const confirmChoice = (): void => {
    if (!pending) return;
    const result = combat.play(pending.uid, pending.chosen);
    if (!result.ok) {
      showToast(result.error ?? '无法打出');
      return;
    }
    pending = null;
    render();
  };

  const cancelChoice = (): void => {
    pending = null;
    render();
  };

  const reset = (): void => {
    if (options.onExit) {
      options.onExit(combat.status);
      return;
    }
    combat = new V2Combat(seed);
    pending = null;
    render();
  };

  const endRound = (): void => {
    combat.endRound();
    pending = null;
    render();
  };

  document.addEventListener('v2-refresh', render);
  render();
}

function renderTop(snapshot: V2CombatSnapshot, resetLabel: string, onReset: () => void): HTMLElement {
  const header = document.createElement('header');
  header.className = 'v2-combat-top';
  const eyebrow = document.createElement('p');
  eyebrow.className = 'v2-eyebrow';
  eyebrow.textContent = snapshot.enemy ? `V2 战斗 · ${snapshot.enemy.name}` : 'V2 战斗 · MyGO 竖切片';
  const title = document.createElement('h1');
  title.textContent = snapshot.status === 'won' ? '演出成功' : snapshot.status === 'lost' ? '演出失败' : `第 ${snapshot.round} / ${snapshot.rounds} 回合`;
  const meta = document.createElement('p');
  meta.className = 'v2-combat-meta';
  meta.textContent = `目标 ${snapshot.target} · 累计 ${snapshot.total} · 本回合 ${snapshot.preview} · 基础分 ${snapshot.roundFlat} · 基础倍率 ×${snapshot.roundMult.toFixed(2)} · 气势 ${snapshot.morale}`;
  const bar = document.createElement('div');
  bar.className = 'v2-progress';
  const fill = document.createElement('i');
  fill.style.width = `${Math.min(100, Math.round((snapshot.total / snapshot.target) * 100))}%`;
  bar.append(fill);
  header.append(eyebrow, title, meta, bar);
  if (snapshot.enemy) {
    const enemyNote = document.createElement('p');
    enemyNote.className = 'v2-combat-meta';
    enemyNote.textContent = snapshot.enemy.text;
    header.append(enemyNote);
  }
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'v2-btn v2-btn-ghost';
  reset.textContent = resetLabel;
  reset.onclick = onReset;
  const exit = document.createElement('button');
  exit.type = 'button';
  exit.className = 'v2-btn v2-btn-ghost';
  exit.textContent = '返回主菜单';
  exit.onclick = () => {
    window.location.href = './';
  };
  const actions = document.createElement('div');
  actions.className = 'v2-combat-actions';
  actions.append(exit, reset);
  header.append(actions);
  return header;
}

function renderMembers(
  snapshot: V2CombatSnapshot,
  onSwap: (id: string, direction: -1 | 1) => void,
): HTMLElement {
  const row = document.createElement('section');
  row.className = 'v2-members';
  [...snapshot.members]
    .sort((a, b) => a.pos - b.pos)
    .forEach((member) => {
    const card = document.createElement('article');
    card.className = 'v2-member';
    const pos = document.createElement('span');
    pos.className = 'v2-member-pos';
    pos.textContent = `${member.pos + 1} 号位 · Lv.${member.level}`;
    const name = document.createElement('strong');
    name.textContent = member.name;
    const score = document.createElement('span');
    score.className = 'v2-member-score';
    score.textContent = `${member.base} × ${member.mult.toFixed(2)}`;
    const seg = document.createElement('span');
    seg.className = 'v2-member-seg';
    seg.textContent = `本段 ${Math.floor(member.base * member.mult)}`;
    const controls = document.createElement('span');
    controls.className = 'v2-member-swap';
    for (const direction of [-1, 1] as const) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = direction === -1 ? '←' : '→';
      button.disabled = !snapshot.members.some((item) => item.pos === member.pos + direction);
      button.onclick = () => onSwap(member.id, direction);
      controls.append(button);
    }
    card.append(pos, name, score, seg, controls);
    row.append(card);
  });
  return row;
}

function renderHand(snapshot: V2CombatSnapshot, onChoose: (uid: string) => void): HTMLElement {
  const section = document.createElement('section');
  section.className = 'v2-hand-wrap';
  const title = document.createElement('h2');
  title.textContent = `手牌 ${snapshot.hand.length} / 10 · 本回合已打 ${snapshot.playsThisRound} 张`;
  section.append(title);
  const hand = document.createElement('div');
  hand.className = 'v2-hand';
  for (const card of snapshot.hand) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `v2-card ${COLOR_CLASS[card.def.color]}`;
    const name = document.createElement('strong');
    name.textContent = card.def.name;
    const text = document.createElement('span');
    text.textContent = card.def.text;
    const tags = document.createElement('span');
    tags.className = 'v2-card-tags';
    tags.textContent = [card.def.retain ? '保留' : '', card.def.exhaust ? '消耗' : '', card.buff > 0 ? `增益 +${card.buff}` : '']
      .filter(Boolean)
      .join(' · ');
    button.append(name, text, tags);
    button.onclick = () => onChoose(card.uid);
    hand.append(button);
  }
  if (snapshot.hand.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'v2-draft-note';
    empty.textContent = '手牌已空，结束回合等待补牌。';
    hand.append(empty);
  }
  section.append(hand);
  return section;
}

function renderFooter(snapshot: V2CombatSnapshot, onEndRound: () => void): HTMLElement {
  const footer = document.createElement('footer');
  footer.className = 'v2-combat-footer';
  const piles = document.createElement('div');
  piles.className = 'v2-piles';
  piles.innerHTML = `<span>抽牌 ${snapshot.drawCount}</span><span>弃牌 ${snapshot.discardCount}</span><span>消耗 ${snapshot.exhaustCount}</span><span>后台 ${snapshot.backstage.length} / ${snapshot.backstageLimit}</span>`;
  const backstage = document.createElement('div');
  backstage.className = 'v2-backstage';
  for (const card of snapshot.backstage) {
    const chip = document.createElement('span');
    chip.className = `v2-back-chip ${COLOR_CLASS[card.def.color]}`;
    chip.textContent = card.def.name;
    backstage.append(chip);
  }
  if (snapshot.backstage.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'v2-back-empty';
    empty.textContent = '后台为空';
    backstage.append(empty);
  }
  const log = document.createElement('ul');
  log.className = 'v2-log';
  for (const line of snapshot.log) {
    const item = document.createElement('li');
    item.textContent = line;
    log.append(item);
  }
  const end = document.createElement('button');
  end.type = 'button';
  end.className = 'v2-btn v2-btn-primary v2-end-round';
  end.textContent = '结束回合';
  end.disabled = snapshot.status !== 'playing';
  end.onclick = onEndRound;
  footer.append(piles, backstage, log, end);
  return footer;
}

function renderChoice(
  snapshot: V2CombatSnapshot,
  pending: { uid: string; needed: number; chosen: string[] },
  onConfirm: () => void,
  onCancel: () => void,
): HTMLElement {
  const overlay = document.createElement('div');
  overlay.className = 'v2-choice-overlay';
  const panel = document.createElement('div');
  panel.className = 'v2-choice-panel';
  const card = snapshot.hand.find((item) => item.uid === pending.uid);
  const title = document.createElement('h3');
  title.textContent = `打出【${card?.def.name ?? ''}】`;
  const hint = document.createElement('p');
  hint.className = 'v2-draft-note';
  hint.textContent = `请选择 ${pending.needed} 张其他手牌（已选 ${pending.chosen.length}）`;
  const list = document.createElement('div');
  list.className = 'v2-choice-list';
  for (const item of snapshot.hand) {
    if (item.uid === pending.uid) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `v2-choice-card ${COLOR_CLASS[item.def.color]}${pending.chosen.includes(item.uid) ? ' is-chosen' : ''}`;
    button.textContent = item.def.name;
    button.onclick = () => {
      const index = pending.chosen.indexOf(item.uid);
      if (index >= 0) pending.chosen.splice(index, 1);
      else if (pending.chosen.length < pending.needed) pending.chosen.push(item.uid);
      document.dispatchEvent(new CustomEvent('v2-refresh'));
    };
    list.append(button);
  }
  const actions = document.createElement('div');
  actions.className = 'v2-choice-actions';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'v2-btn v2-btn-ghost';
  cancel.textContent = '取消';
  cancel.onclick = onCancel;
  const confirm = document.createElement('button');
  confirm.type = 'button';
  confirm.className = 'v2-btn v2-btn-primary';
  confirm.textContent = '确认打出';
  confirm.disabled = pending.chosen.length !== pending.needed;
  confirm.onclick = onConfirm;
  actions.append(cancel, confirm);
  panel.append(title, hint, list, actions);
  overlay.append(panel);
  return overlay;
}

function renderResult(snapshot: V2CombatSnapshot, buttonLabel: string, onReset: () => void): HTMLElement {
  const box = document.createElement('div');
  box.className = 'v2-result';
  const title = document.createElement('h2');
  title.textContent = snapshot.status === 'won' ? '达到目标分！' : '未能撑过六回合';
  const score = document.createElement('p');
  score.textContent = `${snapshot.total} / ${snapshot.target}`;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'v2-btn v2-btn-primary';
  button.textContent = buttonLabel;
  button.onclick = onReset;
  box.append(title, score, button);
  return box;
}

let toastTimer = 0;

function showToast(message: string): void {
  let toast = document.querySelector<HTMLDivElement>('.v2-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'v2-toast';
    document.body.append(toast);
  }
  toast.textContent = message;
  toast.classList.add('is-visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast?.classList.remove('is-visible'), 1600);
}
