/**
 * V2 选人界面（竖切片第一步）。
 * 只负责展示与发命令；规则全部来自 src/game/v2/draft.ts。
 */
import {
  V2_DRAFT_BUDGET,
  V2_DRAFT_SIZE,
  V2_OFFER_SIZE,
  canAfford,
  createV2Draft,
  currentCandidates,
  maxAffordablePrice,
  pickV2Character,
  type V2DraftState,
} from '../game/v2/draft';
import { V2_BAND_NAMES, rosterById, type V2RosterEntry } from '../game/v2/roster';
import { playRevealSound } from './audio';

const COLOR_LABEL: Record<V2RosterEntry['color'], string> = {
  red: '红 · 基础分',
  yellow: '黄 · 倍率',
  blue: '蓝 · 调度',
};

const COLOR_CLASS: Record<V2RosterEntry['color'], string> = {
  red: 'is-red',
  yellow: 'is-yellow',
  blue: 'is-blue',
};

/** V2 战斗已接入的 LV1；其余 22 人仍只有盲选元数据。 */
const V2_LV1_TEXT: Record<string, string> = {
  'v2-tomori': '回合开始生成【鹅卵石】；首次弃牌后再生成 1 张。',
  'v2-anon': '3 号位：左右邻座基础分 +2，本次演奏基础倍率 +0.15。',
  'v2-soyo': '首次埋入后台底部时抽 1，并使自身基础分 +2。',
  'v2-taki': '每回合第 3 张牌额外 +12 固定分。',
  'v2-rana': '每回合首次打红牌后翻牌库顶，若为红牌免费打出。',
};

const REDUCED = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function mountV2Draft(root: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  const seedText = params.get('seed') ?? '1';
  const seed = Number(seedText) || seedText;
  let state: V2DraftState = createV2Draft(seed);
  let busy = false;
  let justAdded = -1;

  const render = (): void => {
    root.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'v2-draft';
    wrap.append(renderHeader(seedText, state), renderOffers(state, onPick, onAuto), renderSelected(state, justAdded));
    root.append(wrap);
    justAdded = -1;
  };

  const onPick = (id: string, card: HTMLElement): void => {
    if (busy) return;
    const entry = rosterById(id);
    if (!entry) return;
    const result = pickV2Character(state, id);
    if (!result.ok) {
      showToast(result.error ?? '无法选择');
      return;
    }
    busy = true;
    revealPick(card, entry, result.state.selected.length - 1, () => {
      state = result.state;
      busy = false;
      justAdded = result.state.selected.length - 1;
      render();
    });
  };

  const onAuto = (): void => {
    if (busy) return;
    while (state.round < V2_DRAFT_SIZE) {
      const candidates = currentCandidates(state).filter((entry) => canAfford(state, entry));
      const pick = candidates.slice().sort((a, b) => a.price - b.price || a.id.localeCompare(b.id))[0];
      if (!pick) break;
      const result = pickV2Character(state, pick.id);
      if (!result.ok) break;
      state = result.state;
    }
    render();
  };

  render();
}

function renderHeader(seed: string, state: V2DraftState): HTMLElement {
  const header = document.createElement('header');
  header.className = 'v2-draft-header';

  const eyebrow = document.createElement('p');
  eyebrow.className = 'v2-eyebrow';
  eyebrow.textContent = 'V2 · 五轮盲选';

  const title = document.createElement('h1');
  title.textContent = state.round >= V2_DRAFT_SIZE ? '乐队组建完成' : `第 ${state.round + 1} / ${V2_DRAFT_SIZE} 轮`;

  const meta = document.createElement('p');
  meta.className = 'v2-draft-meta';
  meta.textContent = `预算 ${state.budget} / ${V2_DRAFT_BUDGET} · 本轮最多花 ${Math.max(0, maxAffordablePrice(state))} 元 · 每轮至少保障 1 名 1 费 · 种子 ${seed}`;

  const note = document.createElement('p');
  note.className = 'v2-draft-note';
  note.textContent = '候选只公开价格、主色与关键词。点击一张暗牌翻面揭晓，选中后其余候选退场。留足预算，别把后四轮饿死。';

  header.append(eyebrow, title, meta, note);
  return header;
}

function renderOffers(
  state: V2DraftState,
  onPick: (id: string, card: HTMLElement) => void,
  onAuto: () => void,
): HTMLElement {
  const section = document.createElement('section');
  section.className = 'v2-draft-section';

  if (state.round >= V2_DRAFT_SIZE) {
    const done = document.createElement('div');
    done.className = 'v2-draft-done';
    done.textContent = '五人已就位。战斗垂切片正在接入中。';
    section.append(done);
    return section;
  }

  const head = document.createElement('div');
  head.className = 'v2-draft-section-head';
  const title = document.createElement('h2');
  title.textContent = '本轮候选';
  const auto = document.createElement('button');
  auto.type = 'button';
  auto.className = 'v2-btn v2-btn-ghost';
  auto.textContent = '一键补齐（测试）';
  auto.onclick = onAuto;
  head.append(title, auto);
  section.append(head);

  const grid = document.createElement('div');
  grid.className = 'v2-offer-grid';
  for (const entry of currentCandidates(state)) {
    grid.append(renderOffer(entry, canAfford(state, entry), onPick));
  }
  section.append(grid);

  if (currentCandidates(state).length < V2_OFFER_SIZE) {
    const warning = document.createElement('p');
    warning.className = 'v2-draft-note';
    warning.textContent = '可选角色不足 5 名，本局提前结束选人。';
    section.append(warning);
  }

  return section;
}

