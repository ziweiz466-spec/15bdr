# 当前状态 — CURRENT STATUS

- 更新时间：2026-11-13 01:15（Asia/Shanghai）
- 阶段：**M0.5 工程基础设施（基本完成）**；第一幕内容已入库，M1 战斗核心具备启动条件
- 阻塞：DEC-126/127/129/130（不阻塞 M1）；DEC-132/133/134 待答
- 预算：11 月累计约 ¥43.84（≈US$6.2，31%）；继续开发前请确认充值

## 本轮决策（D-015）

- 第一幕 13 敌人、12 奖励卡、9 遗物、奖励表、升级/强化规则已由用户提供并入库，完整表见 `docs/ACT1_CONTENT.md`。
- 成长修订：角色每级 **+1** 基础分；红卡强化 **+3**、蓝卡 +1 抽牌、黄卡倍率 +0.1（DEC-128 修订）。
- 设备障碍修订：进入后台不触发；离开后台 -10 分后进弃牌堆；顶部必须先处理；战斗结束清除（DEC-117 修订）。
- 新增待答：DEC-132（即兴独奏倍率归属）、DEC-133（障碍能否支付）、DEC-134（蓝卡强化范围）。

## 已入库内容

- `src/content/enemies.json`：13 个敌人（7 普通 / 3 精英 / 3 Boss），含塞牌、塞障碍、随机弃牌、降上限等干扰。
- `src/content/cards.json`：31 张基础卡 + 12 张奖励卡（rewardPool 标记）+ 错拍/障碍。
- `src/content/relics.json`：9 件第一幕遗物。
- `src/game/data/types.ts`：敌人触发扩展、遗物效果类型、奖励池标记、本张牌内条件（movedToBackstageThisPlay / releasedThisPlay）。
- `src/game/data/validate.ts`：新效果校验、奖励池与罕贵度一致性、敌人触发合法性。
- `tests/content.test.ts`：新增第一幕规模与负向测试；共 **34 项测试**通过。
- `npm run check` 全绿。

## 已知缺口

- 20 名角色仅队 A 入库；队 B/C/D 数据在 `GAME_DESIGN.md` 12.12–12.14，待转 JSON。
- 战斗核心（状态机、四区域、得分/效果引擎）、UI、TestHarness、地图、商店、事件均未实现。
- 即兴独奏的倍率归属未定，暂按基础倍率 +0.5 保留（DEC-132）。

## 下一步

1. 录入队 B/C/D 共 15 名角色与 23 张卡，四队均可选。
2. M1 战斗核心：回合状态机、抽/弃/后台、效果执行、得分结算、敌人干扰。
3. TestHarness + 线性 3 场战斗 + 最小可操作 UI。

## 恢复方式

按 `AGENTS.md` → `ENGINEERING_PRINCIPLES.md` → 本文件 → `TASK_BOARD.md` 恢复；先跑 `npm run check`。
