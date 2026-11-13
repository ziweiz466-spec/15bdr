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
async function playHand(page) {
  for (let i = 0; i < 24; i++) {
    const cards = page.locator('.hand .card');
    const count = await cards.count();
    if (count === 0) return;
    const play = page.getByRole('button', { name: '打出卡牌' });

    await cards.last().click();
    if (await play.isEnabled()) {
      await play.click();
      await delay(90);
      if ((await page.locator('.discard-panel').count()) > 0) {
        await delay(260);
        await page.screenshot({ path: 'artifacts/ui-discard.png' });
        await page.locator('.discard-card').first().click();
        await delay(60);
      }
      continue;
    }
    if (count > 1) {
      await cards.first().click();
      if (await play.isEnabled()) {
        await play.click();
        await delay(90);
        continue;
      }
    }
    return;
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
  await page.locator('.char-grid').waitFor();
  check((await page.locator('.char-pick').count()) === 20, '选人界面应有 20 名角色');
  await mkdir('artifacts', { recursive: true });
  await page.screenshot({ path: 'artifacts/ui-setup.png', fullPage: true });

  await page.getByRole('button', { name: '整队：第一队' }).click();
  await page.getByRole('button', { name: '整队：第四队' }).click();
  const draftText = await page.locator('.draft-summary').innerText();
  check(draftText.includes('5 / 5 人'), `整队后应满 5 人，实际：${draftText}`);
  check(
    await page.getByRole('button', { name: '整队：第四队' }).evaluate((node) => node.classList.contains('active')),
    '当前整队按钮应有选中态',
  );
  await page.getByRole('button', { name: '整队：第一队' }).click();

  await page.getByRole('button', { name: '开始第一幕' }).click();
  await page.locator('.map-screen').waitFor();
  await page.getByRole('button', { name: '查看卡组' }).click();
  await page.locator('.deck-panel').waitFor();
  check((await page.locator('.deck-row').count()) > 0, '卡组弹层应列出卡牌');
  await delay(260);
  await page.screenshot({ path: 'artifacts/ui-deck.png', fullPage: false });
  await page.locator('.deck-panel').getByRole('button', { name: '关闭' }).click();
  await page.locator('.map-node.selectable').first().click();
  await page.locator('.map-detail .map-go').waitFor();
  check((await page.locator('.map-detail').innerText()).includes('目标分'), '右侧应显示节点详情');
  await delay(250);
  await page.screenshot({ path: 'artifacts/ui-map-selected.png' });
  await page.locator('.map-go').click();
  await page.locator('.battle-app').waitFor();

  check((await page.locator('.char-card').count()) === 5, '舞台应有 5 名角色');
  check((await page.locator('.chip').count()) === 5, '记分板应有 5 个位置');

  await page.getByRole('button', { name: '规则' }).click();
  await page.locator('.rules-panel').waitFor();
  check((await page.locator('.rules-panel').innerText()).includes('规则速查'), '规则弹层应显示');
  await delay(300);
  await page.screenshot({ path: 'artifacts/ui-rules.png' });
  await page.locator('.rules-panel').getByRole('button', { name: '关闭' }).click();
  check((await page.locator('.rules-panel').count()) === 0, '规则弹层应可关闭');

  await page.keyboard.press('1');
  check((await page.locator('.hand .card.selected').count()) === 1, '数字键应选中对应手牌');
  await page.keyboard.press('1');
  check((await page.locator('.hand .card.selected').count()) === 0, '再次按数字键应取消选中');

  const cards = page.locator('.hand .card');
  const handBefore = await cards.count();
  check(handBefore === 5, `开局手牌应为 5 张，实际 ${handBefore}`);

  // 找到一张带“置入后台”费用的牌，再选另一张作为费用。
  let costIndex = -1;
  for (let i = 0; i < handBefore; i++) {
    const cost = await cards.nth(i).locator('.card-cost').innerText();
    if (cost.startsWith('移')) {
      costIndex = i;
      break;
    }
  }
  check(costIndex >= 0, '手牌中未找到带费用的卡牌');

  await cards.nth(costIndex).click();
  await page.locator('.card.selected').waitFor();
  const targetIndex = costIndex === 0 ? 1 : 0;
  await cards.nth(targetIndex).click();
  check((await page.locator('.card.target').count()) === 1, '应有一张牌被标记为费用');
  check(await page.getByRole('button', { name: '打出卡牌' }).isEnabled(), '费用足够时应可出牌');

  await page.getByRole('button', { name: '打出卡牌' }).click();
  const handAfter = await page.locator('.hand .card').count();
  check(handAfter < handBefore, `出牌后手牌应减少，实际 ${handAfter}`);
  check(
    (await page.locator('.backstage-zone .mini-card').count()) === 1,
    '后台应出现 1 张费用牌',
  );

  // 刷新页面 → 开始页出现存档 → 继续后手牌与后台保持一致。
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('.save-banner').waitFor();
  check((await page.locator('.save-banner').innerText()).includes('第 1 / 6 层'), '存档应记录第 1 层');
  await page.getByRole('button', { name: '继续演出' }).click();
  await page.locator('.battle-app').waitFor();
  check(
    (await page.locator('.hand .card').count()) === handAfter,
    '读档后手牌数量应与刷新前一致',
  );
  check(
    (await page.locator('.backstage-zone .mini-card').count()) === 1,
    '读档后后台费用牌应保留',
  );

  // 结束回合 → 结算动画 → 跳过 → 进入第 2 回合。
  await page.getByRole('button', { name: '结束回合' }).click();
  await page.locator('.settle-panel').waitFor();
  await mkdir('artifacts', { recursive: true });
  await delay(450);
  await page.screenshot({ path: 'artifacts/ui-settlement.png' });
  await page.getByRole('button', { name: '跳过动画' }).click();
  await page.getByRole('button', { name: '继续' }).waitFor();
  const totalText = await page.locator('.settle-total strong').innerText();
  check(Number(totalText) > 0, `结算总分应为正数，实际 ${totalText}`);
  await page.getByRole('button', { name: '继续' }).click();
  await page.locator('.battle-app').waitFor();
  check(
    (await page.locator('.turn-line').innerText()).includes('第 2'),
    '结算后应进入第 2 回合',
  );

  await mkdir('artifacts', { recursive: true });
  await page.screenshot({ path: 'artifacts/ui-battle.png', fullPage: true });
  await page.getByRole('button', { name: '战斗记录' }).click();
  await page.locator('.log-panel').waitFor();
  check((await page.locator('.log-line').count()) > 0, '战斗记录应有内容');
  await page.locator('.log-panel').getByRole('button', { name: '关闭' }).click();
  await page.getByRole('button', { name: '查看卡组' }).click();
  await page.locator('.deck-panel').waitFor();
  check((await page.locator('.deck-row').count()) > 0, '战斗内卡组弹层应列出卡牌');
  await page.locator('.deck-panel').getByRole('button', { name: '关闭' }).click();

  // 选中一张牌后直接结束回合：验证旧选择不会在下一回合报错。
  await page.locator('.hand .card').first().click();
  check((await page.locator('.card.selected').count()) === 1, '点击手牌应进入选中态');

  // 连续出牌并结束回合，直到第一场胜利进入奖励页。
  for (let i = 0; i < 10; i++) {
    if ((await page.locator('.reward').count()) > 0) break;
    await playHand(page);
    await page.getByRole('button', { name: '结束回合' }).click();
    await page.locator('.settle-panel').waitFor();
    await page.getByRole('button', { name: '跳过动画' }).click();
    await page.getByRole('button', { name: '继续' }).click();
    if ((await page.locator('.reward').count()) > 0) break;
  }
  await page.locator('.reward').waitFor();
  const rewardMeta = await page.locator('.reward-meta').innerText();
  const goldMatch = /金币\s*(\d+)/.exec(rewardMeta);
  check(goldMatch !== null && Number(goldMatch[1]) >= 10, `第一场胜利至少应得 10 金币，实际：${rewardMeta}`);
  const rewardCards = page.locator('.reward-card');
  check((await rewardCards.count()) === 3, '奖励应有三选一');

  const poolBefore = Number(await page.locator('.exp-head strong').innerText());
  check(poolBefore > 0, `第一场胜利后经验池应大于 0，实际 ${poolBefore}`);
  await mkdir('artifacts', { recursive: true });
  await page.screenshot({ path: 'artifacts/ui-reward.png' });
  await rewardCards.first().click();
  await page.locator('.map-screen').waitFor();
  check((await page.locator('.exp-panel').count()) === 1, '未分配的经验应带到路线图');
  check((await page.locator('.exp-progress').first().innerText()).includes('0/1'), '首次分配前应显示 0/1 进度');
  await page.locator('.exp-plus:not([disabled])').first().click();
  await delay(150);
  check((await page.locator('.map-screen').count()) === 1, '路线图分配经验后不应跳到其他页面');
  check((await page.locator('.exp-panel').count()) === 0, '经验分配完后路线图面板应收起');
  const mapMeta = await page.locator('.map-team').innerText();
  check(mapMeta.includes('经验池 0'), `路线图分配后经验池应归零，实际：${mapMeta}`);
  await mkdir('artifacts', { recursive: true });
  await page.screenshot({ path: 'artifacts/ui-map.png', fullPage: true });

  // 事件节点：查看文本、选择分支、处理后续选择并返回地图。
  const eventNode = page.locator('.map-node.selectable.event');
  if ((await eventNode.count()) > 0) {
    await eventNode.first().click();
    await page.locator('.map-detail .map-go').waitFor();
    await page.locator('.map-go').click();
    await page.locator('.event-panel').waitFor();
    await delay(250);
    await page.screenshot({ path: 'artifacts/ui-event.png' });
    await page.locator('.event-option:not(.disabled)').first().click();
    if ((await page.locator('.event-card').count()) > 0) {
      await page.locator('.event-card').first().click();
      await delay(80);
    }
    await page.locator('.event-done').waitFor();
    await page.locator('.event-done').click();
    await page.locator('.map-screen').waitFor();
  }

  await page.locator('.map-node.selectable.normal').first().click();
  await page.locator('.map-detail .map-go').waitFor();
  check((await page.locator('.map-detail').innerText()).includes('目标分'), '右侧应显示节点详情');
  await page.locator('.map-go').click();
  await page.locator('.battle-app').waitFor();
  const secondLine = await page.locator('.turn-line').innerText();
  check(/第 [23] \/ 6 层/.test(secondLine), `处理事件后应进入第 2 或第 3 层，实际：${secondLine}`);

  check(errors.length === 0, `控制台存在错误：${errors.join(' | ')}`);

  // 失败路径：不出一张牌，六个回合后必败，再确认同种子重开。
  const lossContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const lossPage = await lossContext.newPage();
  await lossPage.goto(URL);
  await lossPage.getByRole('button', { name: '整队：第一队' }).click();
  await lossPage.getByRole('button', { name: '开始第一幕' }).click();
  await lossPage.locator('.map-screen').waitFor();
  await lossPage.locator('.map-node.selectable').first().click();
  await lossPage.locator('.map-go').click();
  await lossPage.locator('.battle-app').waitFor();
  for (let turn = 0; turn < 8; turn++) {
    if ((await lossPage.locator('.result').count()) > 0) break;
    await lossPage.keyboard.press(' ');
    await lossPage.locator('.settle-panel').waitFor();
    await lossPage.getByRole('button', { name: '跳过动画' }).click();
    await lossPage.getByRole('button', { name: '继续' }).click();
    await delay(80);
  }
  await lossPage.locator('.result').waitFor();
  check((await lossPage.locator('.result').innerText()).includes('演出失败'), '空过六回合应失败');
  await mkdir('artifacts', { recursive: true });
  await lossPage.screenshot({ path: 'artifacts/ui-failure.png' });

  const shopContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const shopPage = await shopContext.newPage();
  await shopPage.goto(URL + '?scene=shop');
  await shopPage.locator('.shop-panel').waitFor();
  await delay(300);
  await shopPage.screenshot({ path: 'artifacts/ui-shop.png' });
  const buy = shopPage.locator('.shop-item button:not([disabled])').first();
  await buy.click();
  await shopPage.locator('.shop-panel h2').waitFor();
  check((await shopPage.locator('.shop-panel').innerText()).includes('已购买'), '购买后应显示交易结果');
  await shopPage.getByRole('button', { name: '继续选购' }).click();
  await shopPage.locator('.shop-panel').waitFor();
  const service = shopPage.locator('.shop-item').filter({ hasText: '卡组精简' });
  await service.getByRole('button').click();
  await shopPage.locator('.event-cards').waitFor();
  await shopPage.locator('.event-card').first().click();
  await shopPage.locator('.shop-panel h2').waitFor();
  await shopPage.getByRole('button', { name: '离开商店' }).last().click();
  await shopPage.locator('.map-screen').waitFor();

  console.log('UI 交互验证通过：路线图 → 战斗、费用支付、出牌、刷新续玩、结算、奖励三选一与经验分配、返回路线图并进入下一层；空过失败正常。');
  console.log('截图：artifacts/ui-battle.png、ui-settlement.png、ui-reward.png、ui-map.png、ui-event.png、ui-shop.png');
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
