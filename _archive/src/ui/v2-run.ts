/** V2 第一幕路线壳：10 层路线 → 战斗/事件/商店/休整。 */
import { V2_ALL_CARDS } from '../game/v2/cards';
import { V2_ACT1_ENEMIES } from '../game/v2/enemies';
import { V2_ROSTER } from '../game/v2/roster';
import { createV2Route, type V2RouteNode } from '../game/v2/route';
import { V2Run } from '../game/v2/run';
import type { V2CombatSnapshot } from '../game/v2/combat';
import { mountV2Combat } from './v2-combat';

const NODE_LABEL: Record<V2RouteNode['kind'], string> = {
  warmup: '热身',
  battle: '普通战',
  elite: '精英战',
  event: '事件',
  shop: '商店',
  rest: '休整',
  boss: 'Boss',
};

export function mountV2Run(root: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  const seed = params.get('seed') ?? '1';
  const run = new V2Run(createV2Route(seed), ['v2-tomori', 'v2-anon', 'v2-soyo', 'v2-taki', 'v2-rana']);
  const points = Number(params.get('points') ?? '0');
  if (Number.isFinite(points) && points > 0) run.earnedPoints = points;
  const debugLevel = Number(params.get('level') ?? '0');
  if (Number.isFinite(debugLevel) && debugLevel > 0) {
    for (const id of run.team) run.levels[id] = debugLevel;
  }
  const debugNode = params.get('node');
  const debugGold = Number(params.get('gold') ?? '0');
  if (Number.isFinite(debugGold) && debugGold > 0) run.gold = debugGold;
  if (debugNode === 'shop' || debugNode === 'event') {
    const target = run.route.layers.flat().find((node) => node.kind === debugNode);
    if (target) {
      run.layer = target.layer;
      run.enter(target.id);
    }
  }

  const renderRoute = (): void => {
    root.innerHTML = '';
    const view = document.createElement('div');
    view.className = 'v2-run';
    const header = document.createElement('header');
    header.className = 'v2-run-top';
    header.innerHTML = `<p class="v2-eyebrow">V2 第一幕 · 10 层</p><h1>第 ${run.layer + 1} / 10 层</h1><p class="v2-combat-meta">点击本层节点进入；分支会在下一层重新汇合。</p>`;
    const exit = document.createElement('button');
    exit.type = 'button';
    exit.className = 'v2-btn v2-btn-ghost v2-run-exit';
    exit.textContent = '返回主菜单';
    exit.onclick = () => {
      window.location.href = './';
    };
    header.append(exit);
    view.append(header);

    const map = document.createElement('section');
    map.className = 'v2-run-map';
    run.route.layers.forEach((layer, index) => {
      const row = document.createElement('div');
      row.className = `v2-run-layer${index === run.layer ? ' is-current' : ''}${index < run.layer ? ' is-past' : ''}`;
      const label = document.createElement('span');
      label.className = 'v2-run-layer-label';
      label.textContent = `${index + 1} 层`;
      row.append(label);
      for (const node of layer) {
        const enemy = node.enemyId ? V2_ACT1_ENEMIES.find((item) => item.id === node.enemyId) : undefined;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `v2-run-node is-${node.kind}`;
        button.disabled = index !== run.layer || run.phase !== 'route' || Boolean(run.pendingLv2);
        button.innerHTML = `<strong>${NODE_LABEL[node.kind]}</strong><span>${enemy?.name ?? (node.kind === 'rest' ? '排练室' : node.kind === 'shop' ? '街角唱片行' : '巡演途中')}</span>`;
        button.onclick = () => enter(node);
        row.append(button);
      }
      map.append(row);
    });
    view.append(map);

    const side = document.createElement('aside');
    side.className = 'v2-run-side';
    const bossNode = run.route.layers[9]?.[0];
    const boss = bossNode?.enemyId ? V2_ACT1_ENEMIES.find((item) => item.id === bossNode.enemyId) : undefined;
    const members = run.team
      .map((id) => V2_ROSTER.find((entry) => entry.id === id))
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
    side.innerHTML = `
      <section><h2>当前乐队</h2>${members
        .map(
          (member) =>
            `<p class="v2-run-side-row"><span>${member.name} <em>Lv.${run.levels[member.id] ?? 0}</em></span><span>${member.color === 'red' ? '红' : member.color === 'yellow' ? '黄' : '蓝'} · ${member.price} 费</span></p>${
              (run.levels[member.id] ?? 0) < 1 && run.points > 0
                ? `<button class="v2-run-unlock" data-unlock="${member.id}">解锁 LV1 · 1 点</button>`
                : ''
            }${
              run.canOfferLv2(member.id)
                ? `<button class="v2-run-unlock" data-lv2="${member.id}">解锁 LV2 · 三选一</button>`
                : ''
            }${
              run.canUpgradeLv3(member.id)
                ? `<button class="v2-run-unlock" data-lv3="${member.id}">解锁 LV3 · 被动升级</button>`
                : ''
            }`,
        )
        .join('')}</section>
      <section><h2>金币 <span class="v2-run-points">${run.gold}</span></h2>
<p class="v2-run-side-note">提前胜利按剩余回合折算，Boss 固定 30；商店每张卡 30。</p></section>
<section><h2>排练点 <span class="v2-run-points">${run.points}</span></h2>
      <p class="v2-run-side-note">精英 +1、排练室 +2、Boss +2；LV1 消耗 1 点，LV2 需累计 3 点。</p></section>
      <section><h2>卡组</h2><p class="v2-run-side-row"><span>当前</span><span>${run.deck.length} 张</span></p><p class="v2-run-side-row"><span>初始</span><span>10 张</span></p>
      <details class="v2-run-deck"><summary>查看卡组</summary>${(() => {
        const counts = new Map<string, number>();
        for (const id of run.deck) counts.set(id, (counts.get(id) ?? 0) + 1);
        return [...counts.entries()]
          .map(([id, count]) => `<p class="v2-run-side-row"><span>${V2_ALL_CARDS[id]?.name ?? id}</span><span>×${count}</span></p>`)
          .join('');
      })()}</details></section>
      <section><h2>本幕 Boss</h2><p class="v2-run-side-row"><span>${boss?.name ?? '未知'}</span><span>目标 ${boss?.target ?? '—'}</span></p><p class="v2-run-side-note">${boss?.text ?? ''}</p></section>
    `;
    side.querySelectorAll<HTMLButtonElement>('[data-unlock]').forEach((button) => {
      button.onclick = () => {
        const id = button.dataset.unlock;
        if (id && run.unlockLevel(id)) renderRoute();
      };
    });
    side.querySelectorAll<HTMLButtonElement>('[data-lv2]').forEach((button) => {
      button.onclick = () => {
        const id = button.dataset.lv2;
        if (id && run.offerLv2(id)) renderRoute();
      };
    });
    side.querySelectorAll<HTMLButtonElement>('[data-lv3]').forEach((button) => {
      button.onclick = () => {
        const id = button.dataset.lv3;
        if (id && run.upgradeLv3(id)) renderRoute();
      };
    });
    const main = document.createElement('div');
    main.className = 'v2-run-main';
    main.append(map, side);
    view.append(main);

    if (run.pendingLv2) {
      const member = V2_ROSTER.find((entry) => entry.id === run.pendingLv2?.memberId);
      const panel = document.createElement('section');
      panel.className = 'v2-run-panel';
      const title = document.createElement('h2');
      title.textContent = `${member?.name ?? '角色'} 的 LV2 专属卡`;
      const note = document.createElement('p');
      note.textContent = '从三张中选一张加入本局卡组；LV2 专属只在本局生效。';
      const list = document.createElement('div');
      list.className = 'v2-reward-list';
      for (const id of run.pendingLv2.options) {
        const def = V2_ALL_CARDS[id];
        if (!def) continue;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `v2-reward-card is-${def.color}`;
        button.innerHTML = `<strong>${def.name}</strong><span>${def.text}</span>`;
        button.onclick = () => {
          run.chooseLv2(id);
          renderRoute();
        };
        list.append(button);
      }
      panel.append(title, note, list);
      view.insertBefore(panel, main);
    }

    if (run.phase === 'reward') {
      const panel = document.createElement('section');
      panel.className = 'v2-run-panel';
      const title = document.createElement('h2');
      title.textContent = '选择一张奖励卡';
      const note = document.createElement('p');
      note.textContent = '奖励牌加入本局卡组，下一场战斗洗入抽牌堆。';
      const list = document.createElement('div');
      list.className = 'v2-reward-list';
      for (const id of run.rewardOptions) {
        const def = V2_ALL_CARDS[id];
        if (!def) continue;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `v2-reward-card is-${def.color}`;
        button.innerHTML = `<strong>${def.name}</strong><span>${def.text}</span>`;
        button.onclick = () => {
          run.chooseReward(id);
          renderRoute();
        };
        list.append(button);
      }
      const skip = document.createElement('button');
      skip.type = 'button';
      skip.className = 'v2-btn v2-btn-ghost';
      skip.textContent = '跳过（不加卡）';
      skip.onclick = () => {
        run.chooseReward(null);
        renderRoute();
      };
      panel.append(title, note, list, skip);
      view.append(panel);
    }

    if (run.phase === 'rest') {
      const panel = document.createElement('section');
      panel.className = 'v2-run-panel';
      const title = document.createElement('h2');
      title.textContent = '排练室';
      const note = document.createElement('p');
      note.textContent = '选择一张牌从本局卡组移除；也可以直接离开。';
      const list = document.createElement('div');
      list.className = 'v2-reward-list';
      run.deck.forEach((cardId, index) => {
        const def = V2_ALL_CARDS[cardId];
        if (!def) return;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `v2-reward-card is-${def.color}`;
        button.innerHTML = `<strong>${def.name}</strong><span>${def.text}</span>`;
        button.onclick = () => {
          run.deck.splice(index, 1);
          run.finishNode();
          renderRoute();
        };
        list.append(button);
      });
      const skip = document.createElement('button');
      skip.type = 'button';
      skip.className = 'v2-btn v2-btn-ghost';
      skip.textContent = '直接离开';
      skip.onclick = () => {
        run.finishNode();
        renderRoute();
      };
      panel.append(title, note, list, skip);
      view.append(panel);
    }

    if (run.phase === 'event') {
      const panel = document.createElement('section');
      panel.className = 'v2-run-panel';
      const title = document.createElement('h2');
      title.textContent = '巡演途中';
      const note = document.createElement('p');
      note.textContent = '街头卖艺换点路费，或者抓紧时间加练。只能选一样。';
      const list = document.createElement('div');
      list.className = 'v2-reward-list';
      const choices: Array<['gold' | 'point', string, string]> = [
        ['gold', '街头卖艺', '获得 25 金币，用于商店买卡。'],
        ['point', '加练', '获得 1 点排练点。'],
      ];
      for (const [key, name, text] of choices) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'v2-reward-card';
        button.disabled = Boolean(run.eventChoice);
        if (run.eventChoice === key) button.classList.add('is-selected');
        button.innerHTML = `<strong>${name}</strong><span>${text}</span>`;
        button.onclick = () => {
          run.takeEvent(key);
          renderRoute();
        };
        list.append(button);
      }
      const next = document.createElement('button');
      next.type = 'button';
      next.className = 'v2-btn v2-btn-primary';
      next.textContent = '继续前进';
      next.disabled = !run.eventChoice;
      next.onclick = () => {
        run.finishNode();
        renderRoute();
      };
      panel.append(title, note, list, next);
      view.append(panel);
    }

    if (run.phase === 'shop') {
      const panel = document.createElement('section');
      panel.className = 'v2-run-panel';
      const title = document.createElement('h2');
      title.textContent = '街角唱片行';
      const note = document.createElement('p');
      note.textContent = `金币 ${run.gold} · 每张卡 30 金币。`;
      const list = document.createElement('div');
      list.className = 'v2-reward-list';
      for (const id of run.shopStock) {
        const def = V2_ALL_CARDS[id];
        if (!def) continue;
        const bought = run.shopBought.includes(id);
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `v2-reward-card is-${def.color}`;
        button.disabled = bought || run.gold < 30;
        button.innerHTML = `<strong>${def.name}${bought ? '（已购）' : ' · 30 金币'}</strong><span>${def.text}</span>`;
        button.onclick = () => {
          run.buyCard(id);
          renderRoute();
        };
        list.append(button);
      }
      const next = document.createElement('button');
      next.type = 'button';
      next.className = 'v2-btn v2-btn-ghost';
      next.textContent = '离开商店';
      next.onclick = () => {
        run.finishNode();
        renderRoute();
      };
      panel.append(title, note, list, next);
      view.append(panel);
    }
    // 阶段面板置于路线图之前，避免长地图把交互推到首屏之外。
    for (const panel of [...view.children]) {
      if (panel.classList.contains('v2-run-panel')) view.insertBefore(panel, main);
    }
    root.append(view);
    if (run.result) {
      const panel = document.createElement('section');
      panel.className = 'v2-run-panel is-result';
      const title = document.createElement('h2');
      title.textContent = run.result === 'won' ? '第一幕演出成功' : '演出失败';
      const note = document.createElement('p');
      note.textContent = run.result === 'won' ? '第一幕 10 层已跑通。' : '队伍在本幕中途停下。';
      const again = document.createElement('button');
      again.type = 'button';
      again.className = 'v2-btn v2-btn-primary';
      again.textContent = '再来一局';
      again.onclick = () => {
        location.href = `?v2=run&seed=${Math.floor(Math.random() * 100000)}`;
      };
      const home = document.createElement('button');
      home.type = 'button';
      home.className = 'v2-btn v2-btn-ghost';
      home.textContent = '返回主菜单';
      home.onclick = () => {
        location.href = './';
      };
      panel.append(title, note, again, home);
      view.append(panel);
    }
  };

  const enter = (node: V2RouteNode): void => {
    if (!run.enter(node.id)) return;
    if (run.phase === 'combat' && run.combat) {
      mountV2Combat(root, {
        combat: run.combat,
        onExit: (status: V2CombatSnapshot['status']) => {
          if (status === 'won') {
            run.finishNode();
          } else {
            run.result = 'lost';
            run.phase = 'result';
          }
          renderRoute();
        },
      });
    } else {
      renderRoute();
    }
  };

  renderRoute();
}