export function renderOffer(
  entry: V2RosterEntry,
  affordable: boolean,
  onPick: (id: string, card: HTMLElement) => void,
): HTMLElement {
  const card = document.createElement('article');
  card.className = 'draft-card-container';
  if (entry.hideColor) {
    if (entry.quality) card.classList.add(`is-quality-${entry.quality}`);
  } else {
    card.classList.add(COLOR_CLASS[entry.color]);
  }
  if (!affordable) card.classList.add('is-locked');
  card.tabIndex = affordable ? 0 : -1;
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', `${entry.price} 元 · ${V2_BAND_NAMES[entry.band]} · 点击揭晓`);

  const inner = document.createElement('div');
  inner.className = 'draft-card-inner';
  inner.append(buildFront(entry, affordable), buildBack(entry));
  card.append(inner);

  if (affordable) {
    card.addEventListener('click', () => onPick(entry.id, card));
    card.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      onPick(entry.id, card);
    });
  }

  return card;
}

function buildFront(entry: V2RosterEntry, affordable: boolean): HTMLElement {
  const front = document.createElement('div');
  front.className = 'draft-card-front';

  const top = document.createElement('div');
  top.className = 'v2-offer-top';
  const price = document.createElement('span');
  price.className = 'v2-price';
  price.textContent = `${entry.price} 元`;
  if (!entry.hideColor) {
    const color = document.createElement('span');
    color.className = 'v2-color';
    color.textContent = COLOR_LABEL[entry.color];
    top.append(price, color);
  } else {
    if (entry.quality) {
      const badge = document.createElement('span');
      badge.className = 'v2-quality-badge';
      badge.textContent = `${entry.quality} 费`;
      top.append(price, badge);
    } else {
      top.append(price);
    }
  }

  const crest = document.createElement('div');
  crest.className = 'draft-card-crest';
  crest.textContent = '？';

  const hidden = document.createElement('p');
  hidden.className = 'v2-hidden-name';
  hidden.textContent = '？？？';

  const hint = document.createElement('span');
  hint.className = 'draft-pick-hint';
  hint.textContent = affordable ? '点击翻面' : '预算不足';

  if (entry.coverTags) {
    const tags = document.createElement('div');
    tags.className = 'v2-cover-tags';
    for (const tag of entry.coverTags) {
      const item = document.createElement('span');
      item.textContent = tag;
      tags.append(item);
    }
    front.append(top, crest, hidden, tags, hint);
    return front;
  }

  const band = document.createElement('p');
  band.className = 'v2-offer-band';
  band.textContent = V2_BAND_NAMES[entry.band];

  const roleText = document.createElement('p');
  roleText.className = 'v2-offer-role';
  roleText.textContent = entry.roleText ?? '';

  const keywords = document.createElement('div');
  keywords.className = 'v2-keywords';
  for (const keyword of entry.keywords) {
    const item = document.createElement('span');
    item.textContent = keyword;
    keywords.append(item);
  }

  front.append(top, crest, hidden, band);
  if (entry.roleText) front.append(roleText);
  front.append(keywords, hint);
  return front;
}

function buildBack(entry: V2RosterEntry): HTMLElement {
  const back = document.createElement('div');
  back.className = 'draft-card-back';

  const portrait = document.createElement('div');
  portrait.className = 'draft-back-portrait';
  portrait.textContent = entry.name.slice(0, 1);

  const name = document.createElement('strong');
  name.className = 'draft-back-name';
  name.textContent = entry.name;

  const meta = document.createElement('p');
  meta.className = 'draft-back-meta';
  meta.textContent = entry.hideColor
    ? `${entry.price} 元`
    : `${V2_BAND_NAMES[entry.band]} · ${entry.price} 元 · ${COLOR_LABEL[entry.color]}`;

  const stats = document.createElement('div');
  stats.className = 'draft-back-stats';
  const base = document.createElement('span');
  base.innerHTML = `基础分 <strong>${entry.baseScore ?? 7 + entry.price}</strong>`;
  const cost = document.createElement('span');
  cost.innerHTML = `费用 <strong>${entry.price}</strong>`;
  stats.append(base, cost);

  const passive = document.createElement('p');
  passive.className = 'draft-back-passive';
  const passiveLabel = document.createElement('b');
  passiveLabel.textContent = 'LV1 · ';
  const passiveText = document.createTextNode(entry.passiveText ?? V2_LV1_TEXT[entry.id] ?? '原型未接入（仅盲选元数据）');
  passive.append(passiveLabel, passiveText);

  const keywords = document.createElement('div');
  keywords.className = 'v2-keywords';
  for (const keyword of entry.keywords) {
    const item = document.createElement('span');
    item.textContent = keyword;
    keywords.append(item);
  }

  const note = document.createElement('p');
  note.className = 'draft-back-note';
  note.textContent = entry.hideColor ? '盲选揭晓 · 价格定位' : '盲选揭晓 · 关键词定位';

  back.append(portrait, name, meta, stats, passive);
  if (!entry.coverTags) back.append(keywords);
  back.append(note);
  return back;
}

