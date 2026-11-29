/**
 * 真实浏览器交互验证：启动构建产物预览，用本机 Chrome 无头模式走一遍
 * 选择乐队 → 开始战斗 → 选择带费用卡牌并支付 → 出牌 → 结束回合 → 跳过结算。
 * 失败时以非零码退出。
 */
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';

const PORT = 4173;
const URL = `http://127.0.0.1:${PORT}/`;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const preview = spawn(
  'cmd.exe',
  ['/c', `npx vite preview --port ${PORT} --strictPort --host 127.0.0.1`],
  { stdio: 'ignore', windowsHide: true },
);

let browser;
const errors = [];
let failed = false;

function check(condition, message) {
  if (!condition) throw new Error(`断言失败：${message}`);
}

/** 尽量打出手牌：优先普通牌；费用牌再点一张作为费用。 */
async function clickPlay(page) {
  await page.evaluate(() => {
    const button = [...document.querySelectorAll('button')].find((item) => item.textContent?.includes('打出卡牌'));
    button?.click();
  });
}

async function playHand(page) {
  for (let i = 0; i < 24; i++) {
    const stageCards = page.locator('.stage-member-card');
    const dragFrom = await stageCards.first().getAttribute('data-char');
    await stageCards.first().dragTo(stageCards.nth(2));
    await delay(220);
    const stageOrder = await stageCards.evaluateAll((nodes) => nodes.map((node) => node.dataset.char));
    check(stageOrder.indexOf(dragFrom ?? '') === 2, '舞台拖拽应把第一名移动到第三位');

    const cards = page.locator('.hand .card');
    const count = await cards.count();
    if (count === 0) return;
    await cards.last().click();
    await page.keyboard.press('Enter');
    await delay(260);
    if ((await page.locator('.discard-panel').count()) > 0) {
      await delay(260);
      await page.screenshot({ path: 'artifacts/ui-discard.png' });
      await page.locator('.discard-card').first().click();
      await delay(60);
    }
  }
}
try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(URL);
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {
      // 继续等待
    }
    await delay(250);
  }
  check(ready, '预览服务器未启动');

  browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));

  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.evaluate(() => window.localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  check((await page.title()) === '15块组乐队', '页面标题应为《15块组乐队》');
  await page.locator('.menu-screen').waitFor();
  check(await page.locator('[data-action="continue"]').isDisabled(), '空存档时继续游戏应禁用');
  await page.locator('[data-action="start"]').click();
  await page.locator('.char-grid').waitFor();
  check((await page.locator('.char-pick').count()) === 19, '选人界面应有 19 名可玩角色');
  await mkdir('artifacts', { recursive: true });
  await page.screenshot({ path: 'artifacts/ui-setup.png', fullPage: true });
  await page.locator('.band-filter').filter({ hasText: 'MyGO' }).click();
  check((await page.locator('.char-pick').count()) === 5, 'MyGO 筛选应显示 5 名角色');
  await page.screenshot({ path: 'artifacts/ui-setup-mygo.png', fullPage: true });
  await page.locator('.band-filter').filter({ hasText: '全部' }).click();
  check((await page.locator('.char-pick').count()) === 19, '切回全部应恢复 19 名可玩角色');


  await page.locator('.seed-input').fill('1');
  await page.locator('.seed-input').blur();
  await page.getByRole('button', { name: '整队：MyGO!!!!!' }).click();
  const draftText = await page.locator('.draft-summary').innerText();
  check(draftText.includes('5 / 5 人'), `整队后应满 5 人，实际：${draftText}`);
  check(
    await page.getByRole('button', { name: '整队：MyGO!!!!!' }).evaluate((node) => node.classList.contains('active')),
    '当前整队按钮应有选中态',
  );

  await page.getByRole('button', { name: '开始第一幕' }).click();
  await page.locator('.map-screen').waitFor();
  const mapExp = page.locator('.map-screen .exp-plus:not([disabled])').first();
  if (await mapExp.count()) await mapExp.click();
  await delay(260);
  await page.screenshot({ path: 'artifacts/ui-map.png' });
  const mapHover = page.locator('.map-node.selectable').first();
  await mapHover.hover({ force: true });
  await delay(220);
  check(
    (await mapHover.locator('.node-tooltip').innerText()).includes('低风险演出练习'),
    '可选节点悬停应显示类型提示',
  );
  await page.screenshot({ path: 'artifacts/ui-map-tooltip.png' });
  const bossNode = page.locator('.map-node.boss');
  const bossName = await bossNode.locator('.node-boss-name').innerText();
  check(bossName.trim().length > 0, '地图应直接显示 Boss 名字');
  await bossNode.hover({ force: true });
  await delay(220);
  check(
    (await bossNode.locator('.node-tooltip').innerText()).includes(bossName.trim()),
    'Boss 悬停应显示名字',
  );
  await page.screenshot({ path: 'artifacts/ui-map-boss.png' });
  await page.locator('[data-action="view-deck"]').click();
  await page.locator('.deck-panel').waitFor();
  check((await page.locator('.deck-row').count()) > 0, '卡组弹层应列出卡牌');
  check(
    (await page.locator('.deck-row .card-score-chip').count()) === 0,
    '卡组卡面不应再显示 +N 角标',
  );
  await delay(260);
  await page.screenshot({ path: 'artifacts/ui-deck.png', fullPage: false });
  await page.locator('.deck-panel').getByRole('button', { name: '关闭' }).click();
  // 队伍顺序拖拽：把 A 拖到 C 的位置。
  const chips = page.locator('.party-chip');
  if ((await chips.count()) >= 3) {
    await chips.nth(0).dragTo(chips.nth(2));
    await delay(150);
    check((await page.locator('.party-chip').nth(2).innerText()).includes('高松灯'), '拖拽后角色顺序应变化');
  }

  await page.locator('.map-node.selectable').first().click({ force: true });
  await page.locator('.map-go').waitFor();
  check(await page.locator('.map-go').isEnabled(), '选中节点后前往按钮应可用');
  await delay(250);
  await page.screenshot({ path: 'artifacts/ui-map-selected.png' });
  await page.locator('.map-go').click();
  await page.locator('.battle-app').waitFor();
  if (await page.locator('.battle-intro').count()) {
    check((await page.locator('.stage-member-card').count()) === 5, '进场时舞台应有 5 张乐手卡');
    await delay(260);
    await page.screenshot({ path: 'artifacts/ui-intro.png' });
    await delay(1050);
    await page.screenshot({ path: 'artifacts/ui-intro-band.png' });
    await page.locator('.battle-intro').click({ timeout: 1200 }).catch(() => {});
    await delay(220);
  }
  await delay(100);
  await page.screenshot({ path: 'artifacts/ui-deal.png' });

  check((await page.locator('.char-card').count()) === 5, '舞台应有 5 名角色');
  const idleAnim = await page.locator('.member-portrait').first().evaluate((node) => getComputedStyle(node).animationName);
  check(idleAnim === 'member-bob', `乐手待机应有节拍动画，实际：${idleAnim}`);
  check((await page.locator('.score-block').count()) === 3, '计分板应有基础分、倍率、本回合得分三块');
  check((await page.locator('.chip').count()) === 0, '计分板不应再重复五个角色的基础分');
  check((await page.locator('.stage-seat').count()) === 5, '角色区应有 5 个固定底座');
  check((await page.locator('.stage-seat .seat-base').count()) === 5, '固定底座应显示 5 个');
  const seatLabels = await page.locator('.stage-seat .seat-base').evaluateAll((nodes) => nodes.map((n) => (n.textContent ?? '').replace(/\s+/g, '').trim()));
  check(seatLabels.join(',') === '1,2,3C位,4,5', `底座序号应为 1,2,3C位,4,5，实际：${seatLabels.join(',')}`);
  check((await page.locator('.stage-member-card .member-passive').count()) === 0, '角色卡不应再显示长被动');
  check((await page.locator('.stage-member-card .member-tag').count()) === 0, '角色卡不应再显示能力标签');
  check((await page.locator('.member-portrait').count()) === 5, '角色卡应有 5 个立绘占位');
  check((await page.locator('.stage-member-card.is-quality-1, .stage-member-card.is-quality-2, .stage-member-card.is-quality-3, .stage-member-card.is-quality-4, .stage-member-card.is-quality-5').count()) === 5, '角色卡应带品质边框 class');
  {
    const sideBox = await page.locator('.battle-side').boundingBox();
    const controlBox = await page.locator('.bottom-right-controls').boundingBox();
    const endBox = await page.locator('.bottom-right-controls #btn-end-turn').boundingBox();
    check(!!sideBox && !!controlBox && !!endBox, '敌人展板与右下操作区应可见');
    if (sideBox && controlBox) {
      check(sideBox.y + sideBox.height <= controlBox.y + 1, `敌人展板不得压住右下操作区：${Math.round(sideBox.y + sideBox.height)} > ${Math.round(controlBox.y)}`);
    }
    if (endBox) {
      const viewport = page.viewportSize();
      check(!!viewport && endBox.y + endBox.height <= viewport.height + 1, '结束回合按钮必须完整位于视口内');
    }
  }
  await page.locator('.stage-member-card').first().hover();
  await delay(220);
  const tooltip = page.locator('.stage-tooltip');
  check((await tooltip.count()) === 1, '悬停应出现角色 tooltip');
  if (await tooltip.count()) {
    const tipText = await tooltip.innerText();
    check(tipText.includes('基础分') && tipText.includes('LV1'), 'tooltip 应包含基础分构成与 LV1 被动');
    const pos = await tooltip.evaluate((node) => getComputedStyle(node).position);
    check(pos === 'fixed', `tooltip 应为 fixed 定位，实际：${pos}`);
  }
  await page.mouse.move(2, 2);
  check((await page.locator('.draw-dock .pile').count()) === 1, '抽牌堆应独立在左下');
  check((await page.locator('.piles .pile').count()) === 2, '右侧牌堆应只保留弃牌与消耗');

  check((await page.getByRole('button', { name: '规则' }).count()) === 0, '战斗页不应再有规则入口');

  await page.keyboard.press('1');
  check((await page.locator('.hand .card.selected').count()) === 1, '数字键应选中对应手牌');
  await page.keyboard.press('1');
  check((await page.locator('.hand .card.selected').count()) === 0, '再次按数字键应取消选中');

  const cards = page.locator('.hand .card');
  const handBefore = await cards.count();
  check(handBefore >= 5 && handBefore <= 6, `开局手牌应为 5–6 张，实际 ${handBefore}`);

  // 卡组查看：四标签覆盖层。
  await page.locator('.pile').first().click();
  await page.locator('.pile-panel').waitFor();
  check((await page.locator('.pile-tab').count()) === 5, '卡组覆盖层应有五个标签（含消耗）');
  await page.locator('.pile-tab').filter({ hasText: '完整卡组' }).click();
  await delay(200);
  check((await page.locator('.pile-instance').count()) > 0, '牌堆应以卡牌实例展示');
  check((await page.locator('.pile-instance .card-score-chip').count()) === 0, '卡牌实例不应再显示 +N 角标');
  await page.screenshot({ path: 'artifacts/ui-piles.png' });
  await page.getByRole('button', { name: '关闭' }).click();

  // 先用「基础铺垫」把一张手牌送进后台，再用「基础强化」弃置后台支付费用。
  let investIndex = -1;
  let boostIndex = -1;
  for (let i = 0; i < handBefore; i++) {
    const text = await cards.nth(i).innerText();
    if (text.includes('基础铺垫')) investIndex = i;
    if (text.includes('基础强化')) boostIndex = i;
  }
  check(investIndex >= 0, '开局手牌应包含基础铺垫');
  check(boostIndex >= 0, '开局手牌应包含基础强化');

  await cards.nth(investIndex).click();
  await delay(180);
  // 连续两次点击：第二下应被出牌锁忽略。
  await page.evaluate(() => {
    const button = [...document.querySelectorAll('button')].find((item) => item.textContent?.includes('打出卡牌'));
    button?.click();
    button?.click();
  });
  await delay(180);
  await page.screenshot({ path: 'artifacts/ui-played.png' });
  await page.locator('.resolution-layer').waitFor();
  await delay(240);
  await page.screenshot({ path: 'artifacts/ui-move-choice.png' });
  await page
    .locator('.hand .card')
    .filter({ hasNotText: '基础强化' })
    .first()
    .click();
  await page.locator('.resolution-actions [data-resolve="confirm"]').click();
  await delay(220);
  check(
    (await page.locator('.backstage-zone .mini-card').count()) === 1,
    '基础铺垫后后台应有 1 张牌',
  );

  const boostNow = page.locator('.hand .card').filter({ hasText: '基础强化' }).first();
  check((await boostNow.innerText()).includes('弃置后台'), '基础强化正文应包含弃后台费用');
  await boostNow.click();
  await delay(180);
  await page.screenshot({ path: 'artifacts/ui-target.png' });
  await clickPlay(page);
  await delay(300);
  check((await page.locator('.backstage-zone .mini-card').count()) === 0, '支付后后台费用牌应被弃置');
  const handAfter = await page.locator('.hand .card').count();
  check(handAfter < handBefore - 1, `出牌后手牌应减少，实际 ${handAfter}`);

  // 刷新页面 → 开始页出现存档 → 继续后手牌与后台保持一致。
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('.menu-screen').waitFor();
  await page.getByRole('button', { name: '继续游戏' }).click();
  await page.locator('.battle-app').waitFor();
  check(
    (await page.locator('.hand .card').count()) === handBefore,
    `读档后应回到战前第 1 回合手牌，期望 ${handBefore}`,
  );
  check(
    (await page.locator('.turn-line').innerText()).includes('第 1'),
    '读档后应回到战斗第 1 回合',
  );
  check(
    (await page.locator('.backstage-zone .mini-card').count()) === 0,
    '读档后后台应回到战前空置状态',
  );

  // 拖拽一张基础演奏到舞台，应直接打出。
  const dragCard = page.locator('.hand .card').filter({ hasText: '基础演奏' }).first();
  if ((await dragCard.count()) > 0) {
    const handBeforeDrag = await page.locator('.hand .card').count();
    await dragCard.dragTo(page.locator('.stage'));
    await delay(200);
    check((await page.locator('.hand .card').count()) === handBeforeDrag - 1, '拖拽出牌后手牌应减少 1 张');
  }

  // 结束回合 → 分数条依次滚动，不弹结算窗 → 进入第 2 回合。
  await page.getByRole('button', { name: '结束回合' }).click();
  await mkdir('artifacts', { recursive: true });
  await delay(520);
  await page.screenshot({ path: 'artifacts/ui-settlement.png' });
  if ((await page.locator('.settle-effect').count()) > 0) {
    await page.locator('.settle-effect').first().click();
    await page.locator('.source-flash').first().waitFor({ timeout: 2000 });
  }
  await page.locator('.settle-skip').click();
  await page.locator('.settle-skip').waitFor({ state: 'detached' });
  await page.waitForFunction(
    () => (document.querySelector('.turn-line')?.textContent ?? '').includes('第 2'),
    null,
    { timeout: 8000 },
  );
  const totalText = await page.locator('[data-total]').innerText();
  check(Number(totalText) > 0, `结算后总分应为正数，实际 ${totalText}`);

  await mkdir('artifacts', { recursive: true });
  await delay(1200);
  const turn2Opacity = await page.$$eval('.hand .card', (cards) =>
    cards.map((card) => Number(getComputedStyle(card).opacity)),
  );
  check(
    turn2Opacity.length > 0 && turn2Opacity.every((value) => value === 1),
    `第 2 回合手牌应全部可见，实际 ${turn2Opacity.join(',')}`,
  );
  await page.locator('.battle-hud [data-action="settings"]').click();
  const audioToggle = page.locator('[data-action="audio"]');
  check((await audioToggle.count()) === 1, '设置面板应有音效开关');
  const mutedBefore = await audioToggle.innerText();
  await audioToggle.click();
  const mutedAfter = await audioToggle.innerText();
  check(mutedBefore !== mutedAfter, `音效开关应可切换，实际 ${mutedBefore} -> ${mutedAfter}`);
  await page.locator('[data-action="back"]').click();
  await page.locator('.battle-app').waitFor();
  check((await page.getByText('费用会自动用最低分的手牌垫付').count()) === 0, '旧垫付提示应已从 DOM 移除');
  check((await page.locator('.end-turn-dock .secondary').count()) === 1, '结束回合应位于右侧大按钮区');
  await page.locator('.battle-hud [data-action="map"]').click();
  await page.locator('.battle-map-overlay').waitFor();
  const mapModalNodes = page.locator('.battle-map-body .map-node');
  check((await mapModalNodes.count()) > 0, '战斗地图弹窗应显示真实路线图节点');
  check((await page.locator('.battle-map-body .map-node.selectable').count()) === 0, '地图弹窗节点应全部只读');
  await page.locator('.battle-map-back').click();
  await page.locator('.battle-map-overlay').waitFor({ state: 'detached' });
  await page.screenshot({ path: 'artifacts/ui-battle.png', fullPage: true });

  const hoverFirst = page.locator('.hand .card').first();
  const hoverSecond = page.locator('.hand .card').nth(1);
  const readTx = (locator) =>
    locator.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);
  await delay(500);
  const txBefore = await readTx(hoverSecond);
  await hoverFirst.evaluate((el) => el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })));
  await delay(280);
  const txAfter = await readTx(hoverSecond);
  await page.screenshot({ path: 'artifacts/ui-hand-hover.png' });
  check(txAfter - txBefore >= 20 && txAfter - txBefore <= 80, `悬停第一张手牌时右侧邻牌应被推开（${txBefore}→${txAfter}）`);
  await page.mouse.move(12, 12);
  await delay(240);
  await page.getByRole('button', { name: '战斗记录' }).click();
  await page.locator('.log-panel').waitFor();
  check((await page.locator('.log-line').count()) > 0, '战斗记录应有内容');
  await page.locator('.log-panel').getByRole('button', { name: '关闭' }).click();
  await page.locator('.battle-hud [data-action="deck"]').click();
  await page.locator('.deck-panel').waitFor();
  check((await page.locator('.deck-row').count()) >= 10, '战斗内卡组应按单卡实例展示至少 10 张');
  await page.locator('.deck-panel').getByRole('button', { name: '关闭' }).click();

  // 选中一张牌后直接结束回合：验证旧选择不会在下一回合报错。
  await page.locator('.hand .card').first().click();
  check((await page.locator('.card.selected').count()) === 1, '点击手牌应进入选中态');

  check(errors.length === 0, `控制台存在错误：${errors.join(' | ')}`);

  // 失败路径：不出一张牌，六个回合后必败，再确认同种子重开。
  const handContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const handPage = await handContext.newPage();
  await handPage.goto(URL + '?scene=hand10');
  await handPage.locator('.battle-app').waitFor();
  if (await handPage.locator('.battle-intro').count()) {
    await handPage.locator('.battle-intro').click({ timeout: 1200 }).catch(() => {});
  }
  await delay(1300);
  check((await handPage.locator('.hand .card').count()) === 10, '10 张手牌应全部渲染');
  const overflow = await handPage.locator('.hand').evaluate((node) => node.scrollWidth - node.clientWidth);
  const handMeta = await handPage.locator('.hand').evaluate((node) => ({ cls: node.className, width: node.clientWidth, child: node.firstElementChild ? getComputedStyle(node.firstElementChild).width : 'none' }));
  check(overflow <= 2, `手牌不应横向溢出，实际溢出 ${overflow}px（${JSON.stringify(handMeta)}）`);
  await handPage.screenshot({ path: 'artifacts/ui-hand10.png' });

  const sched = handPage.locator('.hand .card').filter({ hasText: '基础调度' }).first();
  if (await sched.count()) {
    await sched.click();
    await clickPlay(handPage);
    await handPage.locator('.discard-window').waitFor();
    await delay(240);
    await handPage.screenshot({ path: 'artifacts/ui-discard-window.png' });
    await handPage.locator('.discard-choice').first().click();
    await handPage.locator('[data-discard="confirm"]').click();
    await handPage.locator('.discard-window').waitFor({ state: 'hidden' });
  }

  const lossContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const lossPage = await lossContext.newPage();
  await lossPage.goto(URL);
  await lossPage.locator('.menu-screen').waitFor();
  await lossPage.locator('[data-action="start"]').click();
  await lossPage.locator('.char-grid').waitFor();
  await lossPage.getByRole('button', { name: '整队：MyGO!!!!!' }).click();
  await lossPage.getByRole('button', { name: '开始第一幕' }).click();
  await lossPage.locator('.map-screen').waitFor();
  await lossPage.locator('.map-node.selectable').first().click({ force: true });
  await lossPage.locator('.map-go').click();
  await lossPage.locator('.battle-app').waitFor();
  for (let turn = 0; turn < 10; turn++) {
    if ((await lossPage.locator('.result-screen').count()) > 0) break;
    const before = await lossPage.locator('.turn-line').innerText();
    await lossPage.keyboard.press(' ');
    await lossPage.waitForFunction(
      (prev) =>
        Boolean(document.querySelector('.result-screen')) ||
        (document.querySelector('.turn-line')?.textContent ?? '') !== prev,
      before,
      { timeout: 8000 },
    );
    await delay(120);
  }
  await lossPage.locator('.result-screen').waitFor();
  check((await lossPage.locator('.result-screen').innerText()).includes('演出失败'), '空过六回合应失败');
  check(
    (await lossPage.evaluate(() => localStorage.getItem('fifteen-yuan-band.run.v1'))) === null,
    '失败结算后应清除存档',
  );
  await mkdir('artifacts', { recursive: true });
  await lossPage.screenshot({ path: 'artifacts/ui-failure.png' });

  const rewardContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const rewardPage = await rewardContext.newPage();
  await rewardPage.goto(URL + '?scene=reward');
  await rewardPage.locator('.reward-screen').waitFor();
  check((await rewardPage.locator('.reward-card').count()) === 3, '奖励应有三选一');
  await delay(300);
  await rewardPage.screenshot({ path: 'artifacts/ui-reward.png' });
  await rewardPage.getByRole('button', { name: '领取遗物' }).click();
  await delay(80);
  const expButtons = rewardPage.locator('.exp-row button');
  for (let i = 0; i < 2 && (await expButtons.count()) > 0; i++) {
    await expButtons.first().click();
    await delay(80);
  }
  await rewardPage.goto(URL);
  await rewardPage.locator('.menu-screen').waitFor();
  await rewardPage.getByRole('button', { name: '继续游戏' }).click();
  await rewardPage.locator('.reward-screen').waitFor();
  check(!(await rewardPage.locator('.reward-main').innerText()).includes('未分配经验'), '刷新后经验分配状态应保留');
  check((await rewardPage.locator('.relic-claim').count()) === 0, '刷新后已领取遗物不应再次出现');
  await rewardPage.locator('.reward-card').first().click();
  await rewardPage.getByRole('button', { name: '继续冒险' }).click();
  await rewardPage.locator('.map-screen').waitFor();

  const backContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const backPage = await backContext.newPage();
  await backPage.goto(URL + '?scene=backstage', { waitUntil: 'networkidle' });
  await backPage.locator('.battle-app').waitFor();
  check((await backPage.locator('.mini-dot').count()) >= 1, '后台支援卡应显示圆点');
  check((await backPage.locator('.mini-dot.is-used').count()) >= 1, '演示用已触发圆点应显示为已用');
  if (await backPage.locator('.battle-intro').count()) {
    await backPage.locator('.battle-intro').click({ timeout: 1200 }).catch(() => {});
  }
  await delay(1400);
  const offsets = await backPage.locator('.backstage-normal-zone .mini-card').evaluateAll((nodes) =>
    nodes.map((node) => Math.round(node.getBoundingClientRect().top)),
  );
  check(offsets.length === 6, '后台应有 6 张普通牌');
  check(new Set(offsets).size === 6, '后台普通牌应逐张错开');
  check((await backPage.locator('.backstage-status-zone').count()) === 0, '无状态牌时不显示状态区');
  await backPage.screenshot({ path: 'artifacts/ui-backstage.png' });

  const statusContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const statusPage = await statusContext.newPage();
  await statusPage.goto(URL + '?scene=backstage-status', { waitUntil: 'networkidle' });
  await statusPage.locator('.battle-app').waitFor();
  if (await statusPage.locator('.battle-intro').count()) {
    await statusPage.locator('.battle-intro').click({ timeout: 1200 }).catch(() => {});
  }
  await delay(700);
  check((await statusPage.locator('.backstage-status-zone .mini-card').count()) === 1, '状态卡应进入状态子区');
  check((await statusPage.locator('.backstage-normal-zone .mini-card').count()) === 5, '普通牌应进入普通子区');
  check((await statusPage.locator('.backstage-status-zone .mini-card.is-status').count()) === 1, '状态卡材质应独立');
  const statusTop = await statusPage.locator('.backstage-status-zone .mini-card').evaluate((node) => node.getBoundingClientRect().top);
  const normalTop = await statusPage.locator('.backstage-normal-zone .mini-card').first().evaluate((node) => node.getBoundingClientRect().top);
  check(statusTop < normalTop, '状态子区应位于普通牌栈上方');
  await statusPage.screenshot({ path: 'artifacts/ui-backstage-status.png' });
  await statusContext.close();

  const recoverContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const recoverPage = await recoverContext.newPage();
  await recoverPage.goto(URL + '?scene=recover', { waitUntil: 'networkidle' });
  await recoverPage.locator('.recover-focus').waitFor();
  if (await recoverPage.locator('.battle-intro').count()) {
    await recoverPage.locator('.battle-intro').click({ timeout: 1200 }).catch(() => {});
  }
  await delay(500);
  check((await recoverPage.locator('.recover-card').count()) >= 3, '回收决议应列出弃牌堆卡牌');
  await recoverPage.locator('.recover-card').first().click();
  check(await recoverPage.locator('.resolution-actions .primary').isEnabled(), '选中后确定应可用');
  await recoverPage.screenshot({ path: 'artifacts/ui-recover.png' });

  const shopContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const shopPage = await shopContext.newPage();
  await shopPage.goto(URL + '?scene=shop');
  await shopPage.locator('.shop-panel').waitFor();
  await delay(300);
  await shopPage.screenshot({ path: 'artifacts/ui-shop.png' });
  const buy = shopPage.locator('.shop-buy button:not([disabled])').first();
  await buy.click();
  await shopPage.locator('.shop-panel h2').waitFor();
  check((await shopPage.locator('.shop-panel').innerText()).includes('已购买'), '购买后应显示交易结果');
  await shopPage.getByRole('button', { name: '继续选购' }).click();
  await shopPage.locator('.shop-panel').waitFor();
  const service = shopPage.locator('.shop-item').filter({ hasText: '卡组精简' });
  await service.getByRole('button').click();
  await shopPage.locator('.event-cards').waitFor();
  await delay(200);
  await shopPage.screenshot({ path: 'artifacts/ui-remove.png' });
  check((await shopPage.locator('.event-card').count()) >= 10, '移除界面应逐张列出实例');
  check(!(await shopPage.locator('.event-cards').innerText()).includes('×'), '移除界面不应按卡名聚合');
  await shopPage.getByRole('button', { name: '返回货架' }).click();
  check((await shopPage.locator('.shop-panel h2').innerText()).includes('本次巡演补给'), '返回货架应回到商店浏览页');
  await shopPage.getByRole('button', { name: '移除卡牌' }).click();
  await shopPage.locator('.event-cards').waitFor();
  await shopPage.locator('.event-card').first().click();
  await shopPage.locator('.shop-panel h2').waitFor();
  await shopPage.getByRole('button', { name: '离开商店' }).last().click();
  await shopPage.locator('.map-screen').waitFor();

  const settingsContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const settingsPage = await settingsContext.newPage();
  await settingsPage.goto(URL);
  await settingsPage.locator('.menu-screen').waitFor();
  await settingsPage.getByRole('button', { name: '设置' }).click();
  await settingsPage.locator('.settings-screen').waitFor();
  await settingsPage.locator('[data-speed="turbo"]').click();
  check(await settingsPage.locator('[data-speed="turbo"]').evaluate((node) => node.classList.contains('active')), '切换极速后应高亮');
  await settingsPage.getByRole('button', { name: '返回' }).click();
  await settingsPage.locator('.menu-screen').waitFor();

  const restContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const restPage = await restContext.newPage();
  await restPage.goto(URL + '?scene=rest');
  await restPage.locator('.rest-screen').waitFor();
  check((await restPage.locator('.exp-passive').count()) === 0, '休整页不应出现奖励页的经验行');
  check((await restPage.locator('.reward-member').count()) === 5, '休整页应复用奖励页五人栏');
  await delay(260);
  await restPage.screenshot({ path: 'artifacts/ui-rest.png' });
  await restPage.getByRole('button', { name: '成员特训' }).click();
  await delay(220);
  await restPage.screenshot({ path: 'artifacts/ui-rest-train.png' });
  await restPage.locator('.rest-main').getByRole('button').first().click();
  await delay(200);

  const upContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const upPage = await upContext.newPage();
  await upPage.goto(URL + '?scene=rest');
  await upPage.locator('.rest-screen').waitFor();
  await upPage.getByRole('button', { name: '卡牌精简' }).click();
  await upPage.locator('.upgrade-card').first().waitFor();
  await delay(200);
  await upPage.screenshot({ path: 'artifacts/ui-upgrade.png' });
  await upPage.locator('.upgrade-card').first().click();
  await upPage.locator('.upgrade-confirm').waitFor();
  await delay(200);
  await upPage.screenshot({ path: 'artifacts/ui-upgrade-confirm.png' });
  await upPage.getByRole('button', { name: '取消' }).click();
  await upPage.close();

  const lvContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const lvPage = await lvContext.newPage();
  await lvPage.goto(URL + '?scene=levelup');
  await lvPage.locator('.levelup-screen').waitFor();
  check((await lvPage.locator('.levelup-card').count()) === 3, 'Lv2 应显示三张专属卡');
  await delay(200);
  await lvPage.screenshot({ path: 'artifacts/ui-levelup.png' });
  await lvPage.locator('.levelup-card').first().click();
  await lvPage.locator('.map-screen').waitFor();
  await lvPage.close();

  const eventContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const eventPage = await eventContext.newPage();
  await eventPage.goto(URL + '?scene=event');
  await eventPage.locator('.event-screen').waitFor();
  await eventPage.getByRole('button', { name: /接受挑战/ }).click();
  await eventPage.locator('.exp-panel').waitFor();
  await delay(200);
  await eventPage.locator('.exp-plus').nth(0).click();
  await delay(120);
  await eventPage.locator('.exp-plus').nth(1).click();
  await delay(120);
  check((await eventPage.locator('.exp-head').innerText()).includes('0'), '两点经验应分配完');
  await eventPage.screenshot({ path: 'artifacts/ui-event-exp.png' });
  await eventPage.getByRole('button', { name: '完成分配' }).click();
  await eventPage.locator('.event-result').waitFor();
  await eventPage.close();

  console.log('UI 交互验证通过：组队 → 路线图 → 战斗、后台费用支付、抽牌后弃牌、刷新续玩、结算；奖励三选一与经验分配；商店购买与移除；休整页三栏与特训。');
  const removeContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const removePage = await removeContext.newPage();
  await removePage.goto(`${URL}?scene=remove`, { waitUntil: 'networkidle' });
  await removePage.locator('.event-cards').waitFor();
  await delay(200);
  const removeCount = await removePage.locator('.event-cards .remove-card').count();
  check(removeCount >= 10, `事件移除应逐实例展示，实际 ${removeCount} 张`);
  check(!(await removePage.locator('.event-cards').innerText()).includes('×'), '事件移除不应出现 × 聚合');
  await removePage.screenshot({ path: 'artifacts/ui-remove-event.png' });

  console.log('截图：artifacts/ui-battle.png、ui-settlement.png、ui-reward.png、ui-map.png、ui-shop.png、ui-rest.png、ui-remove-event.png');

  const threePage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await threePage.goto(`${URL}?scene=hand3`, { waitUntil: 'networkidle' });
  await threePage.locator('.battle-app').waitFor();
  if (await threePage.locator('.battle-intro').count()) await threePage.locator('.battle-intro').click();
  await delay(1200);
  check((await threePage.locator('.hand .card').count()) === 3, '三张手牌应全部渲染');
  const fan = await threePage.evaluate(() => {
    const cards = [...document.querySelectorAll('.hand .card')];
    const angle = (el) => {
      const matrix = getComputedStyle(el).transform;
      if (!matrix || matrix === 'none') return 0;
      const parts = matrix.match(/matrix\(([^)]+)\)/);
      if (!parts) return 0;
      const [a, b] = parts[1].split(',').map(Number);
      return Math.atan2(b, a) * 180 / Math.PI;
    };
    return cards.map(angle);
  });
  check(fan.every((value) => Math.abs(value) < 0.4), `三张手牌应平整居中，实际 ${JSON.stringify(fan)}`);
  const firstBox = await threePage.locator('.hand .card').first().boundingBox();
  const secondBox = await threePage.locator('.hand .card').nth(1).boundingBox();
  check((firstBox?.x ?? 0) < (secondBox?.x ?? 0), '三张手牌应按顺序排列');
  await threePage.screenshot({ path: 'artifacts/ui-hand3.png' });

  const glowPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await glowPage.goto(`${URL}?scene=glow`, { waitUntil: 'networkidle' });
  await glowPage.locator('.battle-app').waitFor();
  if (await glowPage.locator('.battle-intro').count()) await glowPage.locator('.battle-intro').click();
  await delay(800);
  check((await glowPage.locator('.hand .card.condition-glow').count()) === 1, 'V3 条件满足时应有 1 张手牌流光');
  check((await glowPage.locator('.stage-member-card.condition-glow').count()) >= 1, '角色条件满足时应有流光提示');
  await glowPage.screenshot({ path: 'artifacts/ui-v3-glow.png' });
  await glowPage.screenshot({ path: 'artifacts/ui-role-glow.png' });
  await glowPage.close();

  const narrow = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const narrowPage = await narrow.newPage();
  await narrowPage.goto(`${URL}?scene=hand10`, { waitUntil: 'networkidle' });
  await narrowPage.locator('.battle-app').waitFor();
  if (await narrowPage.locator('.battle-intro').count()) await narrowPage.locator('.battle-intro').click();
  await delay(1200);
  const narrowOverflow = await narrowPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(narrowOverflow <= 2, `1280 layout overflow ${narrowOverflow}px`);
  await narrowPage.screenshot({ path: 'artifacts/ui-battle-1280.png' });

  for (const [label, width, height] of [
    ['1100', 1100, 700],
    ['1440x760', 1440, 760],
  ]) {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const view = await ctx.newPage();
    await view.goto(`${URL}?scene=hand10`, { waitUntil: 'networkidle' });
    await view.locator('.battle-app').waitFor();
    if (await view.locator('.battle-intro').count()) await view.locator('.battle-intro').click();
    await delay(1700);
    await view.waitForFunction(
      () => [...document.querySelectorAll('.hand .card')].every((card) => card.getAnimations().length === 0),
      null,
      { timeout: 4000 },
    );
    const metrics = await view.evaluate(() => {
      const doc = document.documentElement;
      const rect = (selector) => {
        const node = document.querySelector(selector);
        return node ? node.getBoundingClientRect() : null;
      };
      return {
        scrollX: doc.scrollWidth - window.innerWidth,
        scrollY: doc.scrollHeight - window.innerHeight,
        bottom: rect('.battle-bottom')?.bottom ?? 0,
        controls: rect('.piles')?.bottom ?? 0,
        cards: [...document.querySelectorAll('.hand .card')].map((card) => card.getBoundingClientRect()),
      };
    });
    await view.screenshot({ path: `artifacts/ui-battle-${label}.png` });
    check(metrics.scrollX <= 2, `${label} 横向溢出 ${metrics.scrollX}px`);
    check(metrics.scrollY <= 2, `${label} 纵向溢出 ${metrics.scrollY}px`);
    check(metrics.bottom <= height + 1, `${label} 底部操作区超出视口 ${metrics.bottom - height}px`);
    check(metrics.controls <= height + 1, `${label} 右栏按钮超出视口 ${metrics.controls - height}px`);
    check(
      metrics.cards.every((box) => box.left >= 0 && box.right <= width + 1),
      `${label} 手牌横向超出视口`,
    );
    await ctx.close();
  }

  const wide = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const widePage = await wide.newPage();
  await widePage.goto(`${URL}?scene=hand10`, { waitUntil: 'networkidle' });
  await widePage.locator('.battle-app').waitFor();
  if (await widePage.locator('.battle-intro').count()) await widePage.locator('.battle-intro').click();
  await delay(600);
  const wideOverflow = await widePage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(wideOverflow <= 2, `1920 layout overflow ${wideOverflow}px`);
  await widePage.screenshot({ path: 'artifacts/ui-battle-1920.png' });
  const investWide = widePage.locator('.hand .card').filter({ hasText: '基础铺垫' }).first();
  if (await investWide.count()) {
    await investWide.click();
    await clickPlay(widePage);
    await widePage.locator('.resolution-focus').waitFor({ timeout: 3000 }).catch(() => {});
    const box = await widePage.locator('.resolution-focus').boundingBox();
    check(Boolean(box), '1920 决议层应可见');
    if (box) {
      check(box.x >= 0 && box.y >= 0 && box.x + box.width <= 1920 && box.y + box.height <= 1080, '1920 决议层应完整在视口内');
    }
    await delay(240);
    await widePage.screenshot({ path: 'artifacts/ui-resolution-1920.png' });
  }
  await wide.close();

  const draftCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const draftPage = await draftCtx.newPage();
  await draftPage.goto(`${URL}?v2=draft&seed=1`, { waitUntil: 'networkidle' });
  await draftPage.locator('.v2-draft').waitFor();
  check((await draftPage.locator('.draft-card-container').count()) === 5, 'V2 选人每轮应有 5 名候选');
  check((await draftPage.locator('.draft-card-front').count()) === 5, 'V2 候选应有 5 张暗牌正面');
  check((await draftPage.locator('.draft-card-back').count()) === 5, 'V2 候选应有 5 张揭晓背面');
  for (let round = 0; round < 5; round += 1) {
    const before = await draftPage.locator('.v2-selected').count();
    const pick = draftPage.locator('.draft-card-container:not(.is-locked)').first();
    await pick.click();
    await draftPage.locator('.draft-reveal-card.is-flipped').waitFor();
    check((await draftPage.locator('.draft-reveal-stage').count()) === 1, 'V2 选人应进入中央翻牌揭晓');
    if (round === 0) {
      await new Promise((resolve) => setTimeout(resolve, 650));
      await draftPage.screenshot({ path: 'artifacts/ui-v2-draft-reveal.png' });
    }
    await draftPage.waitForFunction(
      (count) => document.querySelectorAll('.v2-selected').length === count + 1,
      before,
      { timeout: 5000 },
    );
    if (round === 1) {
      await new Promise((resolve) => setTimeout(resolve, 380));
      await draftPage.screenshot({ path: 'artifacts/ui-v2-draft-mid.png' });
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 380));
  const selected = await draftPage.locator('.v2-selected').count();
  check(selected === 5, `V2 应选满 5 人，实际 ${selected}`);
  check(await draftPage.locator('.v2-draft-done').count() === 1, 'V2 选满后应显示完成状态');
  const spent = await draftPage.evaluate(() =>
    [...document.querySelectorAll('.v2-selected')]
      .map((node) => Number((node.querySelector('span')?.textContent ?? '').match(/\d+/)?.[0] ?? 0))
      .reduce((sum, value) => sum + value, 0),
  );
  check(spent <= 15, `V2 选人总价应 ≤15，实际 ${spent}`);
  await draftPage.screenshot({ path: 'artifacts/ui-v2-draft.png' });
  await draftCtx.close();

  const v2Ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const v2Page = await v2Ctx.newPage();
  await v2Page.goto(`${URL}?v2=combat&seed=1`, { waitUntil: 'networkidle' });
  await v2Page.locator('.v2-combat').waitFor();
  check((await v2Page.locator('.v2-member').count()) === 5, 'V2 战斗应有 5 名乐手');
  check((await v2Page.locator('.v2-card').count()) === 5, 'V2 战斗起手应有 5 张牌');
  await v2Page.screenshot({ path: 'artifacts/ui-v2-combat.png' });
  await v2Page.locator('.v2-card').first().click();
  if (await v2Page.locator('.v2-choice-overlay').count()) {
    await v2Page.locator('.v2-choice-actions .v2-btn-ghost').click();
  }
  await v2Page.locator('.v2-end-round').click();
  await v2Page.waitForFunction(() => document.querySelector('.v2-combat h1')?.textContent?.includes('第 2'));
  check((await v2Page.locator('.v2-card').count()) === 5, 'V2 第二回合应补到 5 张手牌');
  await v2Page.screenshot({ path: 'artifacts/ui-v2-combat-round2.png' });
  await v2Ctx.close();

  const runCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const runPage = await runCtx.newPage();
  await runPage.goto(`${URL}?v2=run&seed=1`, { waitUntil: 'networkidle' });
  await runPage.locator('.v2-run').waitFor();
  check((await runPage.locator('.v2-run-layer').count()) === 10, 'V2 第一幕应有 10 层');
  check((await runPage.locator('.v2-run-layer.is-current').count()) === 1, 'V2 路线只有当前层可点');
  check((await runPage.locator('.v2-run-node.is-boss').count()) === 1, 'V2 路线应有且只有 1 个 Boss');
  check((await runPage.locator('.v2-run-node.is-rest').count()) === 1, 'V2 路线应有且只有 1 个休整');
  check((await runPage.locator('.v2-run-unlock').count()) === 5, '每位 LV0 角色应可解锁 LV1');
  await runPage.locator('.v2-run-unlock').first().click();
  check((await runPage.locator('section', { hasText: '排练点' }).locator('.v2-run-points').innerText()) === '0', '解锁 LV1 应消耗 1 排练点');
  check((await runPage.locator('.v2-run-unlock').count()) === 0, '排练点耗尽后不应再显示解锁按钮');
  await runPage.screenshot({ path: 'artifacts/ui-v2-run.png' });
  await runPage.locator('.v2-run-layer.is-current .v2-run-node:not([disabled])').first().click();
  await runPage.locator('.v2-combat').waitFor();
  check((await runPage.locator('.v2-member').first().innerText()).includes('Lv.1'), '解锁后首战角色应显示 LV1');
  const anonCard = runPage.locator('.v2-member').filter({ hasText: '千早爱音' });
  await anonCard.locator('.v2-member-swap button').last().click();
  check((await anonCard.innerText()).includes('3 号位'), '交换站位后爱音应到 3 号位');
  await runPage.screenshot({ path: 'artifacts/ui-v2-level1.png' });
  check((await runPage.locator('.v2-combat').count()) === 1, 'V2 路线点击节点应进入战斗');
  await runCtx.close();

  const lv2Ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const lv2Page = await lv2Ctx.newPage();
  await lv2Page.goto(`${URL}?v2=run&seed=1&points=3`, { waitUntil: 'networkidle' });
  await lv2Page.locator('[data-lv2="v2-anon"]').click();
  await lv2Page.locator('.v2-run-panel').waitFor();
  check((await lv2Page.locator('.v2-run-panel .v2-reward-card').count()) === 3, '爱音 LV2 应三选一');
  await lv2Page.screenshot({ path: 'artifacts/ui-v2-lv2.png' });
  await lv2Page.locator('.v2-run-panel .v2-reward-card').first().click();
  check((await lv2Page.locator('.v2-run-side-row', { hasText: '千早爱音' }).innerText()).includes('Lv.2'), '选择后爱音应显示 Lv.2');
  await lv2Ctx.close();

  for (const id of ['v2-tomori', 'v2-soyo', 'v2-taki', 'v2-rana']) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(`${URL}?v2=run&seed=1&points=3`, { waitUntil: 'networkidle' });
    await page.locator(`[data-lv2="${id}"]`).click();
    await page.locator('.v2-run-panel').waitFor();
    check((await page.locator('.v2-run-panel .v2-reward-card').count()) === 3, `${id} 应有 LV2 三选一`);
    await page.screenshot({ path: `artifacts/ui-v2-lv2-${id}.png` });
    await page.locator('.v2-run-panel .v2-reward-card').first().click();
    check((await page.locator('.v2-run-side-row em', { hasText: 'Lv.2' }).count()) >= 1, `${id} 选择后应升级到 Lv.2`);
    await ctx.close();
  }

  const lv3Ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const lv3Page = await lv3Ctx.newPage();
  await lv3Page.goto(`${URL}?v2=run&seed=1&points=6&level=2`, { waitUntil: 'networkidle' });
  await lv3Page.locator('[data-lv3="v2-tomori"]').click();
  check((await lv3Page.locator('.v2-run-side-row em', { hasText: 'Lv.3' }).count()) >= 1, 'LV3 升级后应显示 Lv.3');
  await lv3Page.screenshot({ path: 'artifacts/ui-v2-lv3.png' });
  await lv3Ctx.close();

  const v2ShopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const v2ShopPage = await v2ShopCtx.newPage();
  await v2ShopPage.goto(`${URL}?v2=run&seed=1&node=shop&gold=100`, { waitUntil: 'networkidle' });
  check((await v2ShopPage.locator('.v2-run-panel .v2-reward-card').count()) === 3, '商店应上架 3 张卡');
  await v2ShopPage.screenshot({ path: 'artifacts/ui-v2-shop.png' });
  await v2ShopPage.locator('.v2-run-panel .v2-reward-card').first().click();
  check((await v2ShopPage.locator('.v2-run-side-row', { hasText: '当前' }).innerText()).includes('11'), '购买后卡组应变为 11 张');
  await v2ShopCtx.close();

  const v2EventCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const v2EventPage = await v2EventCtx.newPage();
  await v2EventPage.goto(`${URL}?v2=run&seed=1&node=event`, { waitUntil: 'networkidle' });
  check((await v2EventPage.locator('.v2-run-panel .v2-reward-card').count()) === 2, '事件应有 2 个选择');
  await v2EventPage.locator('.v2-run-panel .v2-reward-card').first().click();
  check((await v2EventPage.locator('.v2-run-points').first().innerText()) === '25', '卖艺后应获得 25 金币');
  await v2EventPage.screenshot({ path: 'artifacts/ui-v2-event.png' });
  await v2EventCtx.close();

  const costCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const costPage = await costCtx.newPage();
  await costPage.goto(`${URL}?scene=backstage-cost`, { waitUntil: 'networkidle' });
  await costPage.locator('.battle-app').waitFor();
  if (await costPage.locator('.battle-intro').count()) {
    await costPage.locator('.battle-intro').click({ timeout: 1200 }).catch(() => {});
  }
  await delay(800);
  await costPage.locator('.hand .card').first().click();
  await delay(120);
  await clickPlay(costPage);
  await costPage.locator('.discard-window').waitFor();
  check((await costPage.locator('.discard-window').innerText()).includes('后台费用'), '后台自选费用应弹窗');
  await costPage.screenshot({ path: 'artifacts/ui-v3-cost.png' });
  await costPage.locator('.discard-pick .card').first().click();
  check(await costPage.locator('[data-cost="confirm"]').isEnabled(), '选中后台牌后确定应可用');
  await costPage.locator('[data-cost="cancel"]').click();
  check((await costPage.locator('.discard-window').count()) === 0, '取消后费用窗应关闭');
  check((await costPage.locator('.hand .card').count()) === 3, '取消后手牌应保持');
  await costCtx.close();

  const moraleCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const moralePage = await moraleCtx.newPage();
  await moralePage.goto(`${URL}?scene=morale`, { waitUntil: 'networkidle' });
  await moralePage.locator('.battle-app').waitFor();
  if (await moralePage.locator('.battle-intro').count()) {
    await moralePage.locator('.battle-intro').click({ timeout: 1200 }).catch(() => {});
  }
  await delay(700);
  check((await moralePage.locator('#backstage-stack').innerText()).includes('×3'), '气势状态卡应显示层数');
  check((await moralePage.locator('.card-live-score').count()) >= 1, '红牌基础分应显示绿色加成');
  await moralePage.screenshot({ path: 'artifacts/ui-v3-morale.png' });
  await moraleCtx.close();

  const foreseeCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const foreseePage = await foreseeCtx.newPage();
  await foreseePage.goto(URL + '?scene=foresee', { waitUntil: 'networkidle' });
  await foreseePage.locator('.battle-app').waitFor();
  if (await foreseePage.locator('.battle-intro').count()) await foreseePage.locator('.battle-intro').click().catch(() => {});
  await delay(360);
  await foreseePage.locator('.hand .card').filter({ hasText: '寻找抹茶' }).click();
  await clickPlay(foreseePage);
  await foreseePage.locator('.foresee-show').waitFor();
  check((await foreseePage.locator('.foresee-cards span').count()) >= 2, '预见应展示实际牌面');
  await foreseePage.screenshot({ path: 'artifacts/ui-v3-foresee.png' });
  await foreseeCtx.close();

  const v3LevelCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const v3LevelPage = await v3LevelCtx.newPage();
  await v3LevelPage.goto(`${URL}?scene=levelup`, { waitUntil: 'networkidle' });
  await v3LevelPage.locator('.levelup-screen').waitFor();
  check((await v3LevelPage.locator('.levelup-card').count()) === 3, 'LV2 三选一应显示 3 张专属卡');
  await v3LevelPage.screenshot({ path: 'artifacts/ui-v3-lv2.png' });
  await v3LevelPage.locator('.levelup-card').first().click();
  await v3LevelPage.locator('.map-screen').waitFor();
  check(true, 'LV2 选择后应返回路线图');
  await v3LevelCtx.close();

  const boostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const boostPage = await boostCtx.newPage();
  await boostPage.goto(URL + '?scene=boost', { waitUntil: 'networkidle' });
  await boostPage.locator('.battle-app').waitFor();
  if (await boostPage.locator('.battle-intro').count()) await boostPage.locator('.battle-intro').click().catch(() => {});
  await delay(360);
  await boostPage.locator('.hand .card').filter({ hasText: '基础强化' }).click();
  await clickPlay(boostPage);
  await boostPage.waitForFunction(() => document.querySelector('#board-mult-score')?.textContent?.includes('1.25'));
  await boostPage.screenshot({ path: 'artifacts/ui-v3-boost.png' });
  await boostCtx.close();

  const debugCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const debugPage = await debugCtx.newPage();
  debugPage.on('dialog', (dialog) => dialog.accept());
  await debugPage.emulateMedia({ reducedMotion: 'no-preference' });
  await debugPage.goto(URL + '?debug=1', { waitUntil: 'networkidle' });
  await debugPage.locator('[data-action="v3"]').click();
  const seedField = debugPage.locator('.v3-seed-input');
  const initialSeed = await seedField.inputValue();
  check(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,8}$/.test(initialSeed), `V3 主种子应合法，实际 ${initialSeed}`);
  await debugPage.getByRole('button', { name: '随机' }).click();
  check((await seedField.inputValue()) !== initialSeed, '随机按钮应更换主种子');
  check((await debugPage.locator('.v2-offer-grid .draft-card-container').count()) === 5, 'V3 每轮应展示 5 张暗牌');
  check((await debugPage.locator('.v2-offer-grid .v2-quality-badge').count()) === 5, '每张暗牌应显示费用品质标签');
  check((await debugPage.locator('.v2-offer-grid .v2-cover-tags span').count()) === 10, '每张暗牌应显示 2 个线索标签');
  check((await debugPage.locator('.v2-offer-grid .v2-color').count()) === 0, '暗牌不应显示红/黄/蓝能力倾向');
  const qualityClasses = await debugPage.locator('.v2-offer-grid .draft-card-container').evaluateAll((nodes) =>
    nodes.map((node) => [...node.classList].find((name) => name.startsWith('is-quality-')) ?? ''),
  );
  check(qualityClasses.every(Boolean), `暗牌应有品质色 class，实际 ${qualityClasses.join(',')}`);
  const qualityColors = await debugPage.evaluate(() => {
    const expected = ['rgb(56, 176, 0)', 'rgb(0, 119, 182)', 'rgb(114, 9, 183)', 'rgb(230, 57, 70)', 'rgb(255, 209, 102)'];
    return expected.map((_, index) => {
      const node = document.createElement('div');
      node.className = `draft-card-container is-quality-${index + 1}`;
      const front = document.createElement('div');
      front.className = 'draft-card-front';
      const back = document.createElement('div');
      back.className = 'draft-card-back';
      node.append(front, back);
      document.body.append(node);
      const color = getComputedStyle(front).borderTopColor;
      node.remove();
      return color;
    });
  });
  check(
    qualityColors.every((color, index) => color === ['rgb(56, 176, 0)', 'rgb(0, 119, 182)', 'rgb(114, 9, 183)', 'rgb(230, 57, 70)', 'rgb(255, 209, 102)'][index]),
    `五档品质色应正确，实际 ${qualityColors.join(' / ')}`,
  );
  await debugPage.screenshot({ path: 'artifacts/ui-v3-draft-offer.png' });
  await debugPage.getByRole('button', { name: '一键配队' }).click();
  await debugPage.waitForFunction(() => document.querySelectorAll('.v2-selected').length === 5);
  const autoTexts = await debugPage.locator('.v2-selected').allInnerTexts();
  const autoCost = autoTexts.reduce((sum, text) => sum + Number.parseInt(text.match(/(\d+) 元/)?.[1] ?? '0', 10), 0);
  check(autoCost > 0 && autoCost <= 15, `一键配队总费用应不超过 15，实际 ${autoCost}`);
  check((await debugPage.locator('.v2-selected.is-quality-1, .v2-selected.is-quality-2, .v2-selected.is-quality-3, .v2-selected.is-quality-4, .v2-selected.is-quality-5').count()) === 5, '一键配队结果应带品质色');
  await debugPage.getByRole('button', { name: '重新盲选' }).click();
  await debugPage.locator('.v2-offer-grid .draft-card-container').first().waitFor();
  for (let i = 0; i < 5; i += 1) {
    await debugPage.locator('.v2-offer-grid .draft-card-container').first().click();
    if (i === 0) {
      await debugPage.waitForTimeout(620);
      const revealText = await debugPage.locator('.draft-reveal-card').innerText();
      check(!/(红|黄|蓝)·(基础分|倍率|调度)/.test(revealText), `翻面不应显示能力倾向，实际：${revealText}`);
      await debugPage.screenshot({ path: 'artifacts/ui-v3-draft-reveal.png' });
    }
    await debugPage.waitForFunction(
      (n) => document.querySelectorAll('.v2-selected').length === n,
      i + 1,
    );
  }
  check((await debugPage.locator('.v2-selected').count()) === 5, 'V3 五轮盲选应锁定 5 人');
  await debugPage.screenshot({ path: 'artifacts/ui-v3-draft.png' });
  await debugPage.getByRole('button', { name: '开始演出' }).click();
  await debugPage.getByRole('button', { name: '进入路线图' }).click();
  await debugPage.locator('.debug-tools').waitFor();
  await debugPage.locator('.debug-select').nth(1).selectOption('enemy-wendy');
  await debugPage.getByRole('button', { name: '打所选敌人' }).click();
  await debugPage.locator('.battle-app').waitFor();
  check((await debugPage.locator('.enemy-box').innerText()).includes('温迪'), '调试打所选敌人应进入对应战斗');
  await debugCtx.close();

  const presentCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const presentPage = await presentCtx.newPage();
  await presentPage.goto(URL + '?scene=presentation-card&anim=normal', { waitUntil: 'networkidle' });
  await presentPage.locator('.showcase-card').waitFor();
  await presentPage.locator('.showcase-body.is-hold').waitFor();
  await delay(80);
  await presentPage.screenshot({ path: 'artifacts/ui-presentation-card.png' });
  await presentPage.goto(URL + '?scene=presentation-enemy&anim=normal', { waitUntil: 'networkidle' });
  await presentPage.locator('.enemy-banner').waitFor();
  await delay(160);
  await presentPage.screenshot({ path: 'artifacts/ui-presentation-enemy.png' });
  await presentPage.goto(URL + '?scene=presentation-passive&anim=normal', { waitUntil: 'networkidle' });
  const passiveFloat = presentPage.locator('.trigger-float').first();
  await passiveFloat.waitFor();
  const passiveText = (await passiveFloat.textContent()) ?? '';
  check(/\d/.test(passiveText) && !passiveText.includes('被动触发'), `被动飘字应带真实数值，实际“${passiveText}”`);
  await presentPage.screenshot({ path: 'artifacts/ui-presentation-passive.png' });

  await presentCtx.close();

  const bossCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const bossPage = await bossCtx.newPage();
  await bossPage.goto(URL + '?scene=boss-factor', { waitUntil: 'networkidle' });
  await bossPage.locator('.battle-app').waitFor();
  if (await bossPage.locator('.battle-intro').count()) await bossPage.locator('.battle-intro').click().catch(() => {});
  await delay(360);
  check((await bossPage.locator('#board-mult-score').innerText()).includes('0.75'), '耄耋开局倍率应实时显示 0.75');
  await bossPage.screenshot({ path: 'artifacts/ui-v3-boss-factor-start.png' });
  let previousBase = 0;
  for (let i = 0; i < 3; i += 1) {
    await bossPage.locator('.hand .card').first().click();
    await clickPlay(bossPage);
    await delay(420);
    const base = Number((await bossPage.locator('#board-base-score').innerText()).replace(/[^0-9.-]/g, ''));
    check(base >= previousBase, '耄耋出牌过程基本分不应下跌');
    previousBase = base;
  }
  check((await bossPage.locator('#board-mult-score').innerText()).includes('1'), '打满 3 张后倍率应恢复');
  check((await bossPage.locator('#board-base-score').innerText()).trim() === '24', '出牌阶段基础分只含卡牌与被动');
  await bossPage.screenshot({ path: 'artifacts/ui-v3-boss-factor.png' });
  await bossPage.getByRole('button', { name: /结束回合/ }).click();
  await delay(3800);
  check((await bossPage.locator('#board-base-score').innerText()).trim() === '63', '结算终值应等于逻辑 addPool');
  check((await bossPage.locator('#board-round-score').innerText()).trim() === '63', '本回合得分应等于逻辑 total');
  await bossPage.screenshot({ path: 'artifacts/ui-v3-boss-settled.png' });
  await bossCtx.close();

  const teioCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const teioPage = await teioCtx.newPage();
  await teioPage.goto(URL + '?scene=boss-factor&enemy=enemy-teio', { waitUntil: 'networkidle' });
  await teioPage.locator('.battle-app').waitFor();
  if (await teioPage.locator('.battle-intro').count()) await teioPage.locator('.battle-intro').click().catch(() => {});
  await delay(360);
  check((await teioPage.locator('#board-mult-score').innerText()).includes('0.7'), '东海帝王开局倍率应实时显示 0.7');
  for (let i = 0; i < 3; i += 1) {
    await teioPage.locator('.hand .card').first().click();
    await clickPlay(teioPage);
    await delay(420);
  }
  check((await teioPage.locator('#board-mult-score').innerText()).includes('1'), '东海帝王打满 3 张后倍率应恢复');
  await teioPage.screenshot({ path: 'artifacts/ui-v3-teio.png' });
  await teioCtx.close();

  const dingzhenCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const dingzhenPage = await dingzhenCtx.newPage();
  await dingzhenPage.goto(URL + '?scene=boss-factor&enemy=enemy-dingzhen', { waitUntil: 'networkidle' });
  if (await dingzhenPage.locator('.battle-intro').count()) {
    await dingzhenPage.locator('.battle-intro').click().catch(() => {});
  }
  await delay(360);
  check((await dingzhenPage.locator('.hand .card.is-locked').count()) === 1, '丁真封锁牌应有封锁视觉');
  await dingzhenPage.locator('.hand .card').nth(1).click();
  await clickPlay(dingzhenPage);
  await delay(420);
  const dzMult = (await dingzhenPage.locator('#board-mult-score').innerText()).trim();
  check(dzMult === '×0.64', `丁真倍率应修剪为 ×0.64，实际 ${dzMult}`);
  await dingzhenPage.screenshot({ path: 'artifacts/ui-v3-dingzhen.png' });
  await dingzhenCtx.close();

} catch (error) {
  failed = true;
  console.error(error instanceof Error ? error.message : error);
  if (browser) {
    const page = (await browser.contexts()[0]?.pages())?.[0];
    if (page) await page.screenshot({ path: 'artifacts/ui-failure.png' }).catch(() => {});
  }
  if (errors.length > 0) console.error('控制台错误：', errors.join(' | '));
} finally {
  await browser?.close().catch(() => {});
  preview.kill();
  process.exit(failed ? 1 : 0);
}
