# 当前状态 — CURRENT STATUS

- 更新时间：2026-11-13 02:35（Asia/Shanghai）
- 阶段：**M1 第一幕可玩原型**（路线图 → 战斗 → 奖励 → 经验/升级 → 下一层 → Boss）
- 阻塞：DEC-127/129/130（商店/事件/Boss 候选细节）；DEC-121 奖励池后续内容；不阻塞当前闭环
- 预算：11 月账本口径约 ¥43.84（≈US$6.1，约 30%，余额 ¥11.97）；事件流口径更高，差异待核对；未达预警线

## 当前可玩内容

- 开始页：选择四支测试乐队之一、输入种子、开始第一幕；有存档时显示“继续演出”。
- 路线图：6 层，7 个普通 / 3 个精英 / 1 个 Boss 节点；点击当前层可走节点进入战斗；显示金币、经验、卡组、遗物。
- 战斗：五角色舞台、记分板、手牌、后台 LIFO、牌堆、逐行结算、跳过动画、胜负页。
- 奖励：普通战 3 选 1 普通池、精英战至少 1 张罕见；经验分配面板（Lv1–Lv3，每级 +1 基础分）；精英/Boss 掉遗物。
- 存档：出牌、结束回合、选奖励、分配经验后自动保存；刷新可继续；损坏存档自动清理。
- 遗物：9 件第一幕遗物已全部接入引擎（加分/基础倍率/抽牌/后台上限/胜利金币）。

## 本轮完成（第一幕地图 + 遗物）

- 新增 `src/game/run/map.ts`：6 层 `LAYER_KINDS`，7 普通 + 3 精英 + 1 Boss，正好用尽敌人池；第一层固定为教学敌人（空旷练习室/失控的节拍器）。
- `RunState` 重写为地图状态：`layer/nodeId/map/relics/phase='map'`；`run.ts` 提供 `availableNodes/chooseNode/settleBattle/rollRewardOptions/chooseReward`，精英/Boss 掉遗物，Boss 胜利直接通关。
- UI：新增路线图页面与样式；战斗顶栏显示“第 X / 6 层”；奖励/结果页回到路线图；存档按 phase 恢复。
- 遗物引擎：`applyRelicTrigger` 接入 draw/cardPlayed/multiplierGain/backstageLeft，`applyRelicBattleStart` 处理 battleStart，后台上限与胜利金币在创建/结算时计入；`BattleReward.relicGold`。
- 测试：`tests/run.test.ts` 10 项、`tests/relics.test.ts` 7 项、存档测试适配地图；总 98 项；`npm run check` 全绿。
- 浏览器验证：`ui:check` 覆盖路线图 → 战斗 → 刷新续玩 → 结算 → 奖励三选一/经验分配 → 返回路线图 → 下一层；新增 `artifacts/ui-map.png`。

## 已知缺口 / 风险

- 卡牌强化界面未做（T-410 剩余）；奖励卡池仅第一幕 12 张。
- 遗物效果在战斗中无独立展示区，玩家只能从日志/数值变化感知。
- 弃牌/移入后台仍自动选最左侧手牌，UI 未提供目标选择。
- 精英/Boss 目标分（820–940 / 1100–1200）尚未经过 1000 场模拟校准。
- `PlayedCard.scoreDelta` 仍恒为 0。

## 下一步

1. T-410 收尾：卡牌强化界面（红 +3 / 蓝 +1 抽 / 黄 +0.1），每卡一次。
2. T-411：1000 场模拟，输出各敌人胜率、回合分布、金币/经验分布。
3. 战斗 UI 增加遗物栏与强化入口；补弃牌/选牌目标选择。
4. 商店/事件/Boss 候选按 DEC-127/129/130 推进。

## 恢复方式

按 `AGENTS.md` → `docs/ENGINEERING_PRINCIPLES.md` → 本文档 → `TASK_BOARD.md` 恢复；先跑 `npm run check`，再跑 `npm run ui:check`。
