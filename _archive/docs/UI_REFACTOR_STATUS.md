# 战斗界面重构进度（2026-11-15）

对照 `战斗主界面与卡牌系统完整重构任务书.md`。

## 已完成

- `src/ui/components/card-instance.ts`：手牌/奖励/商店/移除/牌堆统一卡牌实例
- `src/ui/components/stage-member.ts`：紧凑乐手卡，保留 `.char-card` 兼容
- `src/ui/combat-intro.ts`：开局进场状态机，点击/空格/回车/Esc 跳过，三档速度
- `src/ui/views/combat-view.ts`：`createBattleTop`、`createScoreStrip`
- 顶部敌人信息与进度合并为单行通栏
- 计分条三段：基础得分 / 倍率 / 本回合得分
- 中场悬浮决议区替代全屏遮罩，用于置入后台、回收、弃牌
- 手牌超过 6 张自动进入密集布局，支持 10 张不溢出
- 键盘：1–9 选牌、Enter 出牌、空格结束回合、Esc 关闭普通弹层

## 部分完成

- 五段式布局：顶部/计分/舞台/底部操作已分开，但高度尚未严格锁死 44/84/150/240
- 卡牌实例：战斗内当前值/强化/成长已显示；奖励/商店/移除已接入，牌堆已接入
- 出牌飞行、抽牌飞入、舞台被动高亮保留

## 未完成

- `play-resolution-zone` 尚未做成舞台内固定槽位，仍是悬浮面板
- 舞台被动全文仅 title 悬停，未做自定义 tooltip
- 卡牌拖动释放的合法/非法目标反馈仍较弱
- 10 张手牌、密集布局缺少自动化断言
- 顶部通栏尚未完全按任务书 44px 锁高

## 验证

每轮执行 `npm run check` 与 `npm run ui:check`；截图见 `artifacts/ui-battle.png`、`ui-intro.png`、`ui-move-choice.png`、`ui-piles.png`、`ui-reward.png`、`ui-shop.png`、`ui-remove.png`。

## 2026-11-15 补充

- 舞台被动改为自定义悬停提示（与卡牌关键词同一 tooltip）。
- 拖拽到舞台时按 playBlockReason 判定：合法蓝框、非法红框并 toast。
- 10 张手牌密集布局与横向溢出断言已加入 ui:check。

## 2026-11-15 反馈修正（11 项）

- 决议遮罩改径向聚光，手牌区点亮。
- 乐手入场改右→左滑入 + 落位提亮回弹。
- 后台恢复旧式底部堆叠，顶牌加高并金边高亮。
- 扇形手牌居中、允许溢出；发牌只在进场结束后播放。
- 删除重复拖拽幽灵；按钮改「打出卡牌 (Enter)」「结束回合 (Space)」。
- 弃牌决议改为独立卡牌实例窗口，取消清空选择并禁用确定。
