# 当前状态 — CURRENT STATUS

- 更新时间：2026-11-13 01:33（Asia/Shanghai）
- 阶段：**M0.5 完成**；四队 20 名角色与第一幕内容全部入库，M1 战斗核心开始
- 阻塞：DEC-126/127/129/130（地图/商店/事件/Boss，不阻塞战斗核心）
- 预算：11 月累计约 ¥43.84（≈US$6.2，31%）；继续开发前请确认充值

## 本轮决策（D-016）

- **DEC-132**：「即兴独奏」统一为独立倍率 ×1.5（强化 ×1.6），与 DEC-112 相乘规则一致。
- **DEC-133**：设备障碍可作为费用支付；离开后台即 -10，随后进弃牌堆；不可直接打出/移除。
- **DEC-134**：蓝色强化统一额外抽 1（不抽牌→抽 1），原抽牌条件仍生效。
- 数据已同步：`cards.json` 即兴独奏改为 `mult 1.5`；障碍文本更新。

## 已入库内容

- `src/content/characters.json` + `bands.json`：四支乐队共 **20 名角色**（价格总和均为 15、基础分均为 40），全部被动与独特卡引用。
- `src/content/cards.json`：31 张基础卡（6 固定 + 20 独特 + 5 额外普通）+ 12 张奖励卡 + 错拍/障碍。
- `src/content/enemies.json`：13 个敌人（7 普通 / 3 精英 / 3 Boss），含塞牌、塞障碍、随机弃牌、降上限等干扰。
- `src/content/relics.json`：9 件第一幕遗物。
- `src/game/data/types.ts`：新增 `firstDraw/firstDiscard/firstBackstageLeave/firstColorSwitch` 触发、`nextCardScore/nextCardBaseMult/discardThenDrawSame` 效果、`colorPlayedAtLeast` 条件。
- `src/game/data/validate.ts`：被动触发合法性与新效果校验。
- `tests/content.test.ts`：四队卡组张数/颜色、被动触发负向测试；共 **37 项测试**通过。
- `npm run check` 全绿。

## 已知缺口

- 战斗核心（状态机、四区域、得分/效果引擎）、UI、TestHarness、地图、商店、事件均未实现。
- 队 C「重新编排」的“弃任意数量”、队 D 的“下一张”增益已用 DSL 表达，待 M1 执行器实现。

## 下一步

1. M1 战斗核心：回合状态机、抽/弃/后台、效果执行、得分结算、敌人干扰。
2. TestHarness + 线性 3 场战斗。
3. 最小可操作 UI。

## 恢复方式

按 `AGENTS.md` → `ENGINEERING_PRINCIPLES.md` → 本文件 → `TASK_BOARD.md` 恢复；先跑 `npm run check`。
