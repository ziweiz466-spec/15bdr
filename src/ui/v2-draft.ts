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

export function mountV2Draft(root: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  const seedText = params.get('seed') ?? '1';
  const seed = Number(seedText) || seedText;
  let state: V2DraftState = createV2Draft(seed);

  const render = (): void => {
    root.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'v2-draft';
    wrap.append(renderHeader(seedText, state), renderOffers(state, onPick, onAuto), renderSelected(state));
    root.append(wrap);
  };

  const onPick = (id: string): void => {
    const result = pickV2Character(state, id);
    if (!result.ok) {
      showToast(result.error ?? '无法选择');
      return;
    }
    state = result.state;
    render();
  };

  const onAuto = (): void => {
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
  note.textContent = '候选只公开价格、主色与关键词。选中的乐手会立即揭晓。留足预算，别把后四轮饿死。';

  header.append(eyebrow, title, meta, note);
  return header;
}

function renderOffers(
  state: V2DraftState,
  onPick: (id: string) => void,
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

function renderOffer(entry: V2RosterEntry, affordable: boolean, onPick: (id: string) => void): HTMLElement {
  const card = document.createElement('article');
  card.className = `v2-offer ${COLOR_CLASS[entry.color]}`;
  if (!affordable) card.classList.add('is-locked');

  const top = document.createElement('div');
  top.className = 'v2-offer-top';
  const price = document.createElement('span');
  price.className = 'v2-price';
  price.textContent = `${entry.price} 元`;
  const color = document.createElement('span');
  color.className = 'v2-color';
  color.textContent = COLOR_LABEL[entry.color];
  top.append(price, color);

  const hidden = document.createElement('p');
  hidden.className = 'v2-hidden-name';
  hidden.textContent = '？？？';

  const band = document.createElement('p');
  band.className = 'v2-offer-band';
  band.textContent = V2_BAND_NAMES[entry.band];

  const keywords = document.createElement('ul');
  keywords.className = 'v2-keywords';
  for (const keyword of entry.keywords) {
    const item = document.createElement('li');
    item.textContent = keyword;
    keywords.append(item);
  }

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'v2-btn v2-btn-primary';
  button.textContent = affordable ? '选择' : '预算不足';
  button.disabled = !affordable;
  button.onclick = () => onPick(entry.id);

  card.append(top, hidden, band, keywords, button);
  return card;
}

function renderSelected(state: V2DraftState): HTMLElement {
  const section = document.createElement('section');
  section.className = 'v2-draft-section';
  const title = document.createElement('h2');
  title.textContent = `已选乐手 ${state.selected.length} / ${V2_DRAFT_SIZE}`;
  section.append(title);

  const row = document.createElement('div');
  row.className = 'v2-selected-row';
  if (state.selected.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'v2-draft-note';
    empty.textContent = '还没有选择任何乐手。';
    row.append(empty);
  }
  for (const id of state.selected) {
    const entry = rosterById(id);
    if (!entry) continue;
    const card = document.createElement('article');
    card.className = `v2-selected ${COLOR_CLASS[entry.color]}`;
    const name = document.createElement('strong');
    name.textContent = entry.name;
    const meta = document.createElement('span');
    meta.textContent = `${entry.price} 元 · ${V2_BAND_NAMES[entry.band]}`;
    const keywords = document.createElement('span');
    keywords.className = 'v2-selected-keywords';
    keywords.textContent = entry.keywords.join(' / ');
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