export function revealPick(
  source: HTMLElement,
  entry: V2RosterEntry,
  slotIndex: number,
  commit: () => void,
  targetSelector = '.v2-selected-slot',
): void {
  const grid = source.closest<HTMLElement>('.v2-offer-grid');
  grid?.classList.add('is-revealing');
  source.classList.add('is-picked');
  source.style.visibility = 'hidden';

  if (REDUCED) {
    commit();
    return;
  }

  const stage = document.createElement('div');
  stage.className = 'draft-reveal-stage';
  const shell = document.createElement('div');
  shell.className = 'draft-reveal-card';
  if (entry.hideColor && entry.quality) shell.classList.add(`is-quality-${entry.quality}`);
  const inner = document.createElement('div');
  inner.className = 'draft-card-inner';
  inner.append(buildFront(entry, true), buildBack(entry));
  shell.append(inner);
  stage.append(shell);
  document.body.append(stage);
  shell.setAttribute('aria-hidden', 'true');

  window.setTimeout(() => {
    inner.classList.add('flipped');
    shell.classList.add('is-flipped');
  }, 60);

  window.setTimeout(() => {
    shell.classList.add('is-revealed');
    playRevealSound();
  }, 610);

  window.setTimeout(() => {
    const target = document.querySelector<HTMLElement>(`${targetSelector}[data-slot="${slotIndex}"]`);
    const targetRect = target?.getBoundingClientRect();
    const current = shell.getBoundingClientRect();
    const dx = targetRect ? targetRect.left + targetRect.width / 2 - (current.left + current.width / 2) : 0;
    const dy = targetRect ? targetRect.top + targetRect.height / 2 - (current.top + current.height / 2) : 220;
    const scale = targetRect ? Math.min(0.78, targetRect.width / current.width) : 0.6;
    const fly = shell.animate(
      [
        { transform: 'translate(0, 0) scale(1.08)', opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: 0.25 },
      ],
      { duration: 300, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' },
    );
    stage.classList.add('is-flying');
    fly.finished
      .catch(() => undefined)
      .then(() => {
        stage.remove();
        commit();
      });
  }, 910);
}

function renderSelected(state: V2DraftState, justAdded: number): HTMLElement {
  const section = document.createElement('section');
  section.className = 'v2-draft-section';
  const title = document.createElement('h2');
  title.textContent = `已选乐手 ${state.selected.length} / ${V2_DRAFT_SIZE}`;
  section.append(title);

  const row = document.createElement('div');
  row.className = 'v2-selected-row';
  for (let slot = 0; slot < V2_DRAFT_SIZE; slot += 1) {
    const id = state.selected[slot];
    const entry = id ? rosterById(id) : undefined;
    if (!entry) {
      const empty = document.createElement('article');
      empty.className = 'v2-selected-slot';
      empty.dataset.slot = String(slot);
      const label = document.createElement('span');
      label.textContent = `空位 ${slot + 1}`;
      empty.append(label);
      row.append(empty);
      continue;
    }
    const card = document.createElement('article');
    card.className = 'v2-selected';
    if (entry.hideColor && entry.quality) card.classList.add(`is-quality-${entry.quality}`);
    else card.classList.add(COLOR_CLASS[entry.color]);
    if (slot === justAdded) card.classList.add('is-arrived');
    card.dataset.slot = String(slot);
    const name = document.createElement('strong');
    name.textContent = entry.name;
    const meta = document.createElement('span');
    meta.textContent = entry.hideColor
      ? `${entry.price} 元`
      : `${entry.price} 元 · ${V2_BAND_NAMES[entry.band]}`;
    const keywords = document.createElement('span');
    keywords.className = entry.hideColor ? 'v2-selected-tags' : 'v2-selected-keywords';
    keywords.textContent = (entry.hideColor ? entry.coverTags ?? entry.keywords : entry.keywords).join(' / ');
    card.append(name, meta, keywords);
    row.append(card);
  }
  section.append(row);
  return section;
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
  toastTimer = window.setTimeout(() => toast?.classList.remove('is-visible'), 1800);
}
