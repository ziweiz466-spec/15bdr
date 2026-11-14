# 战斗主界面重构审计（2026-11-15）

对照 `战斗主界面与卡牌系统完整重构任务书.md` 的五个模块。

## 模块一：尖塔风极简卡牌实例

状态：已落地。

- `src/ui/components/card-instance.ts`
- 费用行、稀有度宝石、关键词 tooltip、强化 +1、当前分 chip
- 手牌、奖励、商店、移除、牌堆共用同一组件

缺口：
- 手牌悬停放大/微扇形排布仍用 CSS transform，未做逐张角度计算
- 拖拽时没有跟随光标的卡牌幽灵，只改变原卡透明度

## 模块二：紧凑乐手舞台卡

状态：已落地。

- `src/ui/components/stage-member.ts`
- Lv、姓名、属性、被动摘要、基础分、被动灯
- 被动全文使用全局 tooltip

缺口：
- 结算时“从左到右依次开火”的逐人高亮仍由 `animateTurnSettlement` 的简化版实现

## 模块三：全局骨架

状态：基本落地，类名与关键 id 已对齐。

已对齐：
- `#combat-scene / .combat-scene-layout`
- `.combat-top-bar`
- `.scoreboard-dock`（`#board-base-score / #board-mult-score / #board-round-score`）
- `.band-stage-dock`（`#stage-members-container`）
- `.combat-bottom-bar`
- `.hand-cards-dock`（`#hand-cards-dock`）
- `.backstage-dock`（`#backstage-stack`）
- `#btn-play-card / #btn-end-turn`
- `#cur-round / #score-bar / #target-score-text`

缺口：
- 任务书的 `#play-resolution-zone` 是布局内固定槽位；当前决议层仍是全屏 overlay + 面板悬浮（无遮罩）
- 遗物栏尚未改成“无边框透明平铺”的 `floating-relics-bar`
- 后台仍是竖排/普通堆叠，未做“只露侧边、顶牌展开”的抽屉式横叠
- 顶部通栏已压到约 50–60px（保留敌人描述与威胁提示），未硬压 44px

## 模块四：进场状态机

状态：部分落地。

- `src/ui/combat-intro.ts` 负责单张敌人告示 + 跳过 + 三档时长
- 支持点击/空格/回车/Esc 跳过

缺口：
- 已补“乐队入场”第二段：5 名角色 chips 在敌人告示后半段依次浮入
- 仍未做“发牌”第三段：当前发牌动画与进场并行，未卡在入场结束后

## 模块五：CSS 汇总

状态：部分。

- 全局 tooltip、`data-anim-speed="instant"` 已实现
- 任务书尾部的大段完整 CSS 未整体粘贴，现有样式为增量覆盖
- 发牌已延后到进场结束，形成“敌人 → 乐队 → 发牌”三段。

## 结论

- 视觉骨架、卡牌实例、组件拆分、1920/1440 回归已完成
- 剩余主要是**动效与固定槽位**：44px 顶栏、抽屉后台、三段进场、决议固定槽位
- 这些改动风险集中在布局与动画，不涉及战斗规则与存档

## 2026-11-15 交互修正

- 决议不再使用弹窗列表：打出牌悬浮在屏幕中央，无关区域压暗，玩家直接点击手牌选择费用/弃牌，悬浮卡下方有“取消/确定”。
- 取消仅清除当前选择，不会留下未处理的 pending。
- 进场改为：敌人告示 → 五张乐手卡按站位依次入场 → 发牌；删除了名字 chips。
- 回收仍用弃牌堆列表（手牌区无法完成该选择），后续再改。
