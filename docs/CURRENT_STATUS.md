# 当前状态 — CURRENT STATUS

- 更新时间：2026-11-13 01:36（Asia/Shanghai）
- 阶段：**M1 战斗核心引擎已落地**（无 UI）
- 阻塞：DEC-126/127/129/130（地图/商店/事件/Boss，不阻塞战斗核心）
- 预算：11 月账本口径约 ¥43.84（≈US$6.1，约 30%，余额 ¥11.97）；事件流口径 ¥19.81，两者差异待核对。未达预警线。

## 本轮完成（M1 战斗核心）

- `src/game/combat/types.ts`：`CombatState`、`CombatConfig`、`PlayOptions`、`ScoreBreakdown`、`CombatView`。
- `src/game/combat/engine.ts`：
  - 四阶段：玩家出牌 → 结束回合 → 演奏结算 → 敌人/下一回合；种子洗牌、抽 5、手牌上限 10、弃牌堆洗回。
  - 后台 LIFO、上限 10；解放进弃牌堆；设备障碍离场 -10 并进入 `spent`（不再循环）。
  - 效果：`score/baseMult/mult/draw/discard/moveToBackstage/releaseBackstage/discardThenDrawSame/nextCardScore/nextCardBaseMult`。
  - 条件：出牌数、颜色、后台进入/离开、手牌数、本张牌是否移动/解放、not/all/any。
  - 被动按队伍左→右触发，支持每回合一次；结算被动在演奏阶段按角色顺序执行。
  - 敌人：战斗开始障碍/降上限、指定回合塞错拍、回合开始障碍、随机弃手牌、首次抽牌/倍率/进后台/黄卡塞牌。
  - 结算：`floor(max(0, base + 卡牌分 + 被动分 - 惩罚) × 基础倍率 × Π独立倍率)`；胜/败判定与 `lastBreakdown` 明细。
- `tests/combat.test.ts` 17 项 + `tests/sim.test.ts` 3 项：初始化确定性、出牌与费用、被动每回合一次、洗牌、障碍惩罚、敌人塞牌、胜负、视图隔离、可配置规则、96 场冒烟。
- `npm run check` 全绿，**57 项测试**通过；生产构建通过。

## 需要用户决定（DEC-135）

- **空过也能赢**：基础分 40 × 6 回合 = 240；第一场目标仅 200，完全不出牌 5 回合即达标。96 场冒烟（自动打第一张可出的牌）胜率 100%。
- 这是数值设计问题，不擅自改动用户给的 40/200；建议先用 1000 场模拟量化，再选：降基础分/按出牌缩放、提目标分、或缩回合。

## 已知缺口

- 无战斗 UI；无 TestHarness；遗物数据尚未接入引擎；默认抽牌数/手牌上限仍为常量（T-405）。
- `PlayedCard.scoreDelta` 暂恒为 0；`discardThenDrawSame` 的“任意数量”目前自动处理，UI 需支持选择。
- 地图、商店、事件、Boss 特殊规则未实现。

## 下一步

1. T-405：把抽牌数、手牌上限、出牌数等改为可配置字段。
2. T-305：TestHarness（场景/种子/读状态/打牌/结束回合/重置）+ 3 场线性战斗。
3. T-409：最小可操作战斗 UI。

## 恢复方式

按 `AGENTS.md` → `ENGINEERING_PRINCIPLES.md` → 本文件 → `TASK_BOARD.md` 恢复；先跑 `npm run check`。
