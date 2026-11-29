# 文档索引（审查入口）

## 角色设计

- `CHARACTERS_V1.md`：13 名联动角色 + 原有角色总览（价格、三维、LV1 被动、两种构筑、模拟数据）。
- `CHARACTERS_LV23.md`：13 名角色 × 3 张 LV2 专属卡、× 2 个 LV3 被动升级的中文对照表。
- `角色设计模板.txt`：设计约束与验收口径。

## 卡池

- `CARD_POOL_V1.md`：60 张通用卡的设计说明、稀有度分布、估值口径与审计结论。
- `card-pool-v1.json`：可机读的 60 张卡定义（与游戏内卡牌字段一致）。
- `CARD_BALANCE.md`：更早的卡牌强度审计（旧 24 张基线）。
- `通用卡池设计.txt`：卡池规则与功能配比要求。

## 关键词与设计语言

- `KEYWORD_SYSTEM.md`：**权威关键词文档**（区域、移动/状态/触发/资源词、旧词替换、实现状态、角色与卡牌整改清单）。
- `KEYWORDS.md`：旧入口，已指向上述文档。

## 玩法与规则

- `GAME_DESIGN.md`：完整玩法设计。
- `ACT1_CONTENT.md`：第一幕敌人、事件、奖励、遗物清单。
- `ACT1_ACCEPTANCE.md`：第一幕随机性与内容验收结论。
- `KEYWORDS.md`：词条架构占位。
- `UI_DESIGN.md` / `UI_TOURING_MAP.md`：界面与地图规范。

## 工程与进度

- `CURRENT_STATUS.md`：当前阶段、已完成、待办。
- `TASK_BOARD.md`：任务与状态。
- `DECISION_LOG.md`：决策记录与待确认事项。
- `AUTOPLAY.md`：自动游玩策略、复测与调平记录。
- `BASELINE_M1_5.md`：M1.5 基线。
- `TASK_BOOK_M2.md`：M2 任务书。
- `MECHANICS_GAP_2026-11-14.md`：卡牌机制规格与实现差距。

## 说明

游戏内目前没有图鉴页；以上文档是审查入口。若要直接在游戏里浏览全部角色/卡牌，需要另做「图鉴」界面。

- 卡牌价值：docs/CARD_VALUE_MODEL.md、docs/CARD_VALUE_TABLE.md
- 卡牌模拟：docs/CARD_SIM_TABLE.md（v1 场景模拟）

- 条件卡探针：[CONDITION_CARDS.md](CONDITION_CARDS.md)（工具 `npm run card:probe`）

- 条件卡自然触发率：[CONDITION_NATURAL.md](CONDITION_NATURAL.md)（工具 `npm run card:natural`）

- [后台障碍与装备牌](OBSTACLE_AND_EQUIPMENT.md)

- [测试 AI](TEST_AI.md)
